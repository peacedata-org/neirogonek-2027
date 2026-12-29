import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { findChimes } from "../../tools/midnight/chimes.ts";

const dir = mkdtempSync(`${tmpdir()}/chimes-`);
afterAll(() => rmSync(dir, { recursive: true }));
const run = async (cmd: string[]) => expect(await Bun.spawn(cmd, { stdout: "ignore" }).exited).toBe(0);

test("полночь ставится на перезвон, а без него отсчитывается от первого удара", async () => {
  await run(["bun", `${import.meta.dir}/../../tools/midnight/stub.ts`, `${dir}/all.mp4`, "--short", "--sound"]);
  const all = (await findChimes(`${dir}/all.mp4`))!;
  expect(all.peal).toBeCloseTo(20, 1);
  expect(all.first).toBeCloseTo(40.92, 1);
  expect(all.sure).toBeGreaterThan(2);
  // Перезвон заглушён: место то же, но просим проверить на слух
  const mute = ["-af", "volume=0:enable='between(t,19,40)'", "-vn", `${dir}/mute.m4a`];
  await run(["ffmpeg", "-v", "error", "-i", `${dir}/all.mp4`, ...mute]);
  const quiet = (await findChimes(`${dir}/mute.m4a`))!;
  expect(quiet.peal).toBeCloseTo(20, 1);
  expect(quiet.sure).toBeLessThan(2);
}, 30_000);
