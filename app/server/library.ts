/** Всё, из чего собирается эфир: песни, слова к ним и вопросы игр. */
import { existsSync } from "node:fs";
import type { Line } from "../shared.ts";
import { readJson, version } from "./files.ts";
import { makeQuiz, sceneId } from "./game.ts";
import { loadSongs, loadTags } from "./songs.ts";
import { tagsOf } from "./taste.ts";

export async function library(data: string) {
  const songs = await loadSongs(data);
  const words = new Map<string, Line[]>();
  for (const { clip } of songs) {
    const k = await readJson<{ status: string; lines?: Line[] }>(`${data}/karaoke/${clip}.json`);
    if (k?.lines && k.status !== "none") words.set(clip, k.lines);
  }
  const tags = await loadTags();
  for (const s of songs) Object.assign(s, { tags: tagsOf(s, tags, words.get(s.clip)), adult: !!tags[s.id]?.adult });
  // Песни 18+ в игры не берём: играют и дети
  const calm = songs.filter((s) => !s.adult);
  const scene = (film: string) => {
    const file = `${data}/clips/${sceneId(film)}.mp4`;
    return existsSync(file) ? version(file) : null;
  };
  return { songs, quiz: makeQuiz(calm, words, scene) };
}
