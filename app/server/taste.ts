/** Настроение: какие песни подходят под то, что выбрала компания. */
import type { Line, Listed, Song, Tuning } from "../shared.ts";

export type Taste = Record<string, number>;
export type Tags = Record<
  string,
  { decade?: number; genres?: string[]; moods?: string[]; adult?: boolean; hidden?: boolean }
>;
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

/** Песня для списка на пульте */
export const listed = ({ id, artist, title, tags = [], adult, hidden }: Song): Listed => ({
  id,
  artist,
  title,
  moods: tags.filter((t) => t.startsWith(mood(""))),
  ...(adult && { adult }),
  ...(hidden && { hidden }),
});

const has = ({ tags }: Song, ...names: string[]) => names.some((x) => tags?.includes(mood(x)));
const HARD = ["рок", "рэп"];
/** Рок и рэп, которые за столом не подпоют: сами не играют, только когда их попросили */
const onRequest = (s: Song) => !s.must && has(s, ...HARD) && !has(s, "хором", "ретро", "новогоднее");
/** Рок, который играет, но после остальных */
export const rough = (s: Song) => has(s, "рок") && !has(s, "хором", "танцы");
export const festive = (s: Song) => s.group === "ng" || has(s, "новогоднее");
/** Семейная песня: её знают все поколения */
const family = (s: Song) => festive(s) || (!has(s, ...HARD) && has(s, "ретро", "хором"));
const dance = (s: Song) => has(s, "танцы", "дискотека 90-х") && !rough(s);
const rest = () => true;

export type Phase = "table" | "dance" | "late";
/** До полуночи за столом вся семья, потом танцы, к двум часам всего поровну */
export const phaseAt = (hour: number): Phase => {
  const h = ((hour % 24) + 24) % 24;
  return h < 2 ? "dance" : h < 6 ? "late" : "table";
};
/** Из чего складывается каждая часть вечера: доля и какие песни. Песня попадает в первую подходящую строку */
export const SHELVES: Record<Phase, [share: number, is: (s: Song) => boolean][]> = {
  table: [
    [0.2, festive],
    [0.55, family],
    [0.25, rest],
  ],
  dance: [
    [0.1, festive],
    [0.55, dance],
    [0.2, family],
    [0.15, rest],
  ],
  late: [
    [0.1, festive],
    [0.4, family],
    [0.5, rest],
  ],
};
/** Компания ничего не выбрала: вечер складываем сами, по полкам и часу */
export const byDefault = (taste: Taste) => !MOODS.some((m) => taste[mood(m)] === 1);

const kind = (key: string) => key.slice(0, key.indexOf(":"));
/** 18+ без разрешения звучат только по заказу */
export const allowed = (song: Song, taste: Taste) => !song.adult || taste[ADULT] === 1;
/** «Не надо» решает сразу. Выбрали что-то: у песни должно быть хоть одно из выбранных настроений и тот язык.
 *  Песни без меток принесли гости по ссылке, они подходят всегда. Скрытые сами не подходят никогда, сердечко учитывает show.ts. */
export function fits(song: Song, taste: Taste): boolean {
  const { tags } = song;
  if (song.hidden || !allowed(song, taste)) return false;
  if (!tags) return true;
  if (tags.some((t) => taste[t] === -1)) return false;
  if (onRequest(song) && !HARD.some((x) => has(song, x) && taste[mood(x)] === 1)) return false;
  return ["язык", "настр"].every((k) => {
    const chosen = KEYS.filter((t) => kind(t) === k && taste[t] === 1);
    return !chosen.length || chosen.some((t) => tags.includes(t));
  });
}

export function tuning(songs: Iterable<Song>, taste: Taste): Tuning {
  const all = [...songs].filter((s) => !s.hidden);
  // На карточке столько песен, сколько она добавит при нынешнем языке и запретах
  const open = Object.fromEntries(Object.entries(taste).filter(([k, x]) => kind(k) !== "настр" || x === -1));
  const count = (key: string, late: number) => {
    const now = { ...open, [key]: 1, [ADULT]: late };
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
