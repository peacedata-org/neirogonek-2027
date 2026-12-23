/** Поиск темы справки по словам гостя. Один и тот же на сервере, для Аркадия, и на странице /help. */
/** Как слышится, так и пишется: «писня», «тилефон» и «падключить» не должны мешать */
const fold = (t: string) => t.toLowerCase().replace(/[ёия]/g, "е").replace(/а/g, "о");
export const tokens = (text: string) => fold(text).match(/[a-zа-я0-9]+/g) ?? [];

/** Опечатки: замена, пропуск, лишняя буква или две соседние местами. Дальше `max` не считаем */
function typos(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let k = 1; k <= b.length; k++) {
      const same = a[i - 1] === b[k - 1];
      let best = Math.min(last[k]! + 1, row[k - 1]! + 1, last[k - 1]! + (same ? 0 : 1));
      if (i > 1 && k > 1 && a[i - 1] === b[k - 2] && a[i - 2] === b[k - 1]) best = Math.min(best, before[k - 2]! + 1);
      row.push(best);
    }
    before = last;
    last = row;
  }
  return last[b.length]!;
}
/** Насколько слово похоже на эту основу: 1 точно, 0.8 с опечаткой, 0 совсем другое.
 *  Первая буква должна совпасть, а короткие «не» и «код» пишутся точно: иначе «звук» станет «внуком» */
export function near(stem: string, word: string) {
  if (stem.length < 3) return +(word === stem);
  if (word.startsWith(stem)) return 1;
  if (stem.length < 5 || word.length < 4 || stem[0] !== word[0]) return 0;
  const max = stem.length > 9 ? 2 : 1;
  for (let n = stem.length - 1; n <= stem.length + 1; n++)
    if (n <= word.length && typos(stem, word.slice(0, n), max) <= max) return 0.8;
  return 0;
}

type Entry = { stems: string[]; strong: boolean };
const entries = new Map<string, Entry>();
function parse(line: string) {
  let e = entries.get(line);
  if (!e) entries.set(line, (e = { stems: tokens(line), strong: line.startsWith("!") }));
  return e;
}
/** Насколько тема подходит. ask: в реплике слышен вопрос или просьба */
export function score(words: string[], said: string[], ask: boolean) {
  if (!said.length) return 0;
  let best = 0;
  let more = 0;
  for (const line of words) {
    const { stems, strong } = parse(line);
    if (!strong && !ask) continue;
    // Одинокое слово с опечаткой ни о чём не говорит, в паре с другим уже можно верить
    const like = stems.map((s) => Math.max(...said.map((w) => near(s, w))));
    if (like.some((x) => !x) || (stems.length === 1 && stems[0]!.length < 7 && like[0]! < 1)) continue;
    // Длинные основы точнее коротких
    const value = like.reduce((sum, x) => sum + x * 2, 0) + stems.join("").length / 20;
    if (value > best) best = value;
    more++;
  }
  return best && best + Math.min(3, more) * 0.4;
}
