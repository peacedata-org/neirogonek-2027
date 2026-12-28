/** Клип заменили под тем же номером: перемотку чиним заново. Нужен ffmpeg, песни берём из настоящего списка. */
import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { readJson, version } from "../server/files.ts";
import { fixKeyframes } from "../server/keyframes.ts";
import { loadSongs } from "../server/songs.ts";

const CLIP = "fkOtn_o4XNU";
const data = mkdtempSync(`${tmpdir()}/songs-`);
const file = `${data}/clips/${CLIP}.mp4`;
const [first, second] = [`${data}/first.mp4`, `${data}/second.mp4`];
afterAll(() => rmSync(data, { recursive: true, force: true }));

/** Открытые группы кадров: опорными помечены и кадры без IDR, как у площадок */
const film = (out: string, volume: number) => {
  const input = "ffmpeg -loglevel error -f lavfi -i testsrc=d=4:s=320x180:r=10 -f lavfi -i sine=d=4";
  const video = "-pix_fmt yuv420p -c:v libx264 -x264-params open-gop=1:keyint=10:bframes=2:scenecut=0";
  return Bun.spawn(`${input} ${video} -af volume=${volume} -c:a aac ${out}`.split(" ")).exited;
};
/** Сколько в файле ложных опорных кадров: чиним копию */
async function lies(path: string) {
  copyFileSync(path, `${data}/copy.mp4`);
  return fixKeyframes(`${data}/copy.mp4`);
}
/** Кладём файл так же, как инструменты: рядом и на место */
function put(from: string) {
  copyFileSync(from, `${file}.part`);
  renameSync(`${file}.part`, file);
}
const load = async () => (await loadSongs(data)).find((s) => s.clip === CLIP)!;
const known = async () => (await readJson<Record<string, unknown>>(`${data}/keyframes.json`))![CLIP];

beforeAll(async () => {
  spyOn(console, "log").mockImplementation(() => {}); // остальных песен в папке нет, и сервер назвал бы каждую
  mkdirSync(`${data}/clips`);
  await Promise.all([film(first, 1), film(second, 6)]);
});

test("новый клип чиним, при следующем запуске не трогаем", async () => {
  expect(await lies(first)).toBeGreaterThan(0);
  put(first);
  const song = await load();
  expect(await lies(file)).toBe(0);
  expect(song.v).toBe(version(file));
  const at = statSync(file).mtimeMs;
  expect((await load()).v).toBe(song.v);
  expect(statSync(file).mtimeMs).toBe(at);
});
test("клип заменили под тем же номером: чиним снова, громкость меряем заново", async () => {
  const was = await load();
  expect(await lies(second)).toBeGreaterThan(0);
  put(second);
  const song = await load();
  expect(await lies(file)).toBe(0);
  expect(song.v).toBe(version(file));
  expect(song.gain).toBeLessThan(was.gain);
});
test("прежняя запись, просто число: проверяем один раз и запоминаем версию", async () => {
  put(first);
  writeFileSync(`${data}/keyframes.json`, JSON.stringify({ [CLIP]: 49 }));
  await load();
  expect(await lies(file)).toBe(0);
  expect(await known()).toMatchObject({ v: version(file) });
});
test("починить нельзя, как на сервере, где клипы закрыты от записи: песня остаётся, в следующий раз пробуем снова", async () => {
  put(first);
  chmodSync(file, 0o444);
  expect((await load()).v).toBe(version(file));
  expect(await known()).not.toMatchObject({ v: version(file) });
});
