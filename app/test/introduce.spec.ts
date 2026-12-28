/** Приветствие после опенинга: объявляет первую песню и озвучивается, пока идёт кино */
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { entrance, opener } from "../server/hello.ts";
import { Midnight } from "../server/midnight.ts";
import { Rooms } from "../server/rooms.ts";
import { SmsChat } from "../server/sms.ts";
import { Trivia } from "../server/trivia.ts";
import type { Song, View } from "../shared.ts";

const songs = Array.from({ length: 6 }, (_, i) => ({
  id: `Артист ${i} — Песня ${i}`,
  artist: `Артист ${i}`,
  title: `Песня ${i}`,
  clip: `clip${i}`,
  group: "x",
  tags: [],
  gain: 0,
  shift: 0,
  words: false,
})) as unknown as Song[];

/** Включает вечер, голос готов через `delay` мс. Отдаёт всё, что увидел телевизор */
async function evening(delay = 20, mute = false) {
  opener.ready = true;
  const dir = mkdtempSync(`${tmpdir()}/introduce-`);
  const done = new Set<string>();
  const voice = {
    ready: (x: string) => (done.has(x) ? "voice" : null),
    seconds: () => null,
    say: async (x: string) => {
      await Bun.sleep(delay);
      return mute ? null : (done.add(x), "voice");
    },
  };
  const brain = { write: async () => null, between: async () => null };
  const rooms = new Rooms(
    songs,
    (() => []) as never,
    `${dir}/rooms`,
    brain as never,
    voice as never,
    { file: () => null } as never,
    new Trivia(`${dir}/show.db`),
    new Midnight(dir),
    new SmsChat(`${dir}/sms.json`, async () => null),
  );
  const seen: View[] = [];
  const data = { room: crypto.randomUUID(), tv: true, me: "tv", ip: "127.0.0.1" };
  const send = (x: string) => {
    const m = JSON.parse(x) as { type: string } & View;
    if (m.type === "state") seen.push(m);
  };
  const ws = { data, send, close() {}, readyState: 1 } as never;
  await rooms.open(ws);
  const act = (a: string) => rooms.message(ws, JSON.stringify({ do: { a } }));
  await act("ok");
  return { seen, act };
}

test("приветствие объявляет первую песню, голос приходит следом и не начинает реплику заново", async () => {
  const { seen } = await evening(150);
  await Bun.sleep(400);
  const talk = seen.filter((v) => v.say);
  const last = talk.at(-1)!;
  expect(last.say).toBe(entrance({ ...last.song } as unknown as Song));
  expect(last.say).toEndWith(`Первая пошла: ${last.song.artist}, «${last.song.title}»!`);
  expect(talk[0]!.voice).toBeNull();
  expect(last.voice).toBe("voice");
  expect(last.sayn).toBe(talk[0]!.sayn);
});

test("голоса нет: приветствие остаётся субтитрами", async () => {
  const { seen } = await evening(20, true);
  await Bun.sleep(150);
  expect(seen.at(-1)!.say).toContain("Первая пошла: ");
  expect(seen.at(-1)!.voice).toBeNull();
});

test("ушли в меню, пока голос готовился: приветствие не всплывает", async () => {
  const { seen, act } = await evening(80);
  await act("menu");
  const n = seen.length;
  await Bun.sleep(200);
  expect(seen.slice(n).some((v) => v.say)).toBe(false);
});
