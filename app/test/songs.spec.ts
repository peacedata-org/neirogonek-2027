/** Клип заменили под тем же номером: перемотку чиним заново. Битый файл, пропавший клип и чужая запись запуск не роняют.
 *  Нужен ffmpeg, песни берём из настоящего списка. */
import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { readJson, version } from "../server/files.ts";
import { fixKeyframes } from "../server/keyframes.ts";
import { rateOf } from "../server/rate.ts";
import { loadSongs } from "../server/songs.ts";

const [CLIP, OTHER] = ["fkOtn_o4XNU", "ng-medvedi1"];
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
  return (await fixKeyframes(`${data}/copy.mp4`)).n;
}
/** Кладём файл так же, как инструменты: рядом и на место. Часы у диска идут шагами в несколько миллисекунд: без паузы
 *  у двух файлов подряд вышла бы одна версия */
function put(from: string) {
  Bun.sleepSync(20);
  copyFileSync(from, `${file}.part`);
  renameSync(`${file}.part`, file);
}
let heard = (_: string) => {};
const load = async () => (await loadSongs(data)).find((s) => s.clip === CLIP)!;
const known = async () => (await readJson<Record<string, unknown>>(`${data}/keyframes.json`))![CLIP];

beforeAll(async () => {
  // Остальных песен в папке нет, и сервер назвал бы каждую
  spyOn(console, "log").mockImplementation((text: unknown) => heard(String(text)));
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
test("клип заменили посреди подготовки: громкость прежнего новому не достаётся", async () => {
  put(second);
  const { gain } = await load();
  for (const moment of ["Проверяю новые клипы", "Меряю громкость"]) {
    put(first);
    heard = (text) => {
      if (!text.startsWith(moment)) return;
      heard = () => {};
      put(second);
    };
    await load().finally(() => (heard = () => {}));
    const song = await load();
    expect(song.gain).toBe(gain);
    expect(song.v).toBe(version(file));
    expect(await lies(file)).toBe(0);
  }
});
test("клип, который менять не ждали, заменили до починки: громкость и вид меряем заново", async () => {
  put(second);
  await Promise.all(["keyframes", "still"].map((f) => rm(`${data}/${f}.json`)));
  const { gain, still } = await load();
  expect(still).toBeBoolean();
  const unsure = {
    "версии ещё нет, просто число": () => writeFileSync(`${data}/keyframes.json`, JSON.stringify({ [CLIP]: 49 })),
    "вид не записан": () => rm(`${data}/still.json`),
  };
  for (const [name, forget] of Object.entries(unsure)) {
    put(first);
    expect((await load()).gain).not.toBe(gain);
    writeFileSync(`${data}/still.json`, JSON.stringify({ [CLIP]: !still })); // у прежнего было иначе
    await forget();
    heard = (text) => {
      if (!text.startsWith("Проверяю новые клипы")) return;
      heard = () => {};
      put(second);
    };
    await load().finally(() => (heard = () => {}));
    const song = await load();
    expect([name, song.gain, song.still, song.v]).toEqual([name, gain, still, version(file)]);
  }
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

test("на место клипа положили новый, пока читали прежний: новый не тронут, версия осталась от прежнего", async () => {
  put(first);
  const was = version(file);
  // Сигнал отмены спрашивают посреди чтения: в эту минуту и подменяем
  const swap = { throwIfAborted: () => heard("подмена") } as AbortSignal;
  heard = () => {
    heard = () => {};
    put(second);
  };
  const { n, v } = await fixKeyframes(file, swap);
  expect(readFileSync(file).equals(readFileSync(second))).toBe(true);
  expect(n).toBeGreaterThan(0);
  expect(v).not.toBe(version(file));
  expect(v.split("-")[1]).toBe(was.split("-")[1]!);
});

const word = (...numbers: number[]) => Buffer.from(numbers.flatMap((x) => [x >>> 24, x >>> 16, x >>> 8, x]));
/** Битый файл: не вешает, не падает и остаётся как был */
async function broken(bytes: Buffer) {
  writeFileSync(`${data}/bad.mp4`, bytes);
  const { n } = await fixKeyframes(`${data}/bad.mp4`);
  await rateOf(`${data}/bad.mp4`);
  expect(readFileSync(`${data}/bad.mp4`).equals(bytes)).toBe(true);
  return n;
}
test("битое оглавление: огромный moov в файле на 16 байт", async () => {
  const [moov, free] = ["moov", "free"].map((x) => Buffer.from(x));
  expect(await broken(Buffer.concat([word(0xffffffff), moov!, word(8), free!]))).toBe(null);
  expect(await broken(Buffer.concat([word(1), moov!, word(0xffff, 0xffffffff)]))).toBe(null);
  expect(await broken(Buffer.concat([word(8), moov!, word(0), free!]))).toBe(0);
  expect(await broken(Buffer.alloc(0))).toBe(null);
}, 2000);
test("битые таблицы: файл не трогаем", async () => {
  const whole = readFileSync(first);
  for (const table of ["stss", "stsz", "stco", "stsc"])
    // Первые числа каждой таблицы: счётчик, размеры кадров, места кусков
    for (const [i, value] of [1, 2, 3].flatMap((i) => [0xffffffff, 0x7fffffff, 0].map((x) => [i, x] as const))) {
      const bytes = Buffer.from(whole);
      const at = bytes.indexOf(table) + 4 + i * 4; // дорожка с картинкой в файле первая
      if (bytes.readUInt32BE(at) === value) continue;
      bytes.writeUInt32BE(value, at);
      const none = table === "stss" && i === 1 && !value; // опорных кадров нет вовсе: чинить нечего
      expect([table, i, value, await broken(bytes)]).toEqual([table, i, value, none ? 0 : null]);
    }
  for (const part of [0.1, 0.5, 0.9, 0.99]) expect(await broken(whole.subarray(0, whole.length * part))).toBe(null);
}, 5000);

test("в keyframes.json чужое значение: клип проверяем, как новый", async () => {
  for (const odd of [null, "49", [], { n: 5 }, true]) {
    put(first);
    writeFileSync(`${data}/keyframes.json`, JSON.stringify({ [CLIP]: odd }));
    await load();
    expect(await lies(file)).toBe(0);
    expect(await known()).toMatchObject({ v: version(file) });
  }
});
test("клип пропал, пока готовили: его пропускаем, остальные песни на месте", async () => {
  rmSync(`${data}/keyframes.json`, { force: true });
  put(first);
  rmSync(`${data}/loudness.json`);
  copyFileSync(second, `${data}/clips/${OTHER}.mp4`);
  heard = (text) => text.startsWith("Меряю громкость") && rmSync(file, { force: true });
  const songs = await loadSongs(data).finally(() => (heard = () => {}));
  expect(songs.map((s) => s.clip)).toEqual([OTHER]);
});
test("битый клип в эфире: остальные песни на месте", async () => {
  rmSync(`${data}/keyframes.json`, { force: true });
  writeFileSync(file, readFileSync(first).subarray(0, 2000));
  const songs = await loadSongs(data);
  expect(songs.map((s) => s.clip).sort()).toEqual([CLIP, OTHER].sort());
  expect(songs.find((s) => s.clip === OTHER)!.v).toBe(version(`${data}/clips/${OTHER}.mp4`));
});
