/** Настоящие Rooms без сети. В начале файла вызови clock(), тесты запускай по одному.
 *  const { tv, anna } = await studio().evening(); // pair() добавит второй экран и запустит вечер
 *  await anna.send({ do: { a: "ok" } }); // post() не ждёт рассылки
 *  tv.view() — последнее состояние, tv.news() — все сообщения. wait(ms) двигает часы,
 *  в подставных службах задержку задавай через Bun.sleep(ms). Папки убираются после теста. */
import { beforeEach, afterEach, expect, vi } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { Fail } from "../server/errors.ts";
import { linkId, Links, type Report } from "../server/links.ts";
import { STUDIO } from "../server/limits.ts";
import { Midnight } from "../server/midnight.ts";
import type { Brain } from "../server/brain.ts";
import type { Voice } from "../server/voice.ts";
import { type Client, Rooms } from "../server/rooms.ts";
import { Trivia } from "../server/trivia.ts";
import { writeJson } from "../server/files.ts";
import { SmsChat } from "../server/sms.ts";
import type { FromServer, Progress, Report as Said, Song, View } from "../shared.ts";

export const songs = Array.from({ length: 60 }, (_, i) => ({
  id: `Артист ${i} — Песня ${i}`,
  artist: `Артист ${i}`,
  title: `Песня ${i}`,
  year: null,
  group: null,
  must: false,
  clip: `clip${String(i).padStart(7, "0")}`,
  tags: [],
  gain: 0,
  shift: 0,
  words: false,
})) satisfies Song[];
export const [ANNA, BORIS] = ["phone-of-anna-01", "phone-of-boris-1"];
export const tube = (id: string) => `https://www.youtube.com/watch?v=${id.repeat(11).slice(0, 11)}`;
export const idOf = (link: string) => `link:${linkId(link)}`;

/** Загрузчик, которым управляет проверка: шаги и конец говорим сами */
class Fake {
  runs: { link: string; signal: AbortSignal; report: Report; done: (e?: Fail) => void }[] = [];
  readonly links: Links;
  constructor(dir: string) {
    const make = (link: string, folder: string, signal: AbortSignal, report: Report) =>
      new Promise<Song>((ok, no) => {
        const song = { ...songs[0]!, id: idOf(link), artist: "Кошка Соня", title: "Мурчание", clip: linkId(link) };
        const done = (e?: Fail) => {
          if (e) return no(e);
          if (signal.aborted) return ok(song); // папку уже убрали
          writeFileSync(`${folder}/ready.mp4`, "x");
          writeJson(`${folder}/song.json`, song);
          ok(song);
        };
        this.runs.push({ link, signal, report, done });
      });
    this.links = new Links(dir, () => Promise.reject(new Fail("bot")), 0, { grace: 30, robot: 0 }, make);
  }
}

const folders: string[] = [];
export const LINGER = 40;
export function clock() {
  const linger = STUDIO.linger;
  beforeEach(() => {
    STUDIO.linger = LINGER;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    STUDIO.linger = linger;
    for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
}
const turn = () => new Promise<void>((ok) => setImmediate(ok));
export async function wait(ms = 90) {
  await turn();
  await vi.advanceTimersByTimeAsync(ms);
  await turn();
}
/** Ждёт события, а не угаданное время: под нагрузкой рассылка опаздывает. Только для того, что случается на
 *  переведённых часах: предел тоже идёт по ним, и диск или чужой процесс он дождаться не даст */
export async function until(what: () => unknown) {
  for (const end = Date.now() + 4000; !what(); await wait(10))
    if (Date.now() > end) throw new Error(`Нет: ${what.toString()}`);
}
type Options = {
  dir?: string;
  quiz?: unknown[];
  songs?: Song[];
  write?: Brain["write"];
  voice?: Pick<Voice, "ready" | "seconds" | "say">;
  sms?: ConstructorParameters<typeof SmsChat>[1];
};
export function studio(host: Options = {}) {
  const dir = host.dir ?? mkdtempSync(`${tmpdir()}/rooms-`);
  if (!host.dir) folders.push(dir);
  const quiz = host.quiz ?? [];
  const fake = new Fake(`${dir}/links`);
  const rooms = new Rooms(
    host.songs ?? songs,
    (() => quiz) as never,
    `${dir}/rooms`,
    {
      write: host.write ?? (async () => null),
      between: async () => null,
      answer: () => Bun.sleep(LINGER * 6).then(() => ({ say: "Угу", remember: ["Кот Барсик"] })),
    } as never,
    (host.voice ?? { ready: () => null, seconds: () => null, say: async () => null }) as never,
    fake.links,
    new Trivia(`${dir}/show.db`),
    new Midnight(dir),
    // Модератор думает заметно дольше, чем ждёт рассылка: пауза успевает дойти до его ответа
    new SmsChat(
      `${dir}/sms.json`,
      host.sms ?? ((_, text) => Bun.sleep(300).then(() => (text.includes("молчи") ? null : "ok"))),
    ),
  );
  async function enter(room: string, me: string, tv = false, more: Partial<Client> = {}) {
    const all: string[] = [];
    let view: View | undefined;
    const send = (x: string) => {
      all.push(x);
      const m = JSON.parse(x) as View;
      if (m.type === "state") view = m;
    };
    const data: Partial<Client> = { room, tv, me, ip: room, kind: "phone", ...more };
    const ws = { data, send, close() {}, readyState: 1 } as never;
    await rooms.open(ws);
    return {
      all,
      /** Экран молчит уже столько миллисекунд */
      silent: (ms: number) => {
        const last = data.last! as Record<"at" | "moved", number>;
        last.at -= ms;
        last.moved -= ms;
      },
      news: () => all.map((x) => JSON.parse(x) as FromServer),
      /** Только отправить: ответа не ждём */
      post: (m: unknown) => rooms.message(ws, JSON.stringify(m)),
      view: () => view!,
      asked: () => view!.asked!,
      send: async (m: unknown) => {
        await rooms.message(ws, JSON.stringify(m));
        await wait();
      },
      leave: () => rooms.close(ws),
    };
  }
  async function evening(room: string = crypto.randomUUID()) {
    const tv = await enter(room, "tv", true);
    const [anna, boris] = [await enter(room, ANNA), await enter(room, BORIS)];
    await wait();
    return { room, tv, anna, boris };
  }
  return { dir, rooms, fake, enter, evening };
}

/** Вечер идёт, экранов два. say: экран рассказывает о песне, lag: что о зависании знают пульты и телевизоры */
export async function pair(quiz?: unknown[]) {
  const all = studio({ quiz });
  const { room, tv: first, anna, boris } = await all.evening();
  const second = await all.enter(room, "tv-2", true);
  await anna.send({ do: { a: "ok" } });
  const say = (tv: typeof first, pos: number, more: Partial<Said> = {}) =>
    tv.send({ tv: { n: anna.view().n, pos, dur: 200, ...more } });
  const lag = () => {
    const seen = [first, second, anna, boris].map((x) => [x.view().still, x.view().late]);
    for (const x of seen) expect(x).toEqual(seen[0]!);
    return seen[0]![0] ? "стоит" : (seen[0]![1] ?? "идёт");
  };
  const next = () => anna.send({ do: { a: "next" } });
  await wait(); // чтобы начало вечера не ждало рассылки
  return { ...all, room, first, second, anna, boris, say, lag, next };
}

/** Куда экран просили перейти: по этим сообщениям он догоняет и отматывает. Песня идёт, поэтому сравниваем целые секунды */
export const told = (tv: { news: () => FromServer[] }) =>
  tv.news().flatMap((m) => (m.type === "progress" ? [Math.floor(m.pos)] : []));
export const exact = (phone: { news: () => FromServer[] }) =>
  phone.news().findLast((m): m is Progress | View => m.type === "progress" || m.type === "state")!.pos;
export const time = (phone: { news: () => FromServer[] }) => Math.floor(exact(phone));
