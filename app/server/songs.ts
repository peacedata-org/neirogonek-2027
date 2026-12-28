/** Собирает список песен для эфира из отбора в tools/playlist и меряет громкость новых клипов. */
import { ROOT } from "./root.ts";
import { existsSync } from "node:fs";
import type { Song } from "../shared.ts";
import { fixKeyframes } from "./keyframes.ts";
import { readJson, versionIfAny, writeJson } from "./files.ts";
import { checkRates } from "./rate.ts";
import type { Tags } from "./taste.ts";
import { run } from "./spawn.ts";
import { FIRST } from "./first.ts";

const LIST = `${ROOT}/../tools/playlist`;
const TARGET = -16; // LUFS, до этой громкости приглушаем громкие клипы

type Picked = {
  id: string;
  artist?: string;
  title?: string;
  year?: number | null;
  category?: string;
  videos?: { id: string }[];
};
type Playlist = {
  state: {
    votes: Record<string, "must" | "yes" | "no">;
    alt: Record<string, number>;
    own?: Picked[];
    kar?: Record<string, { off?: number; w?: "ok" | "bad" }>;
  };
};

export async function loudness(file: string, signal?: AbortSignal, seconds?: number): Promise<number | null> {
  const args = [
    "-hide_banner",
    "-nostats",
    "-threads",
    "1",
    ...(seconds ? ["-t", String(seconds)] : []),
    "-i",
    file,
    "-vn",
    "-af",
    "ebur128=framelog=quiet",
  ];
  // Без громкости клип тоже играет
  const { err } = await run(["ffmpeg", ...args, "-f", "null", "-"], { ms: 90_000, signal }).catch(() => ({ err: "" }));
  const found = [...err.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].at(-1);
  return found ? Number(found[1]) : null;
}

export const gainOf = (l: number | null) =>
  l == null ? 0.6 : Math.round(Math.min(1, 10 ** ((TARGET - l) / 20)) * 1000) / 1000;

/** Обложка вместо клипа выдаёт себя крошечным битрейтом картинки. */
async function isStill(file: string): Promise<boolean | undefined> {
  const args = ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=bit_rate", "-of", "csv=p=0", file];
  const p = Bun.spawn(["ffprobe", ...args], { stdout: "pipe", stderr: "ignore" });
  const rate = await new Response(p.stdout).text();
  return rate ? Number.parseInt(rate) < 100_000 : undefined; // файла нет или он битый: спросим в следующий раз
}

export const loadTags = async () => (await readJson<Tags>(`${LIST}/tags.json`)) ?? {};

export async function loadSongs(data: string): Promise<Song[]> {
  const { state } = (await readJson<Playlist>(`${LIST}/playlist.json`))!;
  const page = await Bun.file(`${LIST}/index.html`).text();
  const all = JSON.parse(page.split("const SONGS=")[1]!.split(";\n")[0]!) as Picked[];
  const loud = (await readJson<Record<string, number | null>>(`${data}/loudness.json`)) ?? {};
  const songs: Song[] = [];
  for (const s of [...all, ...(state.own ?? [])]) {
    const vote = state.votes[s.id];
    if ((vote !== "must" && vote !== "yes") || !s.videos?.length) continue;
    const clip = s.videos[(state.alt[s.id] ?? 0) % s.videos.length]!.id;
    if (!existsSync(`${data}/clips/${clip}.mp4`)) {
      console.log(`Нет клипа, пропускаю: ${s.id}`);
      continue;
    }
    const kar = state.kar?.[clip];
    songs.push({
      id: s.id,
      artist: s.artist ?? "",
      title: s.title || s.id,
      year: s.year ?? null,
      group: s.category ?? null,
      must: vote === "must",
      clip,
      shift: kar?.off ?? 0,
      words: kar?.w !== "bad" && existsSync(`${data}/karaoke/${clip}.json`),
      gain: 1,
    });
  }
  // Заменили файл под тем же номером: всё, что о нём помним, узнаём заново. Раньше версию не писали, было просто число:
  // такому клипу один раз проверяем перемотку, это доли секунды, а громкость не меряем, это минуты
  type Fixed = { n: number; v: string };
  const fixed = (await readJson<Record<string, Fixed | number | null>>(`${data}/keyframes.json`)) ?? {};
  const path = (clip: string) => `${data}/clips/${clip}.mp4`;
  const still = (await readJson<Record<string, boolean | undefined>>(`${data}/still.json`)) ?? {};
  const clips = songs.map((s) => s.clip);
  // Версию смотрим один раз и дальше сверяем с ней: файл могут заменить в любой миг
  const seen = new Map(clips.map((c) => [c, versionIfAny(path(c))]));
  const known = (clip: string) => {
    const was = (fixed[clip] as Partial<Fixed> | null | undefined)?.v;
    return typeof was === "string" ? was === seen.get(clip) : null;
  };
  const swapped = new Set(clips.filter((c) => known(c) === false));
  const fresh = clips.filter((c) => still[c] === undefined || !known(c));
  const each = async (list: string[], work: (clip: string) => Promise<void>) => {
    const left = [...list];
    const worker = async () => {
      for (let c = left.pop(); c; c = left.pop()) await work(c);
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
  };
  // Перемотку чиним и версию запоминаем раньше замеров. Заменят клип посреди них, версия останется прежней,
  // и следующий запуск измерит новый файл. Наоборот старая громкость навсегда досталась бы новому
  if (fresh.length) console.log(`Проверяю новые клипы: ${fresh.length}`);
  await each(fresh, async (c) => {
    try {
      const { n, v, was } = await fixKeyframes(path(c));
      if (was !== seen.get(c)) swapped.add(c); // заменили только что, прежние замеры не про него
      // ffmpeg и при -c copy возвращает ложные опорные кадры
      if (n === null) console.log(`Оглавление не разобрал, перемотка осталась как есть: ${c}`);
      else fixed[c] = { n, v };
    } catch (e) {
      // На сервере клипы закрыты от записи. Эфир важнее: клип играет как есть, в следующий раз попробуем снова
      console.log(`Перемотку не починил: ${c}.`, e instanceof Error ? e.message : e);
      if (versionIfAny(path(c)) !== seen.get(c)) swapped.add(c);
    }
  });
  const todo = clips.filter((c) => loud[c] == null || swapped.has(c));
  if (todo.length) {
    console.log(`Меряю громкость новых клипов: ${todo.length}`);
    await each(todo, async (c) => void (loud[c] = await loudness(path(c))));
    writeJson(`${data}/loudness.json`, loud);
  }
  if (fresh.length) {
    // Не картинка ли это вместо видео
    await each(fresh, async (c) => {
      if (still[c] === undefined || swapped.has(c)) still[c] = await isStill(path(c));
    });
    writeJson(`${data}/still.json`, still);
    writeJson(`${data}/keyframes.json`, fixed); // последним: оборвёмся раньше, и всё узнаем заново
  }
  for (const s of songs) {
    const l = loud[s.clip];
    s.gain = gainOf(l ?? null);
  }
  // К третьей секунде песни кино убирает свой звук. Проверяем только кандидатов на открытие вечера.
  // Замер сорвался: песню оставляем, иначе занятый сервер выбросил бы весь список
  const kino = `${data}/opener.mp4`;
  if (existsSync(kino)) {
    const { n } = await fixKeyframes(kino).catch(() => ({ n: null }));
    if (n === null) console.log("Перемотку опенинга не проверил: файл не разобрал или не смог починить");
    for (const s of songs)
      if (FIRST.includes(s.id)) s.quietStart = ((await loudness(path(s.clip), undefined, 3)) ?? 0) < -50;
  }
  const ready = songs.filter((s) => {
    const v = versionIfAny(path(s.clip)); // после починки: она меняет файл
    if (v) Object.assign(s, { v, still: still[s.clip] });
    else console.log(`Клип убрали, пока готовил, пропускаю: ${s.id}`);
    return v;
  });
  const files = [kino, ...ready.map((s) => path(s.clip))];
  void checkRates(files.filter((f) => existsSync(f)));
  return ready;
}
