/** Собирает список песен для эфира из отбора в tools/playlist и меряет громкость новых клипов. */
import { ROOT } from "./root.ts";
import { existsSync } from "node:fs";
import type { Song } from "../shared.ts";
import { fixKeyframes } from "./keyframes.ts";
import { readJson, version, writeJson } from "./files.ts";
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
async function isStill(file: string) {
  const args = ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=bit_rate", "-of", "csv=p=0", file];
  const p = Bun.spawn(["ffprobe", ...args], { stdout: "pipe", stderr: "ignore" });
  return Number.parseInt(await new Response(p.stdout).text()) < 100_000;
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
  const todo = songs.map((s) => s.clip).filter((c) => loud[c] == null);
  if (todo.length) {
    console.log(`Меряю громкость новых клипов: ${todo.length}`);
    const worker = async () => {
      for (let c = todo.pop(); c; c = todo.pop()) loud[c] = await loudness(`${data}/clips/${c}.mp4`);
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    writeJson(`${data}/loudness.json`, loud);
  }
  for (const s of songs) {
    const l = loud[s.clip];
    s.gain = gainOf(l ?? null);
  }
  // К третьей секунде песни кино убирает свой звук. Проверяем только кандидатов на открытие вечера.
  // Замер сорвался: песню оставляем, иначе занятый сервер выбросил бы весь список
  if (existsSync(`${data}/opener.mp4`))
    for (const s of songs)
      if (FIRST.includes(s.id))
        s.quietStart = ((await loudness(`${data}/clips/${s.clip}.mp4`, undefined, 3)) ?? 0) < -50;
  // Новые клипы: чиним перемотку и узнаём, не картинка ли это
  const still = (await readJson<Record<string, boolean>>(`${data}/still.json`)) ?? {};
  const fixed = (await readJson<Record<string, number>>(`${data}/keyframes.json`)) ?? {};
  const fresh = songs.map((s) => s.clip).filter((c) => still[c] === undefined || fixed[c] === undefined);
  const prepare = async () => {
    for (let c = fresh.pop(); c; c = fresh.pop()) {
      const file = `${data}/clips/${c}.mp4`;
      still[c] = await isStill(file);
      fixed[c] ??= await fixKeyframes(file);
    }
  };
  if (fresh.length) {
    console.log(`Готовлю новые клипы: ${fresh.length}`);
    await Promise.all([prepare(), prepare(), prepare(), prepare()]);
    writeJson(`${data}/still.json`, still);
    writeJson(`${data}/keyframes.json`, fixed);
  }
  for (const s of songs) {
    s.still = still[s.clip];
    s.v = version(`${data}/clips/${s.clip}.mp4`); // после починки: она меняет файл
  }
  const files = [`${data}/opener.mp4`, ...songs.map((s) => `${data}/clips/${s.clip}.mp4`)];
  void checkRates(files.filter((f) => existsSync(f)));
  return songs;
}
