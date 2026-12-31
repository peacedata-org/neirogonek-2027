/** Готовит запись обращения к полуночи и выкладывает её на сервер и домой. Всё о ней: docs/midnight.md
 *  bun tools/midnight/ready.ts ФАЙЛ            31 декабря: файл или страница kremlin.ru
 *    --mark 5:12.4   полночь на этой секунде исходника, если поиск ошибся
 *    --at first      полночь на первом ударе (peal начало перезвона, last последний удар)
 *    --end 6:30      докуда показывать. Локальный файл без --end идёт целиком
 *    --country ru    ru (по умолчанию), by, kz или ua
 *    --declick       ослабить щелчки в речи до перезвона
 *    --test          для репетиций: в настоящую полночь такая запись не попадёт
 *    --local         только сюда, без сервера
 *    --yes           не переспрашивать
 *  bun tools/midnight/ready.ts --remove        убрать запись отовсюду, в полночь пробьют наши часы */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { parseArgs } from "node:util";
import { gainOf, loudness } from "../../app/server/songs.ts";
import { readRec } from "../../app/server/midnight.ts";
import { RATE } from "../../app/server/rate.ts";
import { lands, type Rec } from "../../app/server/parts/midnight-plan.ts";
import { findChimes } from "./chimes.ts";

const text = { type: "string" } as const;
const flag = { type: "boolean" } as const;
const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: { country: text, declick: flag, mark: text, at: text, end: text, full: flag, test: flag, local: flag, yes: flag, remove: flag },
});
const DATA = process.env.SHOW_DATA ?? `${import.meta.dir}/../../data`;
const FAR = "neirogonek:/srv/neirogonek/data";
const SITE = "https://neirogonek.dorblustudio.ru";

/** Больше на телевизор не отправляем: файл должен уместиться в запасе рядом с песнями */
const MAX = 60e6;
const HEAD = 480;

const stop = (why: string): never => {
  console.error(`\nНе готово: ${why}`);
  process.exit(1);
};
async function sh(cmd: string[], quiet = false) {
  const p = Bun.spawn(cmd, { stdout: "pipe", stderr: quiet ? "ignore" : "inherit" });
  const out = await new Response(p.stdout).text();
  if (await p.exited) stop(`не сработало: ${cmd.slice(0, 3).join(" ")}`);
  return out;
}
const seconds = (x: string) => {
  const s = x.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
  return Number.isFinite(s) && s > 0 ? s : stop(`не понимаю время «${x}», нужно 5:12.4 или 312.4`);
};
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
const ask = (question: string) => opt.yes || /^(y|yes|д|да)$/i.test(prompt(`${question} [да/нет]`)?.trim() ?? "");

const country = lands.find((code) => code === (opt.country ?? "ru")) ?? stop(`--country: укажите ${lands.join(", ")}`);
const suffix = country === "ru" ? "" : `-${country}`;
const NAME = (opt.test ? "test" : "current") + suffix;
if (opt.remove) {
  rmSync(`${DATA}/midnight/${NAME}.json`, { force: true });
  if (!opt.local) await sh(["ssh", "neirogonek", `rm -f /srv/neirogonek/data/midnight/${NAME}.json`]);
  console.log("Запись убрана. В полночь пробьют наши часы");
  process.exit();
}
let [source = ""] = positionals;
if (!source) stop("укажите файл или страницу kremlin.ru");
if (!["peal", "first", "last", undefined].includes(opt.at)) stop("--at бывает peal, first или last");
const tmp = mkdtempSync(`${tmpdir()}/midnight-`);
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));

let credit = "Запись обращения";
const remote = /^https?:/i.test(source);
if (remote) {
  if (country !== "ru") stop("ссылка на kremlin.ru подходит только для России. Для другой страны укажите файл");
  const { hostname } = new URL(source);
  if (hostname !== "kremlin.ru" && !hostname.endsWith(".kremlin.ru"))
    stop("по ссылке берём только с kremlin.ru: там разрешено. С других сайтов нужно согласие, см. docs/midnight.md");
  // Сайт в этот вечер перегружен и отвечает через раз
  const get = (url: string, file: string) =>
    sh(["curl", "-fL", "--progress-bar", "--retry", "30", "--retry-delay", "3", "--retry-all-errors", "-o", file, url]);
  if (!/\.mp4$/.test(source)) {
    await get(`${source.replace(/\/(videos)?\/?$/, "")}/videos`, `${tmp}/page`);
    const found = readFileSync(`${tmp}/page`, "utf8").match(/https?:\/\/static\.kremlin\.ru\/[^"\s?<>]+\.mp4/g) ?? [];
    source = found.find((x) => x.includes("video_high")) ?? found[0] ?? stop("на странице пока нет видео");
  }
  console.log("Скачиваю", source);
  await get(source, `${tmp}/source.mp4`);
  source = `${tmp}/source.mp4`;
  credit = "Источник: kremlin.ru, CC BY 4.0, запись сжата и сокращена";
}
if (!existsSync(source)) stop(`нет файла ${source}`);

type Probe = {
  format: { duration?: string };
  streams: { codec_type: string; codec_name: string; sample_rate?: string; height?: number; width?: number; pix_fmt?: string }[];
};
const probe = async (file: string) =>
  JSON.parse(await sh(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", file])) as Probe;
const was = await probe(source);
const long = Number(was.format.duration);
for (const kind of ["video", "audio"]) if (!was.streams.some((s) => s.codec_type === kind)) stop(`в файле нет дорожки ${kind}`);
if (!(long > 20 && long <= 1800)) stop(`странная длина: ${long} с`);

const found = await findChimes(source);
if (found)
  console.log(
    `Нашёл бой: перезвон ${clock(found.peal)}, первый удар ${clock(found.first)}, последний ${clock(found.last)}, шаг ${found.period} с, уверенность ${found.sure}`,
  );
else console.log("Боя курантов не слышно");
if (!found && !opt.mark) stop("поставьте метку сами: --mark 5:12.4");
const mark = opt.mark ? seconds(opt.mark) : found![(opt.at ?? "peal") as "peal"];
const last = found && found.last > mark - 60 ? found.last : mark + 60;
const end = Math.min(long, opt.end ? seconds(opt.end) : remote && !opt.full ? last + 7 : long);
if (remote && end === long) credit = "Источник: kremlin.ru, CC BY 4.0, запись сжата";
if (mark >= end) stop("полночь оказалась позже конца показа, поправьте --mark или --end");

console.log(`Перекодирую до ${clock(end)}`);
const ready = `${tmp}/ready.mp4`;
const fade = Math.max(0, end - 1.5);
// Оставляем запас под контейнер, колебания скорости AAC и две секунды буфера.
const videoRate = Math.min(900, Math.floor(((MAX * 8 * 0.94) / 1000 - 128 * end) / (end + 2)));
const until = found?.peal ?? mark;
const sound = ["aresample=async=1:first_pts=0"];
if (opt.declick) sound.push(`adeclick=t=2.5:b=2:m=s:enable='lt(t,${until})'`);
sound.push(`afade=t=out:st=${fade}:d=1.5`);
await sh([
  ..."ffmpeg -v error -y -i".split(" "),
  source,
  ...["-t", String(end), "-map", "0:v:0", "-map", "0:a:0", "-sn", "-dn", "-map_metadata", "-1"],
  // Ключевой кадр каждые две секунды: опоздавший телевизор быстро встаёт на нужное место
  ...["-vf", `scale=-2:'min(${HEAD},ih)',fps=25,format=yuv420p,fade=t=out:st=${fade}:d=1.5`],
  ...`-c:v libx264 -preset medium -profile:v main -level 3.1 -crf 23 -maxrate ${videoRate}k -bufsize ${videoRate * 2}k -g 50 -sc_threshold 0`.split(" "),
  ...["-af", sound.join(",")],
  // Не 48 кГц: на таком звуке приставка Яндекс ТВ роняет плеер
  ...`-c:a aac -b:a 128k -ar ${RATE} -ac 2 -movie_timescale 1000 -movflags +faststart`.split(" "),
  ready,
]);
const now = await probe(ready);
const v = now.streams.find((s) => s.codec_type === "video")!;
const a = now.streams.find((s) => s.codec_type === "audio")!;
const { size } = statSync(ready);
if (v.codec_name !== "h264" || a.codec_name !== "aac" || a.sample_rate !== `${RATE}` || v.height! > HEAD || v.pix_fmt !== "yuv420p")
  stop("после перекодирования файл не подходит телевизору");
if (Math.abs(Number(now.format.duration) - end) > 0.5) stop("после перекодирования изменилась длина");
if (size > MAX) stop(`${Math.round(size / 1e6)} МБ, для телевизора много. Укоротите: --end`);
if (found && found.sure >= 2 && end > found.last + 0.5) {
  const again = await findChimes(ready);
  if (!again || Math.abs(again.first - found.first) > 0.1) stop("после перекодирования сдвинулся звук");
}

const file = readFileSync(ready);
const id = `mn${createHash("sha256").update(file).digest("base64url").slice(0, 9)}`;
const year = new Date(Date.now() + 40 * 24 * 3600_000).getUTCFullYear();
const rec: Rec = { id, year, size, mark, end, gain: gainOf(await loudness(ready)), source: credit, test: !!opt.test };
if (!readRec(JSON.stringify(rec))) stop("описание получилось неверным, это ошибка в программе");

// Проба на слух: восемь секунд до метки, на самой метке гудок и белый кадр
mkdirSync(`${DATA}/midnight`, { recursive: true });
const trial = `${DATA}/midnight/check${suffix}.mp4`;
const from = Math.max(0, mark - 8);
const at = mark - from;
await sh([
  ..."ffmpeg -v error -y -ss".split(" "),
  ...[String(from), "-t", "30", "-i", ready, "-f", "lavfi", "-t", "0.25", "-i", `sine=f=1500:r=${RATE}`],
  "-filter_complex",
  `[0:v]drawbox=color=white:t=fill:enable='between(t,${at},${at + 0.16})'[v];[1:a]adelay=${Math.round(at * 1000)}:all=1[b];[0:a][b]amix=inputs=2:duration=first:normalize=0[a]`,
  ..."-map [v] -map [a] -c:v libx264 -preset veryfast -c:a aac".split(" "),
  trial,
]);
console.log(`
Готово: ${v.width}×${v.height}, ${(size / 1e6).toFixed(1)} МБ, показываем ${clock(end)}
Полночь на ${clock(mark)}, запись начнётся за это время до 00:00:00
Проверьте на слух: ${trial}
В этом ролике на полночи гудок и белая вспышка`);
if (found && found.sure < 2 && !opt.mark) console.log("ВНИМАНИЕ: бой слышно неуверенно, без проверки не выкладывайте");
if (!ask(opt.local ? "Гудок на месте? Положить в эфир на этом компьютере?" : "Гудок на месте? Выложить на сервер и дома?"))
  stop("ничего не выложено. Поправьте метку: --mark");

const put = (name: string, write: (file: string) => void) => {
  write(`${DATA}/${name}.tmp`);
  renameSync(`${DATA}/${name}.tmp`, `${DATA}/${name}`);
};
const clip = `clips/${id}.mp4`;
const note = `midnight/${NAME}.json`;
const card = JSON.stringify(rec, null, 1);
if (!opt.local) {
  // Сначала сервер и сначала сам файл: описание без файла никому не нужно
  await Bun.write(`${tmp}/${NAME}.json`, card);
  const rsync = ["rsync", "-t", "--partial", "--timeout=30", "--chmod=D755,F644", "--mkpath"];
  await sh([...rsync, ready, `${FAR}/${clip}`]);
  const head = await sh(["curl", "-fsSI", "--retry", "5", "--retry-all-errors", `${SITE}/clip/${id}`]);
  if (!new RegExp(`content-length: ${size}\\b`, "i").test(head)) stop("сайт отдаёт файл не того размера");
  await sh([...rsync, `${tmp}/${NAME}.json`, `${FAR}/${note}`]);
  console.log("Сервер: запись на месте, эфир подхватит её сам за секунду");
}
mkdirSync(`${DATA}/clips`, { recursive: true });
put(clip, (f) => copyFileSync(ready, f));
put(note, (f) => writeFileSync(f, card));
console.log("Дома: запись на месте");
