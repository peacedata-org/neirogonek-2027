/** Всё, из чего собирается эфир: песни, слова к ним и вопросы игр. */
import type { Line } from "../shared.ts";
import { readJson, versionIfAny } from "./files.ts";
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
  for (const s of songs) {
    const { adult, hidden } = tags[s.id] ?? {};
    Object.assign(s, { tags: tagsOf(s, tags, words.get(s.clip)), adult: !!adult, ...(hidden && { hidden }) });
  }
  // Песни 18+ в игры не берём: играют и дети. Скрытые тоже: их гости пропускают
  const calm = songs.filter((s) => !s.adult && !s.hidden);
  const scene = (film: string) => versionIfAny(`${data}/clips/${sceneId(film)}.mp4`);
  return { songs, quiz: makeQuiz(calm, words, scene) };
}
