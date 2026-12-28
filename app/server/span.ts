/** Какой срок просит страница хозяина: сутки, 7 и 30 дней или свой период у графика «Гости». */
import { barOf, DAY, dateOf, dayFrom, dayOf, HOUR, lives } from "../day.ts";

/** to в срок уже не входит. past: он кончился */
export type View = { span: string; from: number; to: number; past: boolean };

const LONG: Record<string, number | undefined> = { week: 7, month: 30 };
/** Имя своего периода */
export const OWN = "own";
/** Последние N часов: не больше сорока суток, дольше часы не живут */
const MOST = lives(HOUR) / HOUR;

/** Что просит страница: day, week, month или дата прошлых суток. Непонятное и будущее это сегодня */
export function spanOf(asked: string | null, now: number): View {
  const today = dayOf(now);
  const long = Object.hasOwn(LONG, asked ?? "") ? LONG[asked!] : undefined;
  const day = dayFrom(asked ?? "") ?? today;
  const past = !long && day < today;
  const from = long ? today - (long - 1) * DAY : past ? day : today;
  return { span: long ? asked! : past ? dateOf(day) : "day", from, to: past ? day + DAY : today + DAY, past };
}

/** Срок для графика «Гости»: span=, как у всей страницы, last=ЧАСЫ или from= и to= в мс, без to по сейчас.
 *  since: с какого часа вообще есть числа. null: просят непонятное или чисел за это время нет и быть не может */
export function viewOf(q: URLSearchParams, since: number | null, now: number): View | null {
  const given = ["span", "last", "from", "to"].filter((x) => q.has(x)).join();
  const whole = (x: string) => (/^\d{1,15}$/.test(q.get(x)!) ? Number(q.get(x)) : NaN);
  if (given === "span") {
    const asked = q.get("span")!;
    const known = asked === "day" || Object.hasOwn(LONG, asked) || dayFrom(asked) !== null;
    return known ? spanOf(asked, now) : null;
  }
  // Текущий час ещё идёт, но входит целиком. Дальше него ничего нет
  const end = barOf(now, HOUR) + HOUR;
  let [from, to] = [NaN, NaN];
  if (given === "last") {
    const last = whole("last");
    if (last >= 1 && last <= MOST) [from, to] = [end - last * HOUR, end];
  } else if (given === "from" || given === "from,to") {
    // До часа округляем наружу
    const till = given === "from" ? end : whole("to");
    if (whole("from") < till) [from, to] = [barOf(whole("from"), HOUR), Math.min(end, barOf(till - 1, HOUR) + HOUR)];
  }
  from = Math.max(from, since ?? from);
  // Часов старше сорока суток нет, остались целые сутки
  if (from < now - lives(HOUR)) [from, to] = [dayOf(from), dayOf(to - 1) + DAY];
  return from < to ? { span: OWN, from, to, past: to <= now } : null;
}
