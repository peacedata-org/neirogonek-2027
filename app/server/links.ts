/** Клипы гостей по ссылке: с каждой площадки качаем по одному, храним сутки, раздаём как свои. */
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import type { Line, Song } from "../shared.ts";
import { linkIn } from "../sites.ts";
import { explain, Fail, type Kind } from "./errors.ts";
import { readJson, version, writeJson } from "./files.ts";
import { fixKeyframes } from "./keyframes.ts";
import { gainOf, loudness } from "./songs.ts";
import { run } from "./spawn.ts";
import { LOOKS, type Looks, tint } from "./tint.ts";

const DAY = 24 * 3600_000;
const WAITING = 30;
/** Больше не храним: на том же диске песни эфира и сама система */
const DISK = 12e9;
/** Столько на диске оставляем всегда: два длинных ролика в работе занимают до 6 ГБ */
const SPARE = 6e9;
/** Места мало: клипы старше этого уступают новым */
const STALE = 5 * 3600_000;
const MINUTES = 180;
/** Длиннее: это уже концерт или фильм. Качается своим чередом, песни его не ждут */
const LONG = 20 * 60;
/** Ещё длиннее: берём 360p, иначе диск кончится на десятом фильме */
const FILM = 60 * 60;
/** Столько длинных качаем разом */
const LONGS = 2;
const HEAVY = 250e6;
const HEAVY_LONG = 1.5e9;
const SECOND = 1000;
/** Сколько ждём на каждом шаге */
export const TIMES = {
  /** Весь путь клипа, когда подошла очередь */
  total: 300 * SECOND,
  /** Ожидание самой очереди */
  queue: 600 * SECOND,
  /** Узнать, что за ролик и сколько длится */
  look: 60 * SECOND,
  load: 180 * SECOND,
  /** Столько файл может не расти */
  stall: 45 * SECOND,
  probe: 30 * SECOND,
  remux: 90 * SECOND,
  /** Те же шаги для длинного ролика */
  longTotal: 2700 * SECOND,
  longLoad: 1800 * SECOND,
  longRemux: 600 * SECOND,
  /** После этого честно говорим гостю, что площадка тянет */
  patience: 30 * SECOND,
  /** Столько не трогаем YouTube после проверки на робота */
  robot: 1800 * SECOND,
  /** Столько ещё качаем ролик, который больше никто не ждёт: вдруг попросят снова */
  grace: 5 * SECOND,
};

const VK = /(?:video|clip)(-?\d+_\d+)/;
const YOUTUBE = /^[\w-]{11}$/;

/** Приводит ссылку к одному виду: всегда ровно один ролик, чтобы загрузчик не пошёл обходить канал. */
export function readLink(raw: string): { link: string } | { why: Kind } {
  const found = linkIn(raw);
  if (!found?.site || found.url.href.length > 500) return { why: "link" };
  const { url, host } = found;
  const path = url.pathname.replace(/\/+$/, "");
  const query = url.searchParams;
  const one = (link: string | null | undefined | false) => (link ? { link } : { why: "list" as const });
  if (host === "vk.cc") return { why: "short" };
  if (host === "youtube.com" || host === "youtu.be") {
    const short = /^\/(?:(?:shorts|live|embed)\/)?([\w-]{11})$/.exec(path)?.[1];
    const id = host === "youtube.com" && path === "/watch" ? query.get("v") : short;
    return one(id && YOUTUBE.test(id) && `https://www.youtube.com/watch?v=${id}`);
  }
  if (["vk.com", "vk.ru", "vkvideo.ru", "vksport.vkvideo.ru"].includes(host)) {
    const embed = path === "/video_ext.php" ? `video${query.get("oid")}_${query.get("id")}` : "";
    // vk.com/feed?z=video-1_2, /playlist/…/video-1_2, clip-1_2 и так далее
    const id = (VK.exec(query.get("z") ?? "") ?? VK.exec(path) ?? VK.exec(embed))?.[1];
    return one(id && `https://vkvideo.ru/video${id}`);
  }
  if (host === "rutube.ru") {
    const id = /^\/(?:video|shorts|live\/video)\/([0-9a-f]{32})$/.exec(path)?.[1];
    if (id) return one(`https://rutube.ru/video/${id}/`);
    // Ролик «по ссылке»: без ключа p площадка его не отдаст
    const closed = /^\/(?:video|shorts)\/private\/([0-9a-f]{32})$/.exec(path)?.[1];
    const key = query.get("p");
    if (closed) return one(`https://rutube.ru/video/private/${closed}/${key ? `?p=${encodeURIComponent(key)}` : ""}`);
    const embed = /^\/(?:play|video)\/embed\/(\w+)$/.exec(path)?.[1];
    return one(embed && `https://rutube.ru/play/embed/${embed}`);
  }
  if (host === "ok.ru") {
    // Обычную страницу yt-dlp сейчас не разбирает, а встраиваемую разбирает
    const id = /^\/(?:video|videoembed|live)\/(\d+)$/.exec(path)?.[1];
    return one(id && `https://ok.ru/videoembed/${id}`);
  }
  return { why: "link" };
}

/** null: площадка не наша или это не ссылка на ролик. */
export function cleanLink(raw: string): string | null {
  const read = readLink(raw);
  return "link" in read ? read.link : null;
}

/** 11 знаков, как у остальных клипов: по ним их и раздаём */
export const linkId = (link: string) => createHash("sha256").update(link).digest("base64url").slice(0, 11);

/** Авторские субтитры площадки в наши строки. */
export function parseVtt(text: string): Line[] {
  const time = (t: string) => t.split(":").reduce((sum, x) => sum * 60 + Number(x), 0);
  const out: Line[] = [];
  for (const block of text.replace(/\r/g, "").split(/\n\n+/)) {
    const m = /((?:\d+:)?\d+:\d+\.\d+) --> ((?:\d+:)?\d+:\d+\.\d+)[^\n]*\n([\s\S]+)/.exec(block);
    const words = m?.[3]!
      .replace(/<[^>]*>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&nbsp;/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^[-–♪\s]+|[♪\s]+$/g, "");
    if (m && words && !/^\[.*\]$/.test(words)) out.push({ start: time(m[1]!), end: time(m[2]!), text: words });
  }
  return out;
}

type Info = { title?: string; track?: string; artist?: string; uploader?: string };
type Found = Info & { _type?: string; duration?: number; is_live?: boolean; live_status?: string };
export type Stage = "queue" | "look" | "load" | "long" | "prep" | "slow";
/** На каком шаге дело и как называется ролик, если это уже узнали */
export type Report = (stage: Stage, title?: string) => void;
export type Download = (link: string, folder: string, signal: AbortSignal, report: Report) => Promise<Info>;

const short = (x: string | undefined, max: number) => (x ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const titleOf = ({ track, title }: Info) => short(track, 80) || short(title, 80);

const isLong = (duration: number | undefined) => (duration ?? 0) > LONG;

/** Годится ли ролик, по сведениям площадки, ещё до скачивания. */
export function check(found: Found): void {
  if (found._type === "playlist") throw new Fail("list");
  if (found.is_live || found.live_status === "is_upcoming") throw new Fail("live");
  if ((found.duration ?? 0) > MINUTES * 60) throw new Fail("long", `${found.duration} с`);
}

function sizesOf(folder: string) {
  // Папку могли уже убрать: общий предел сработал раньше, чем умер загрузчик
  const files = existsSync(folder) ? readdirSync(folder) : [];
  return files.map((f) => [f, statSync(`${folder}/${f}`, { throwIfNoEntry: false })?.size ?? 0] as const);
}

/** Следит за скачиванием: у потоковых форматов --max-filesize не действует, а замерший файл ждать нечего. */
export function watcher(folder: string, stall = TIMES.stall, max = HEAVY) {
  let was = 0;
  let since = Date.now();
  return () => {
    let size = 0;
    let parts = 0;
    for (const [name, bytes] of sizesOf(folder)) {
      size += bytes;
      // Склеенная копия лежит рядом с частями: в вес ролика её не берём
      if (!name.includes(".temp.")) parts += bytes;
    }
    if (parts > max) return new Fail("heavy", `уже ${Math.round(parts / 1e6)} МБ`);
    if (size !== was) [was, since] = [size, Date.now()];
    return Date.now() - since > stall ? new Fail("slow", "файл перестал расти") : null;
  };
}

const formats = (h: number) => `bv*[height<=${h}][vcodec^=avc1]+ba[ext=m4a]/b[height<=${h}][ext=mp4]/b[height<=${h}]`;

/** Куки YouTube, путь к файлу в формате Netscape. Нужны, только если без входа площадка просит проверку на робота */
const COOKIES = process.env.YOUTUBE_COOKIES;

/** Сам файл кладёт в folder/clip.mp4, субтитры рядом. Сначала без входа, с куки только после отказа. */
export const download: Download = async (link, folder, signal, report) => {
  // Загрузчику чужих роликов незачем знать наши ключи и адреса
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$|KEY|PASS|TOKEN|_URL$/i.test(k)));
  const base = ["uvx", "--with", "yt-dlp[default]", "yt-dlp", "--proxy", "", "-q", "--no-warnings"];
  base.push("--no-playlist", "--js-runtimes", "node", "--js-runtimes", "bun", "--use-extractors", "default,-generic");
  base.push("--socket-timeout", "20", "--retries", "2", "--fragment-retries", "3", "--max-filesize", "200M");
  base.push("-f", formats(480));
  let own = "";
  try {
    // Серверам YouTube иногда отказывает в самом файле, а со свежими адресами отдаёт
    for (let left = 4; ; left--)
      try {
        return await attempt(link, folder, signal, report, base, env);
      } catch (e) {
        if (!own && e instanceof Fail && e.kind === "bot" && youtube(link) && COOKIES && existsSync(COOKIES)) {
          console.log("YouTube просит проверку, пробую с куки:", link);
          // yt-dlp переписывает файл за собой, поэтому даём ему копию, и не в папке клипа
          own = mkdtempSync(`${tmpdir()}/yt-`);
          copyFileSync(COOKIES, `${own}/cookies.txt`);
          base.push("--cookies", `${own}/cookies.txt`);
          continue;
        }
        if (!left || !(e instanceof Fail) || !/HTTP Error 403/.test(e.detail)) throw e;
        console.log("Площадка отказала в файле, беру свежие адреса:", link);
        for (const f of readdirSync(folder)) rmSync(`${folder}/${f}`);
        await Bun.sleep(3 * SECOND);
        signal.throwIfAborted();
      }
  } finally {
    if (own) rmSync(own, { recursive: true, force: true });
  }
};

async function attempt(
  link: string,
  folder: string,
  signal: AbortSignal,
  report: Report,
  base: string[],
  env: Record<string, string | undefined>,
) {
  report("look");
  const looked = await run([...base, "-J", "--", link], { ms: TIMES.look, signal, env });
  if (looked.code !== 0) throw explain(looked.err);
  const found = JSON.parse(looked.out) as Found;
  check(found);
  writeFileSync(`${folder}/info.json`, looked.out);
  const long = isLong(found.duration);
  report(long ? "long" : "load", titleOf(found));
  // Второй раз площадку не спрашиваем, качаем по уже полученным сведениям
  const load = [...base, "--merge-output-format", "mp4", "-o", `${folder}/clip.%(ext)s`];
  load.push("--load-info-json", `${folder}/info.json`);
  if (long) load.push("--max-filesize", "1400M"); // последнее значение главнее
  if ((found.duration ?? 0) > FILM) load.push("-f", `${formats(360)}/${formats(480)}`);
  const watch = () => watcher(folder, TIMES.stall, long ? HEAVY_LONG : HEAVY);
  const limits = { signal, env, watch: watch() };
  const ms = long ? TIMES.longLoad : TIMES.load;
  const until = Date.now() + ms;
  let got = await run([...load, "--write-subs", "--sub-langs", "ru,en", "--sub-format", "vtt"], {
    ...limits,
    ms,
  });
  // Без слов клип всё равно нужен
  if (got.code !== 0 && /subtitles/i.test(got.err))
    got = await run(load, { ...limits, watch: watch(), ms: Math.max(SECOND, until - Date.now()) });
  if (got.code !== 0) throw explain(got.err);
  if (!readdirSync(folder).some((f) => /^clip\.(mp4|mkv|webm)$/.test(f))) throw new Fail("heavy", "файла нет");
  return found;
}

async function tool(ms: number, signal: AbortSignal, ...command: string[]) {
  const { out, err, code } = await run(command, { ms, signal });
  if (code !== 0) throw new Fail("format", `${command[0]}: ${err.slice(-400)}`);
  return out;
}

/** Готовит файл к показу: оглавление в начало, перемотка, громкость, слова. */
async function finish(folder: string, info: Info, clip: string, signal: AbortSignal): Promise<Song> {
  const raw = readdirSync(folder).find((f) => /^clip\.(mp4|mkv|webm)$/.test(f));
  if (!raw) throw new Fail("other", "ролик не нашёлся");
  const probe = [
    "-v",
    "error",
    "-show_entries",
    `stream=codec_name,${LOOKS}:format=duration`,
    "-of",
    "json",
    `${folder}/${raw}`,
  ];
  const { streams = [], format } = JSON.parse(await tool(TIMES.probe, signal, "ffprobe", ...probe)) as {
    streams?: ({ codec_name?: string } & Looks)[];
    format?: { duration?: string };
  };
  const film = streams.find((s) => s.codec_name === "h264");
  if (!film) throw new Fail("format", "не h264");
  // Не все площадки называют длину заранее
  check({ duration: Number(format?.duration) || 0 });
  const file = `${folder}/ready.mp4`;
  const long = isLong(Number(format?.duration));
  const copy = ["-i", `${folder}/${raw}`, "-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy", ...tint(film)];
  // Три часа звука сервер пережимал бы несколько минут, а он почти всегда уже AAC
  if (long && streams.some((s) => s.codec_name === "aac")) copy.push("-c:a", "copy");
  else copy.push("-c:a", "aac", "-b:a", "128k");
  // Шкала 1000: с мелкой шкалой нового ffmpeg Firefox держит первый кадр, если картинка началась позже звука
  copy.push("-movie_timescale", "1000", "-movflags", "+faststart", file);
  await tool(long ? TIMES.longRemux : TIMES.remux, signal, "ffmpeg", "-loglevel", "error", "-y", ...copy);
  await fixKeyframes(file, signal);
  const subs = readdirSync(folder)
    .filter((f) => f.endsWith(".vtt"))
    .sort((a, b) => Number(b.includes(".ru")) - Number(a.includes(".ru")))[0];
  const lines = subs ? parseVtt(await Bun.file(`${folder}/${subs}`).text()) : [];
  if (lines.length) writeJson(`${folder}/words.json`, { status: "check", lines });
  const song: Song = {
    id: `link:${clip}`,
    artist: short(info.artist, 60),
    title: titleOf(info) || "Клип гостя",
    year: null,
    group: null,
    must: false,
    clip,
    shift: 0,
    words: lines.length > 0,
    gain: gainOf(await loudness(file, signal, long ? 600 : undefined)),
    v: version(file),
  };
  signal.throwIfAborted();
  writeJson(`${folder}/song.json`, song);
  return song;
}

/** Убрать ролик по жалобе насовсем. Работает и рядом с живым сервером: ничего другого не трогает. */
export async function block(dir: string, link: string) {
  const id = linkId(link);
  const list = (await readJson<string[]>(`${dir}/blocked.json`)) ?? [];
  mkdirSync(dir, { recursive: true });
  writeJson(`${dir}/blocked.json`, [...new Set([...list, id])]);
  rmSync(`${dir}/${id}`, { recursive: true, force: true });
  return id;
}

/** Помощник: домашний компьютер. Площадки отказывают серверам чаще, чем домашнему интернету, а часть роликов открыта только в своей стране */
export type Borrow = (link: string, folder: string, signal: AbortSignal, report: Report) => Promise<Song>;
/** Когда есть смысл попросить помощника. Удалённый или длинный ролик и дома такой же */
const HOPE = new Set<Kind>(["bot", "geo", "other", "slow"]);

/** Берёт у помощника готовый клип. Компьютер выключен: быстро узнаём об этом и не ждём. */
export function borrowFrom(url: string): Borrow {
  return async (link, folder, signal, report) => {
    const get = (path: string, init: RequestInit = {}) => fetch(`${url}${path}`, { signal, ...init });
    await get("/robots.txt", { signal: AbortSignal.timeout(4 * SECOND) });
    type Got = { song: Song } | { why: Kind; detail: string };
    const ask = async (again: boolean) => {
      // X-Title: умеем принять название раньше самого клипа
      const headers = { "X-Lend": "1", "X-Title": "1", ...(again && { "X-Again": "1" }) };
      const r = await get("/lend", { method: "POST", body: link, headers });
      if (!r.ok) throw new Fail("other", `помощник ответил ${r.status}`);
      return (await r.json()) as Got | { long: boolean; title?: string };
    };
    let got = await ask(false);
    // Как ролик называется и длинный ли он, помощник говорит сразу. Дальше спрашиваем, пока не докачает
    if ("long" in got) report(got.long ? "long" : "load", got.title);
    while ("long" in got) got = await ask(true);
    if ("why" in got) throw new Fail(got.why, `у помощника: ${got.detail}`);
    const { song } = got;
    const clip = await get(`/clip/${song.clip}`);
    if (!clip.ok || !(await Bun.write(`${folder}/ready.mp4`, clip))) throw new Fail("other", "помощник не отдал файл");
    if (song.words) writeJson(`${folder}/words.json`, await (await get(`/words/${song.clip}`)).json());
    signal.throwIfAborted();
    writeJson(`${folder}/song.json`, song);
    return song;
  };
}

/** listeners: кто ждёт ролик, в разных комнатах это разные люди. Не осталось никого: stop обрывает загрузку */
type Job = {
  done: Promise<Song>;
  long?: boolean;
  stage: Stage;
  title?: string;
  listeners: Set<Report>;
  stop: AbortController;
  leaving?: ReturnType<typeof setTimeout>;
};
/** Площадка по ссылке: у каждой своя очередь */
const place = (link: string) => (URL.canParse(link) ? new URL(link).hostname : "");
const youtube = (link: string) => link.startsWith("https://www.youtube.com/");

export const youtubeId = (link: string) => (youtube(link) ? link.slice(-11) : null);

export class Links {
  private jobs = new Map<string, Job>();
  private lines = new Map<string, Promise<unknown>>();
  private waiting = 0;
  /** До какого времени не трогаем YouTube */
  private robot = 0;
  private times;

  constructor(
    private dir: string,
    private get: Download = download,
    private pause = 5000,
    times: Partial<typeof TIMES> = {},
    private borrow?: Borrow,
    private disk = DISK,
  ) {
    this.times = { ...TIMES, ...times };
    mkdirSync(dir, { recursive: true });
    this.sweep();
    setInterval(() => this.sweep(), 600_000).unref();
  }

  /** Старше суток и недокачанное после перезапуска выбрасываем. */
  private sweep() {
    for (const id of readdirSync(this.dir)) {
      const folder = `${this.dir}/${id}`;
      const song = `${folder}/song.json`;
      // Папка с точкой это та, что качается прямо сейчас
      if (id === "blocked.json" || this.jobs.has(id.replace(/^\./, ""))) continue;
      if (!existsSync(song) || Date.now() - statSync(song).mtimeMs > DAY)
        rmSync(folder, { recursive: true, force: true });
    }
  }

  /** Места нет совсем. Сначала прощаемся со старыми клипами: они уже отыграли */
  private get full() {
    const { bavail, bsize } = statfsSync(this.dir);
    let free = bavail * bsize;
    const files = readdirSync(this.dir).flatMap((id) => {
      const file = statSync(`${this.dir}/${id}/ready.mp4`, { throwIfNoEntry: false });
      return file && !this.jobs.has(id) ? [{ id, size: file.size, at: file.mtimeMs }] : [];
    });
    let size = files.reduce((sum, f) => sum + f.size, 0);
    for (const f of files.sort((a, b) => a.at - b.at)) {
      if ((size <= this.disk && free >= SPARE) || Date.now() - f.at < STALE) break;
      rmSync(`${this.dir}/${f.id}`, { recursive: true, force: true });
      size -= f.size;
      free += f.size;
    }
    return size > this.disk || free < SPARE;
  }

  /** Файл клипа или слов, если он ещё живой. */
  file(clip: string, name: "ready.mp4" | "words.json") {
    const path = `${this.dir}/${clip}/${name}`;
    return existsSync(`${this.dir}/${clip}/song.json`) && existsSync(path) ? path : null;
  }

  /** Ставит в очередь и рассказывает, на каком шаге дело. Отказывает всегда понятной причиной (Fail).
   *  gone: этот гость больше не ждёт. Остальных, кто ждёт тот же ролик, это не касается. */
  async add(link: string, listen: Report = () => {}, gone?: AbortSignal): Promise<Song> {
    const id = linkId(link);
    const blocked = (await readJson<string[]>(`${this.dir}/blocked.json`)) ?? [];
    if (blocked.includes(id)) throw new Fail("blocked");
    const done = await readJson<Song>(`${this.dir}/${id}/song.json`);
    if (done) {
      // Снова понадобился: сутки отсчитываем заново, чтобы не качать любимое каждый день
      const now = new Date();
      for (const f of ["song.json", "ready.mp4"]) utimesSync(`${this.dir}/${id}/${f}`, now, now);
      return done;
    }
    gone?.throwIfAborted();
    let job = this.jobs.get(id);
    if (!job) {
      this.notRobot(link);
      if (this.waiting >= WAITING) throw new Fail("queue");
      if (this.full) throw new Fail("full");
      job = this.enqueue(link, id);
    }
    clearTimeout(job.leaving);
    job.listeners.add(listen);
    // Пришёл позже остальных: что ролик длинный, ему тоже надо знать
    if (job.long && job.stage !== "long") listen("long", job.title);
    listen(job.stage, job.title);
    if (!gone) return job.done;
    let left = () => {};
    const leaving = new Promise<never>((_, reject) => {
      left = () => {
        reject(gone.reason as Error);
        job.listeners.delete(listen);
        if (job.listeners.size || this.jobs.get(id) !== job) return;
        job.leaving = setTimeout(() => job.stop.abort(new Fail("other", "никто не ждёт")), this.times.grace);
      };
    });
    gone.addEventListener("abort", left);
    // Комната помнит свой `gone` и после загрузки, а через него держала бы и все соседние
    return Promise.race([job.done, leaving]).finally(() => gone.removeEventListener("abort", left));
  }

  /** Сколько клипов ждёт очереди вместе с тем, что качается */
  get busy() {
    return this.waiting;
  }

  /** YouTube просил проверку, и мы его пока не трогаем */
  get robots() {
    return Date.now() < this.robot;
  }

  private notRobot(link: string) {
    if (!this.borrow && youtube(link) && Date.now() < this.robot) throw new Fail("bot", "недавно уже отказал");
  }

  private enqueue(link: string, id: string) {
    const listeners: Job["listeners"] = new Set();
    const stop = new AbortController();
    const job = { stage: "queue" as Stage, listeners, stop } as Job;
    let release = () => {};
    const released = new Promise<void>((ok) => (release = ok));
    const report: Report = (stage, title) => {
      if (stage === "long" && !job.long) {
        if ([...this.jobs.values()].filter((x) => x.long).length >= LONGS) throw new Fail("busy");
        job.long = true;
        release(); // песни с этой площадки длинного не ждут
      }
      job.stage = stage;
      job.title = title || job.title;
      listeners.forEach((l) => l(stage, job.title));
    };
    this.waiting++;
    this.jobs.set(id, job);
    job.done = new Promise<Song>((resolve, reject) => {
      const timer = setTimeout(() => stop.abort(new Fail("queue", "не дождался очереди")), this.times.queue);
      stop.signal.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(stop.signal.reason as Error);
      });
      // Площадки не любят, когда качают подряд: с каждой по одному и с передышкой
      const line = (this.lines.get(place(link)) ?? Promise.resolve()).then(async () => {
        if (stop.signal.aborted) return;
        clearTimeout(timer);
        await Promise.race([this.fetch(link, id, report, stop).then(resolve, reject), released]);
        await Bun.sleep(this.pause);
      });
      this.lines.set(place(link), line);
    });
    const over = () => {
      this.waiting--;
      this.jobs.delete(id);
      clearTimeout(job.leaving);
      listeners.clear();
    };
    job.done.then(over, over);
    return job;
  }

  /** Качаем сами, а если площадка отказала серверу, просим помощника */
  private async make(link: string, id: string, temp: string, signal: AbortSignal, report: Report) {
    let why: unknown = new Fail("bot", "недавно уже отказал");
    if (!this.borrow || !youtube(link) || Date.now() >= this.robot)
      try {
        const info = await this.get(link, temp, signal, report);
        signal.throwIfAborted();
        report("prep");
        return await finish(temp, info, id, signal);
      } catch (e) {
        why = e;
        if (!this.borrow || signal.aborted || (e instanceof Fail && !HOPE.has(e.kind))) throw e;
        if (e instanceof Fail && e.kind === "bot" && youtube(link)) this.robot = Date.now() + this.times.robot;
      }
    try {
      for (const f of readdirSync(temp)) rmSync(`${temp}/${f}`);
      report("load");
      const song = await this.borrow(link, temp, signal, report);
      console.log("Выручил домашний компьютер:", link);
      return song;
    } catch (e) {
      if (signal.aborted) throw e;
      console.log("Помощник не выручил:", link, e instanceof Error ? e.message : e);
      // Гостю важнее первая причина: про помощника он не знает
      throw why;
    }
  }

  private async fetch(link: string, id: string, report: Report, stop: AbortController): Promise<Song> {
    this.notRobot(link); // пока ждали очереди, YouTube мог отказать
    const folder = `${this.dir}/${id}`;
    const temp = `${this.dir}/.${id}`;
    const over = () => stop.abort(new Fail("slow", "общий предел"));
    let total = setTimeout(over, this.times.total);
    let slow = false;
    const patience = setTimeout(() => {
      slow = true;
      report("slow");
    }, this.times.patience);
    // Даже если загрузчик не послушает отмену, очередь пойдёт дальше
    const stopped = new Promise<never>((_, reject) =>
      stop.signal.addEventListener("abort", () => reject(stop.signal.reason as Error)),
    );
    const work = async () => {
      rmSync(temp, { recursive: true, force: true });
      mkdirSync(temp, { recursive: true });
      const song = await this.make(link, id, temp, stop.signal, (stage, title) => {
        if (stage === "long") {
          report(stage, title); // мест для длинных нет: бросит отказ
          clearTimeout(total);
          total = setTimeout(over, this.times.longTotal);
          slow = false;
        }
        if (stage === "prep" || stage === "long") clearTimeout(patience);
        if (stage === "prep" || (!slow && stage !== "long")) report(stage, title);
        else if (title && slow) report("slow", title); // шаг уже не важен, а название ждут
      });
      for (const f of readdirSync(temp)) if (f.startsWith("clip.") || f === "info.json") rmSync(`${temp}/${f}`);
      rmSync(folder, { recursive: true, force: true });
      renameSync(temp, folder);
      return song;
    };
    try {
      return await Promise.race([work(), stopped]);
    } catch (e) {
      const fail = e instanceof Fail ? e : new Fail("other", e instanceof Error ? e.message : String(e));
      if (fail.kind === "bot" && youtube(link)) this.robot = Date.now() + this.times.robot;
      throw fail;
    } finally {
      clearTimeout(total);
      clearTimeout(patience);
      rmSync(temp, { recursive: true, force: true });
    }
  }
}
