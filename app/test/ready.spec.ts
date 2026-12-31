/** Подготовка записи к полуночи: программа tools/midnight/ready.ts целиком и то, как её описание читает сервер. */
import { afterAll, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { Midnight, readRec } from "../server/midnight.ts";
import type { Rec } from "../server/parts/midnight-plan.ts";
import { gainOf, loudness } from "../server/songs.ts";

const dir = mkdtempSync(`${tmpdir()}/ready-`);
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const tools = `${import.meta.dir}/../../tools/midnight`;
const run = async (cmd: string[], env = {}) => {
  const p = Bun.spawn(cmd, { env: { ...process.env, ...env }, stdout: "pipe", stderr: "inherit" });
  const out = await new Response(p.stdout).text();
  expect(await p.exited).toBe(0);
  return out;
};
const ready = (data: string, ...args: string[]) =>
  run(["bun", `${tools}/ready.ts`, ...args, "--local", "--yes"], { SHOW_DATA: data });
const year = () => new Date(Date.now() + 40 * 24 * 3600_000).getUTCFullYear();

type Probe = {
  format: { duration: string };
  streams: {
    codec_type: string;
    codec_name: string;
    profile?: string;
    pix_fmt?: string;
    height?: number;
    sample_rate?: string;
  }[];
};
/** Файл, который берёт любой телевизор */
async function fits(file: string, rec: Rec) {
  expect(statSync(file).size).toBe(rec.size);
  const args = "-v error -show_format -show_streams -of json".split(" ");
  const { format, streams } = JSON.parse(await run(["ffprobe", ...args, file])) as Probe;
  expect(Math.abs(Number(format.duration) - rec.end)).toBeLessThan(0.1);
  const video = streams.find((x) => x.codec_type === "video")!;
  expect(video).toMatchObject({ codec_name: "h264", profile: "Main", pix_fmt: "yuv420p" });
  expect(video.height).toBeLessThanOrEqual(480);
  expect(streams.find((x) => x.codec_type === "audio")).toMatchObject({ codec_name: "aac", sample_rate: "44100" });
  // Оглавление впереди: играть можно, пока файл ещё едет
  const bytes = readFileSync(file);
  expect(bytes.indexOf("moov")).toBeGreaterThan(0);
  expect(bytes.indexOf("moov")).toBeLessThan(bytes.indexOf("mdat"));
}

test("запись с боем: полночь на своём месте, файл по силам телевизору", async () => {
  await run(["bun", `${tools}/stub.ts`, `${dir}/all.mp4`, "--short"]);
  const data = `${dir}/real`;
  await ready(data, `${dir}/all.mp4`, "--declick", "--country", "ru");
  const rec = readRec(readFileSync(`${data}/midnight/current.json`, "utf8"))!;
  expect(rec.id).toMatch(/^mn[\w-]{9}$/);
  expect(Math.abs(rec.mark - 20)).toBeLessThan(0.06);
  // Весь хвост заглушки, в том числе 25 секунд после последнего удара.
  expect(Math.abs(rec.end - (20 + 20.92 + 11 * 3.5 + 25))).toBeLessThan(0.1);
  expect(rec).toMatchObject({ year: year(), test: false });
  expect(rec.source).not.toBe("");
  const file = `${data}/clips/${rec.id}.mp4`;
  await fits(file, rec);
  expect(rec.gain).toBe(gainOf(await loudness(file)));
  expect(existsSync(`${data}/midnight/check.mp4`)).toBe(true);
  expect([...readdirSync(`${data}/clips`), ...readdirSync(`${data}/midnight`)].filter((x) => /tmp$/.test(x))).toEqual(
    [],
  );
  expect(new Midnight(data).real(rec.year)).toEqual(rec);
}, 90_000);

test("запись для репетиции ложится отдельно, метку и конец можно назвать самим", async () => {
  const from = "-f lavfi -i testsrc=s=320x180:r=25 -f lavfi -i sine=f=440:r=48000 -t 22 -c:v libx264 -preset ultrafast";
  await run(["ffmpeg", ...`-v error -y ${from} -pix_fmt yuv420p -c:a aac`.split(" "), `${dir}/plain.mp4`]);
  const data = `${dir}/drill`;
  await ready(data, `${dir}/plain.mp4`, "--country", "by", "--mark", "0:05", "--end", "12", "--test");
  expect(existsSync(`${data}/midnight/current.json`)).toBe(false);
  expect(existsSync(`${data}/midnight/check-by.mp4`)).toBe(true);
  const rec = readRec(readFileSync(`${data}/midnight/test-by.json`, "utf8"))!;
  expect(rec).toMatchObject({ test: true, mark: 5, end: 12 });
  await fits(`${data}/clips/${rec.id}.mp4`, rec);
  const midnight = new Midnight(data);
  expect(midnight.real(rec.year, "by")).toBe(null);
  expect(midnight.any()).toBe(null);
  expect(midnight.any("by")).toEqual(rec);
  await ready(data, "--test", "--remove", "--country", "by");
  expect(midnight.any("by")).toBe(null);
}, 60_000);

test("ссылку на Кремль нельзя выбрать для другой страны, неизвестную страну тоже не принимаем", async () => {
  for (const country of ["by", "kz", "ua", "xx"]) {
    const p = Bun.spawn(
      [process.execPath, `${tools}/ready.ts`, "https://kremlin.ru/test.mp4", "--country", country, "--local", "--test"],
      {
        env: { ...process.env, SHOW_DATA: dir, PATH: dir },
        stderr: "pipe",
      },
    );
    const error = await new Response(p.stderr).text();
    expect(await p.exited).toBe(1);
    expect(error).toContain(country === "xx" ? "--country" : "только для России");
  }
});

test("в эфир идёт только настоящая запись этого года, и только вместе с файлом", () => {
  const rec: Rec = { id: "mn123456789", year: 2027, size: 4, mark: 20, end: 80, gain: 1, source: "", test: false };
  let made = 0;
  /** Папка данных с такими описаниями. Файлы лежат у всех, кроме missing */
  const box = (notes: Record<string, Rec>, missing = "") => {
    const data = `${dir}/box${made++}`;
    for (const x of ["midnight", "clips"]) mkdirSync(`${data}/${x}`, { recursive: true });
    for (const [name, x] of Object.entries(notes)) {
      writeFileSync(`${data}/midnight/${name}.json`, JSON.stringify(x));
      if (x.id !== missing) writeFileSync(`${data}/clips/${x.id}.mp4`, "клип");
    }
    return new Midnight(data);
  };
  const drill = { ...rec, id: "mnrehearsal", test: true };

  expect(box({}).real(2027)).toBe(null);
  expect(box({}).any()).toBe(null);
  expect(box({ current: rec }).real(2027)).toEqual(rec);
  expect(box({ current: rec }).real(2028)).toBe(null);
  expect(box({ current: rec }, rec.id).real(2027)).toBe(null);
  expect(box({ current: drill }).real(2027)).toBe(null);
  expect(box({ current: drill }).any()).toEqual(drill);
  expect(box({ test: drill }).real(2027)).toBe(null);
  expect(box({ test: drill }).any()).toEqual(drill);
  const kz = { ...rec, id: "mn987654321" };
  const rooms = box({ current: rec, "current-kz": kz, "test-ua": drill });
  expect(rooms.real(2027, "kz")).toEqual(kz);
  expect(rooms.real(2027, "by")).toBe(null);
  expect(rooms.any("ua")).toEqual(drill);
  expect(rooms.any("by")).toBe(null);
  expect(readRec(JSON.stringify({ ...rec, end: 1800 }))).not.toBeNull();
  expect(readRec(JSON.stringify({ ...rec, end: 1801 }))).toBeNull();
  // Есть настоящая: репетируем с ней
  expect(box({ current: rec, test: drill }).any()).toEqual(rec);
});
