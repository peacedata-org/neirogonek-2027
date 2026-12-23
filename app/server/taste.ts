/** Настроение: какие песни подходят под то, что выбрала компания. */
import type { Line, Song, Tuning } from "../shared.ts";

export type Taste = Record<string, number>;
export type Tags = Record<string, { decade?: number; genres?: string[]; moods?: string[]; adult?: boolean }>;
/** Ключ в Taste: 1 значит, что песням 18+ можно звучать */
export const ADULT = "возраст:18";

const RU = "язык:ru";
const OTHER = "язык:other";
/** Настроения в том порядке, в каком стоят на пульте. Песня бывает сразу в нескольких */
export const MOODS = [
  "новогоднее",
  "танцы",
  "хором",
  "дискотека 90-х",
  "медляк",
  "под разговор",
  "ретро",
  "дурачимся",
  "рок",
  "рэп",
];
const NAMES: Record<string, string> = {
  [RU]: "Русские",
  [OTHER]: "Иностранные",
  "настр:хором": "Поём хором",
  "настр:ретро": "Ретро",
};
const mood = (name: string) => `настр:${name}`;
const KEYS = [RU, OTHER, ...MOODS.map(mood)];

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
  return [ru ? RU : OTHER, ...(t.moods ?? []).map(mood)];
}

const kind = (key: string) => key.slice(0, key.indexOf(":"));
/** «Не надо» решает сразу. Выбрали что-то: у песни должно быть хоть одно из выбранных настроений и тот язык.
 *  Песни без меток принесли гости по ссылке, они подходят всегда. */
export function fits({ tags, adult }: Song, taste: Taste): boolean {
  if (adult && taste[ADULT] !== 1) return false;
  if (!tags) return true;
  if (tags.some((t) => taste[t] === -1)) return false;
  return ["язык", "настр"].every((k) => {
    const chosen = KEYS.filter((t) => kind(t) === k && taste[t] === 1);
    return !chosen.length || chosen.some((t) => tags.includes(t));
  });
}

export function tuning(songs: Iterable<Song>, taste: Taste): Tuning {
  const all = [...songs];
  // На карточке столько песен, сколько она добавит при нынешнем языке и запретах
  const open = Object.fromEntries(Object.entries(taste).filter(([k, x]) => kind(k) !== "настр" || x === -1));
  const count = (key: string, late: number) => {
    const now = { ...open, [key]: 0, [ADULT]: late };
    return all.filter((s) => s.tags?.includes(key) && fits(s, now)).length;
  };
  const on = taste[ADULT] ?? 0;
  const pills = KEYS.filter((key) => all.some((s) => s.tags?.includes(key))).map((key) => {
    const name = key.slice(key.indexOf(":") + 1);
    const n = count(key, on);
    return {
      key,
      name: NAMES[key] ?? name[0]!.toUpperCase() + name.slice(1),
      count: n,
      late: count(key, 1) - n,
      want: taste[key] ?? 0,
    };
  });
  return {
    pills,
    fit: all.filter((s) => fits(s, taste)).length,
    total: all.length,
    adult: { count: all.filter((s) => s.adult).length, on: taste[ADULT] === 1 },
  };
}
