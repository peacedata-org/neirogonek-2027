/** Рекламный ролик для эфира. Файла нет: вечер идёт без рекламы */
import { AD } from "../ad.ts";
import type { Song } from "../shared.ts";
import { versionIfAny } from "./files.ts";

export function loadAd(data: string): Song | null {
  const v = versionIfAny(`${data}/clips/${AD.clip}.mp4`);
  if (!v) return null;
  const { id, clip, title, artist } = AD;
  // Громкость ролика подогнана к песням заранее, поэтому gain 1
  return { id, clip, title, artist, v, gain: 1, year: null, group: null, must: false, shift: 0, words: false };
}
