/** Пауза между клипами, главная метрика эфира. Меряет её экран (web/gap.ts), здесь проверяем, копим и показываем.
 *  Среднее врёт: сотня гладких смен прячет минуту тишины. Поэтому храним, сколько пауз какой длины было, и по ним находим
 *  обычную и худшую десятую часть. Всё по версиям страницы: после выкладки видно, стало ли лучше.
 *  Счётчики: gap:ЧТО:ОТ_СКОЛЬКИ_СЕКУНД:МЕТКА, gap:kept, gap:lost и gap:swap с меткой. Что: all, wait или first, см. Gap */
import { DAY, HOUR } from "../day.ts";
import type { Gap, GapCard, GapLine } from "../shared.ts";
import { cut, FOUR, type Kind, QUARTER, replies, type Slice } from "./card.ts";
import { type Pulse, pulse } from "./pulse.ts";
import type { View } from "./span.ts";

/** С каких секунд начинается каждая корзина */
const FROM = [0, 0.5, 1, 1.5, 2, 3, 4, 5, 7, 10, 15, 30, 60];
/** Дольше не верим и не храним: про такую паузу и так всё ясно */
const MOST = 600;
/** Страница себя не назвала */
const NONE = "none";
/** Сколько версий страницы показываем: нынешнюю и с чем её сравнить */
const PAGES = 3;
const basket = (s: number) => FROM.filter((x) => x <= s).at(-1)!;

/** Проверяет то, что прислал экран. null: это не пауза */
export function sane(x: unknown): Gap | null {
  if (typeof x !== "object" || x === null) return null;
  const { all, wait, kept, first, swap, lost } = x as Record<string, unknown>;
  if (typeof all !== "number" || typeof wait !== "number" || !(all >= 0) || !(wait >= 0)) return null;
  const whole = Math.min(all, MOST);
  return {
    all: whole,
    wait: Math.min(wait, whole),
    kept: kept === true,
    first: first === true,
    swap: swap === true,
    lost: lost === true,
  };
}

/** Экран рассказал о паузе. mark: метка его страницы. Проба на лендинге и роботы в счёт не идут */
export function hear(who: { demo?: boolean; robot?: boolean; mark?: string }, said: unknown, to = pulse) {
  const gap = who.demo || who.robot ? null : sane(said);
  if (!gap) return;
  const mark = who.mark || NONE;
  const put = (what: string, s: number) => to.count(`gap:${what}:${basket(s)}:${mark}`, s);
  if (gap.first) return put("first", gap.wait);
  put("all", gap.all);
  put("wait", gap.wait);
  for (const what of ["kept", "swap", "lost"] as const) if (gap[what]) to.count(`gap:${what}:${mark}`);
}

/** Сколько пауз в корзине и самая долгая из них */
type Basket = { n: number; max: number };
type Baskets = Map<number, Basket>;
/** Какой паузы не превышает доля part всех пауз. Внутри корзины считаем, что они лежат ровно. null: пауз не было */
export function reaches(baskets: Baskets, part: number) {
  const list = [...baskets].sort(([a], [b]) => a - b);
  let left = list.reduce((s, [, x]) => s + x.n, 0) * part;
  for (const [from, { n, max }] of list) {
    if (left > n) {
      left -= n;
      continue;
    }
    const next = FROM[FROM.indexOf(from) + 1] ?? Infinity;
    return Math.round((from + (Math.min(next, max) - from) * (left / n)) * 10) / 10;
  }
  return null;
}

const KIND: Kind = { names: ["rooms", "gap:"], steps: [QUARTER, HOUR, FOUR, DAY] };

/** Что просят и чем отвечаем, описано у cut в card.ts */
export function gaps(pulse: Pulse, asked: View, now: number, wanted?: number, all = false): GapCard {
  const at = cut(pulse, KIND, asked, now, wanted, all);
  /** Всё, что говорят о паузах эти столбики. mark: только страница этой версии */
  const line = (list: (Slice | null)[], mark?: string): GapLine => {
    const baskets: Record<string, Baskets> = { all: new Map(), wait: new Map(), first: new Map() };
    const count: Record<string, number> = { kept: 0, swap: 0, lost: 0 };
    for (const [, of] of list.flatMap((x) => x?.list ?? []))
      for (const [name, r] of of) {
        const [gap, what, ...more] = name.split(":") as [string, string, ...string[]];
        if (gap !== "gap" || (mark !== undefined && more.at(-1) !== mark)) continue;
        if (Object.hasOwn(count, what)) count[what]! += r.sum;
        const to = Object.hasOwn(baskets, what) ? baskets[what]! : null;
        if (!to) continue;
        const from = Number(more[0]);
        const old = to.get(from) ?? { n: 0, max: 0 };
        to.set(from, { n: old.n + r.n, max: Math.max(old.max, r.max) });
      }
    const total = (what: string) => [...baskets[what]!.values()].reduce((s, x) => s + x.n, 0);
    const pair = (what: string) => [reaches(baskets[what]!, 0.5), reaches(baskets[what]!, 0.9)] as const;
    return {
      n: total("all"),
      kept: count.kept!,
      swap: count.swap!,
      lost: count.lost!,
      all: pair("all"),
      wait: pair("wait"),
      longest: Math.max(0, ...[...baskets.all!.values()].map((x) => x.max)),
      first: total("first"),
      start: pair("first"),
    };
  };
  const marks = new Set(
    at.daily
      .flatMap((x) => x?.list.flatMap(([, of]) => [...of.keys()]) ?? [])
      .flatMap((name) => (name.startsWith("gap:all:") ? [name.split(":").at(-1)!] : [])),
  );
  const known = pulse.pages();
  const bars = at.bars.map((x) => x && line([x]));

  return {
    ...at.sliced,
    ...line(at.daily),
    usual: bars.map((x) => x && x.all[0]),
    worst: bars.map((x) => x && x.all[1]),
    pages: [...marks]
      .map((mark) => ({ version: "", since: 0, ...known.get(mark), ...line(at.daily, mark) }))
      .sort((a, b) => b.since - a.since)
      .slice(0, PAGES),
  };
}

/** Ответы на /admin/gaps и /admin/gaps/tape */
export const { answer, tape } = replies(KIND, gaps);
