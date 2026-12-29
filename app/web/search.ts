/** Поиск на пульте: понимает русские написания, транслит, забытую раскладку и опечатки. Без сети, всё считает телефон. */
import type { Listed } from "../shared.ts";
import { linkIn } from "../sites.ts";
import { SAID } from "./said.ts";

/** Ссылка ли это. bad: площадка чужая. Канал и короткую ссылку объяснит сервер: он видит, что именно прислали */
export function linkOf(text: string): { site: string } | { bad: true } | null {
  const link = linkIn(text);
  return link && (link.site ? { site: link.site } : { bad: true });
}

/** «Ё», «й» и чужие надстрочные знаки не важны */
const clean = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/№/g, " номер ")
    .replace(/&/g, " and ");
/** glued: «a-ha» ищут и как «aha», поэтому слово со знаками внутри держим ещё и слитно */
function split(text: string) {
  const words: string[] = [];
  const glued: string[] = [];
  for (const chunk of clean(text).split(/\s+/)) {
    const parts = chunk.match(/[a-zа-я0-9]+/g) ?? [];
    words.push(...parts);
    if (parts.length > 1) glued.push(parts.join(""));
  }
  return { words, glued };
}

const said = new Map(
  SAID.trim()
    .split("\n")
    .map((line) => line.split(":"))
    .map(([word = "", ways = ""]) => [word, split(ways).words]),
);
const known = (word: string) => said.get(word) ?? [];

const SOUNDS = new Map(
  `shch-w sch-w tch-c chr-kr ch-c sh-w zh-j kh-h gh-g ph-f rh-r th-t wh-v ck-k qu-kv ee-i ea-i oo-u ou-u q-k c-k w-v x-ks y-i
  дж-j тч-c а-a б-b в-v г-g д-d е-e ж-j з-z и-i к-k л-l м-m н-n о-o п-p р-r с-s т-t у-u ф-f х-h ц-ts ч-c ш-w щ-w ъ- ы-i ь- э-e ю-iu я-ia`
    .split(/\s+/)
    .map((x) => x.split("-") as [string, string]),
);
const LETTERS = /shch|sch|tch|chr|[cszkgprtw]h|ck|qu|ee|ea|oo|ou|дж|тч|[qcwxyа-я]/g;
/** Как слово звучит, одними и теми же буквами для кириллицы и латиницы: «квин» и «queen» это kvin. «Ш» и «ч» тоже
 *  одной буквой, w и c: «марс» не начало «маршрутки» */
const sound = (word: string) =>
  word
    .replace(/c(?=[eiy])/g, "s")
    .replace(LETTERS, (x) => SOUNDS.get(x)!)
    .replace(/([a-z])\1+/g, "$1");

/** Песня, готовая к поиску: слова через пробел, по краям тоже пробелы. words: слова самой песни, raw: все написания,
 *  key: как звучит, near: где ищем опечатки, names и sounds: артист и название целиком */
type Ready = { words: string; raw: string; key: string; near: string[]; names: string[]; sounds: string[] };
const readied = new WeakMap<Listed, Ready>();
function ready(song: Listed) {
  let it = readied.get(song);
  if (it) return it;
  const [artist, title] = [split(song.artist), split(song.title)];
  const glued = [...artist.glued, ...title.glued];
  const own = [...artist.words, ...title.words];
  const words = [...own, ...[...own, ...glued, artist.words.join(" ")].flatMap(known)];
  const more = [...glued, artist.words.join(""), title.words.join("")];
  const near = words.map(sound);
  const names = [artist.words, title.words].map((x) => x.join(" "));
  it = {
    words: ` ${own.join(" ")} `,
    raw: ` ${[...words, ...more].join(" ")} `,
    key: ` ${[...near, ...more.map(sound)].join(" ")} `,
    near,
    names: [...names, ...known(names[0]!)],
    sounds: [near.slice(0, artist.words.length), near.slice(artist.words.length, own.length)].map((x) => x.join(" ")),
  };
  readied.set(song, it);
  return it;
}

/** Слово запроса. like: похоже ли на него слово песни, если простить опечатку */
type Word = { raw: string; key: string; like: (x: string) => boolean };
type Fit = (song: Ready, word: Word) => number;
const EXACT = 6;
const START = 5;
/** Насколько слово запроса похоже на песню. 0: никак */
const fit: Fit = ({ words, raw, key }, w) => {
  if (raw.includes(` ${w.raw}`)) return raw.includes(` ${w.raw} `) ? EXACT : START;
  if (w.key && key.includes(` ${w.key}`)) return key.includes(` ${w.key} `) ? 4 : 3;
  return w.raw.length > 2 && words.includes(w.raw) ? 2 : 0;
};
/** Только буква в букву: в другой раскладке остальное подошло бы случайно */
const strict: Fit = (song, w) => (fit(song, w) < START ? 0 : fit(song, w) - 1.5);
const loose =
  (fit: Fit): Fit =>
  (song, w) =>
    fit(song, w) || (song.near.some(w.like) ? 1 : 0);

/** Сколько опечаток между запросом и началом слова. Соседние буквы местами это одна */
function typos(a: string, b: string) {
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let k = 1; k <= b.length; k++) {
      const same = a[i - 1] === b[k - 1];
      let n = Math.min(last[k]! + 1, row[k - 1]! + 1, last[k - 1]! + (same ? 0 : 1));
      if (!same && i > 1 && k > 1 && a[i - 1] === b[k - 2] && a[i - 2] === b[k - 1])
        n = Math.min(n, before[k - 2]! + 1);
      row.push(n);
    }
    [before, last] = [last, row];
  }
  return Math.min(...last);
}
/** Одна мелкая описка: соседние буквы местами, похожий звук, другая гласная на конце или, в шести буквах, пропуск */
const ALIKE = /^([ao]+|[ei]+|[mn]+|[bp]+|[dt]+|[fv]+|[gk]+|[sz]+|[jw]+)$/;
function slip(a: string, b: string) {
  let k = 0;
  while (k < a.length && a[k] === b[k]) k++;
  const same = (skipA: number, skipB: number) => a.slice(k + skipA) === b.slice(k + skipB);
  if (a.length !== b.length) return a.length > 5 && a.length + 1 === b.length && same(0, 1);
  const pair = `${a[k]}${b[k]}`;
  const last = k === a.length - 1;
  if (same(1, 1)) return ALIKE.test(pair) || (last && /^[aeiou]+$/.test(pair));
  return a[k] === b[k + 1] && a[k + 1] === b[k] && same(2, 2);
}
/** Слово с опечаткой. Короткие так не ищем, а в пяти и шести буквах прощаем только мелочь и сверяем слово целиком:
 *  иначе «стинг» это swing, а «салат» это sabbath */
function like(raw: string, key: string) {
  const size = Math.min(raw.length, key.length);
  if (size < 5) return () => false;
  const max = size < 9 ? 1 : 2;
  // Слова у песен повторяются, каждое сверяем один раз
  const met = new Map<string, boolean>();
  return (x: string) => {
    let ok = met.get(x);
    if (ok === undefined) {
      // Первую букву путают редко, а без неё «оливье» это alive
      ok = x[0] === key[0] && (size < 7 ? slip(key, x) : x.length >= key.length - max && typos(key, x) <= max);
      met.set(x, ok);
    }
    return ok;
  };
}

const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
const RU = "йцукенгшщзхъфывапролджэячсмитьбюё";
/** Забыли сменить раскладку: «fuf» это «ага», а «йгуут» это queen. Вышли знаки вместо букв: раскладка ни при чём */
function flip(text: string) {
  const [from, to] = /[a-z]/i.test(text) ? [EN, RU] : [RU, EN];
  const out = text.toLowerCase().replace(/./g, (x) => to[from.indexOf(x)] ?? x);
  return /[[\];',.`]/.test(out) ? "" : out;
}

type Query = { words: Word[]; name: string; heard: string };
function read(text: string): Query {
  const words = split(text).words.map((raw) => {
    const key = /(.)\1\1/.test(raw) ? "" : sound(raw); // «зззз» звучит как «з», но это не слово
    return { raw, key, like: like(raw, key) };
  });
  return { words, name: words.map((w) => w.raw).join(" "), heard: words.map((w) => w.key).join(" ") };
}
/** Насколько песня подходит под запрос: найтись должно каждое слово. Артист или название целиком важнее, чем слово
 *  из середины */
const judge = ({ words, name, heard }: Query, fit: Fit) => {
  return (song: Ready) => {
    let sum = 0;
    for (const w of words) {
      const n = fit(song, w);
      if (!n) return 0;
      sum += n;
    }
    if (!sum) return 0;
    if (song.names.includes(name)) return sum + 1000;
    if (song.sounds.includes(heard)) return sum + 900;
    return song.names.some((x) => x.startsWith(name)) ? sum + 500 : sum;
  };
};

/** Готовит песни к поиску заранее, чтобы первая буква не ждала. Можно не звать: тогда подождёт */
export const warm = (songs: Listed[]) => songs.forEach(ready);

/** Песни, в которых нашлись все слова запроса, точные выше. Пустой запрос или одни знаки: все
 *  песни как есть, кроме скрытых.
 *  Другая раскладка и опечатки идут в ход, только если просто так ничего не нашлось */
export function search(songs: Listed[], text: string): Listed[] {
  const query = text.slice(0, 100);
  const plain = read(query);
  if (!plain.words.length) return songs.filter((s) => !s.hidden);
  const other = read(flip(query));
  const [exact, flipped] = [judge(plain, fit), judge(other, strict)];
  // От трёх букв сверяем обе раскладки сразу: «фииф» немного похоже на «фифти», но это «abba»
  const both = (song: Ready) => Math.max(exact(song), flipped(song));
  const ways = [query.trim().length > 2 ? both : exact, flipped, judge(plain, loose(fit)), judge(other, loose(strict))];
  for (const way of ways) {
    const found = songs.map((song, k) => ({ song, k, n: way(ready(song)) })).filter((x) => x.n);
    if (found.length) return found.sort((a, b) => b.n - a.n || a.k - b.k).map((x) => x.song);
  }
  return [];
}
