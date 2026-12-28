/** Сутки эфира. Начинаются в шесть утра по Москве: новогодняя ночь остаётся одним днём. Нужны серверу и странице хозяина */
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
const SHIFT = -3 * HOUR;
/** Сколько живут минуты, часы и сутки в базе */
export const LIVES = { minute: 2 * DAY, hour: 40 * DAY, day: 400 * DAY } as const;
/** То же для деления графика. Деления мельче часа собираем из минут */
export const lives = (step: number) => (step < HOUR ? LIVES.minute : step < DAY ? LIVES.hour : LIVES.day);
/** Начало деления, в которое попало это время. Четыре часа и сутки идут от шести утра */
export const barOf = (at: number, step: number) => Math.floor((at + SHIFT) / step) * step - SHIFT;
/** Когда начались сутки, в которые попало это время */
export const dayOf = (at: number) => barOf(at, DAY);
/** Начала всех делений срока. Первое обрезано его началом, само to уже не входит */
export function barsOf(from: number, to: number, step: number) {
  const list: number[] = [];
  for (let at = from; at < to; at = barOf(at, step) + step) list.push(at);
  return list;
}
/** Имя суток это дата, когда они начались: «2026-12-24» */
export const dateOf = (day: number) => new Date(day).toISOString().slice(0, 10);
/** Начало суток по дате. null: это не дата или такого дня нет */
export function dayFrom(date: string) {
  const at = /^\d{4}-\d\d-\d\d$/.test(date) ? Date.parse(`${date}T06:00:00+03:00`) : NaN;
  return !Number.isNaN(at) && dateOf(at) === date ? at : null; // 31 февраля браузеры понимают по-разному
}

/** Кем браузер был в эти сутки. Место одно, самое высокое: заглянул, держал пульт, смотрел от минуты, смотрел от пяти */
export const PLACE = { looked: 0, pult: 1, saw: 2, stayed: 3 } as const;
