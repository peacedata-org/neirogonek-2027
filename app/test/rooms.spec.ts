/** Что видит каждый телефон: свои заказы, клипы по ссылке, их названия, отказы и отмена. Запуск: bun test test/rooms.spec.ts */
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { Fail, SAY } from "../server/errors.ts";
import { linkId, Links, type Report } from "../server/links.ts";
import { STUDIO } from "../server/limits.ts";
import { Midnight } from "../server/midnight.ts";
import { Rooms } from "../server/rooms.ts";
import { Trivia } from "../server/trivia.ts";
import { writeJson } from "../server/files.ts";
import type { Song, View } from "../shared.ts";

const songs = Array.from({ length: 60 }, (_, i) => ({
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
const [ANNA, BORIS] = ["phone-of-anna-01", "phone-of-boris-1"];
const tube = (id: string) => `https://www.youtube.com/watch?v=${id.repeat(11).slice(0, 11)}`;
const idOf = (link: string) => `link:${linkId(link)}`;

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

const wait = (ms = 90) => Bun.sleep(ms);
const LINGER = 40;
STUDIO.linger = LINGER;
function studio(dir = mkdtempSync(`${tmpdir()}/rooms-`)) {
  const fake = new Fake(`${dir}/links`);
  const rooms = new Rooms(
    songs,
    (() => []) as never,
    `${dir}/rooms`,
    {
      write: async () => null,
      between: async () => null,
      answer: () => wait(LINGER * 6).then(() => ({ say: "Угу", remember: ["Кот Барсик"] })),
    } as never,
    { ready: () => null, seconds: () => null, say: async () => null } as never,
    fake.links,
    new Trivia(`${dir}/show.db`),
    new Midnight(dir),
    {} as never,
  );
  async function enter(room: string, me: string, tv = false) {
    const all: string[] = [];
    let view: View | undefined;
    const send = (x: string) => {
      all.push(x);
      const m = JSON.parse(x) as View;
      if (m.type === "state") view = m;
    };
    const ws = { data: { room, tv, me, ip: room, kind: "phone" }, send, close() {}, readyState: 1 } as never;
    await rooms.open(ws);
    return {
      all,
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
  return { dir, rooms, fake, evening };
}

test.concurrent("заказы видит только тот телефон, что заказал, коды телефонов не видит никто", async () => {
  const { dir, rooms, evening } = studio();
  const { room, tv, anna, boris } = await evening();
  const [a, b, c] = anna.view().up.slice(20) as [string, string, string];
  await anna.send({ do: { a: "add", x: a } });
  await boris.send({ do: { a: "add", x: b } });
  await anna.send({ do: { a: "add", x: c } });
  expect([anna.view().orders, boris.view().orders, tv.view().orders]).toEqual([[a, c], [b], undefined]);
  await boris.send({ do: { a: "drop", x: a } });
  expect(anna.view().orders).toEqual([c]);
  await boris.send({ do: { a: "recall", x: a } });
  expect([anna.view().orders, boris.view().orders, anna.view().up.slice(0, 3)]).toEqual([[a, c], [b], [a, b, c]]);
  const heard = [...tv.all, ...anna.all, ...boris.all].join("\n");
  expect(heard).not.toMatch(/phone-of|owners/);
  expect(tv.all.join()).not.toMatch(/"asked"|"orders"/);

  // Сервер выключили и включили
  rooms.finish();
  const { parts, ...rest } = JSON.parse(readFileSync(`${dir}/rooms/${room}.json`, "utf8")) as Record<string, unknown>;
  expect(JSON.stringify(parts)).toContain(ANNA);
  // Всё, кроме parts, прежняя версия сервера разослала бы всем: откатимся, и коды увидят гости
  expect(JSON.stringify(rest)).not.toContain("phone-of");
  const again = await studio(dir).evening(room);
  expect([again.anna.view().orders, again.boris.view().orders]).toEqual([[a, c], [b]]);
  expect(Object.keys(again.boris.view())).not.toContain("who"); // отпечаток адреса тоже не для гостей
});

test.concurrent("постороннее поле в файле вечера: не видит ни телевизор, ни телефон, и в файле оно не остаётся", async () => {
  const { dir, rooms, evening } = studio();
  const { room, anna } = await evening();
  const x = anna.view().up[20]!;
  await anna.send({ do: { a: "add", x } });
  await anna.send({ do: { a: "vol", x: 35 } });
  rooms.finish();
  // Так лежали хозяева в пробной версии, а вторым может оказаться что угодно
  const file = `${dir}/rooms/${room}.json`;
  const saved = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  writeJson(file, { ...saved, owners: { [x]: ANNA }, secret: { of: ANNA } });
  const later = studio(dir);
  const again = await later.evening(room);
  await again.anna.send({ do: { a: "vp" } });
  const heard = [again.tv, again.anna, again.boris].flatMap((one) => one.all).join();
  expect(heard).not.toMatch(/phone-of|secret|owners|"who"/);
  expect([again.boris.view().q, again.boris.view().vol]).toEqual([1, 40]);
  later.rooms.finish();
  expect(readFileSync(file, "utf8")).not.toContain("secret");
});

test.concurrent("заказов больше сорока: телефону вся очередь, телевизору столько же, сколько раньше", async () => {
  const { evening } = studio();
  const { tv, anna } = await evening();
  const ids = songs.map((s) => s.id).filter((x) => x !== anna.view().song.id);
  await Promise.all(ids.slice(0, 50).map((x) => anna.send({ do: { a: "add", x } })));
  expect([anna.view().q, anna.view().up.slice(0, 50), tv.view().up.length]).toEqual([50, ids.slice(0, 50), 40]);
});

test.concurrent("все ушли, пока клип качался: вечер жив, новые заказы целы, клип на месте", async () => {
  const { dir, fake, evening } = studio();
  const { room, tv, anna, boris } = await evening();
  await anna.send({ link: tube("e") });
  for (const x of [tv, anna, boris]) await x.leave();
  await wait(LINGER * 3);
  const back = await evening(room);
  const x = back.boris.view().up[20]!;
  await back.boris.send({ do: { a: "add", x } });
  fake.runs[0]!.done();
  await wait();
  expect([back.boris.view().orders, back.anna.view().orders]).toEqual([[x], [idOf(tube("e"))]]);
  // Клип доехал, когда дома никого: вечер ушёл из памяти, но ничего не потерял
  await back.anna.send({ link: tube("f") });
  for (const one of [back.tv, back.anna, back.boris]) await one.leave();
  await wait(LINGER * 3);
  fake.runs[1]!.done();
  await wait(LINGER * 3);
  const after = await evening(room);
  expect(after.anna.view().orders).toEqual([idOf(tube("e")), idOf(tube("f"))]);
  await after.boris.send({ do: { a: "drop", x } });
  await wait(400);
  expect(readFileSync(`${dir}/rooms/${room}.json`, "utf8").match(/"q": \d+/)![0]).toBe('"q": 2');
});

test.concurrent("вечер ушёл из памяти: старый поверх нового ничего не пишет", async () => {
  const { dir, evening } = studio();
  const { room, tv, anna, boris } = await evening();
  await anna.send({ ask: "Как дела?" }); // ответ придёт, когда никого уже нет
  for (const x of [tv, anna, boris]) await x.leave();
  await wait(LINGER * 2);
  const back = await evening(room);
  await back.boris.send({ do: { a: "add", x: back.boris.view().up[20]! } });
  await wait(400);
  const saved = JSON.parse(readFileSync(`${dir}/rooms/${room}.json`, "utf8")) as { q: number; facts: unknown[] };
  expect([saved.q, saved.facts]).toEqual([1, []]);
});

test.concurrent("порядок меняет любой телефон: заказ остаётся за хозяином, своя песня встаёт в заказы", async () => {
  const { anna, boris } = await studio().evening();
  const [a, b, c] = anna.view().up.slice(20) as [string, string, string];
  await anna.send({ do: { a: "add", x: a } });
  await anna.send({ do: { a: "add", x: b } });
  await boris.send({ do: { a: "place", x: b, after: anna.view().song.id } });
  await boris.send({ do: { a: "place", x: c, after: b } });
  expect([anna.view().up.slice(0, anna.view().q), anna.view().orders, boris.view().orders]).toEqual([
    [b, c, a],
    [b, a],
    [c],
  ]);
});

test.concurrent("шаги загрузки телевизору не шлём", async () => {
  const { fake, evening } = studio();
  const { tv, anna, boris } = await evening();
  const before = tv.all.length;
  await anna.send({ link: tube("g") });
  fake.runs[0]!.report("load", "Соня");
  await wait();
  expect([boris.asked()[0]!.title, tv.all.length]).toEqual(["Соня", before]);
  await anna.send({ drop: idOf(tube("g")) });
  expect([boris.asked(), tv.all.length]).toEqual([[], before]);
  await anna.send({ link: tube("h") });
  fake.runs[1]!.done(new Fail("gone"));
  await wait();
  expect([anna.asked()[0]!.state, boris.asked(), tv.all.length]).toEqual(["fail", [], before]);
});

test.concurrent("клип по ссылке: сначала площадка, потом название, хозяин только у автора", async () => {
  const { fake, evening } = studio();
  const { tv, anna, boris } = await evening();
  const link = tube("a");
  await anna.send({ link: `Смотри, что нашлось: ${link}&t=5` });
  const row = { id: idOf(link), artist: "", title: "Клип с YouTube", state: "wait" as const };
  expect(anna.asked()).toEqual([{ ...row, note: expect.any(String) as string, mine: true }]);
  expect(boris.asked()).toEqual([{ ...row, note: expect.any(String) as string }]);
  fake.runs[0]!.report("load", "Соня мурчит");
  await wait();
  expect([anna.asked()[0]!.title, boris.asked()[0]!.title]).toEqual(["Соня мурчит", "Соня мурчит"]);
  fake.runs[0]!.report("prep");
  await wait();
  expect(anna.asked()[0]!.title).toBe("Соня мурчит");
  // Чужую загрузку не отменить
  await boris.send({ drop: row.id });
  expect(boris.asked()[0]!.state).toBe("wait");
  fake.runs[0]!.done();
  await wait();
  const ready = { id: row.id, artist: "Кошка Соня", title: "Мурчание", state: "ready" as const };
  expect([anna.asked(), boris.asked()]).toEqual([[{ ...ready, mine: true }], [ready]]);
  expect([anna.view().orders, boris.view().orders, tv.view().up[0]]).toEqual([[row.id], [], row.id]);
});

test.concurrent("подпись до названия у каждой площадки своя, голого адреса нет", async () => {
  const { evening } = studio();
  const { anna } = await evening();
  for (const link of [
    "https://rutube.ru/video/9a7881df5ce273173b49fdeedbf16e1f/",
    "https://vk.com/video-1_2",
    "https://ok.ru/video/12345",
  ])
    await anna.send({ link });
  expect(anna.asked().map((x) => x.title)).toEqual(["Клип с Rutube", "Клип из VK Видео", "Клип из OK"]);
});

test.concurrent("отказ получает только автор, и убрать его может он же", async () => {
  const { fake, evening } = studio();
  const { tv, anna, boris } = await evening();
  const before = [tv.all.length, boris.all.length];
  await anna.send({ link: "https://evil.com/video" });
  expect(anna.asked()).toMatchObject([{ title: "Клип по ссылке", state: "fail", note: SAY.link, mine: true }]);
  expect([tv.all.length, boris.all.length]).toEqual(before);
  await anna.send({ drop: anna.asked()[0]!.id });
  await anna.send({ link: tube("b") });
  expect([anna.asked().length, boris.asked().length]).toEqual([1, 1]);
  fake.runs[0]!.done(new Fail("gone"));
  await wait();
  // Помощник отказал: гость видит первую причину
  expect(anna.asked()).toMatchObject([{ title: "Клип с YouTube", state: "fail", note: SAY.bot, mine: true }]);
  expect(boris.asked()).toEqual([]);
  await boris.send({ drop: anna.asked()[0]!.id });
  expect(anna.asked().length).toBe(1);
  await anna.send({ drop: anna.asked()[0]!.id });
  expect(anna.asked()).toEqual([]);
});

test.concurrent("автор передумал: строка пропала у всех, загрузка остановлена, в очередь ничего не встало", async () => {
  const { fake, evening } = studio();
  const { anna, boris } = await evening();
  await anna.send({ link: tube("c") });
  await anna.send({ drop: idOf(tube("c")) });
  expect([anna.asked(), boris.asked()]).toEqual([[], []]);
  expect([fake.runs[0]!.signal.aborted, fake.links.busy]).toEqual([true, 0]);
  fake.runs[0]!.done(); // загрузчик не послушался и всё равно докачал
  await wait();
  expect([anna.view().q, anna.asked()]).toEqual([0, []]);
  // Прислали снова: всё с начала
  await anna.send({ link: tube("c") });
  expect(fake.runs.length).toBe(2);
  fake.runs[1]!.done();
  await wait();
  expect(anna.view().orders).toEqual([idOf(tube("c"))]);
});

test.concurrent("ролик ждут двое: один передумал, второй своё получит", async () => {
  const { fake, evening } = studio();
  const [one, two] = [await evening(), await evening()];
  const link = tube("d");
  await one.anna.send({ link });
  await one.boris.send({ link });
  await two.anna.send({ link });
  expect([fake.runs.length, one.boris.asked()[0]!.mine]).toEqual([1, true]);
  // В одной комнате: у передумавшего строка осталась, но уже не его
  await one.anna.send({ drop: idOf(link) });
  expect([one.anna.asked()[0]!.mine, one.boris.asked()[0]!.mine]).toEqual([undefined, true]);
  // Вся комната передумала: соседи ждут дальше
  await one.boris.send({ drop: idOf(link) });
  expect([one.anna.asked(), one.boris.asked(), fake.runs[0]!.signal.aborted]).toEqual([[], [], false]);
  fake.runs[0]!.done();
  await wait();
  expect([one.anna.view().q, two.anna.view().orders]).toEqual([0, [idOf(link)]]);
});

test.concurrent("ролик уже есть в эфире: сразу в очереди и чей-то", async () => {
  const { fake, evening } = studio();
  const { anna, boris } = await evening();
  const song = songs.find((s) => s.id === anna.view().up[30])!;
  await boris.send({ link: `https://youtu.be/${song.clip}?si=x` });
  expect(boris.asked()).toEqual([{ id: song.id, artist: song.artist, title: song.title, state: "ready", mine: true }]);
  expect([boris.view().orders, anna.view().orders, fake.runs.length]).toEqual([[song.id], [], 0]);
});
