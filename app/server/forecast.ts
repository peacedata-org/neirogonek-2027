/** Что будет до шести утра: гости и занятые места. Чистый счёт: что знаем о прошлых сутках и о сегодняшних, то и продолжаем. */
import { barOf, barsOf, DAY, dayOf, HOUR } from "../day.ts";

/** Числа по часам суток, 0 это шесть утра. null: сервер в этот час не работал */
export type Hours = (number | null)[];

/** Сколько прошлых суток помним */
export const HISTORY = 7;
const OLDER = 0.7;
/** Через сколько часов от всплеска остаётся половина */
const FADE = 2;
/** Во сколько раз остаток бывает меньше или больше ожидаемого */
const WIDE = 2;

/** past: прошлые сутки, первые вчерашние, null: о них не знаем. today: часы с шести утра, последний ещё идёт, share: какая
 *  его доля прошла. В ответе, сколько ещё придёт в этот час и в каждый следующий. null: прошлых суток меньше двух.
 *
 *  Берём обычный день и нынешний всплеск, который гаснет. Проверено на настоящих сутках, каждый час, по одному прошлому:
 *  итог ошибается в среднем на 30 %. «Сейчас поделить на долю дня» даёт 50–80 %, потому что пик каждый день в своё время,
 *  ровный темп 49 %. Занятые места, тоже по часам: 39 %, «как сейчас» 47 %, пик суток 14 % */
export function ahead(past: (Hours | null)[], today: Hours, share: number): number[] | null {
  if (past.filter(Boolean).length < 2) return null;
  const base = Array.from({ length: 24 }, (_, h) => {
    let [sum, weight] = [0, 0];
    past.forEach((day, age) => {
      const n = day?.[h] ?? null;
      if (n === null) return;
      sum += n * OLDER ** age;
      weight += OLDER ** age;
    });
    return weight ? sum / weight : 0;
  });
  const now = today.length - 1;
  const over = [now - 2, now - 1].flatMap((h) => {
    const n = today[h] ?? null;
    return n === null ? [] : [n - base[h]!];
  });
  const gap = over.length ? over.reduce((a, b) => a + b, 0) / over.length : 0;
  return base.slice(now).map((n, j) => Math.max(0, n + gap * 0.5 ** ((j + 1) / FADE)) * (j ? 1 : 1 - share));
}

/** То же по часам из базы. of: число за час, null: сервер не работал. since: с этих суток часы есть с самого утра */
export function hopes(now: number, since: number, share: number, of: (hour: number) => number | null) {
  const today = dayOf(now);
  const past = Array.from({ length: HISTORY }, (_, i) => {
    const day = today - (i + 1) * DAY;
    const list = day < since ? [] : barsOf(day, day + DAY, HOUR).map(of);
    return list.some((n) => n !== null) ? list : null;
  });
  return ahead(past, barsOf(today, now + 1, HOUR).map(of), share);
}
/** Какая доля текущего часа прошла */
export const passed = (now: number) => (now - barOf(now, HOUR)) / HOUR;

/** Прогноз словами не точнее двух цифр: 827 это 830. Меньше, чем уже есть, не бывает */
export function about(x: number, have = 0) {
  const whole = Math.round(x);
  const unit = 10 ** Math.max(0, String(whole).length - 2);
  return Math.max(have, Math.round(whole / unit) * unit);
}
/** Уже есть и ещё придёт: ожидаем, от и до. В эти берега итог попадает примерно в двух случаях из трёх, к утру они сходятся */
export const range = (have: number, rest: number): [number, number, number] => [
  about(have + rest, have),
  about(have + rest / WIDE, have),
  about(have + rest * WIDE, have),
];
export const add = (list: number[]) => list.reduce((a, b) => a + b, 0);
/** Чем кончатся столбики: в идущем уже есть have, остальные ещё пустые. parts: сколько придёт в каждый, по часам */
export const grown = (parts: number[][], have: number) =>
  parts.map((x, i) => about((i ? 0 : have) + add(x), i ? 0 : have));
