import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { song, tune } from "../server/tune.ts";

let dir = "";
const clip = () => `${dir}/clip.mp4`;
const length = async (file: string) => {
  const p = Bun.spawnSync([
    "ffprobe",
    "-v",
    "error",
    "-show_entries",
    "stream=codec_type,duration",
    "-of",
    "csv=p=0",
    file,
  ]);
  return p.stdout.toString().trim();
};
beforeAll(() => {
  dir = mkdtempSync(`${tmpdir()}/tune-test-`);
  // Чуть больше часа немого чёрного кадра со звуком: такие концерты гости приносят по ссылке
  const what =
    "-f lavfi -i color=black:s=32x32:r=1 -f lavfi -i anullsrc=r=8000:cl=mono -t 3700 -c:v libx264 -threads:v 1 -preset ultrafast -c:a aac -b:a 8k";
  Bun.spawnSync(["ffmpeg", "-v", "error", ...what.split(" "), clip()]);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("песня для погасшего экрана: один звук, целиком, даже длиннее часа", async () => {
  const [kind, seconds] = (await length((await song(clip()))!.name!)).split(",");
  expect(kind).toBe("audio");
  expect(Number(seconds)).toBeGreaterThan(3690);
});

test("одну песню режем один раз, заменённую заново", async () => {
  const [a, b] = await Promise.all([song(clip()), song(clip())]);
  expect(a!.name).toBe(b!.name!);
  utimesSync(clip(), 1, 1);
  expect((await song(clip()))!.name).not.toBe(a!.name!);
});

test("много экранов погасло сразу: песня ждёт очереди, а фон игры отказывается", async () => {
  const games = Array.from({ length: 4 }, () => tune(clip(), 0));
  utimesSync(clip(), 2, 2);
  const [extra, whole] = await Promise.all([tune(clip(), 0), song(clip())]);
  expect(extra).toBeNull();
  expect(whole).not.toBeNull();
  expect((await Promise.all(games)).every(Boolean)).toBe(true);
});
