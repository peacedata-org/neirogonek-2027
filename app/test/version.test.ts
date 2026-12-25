import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, it } from "vite-plus/test";
import { version } from "../server/files.ts";
import { makeQuiz } from "../server/game.ts";
import { Show } from "../server/show.ts";
import type { Song } from "../shared.ts";
import { TILES } from "../tiles.ts";
import { address, note } from "../web/ahead.ts";

const song = (i: number, v?: string): Song => ({
  id: `s${i}`,
  artist: `a${i}`,
  title: `t${i}`,
  year: null,
  group: null,
  must: false,
  clip: `clip${i}`,
  shift: 0,
  words: true,
  gain: 1,
  v,
});

it("файл клипа заменили, и версия другая", () => {
  const dir = mkdtempSync(`${tmpdir()}/version-`);
  const file = `${dir}/a.mp4`;
  writeFileSync(file, "прежний клип");
  utimesSync(file, 1000, 1000);
  const was = version(file);
  expect(version(file)).toBe(was);
  writeFileSync(file, "обрезанный");
  utimesSync(file, 1000, 1000);
  const short = version(file);
  utimesSync(file, 2000, 2000);
  expect(new Set([was, short, version(file)]).size).toBe(3);
  // Ровно так пишет ETag Caddy 2.11, иначе он не узнает версию из адреса: наносекунды и размер в системе 36
  expect(was).toBe(`${(1000n * 10n ** 9n).toString(36)}-${Buffer.byteLength("прежний клип").toString(36)}`);
  rmSync(dir, { recursive: true });
});

it("версия едет с песней, со следующими и с вопросами игр", () => {
  const songs = Array.from({ length: 8 }, (_, i) => song(i, `v${i}`));
  const view = new Show(songs, TILES, {}).view();
  for (const s of [view.song, ...view.next]) expect(s.v).toBe(s.clip.replace("clip", "v"));
  const quiz = makeQuiz(songs, new Map(), () => "кино");
  const media = (["battle", "movies"] as const)
    .flatMap((name) => quiz(name, [], Math.random).flatMap((q) => [q.ask, q.open]))
    .filter((m) => m != null);
  expect(media.length).toBeGreaterThan(8);
  expect(media.every((m) => m.v)).toBe(true);
});

it("адрес меняется вместе с версией, без версии остаётся прежним", () => {
  expect(address("clip1")).toBe("/clip/clip1");
  note([song(1, "a"), null, song(2)]);
  expect([address("clip1"), address("clip2")]).toEqual(["/clip/clip1?v=a", "/clip/clip2"]);
  note([song(1, "b")]);
  expect([address("clip1"), address("clip1", "/tune/clip1/40")]).toEqual(["/clip/clip1?v=b", "/tune/clip1/40?v=b"]);
});
