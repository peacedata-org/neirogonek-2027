/** «Настрой плейлист»: какие песни подходят под таблетки, которые компания раскинула на «хочу» и «не надо». */
import type { Line, Song, Tuning } from "../shared.ts";

export type Taste = Record<string, number>;
export type Tags = Record<string, { decade?: number; genres?: string[]; adult?: boolean }>;
/** Ключ в Taste: 1 значит, что песням 18+ можно звучать */
export const ADULT = "возраст:18";

const RU = "язык:ru";
const OTHER = "язык:other";
const NAMES: Record<string, string> = {
  [RU]: "Русские",
  [OTHER]: "Иностранные",
  "годы:old": "До 80-х",
  "годы:1980": "80-е",
  "годы:1990": "90-е",
  "годы:2000": "2000-е",
  "годы:new": "2010-е и новее",
};

const share = (text: string) => {
  const ru = text.match(/[а-яё]/gi)?.length ?? 0;
  return ru / (ru + (text.match(/[a-z]/gi)?.length ?? 0) || 1);
};
/** Язык узнаём по словам песни. Слов нет: по названию. */
export function tagsOf(song: Song, tags: Tags, lines?: Line[]): string[] | undefined {
  const t = tags[song.id];
  if (!t) return undefined;
  const ru = lines?.length
    ? share(lines.map((l) => l.text).join(" ")) > 0.5
    : share(song.title) > 0.5 || share(song.artist) > 0.5;
  const y = t.decade;
  const years = !y ? [] : [`годы:${y < 1980 ? "old" : y >= 2010 ? "new" : y}`];
  return [ru ? RU : OTHER, ...(t.genres ?? []).map((g) => `жанр:${g}`), ...years];
}

const kind = (key: string) => key.slice(0, key.indexOf(":"));
/** Нелюбимый жанр прощаем, если у песни есть и любимый. Язык и годы у песни одни, там «не надо» решает сразу. */
export function fits({ tags, adult }: Song, taste: Taste): boolean {
  if (adult && taste[ADULT] !== 1) return false;
  if (!tags) return true;
  const loved = tags.some((t) => kind(t) === "жанр" && taste[t] === 1);
  return !tags.some((t) => taste[t] === -1 && !(kind(t) === "жанр" && loved));
}
export const loved = ({ tags }: Song, taste: Taste) => !!tags?.some((t) => taste[t] === 1);

export function tuning(songs: Iterable<Song>, taste: Taste): Tuning {
  const count = new Map<string, number>();
  let fit = 0;
  let total = 0;
  let adult = 0;
  for (const s of songs) {
    total++;
    if (s.adult) adult++;
    if (fits(s, taste)) fit++;
    for (const t of s.tags ?? []) count.set(t, (count.get(t) ?? 0) + 1);
  }
  const fixed = Object.keys(NAMES).filter((k) => count.has(k));
  const genres = [...count.keys()].filter((k) => kind(k) === "жанр").sort((a, b) => count.get(b)! - count.get(a)!);
  const pills = [...fixed.slice(0, 2), ...genres, ...fixed.slice(2)].map((key) => ({
    key,
    name: NAMES[key] ?? key.slice(key.indexOf(":") + 1),
    count: count.get(key)!,
    want: taste[key] ?? 0,
  }));
  return { pills, fit, total, adult: { count: adult, on: taste[ADULT] === 1 } };
}
