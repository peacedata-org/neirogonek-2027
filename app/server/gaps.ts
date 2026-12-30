/** Пауза между клипами, главная метрика эфира. Меряет её экран (web/gap.ts), здесь проверяем, копим и показываем.
 *  Среднее врёт: сотня гладких смен прячет минуту тишины. Поэтому храним, сколько пауз какой длины было, и по ним находим
 *  обычную и худшую десятую часть. Всё по версиям страницы: после выкладки видно, стало ли лучше.
 *  Счётчики: gap:ЧТО:ОТ_СКОЛЬКИ_СЕКУНД:МЕТКА, gap:kept, gap:head, gap:lost, gap:swap и gap:talk с меткой. Что: all, wait
 *  или first, см. Gap. gap:talk: клип опоздал на секунду и больше, пока Аркадий объявлял песню. Простой halt: копит idle.ts */
import { DAY, HOUR } from "../day.ts";
import type { Gap, GapCard, GapLine } from "../shared.ts";
import { cut, FOUR, type Kind, QUARTER, replies, type Slice } from "./card.ts";
import { NONE, type Pulse, pulse, type Row } from "./pulse.ts";
import type { View } from "./span.ts";

/** С каких секунд начинается каждая корзина */
const FROM = [0, 0.5, 1, 1.5, 2, 3, 4, 5, 7, 10, 15, 30, 60];
/** Дольше не верим и не храним: про такую паузу и так всё ясно */
const MOST = 600;
/** Сколько версий страницы показываем: нынешнюю и с чем её сравнить */
const PAGES = 3;
const basket = (s: number) => FROM.filter((x) => x <= s).at(-1)!;

/** Проверяет то, что прислал экран. null: это не пауза */
export function sane(x: unknown): Required<Gap> | null {
  if (typeof x !== "object" || x === null) return null;
  const { all, wait, kept, head, first, swap, lost, talk } = x as Record<string, unknown>;
  if (typeof all !== "number" || typeof wait !== "number" || !(all >= 0) || !(wait >= 0)) return null;
  const whole = Math.min(all, MOST);
  const stood = Math.min(wait, whole);
  return {
    all: whole,
    wait: stood,
    talk: typeof talk === "number" && talk > 0 ? Math.min(talk, stood) : 0,
    kept: kept === true,
    head: head === true,
    first: first === true,
    swap: swap === true,
    lost: lost === true,
  };
}

/** Экран рассказал о паузе. mark: метка его страницы. Проба на лендинге и роботы в счёт не идут */
export function hear(who: { demo?: boolean; robot?: boolean; mark?: string }, said: unknown, to = pulse) {
  const gap = who.demo || who.robot ? null : sane(said);
  if (!gap) return;
  const mark = to.own(who.mark);
  const put = (what: string, s: number) => to.count(`gap:${what}:${basket(s)}:${mark}`, s);
  if (gap.first) return put("first", gap.wait);
  put("all", gap.all);
  put("wait", gap.wait);
  for (const what of ["kept", "head", "swap", "lost"] as const) if (gap[what]) to.count(`gap:${what}:${mark}`);
  if (gap.talk >= 1) to.count(`gap:talk:${mark}`);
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

/** Паузы одной версии страницы или всех вместе */
type Sum = { all: Baskets; wait: Baskets; first: Baskets } & Record<Count, number>;
/** Просто счётчики. sec и min: простой и время просмотра (idle.ts) */
const COUNTS = ["kept", "head", "swap", "lost", "talk", "sec", "min"] as const;
type Count = (typeof COUNTS)[number];
const nothing = (): Sum => ({
  ...{ all: new Map(), wait: new Map(), first: new Map() },
  ...{ kept: 0, head: 0, swap: 0, lost: 0, talk: 0, sec: 0, min: 0 },
});
function add(to: Sum, what: string, from: number, r: Row) {
  if (COUNTS.includes(what as Count)) to[what as Count] += r.sum;
  if (what !== "all" && what !== "wait" && what !== "first") return;
  const old = to[what].get(from) ?? { n: 0, max: 0 };
  to[what].set(from, { n: old.n + r.n, max: Math.max(old.max, r.max) });
}
function line({ all, wait, first, kept, head, swap, lost, talk, sec, min }: Sum): GapLine {
  const total = (x: Baskets) => [...x.values()].reduce((s, { n }) => s + n, 0);
  const pair = (x: Baskets) => [reaches(x, 0.5), reaches(x, 0.9)] as const;
  return {
    n: total(all),
    kept,
    head,
    swap,
    lost,
    talk,
    idle: min ? Math.min(1, sec / 60 / min) : null,
    all: pair(all),
    wait: pair(wait),
    longest: Math.max(0, ...[...all.values()].map((x) => x.max)),
    first: total(first),
    start: pair(first),
  };
}

const KIND: Kind = { names: ["rooms", "gap:", "halt:min:", "halt:sec:"], steps: [QUARTER, HOUR, FOUR, DAY] };

/** Что просят и чем отвечаем, описано у cut в card.ts */
export function gaps(pulse: Pulse, asked: View, now: number, wanted?: number, all = false): GapCard {
  const at = cut(pulse, KIND, asked, now, wanted, all);
  const known = pulse.pages();
  /** Всё, что говорят о паузах эти столбики: вместе и по меткам. Строки проходим один раз, сколько бы меток ни было */
  const count = (list: (Slice | null)[]) => {
    const all = nothing();
    const marks = new Map<string, Sum>();
    for (const [, of] of list.flatMap((x) => x?.list ?? []))
      for (const [name, r] of of) {
        const [gap, what, ...more] = name.split(":") as [string, string, ...string[]];
        if (gap !== "gap" && what !== "sec" && what !== "min") continue;
        const said = more.at(-1)!;
        const mark = known.has(said) ? said : NONE;
        const own = marks.get(mark) ?? nothing();
        marks.set(mark, own);
        for (const x of [all, own]) add(x, what, Number(more[0]), r);
      }
    return { all: line(all), marks };
  };
  const whole = count(at.daily);
  const bars = at.bars.map((x) => x && count([x]).all);

  return {
    ...at.sliced,
    ...whole.all,
    usual: bars.map((x) => x && x.all[0]),
    worst: bars.map((x) => x && x.all[1]),
    pages: [...whole.marks]
      .map(([mark, x]) => ({ version: "", since: 0, last: 0, ...known.get(mark), ...line(x) }))
      .filter((x) => x.n)
      .sort((a, b) => b.last - a.last)
      .slice(0, PAGES)
      .map(({ last: _, ...x }) => x),
  };
}

/** Ответы на /admin/gaps и /admin/gaps/tape */
export const { answer, tape } = replies(KIND, gaps);
