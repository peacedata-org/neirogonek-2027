/** Приветствие после опенинга: объявляет первую песню и озвучивается, пока идёт кино */
import { expect, test } from "bun:test";
import { entrance, opener } from "../server/hello.ts";
import type { Song } from "../shared.ts";
import { clock, studio, wait } from "./studio.ts";

clock();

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
  const done = new Set<string>();
  const voice = {
    ready: (x: string) => (done.has(x) ? "voice" : null),
    seconds: () => null,
    say: async (x: string) => {
      await Bun.sleep(delay);
      return mute ? null : (done.add(x), "voice");
    },
  };
  const { enter } = studio({ songs, voice });
  const tv = await enter(crypto.randomUUID(), "tv", true, { ip: "127.0.0.1" });
  const act = (a: string) => tv.post({ do: { a } });
  await act("ok");
  return { seen: () => tv.news().filter((m) => m.type === "state"), act };
}

test("приветствие объявляет первую песню, голос приходит следом и не начинает реплику заново", async () => {
  const { seen } = await evening(150);
  await wait(400);
  const talk = seen().filter((v) => v.say);
  const last = talk.at(-1)!;
  expect(last.say).toBe(entrance({ ...last.song } as unknown as Song));
  expect(last.say).toEndWith(`Первая пошла: ${last.song.artist}, «${last.song.title}»!`);
  expect(talk[0]!.voice).toBeNull();
  expect(last.voice).toBe("voice");
  expect(last.sayn).toBe(talk[0]!.sayn);
});

test("голоса нет: приветствие остаётся субтитрами", async () => {
  const { seen } = await evening(20, true);
  await wait(150);
  expect(seen().at(-1)!.say).toContain("Первая пошла: ");
  expect(seen().at(-1)!.voice).toBeNull();
});

test("ушли в меню, пока голос готовился: приветствие не всплывает", async () => {
  const { seen, act } = await evening(80);
  await act("menu");
  const n = seen().length;
  await wait(200);
  expect(
    seen()
      .slice(n)
      .some((v) => v.say),
  ).toBe(false);
});
