/** Общее у карточек со своим периодом: «Пауза между клипами», «Гости», «Зрители» и «Студия». Какой срок просят, на какие
 *  деления его можно разбить, целы ли для них числа и что лежит в каждом столбике. Что из этих чисел сложить, решает сама
 *  карточка. */
import { barOf, barsOf, DAY, dayOf, HOUR, lives, MINUTE } from "../day.ts";
import type { Sliced } from "../shared.ts";
import { HISTORY, hopes } from "./forecast.ts";
import { type Pulse, type Row, SPAN, type Span } from "./pulse.ts";
import { digits, oldest, OWN, type View, viewOf } from "./span.ts";

export const QUARTER = 15 * MINUTE;
export const FOUR = 4 * HOUR;
/** Столбиков больше не разглядеть */
const MOST = 200;

/** Счётчики гостей пишутся сразу в минуты, часы и сутки: крупное деление равно сумме мелких, пока мелкие целы. Время пропадает
 *  у всех счётчиков разом, поэтому по гостям это видно и другим карточкам */
export const EVEN = ["land:", "guest:", "fresh:", "seen:", "pult", "who:"];

export type Kind = {
  /** Начала имён счётчиков карточки. rooms пишется всегда: по нему видно, что сервер работал */
  names: string[];
  /** По каким из них ещё сверяем, что мелкие числа целы, кроме EVEN */
  even?: string[];
  /** Деления графика, мелкие первыми */
  steps: number[];
};
/** Числа одной минуты, часа или суток по именам */
export type Of = ReadonlyMap<string, Row>;
/** Из чего сложен столбик, который начался в at. whole: целые сутки одной записью, иначе часы или минуты */
export type Slice = { at: number; whole: boolean; list: (readonly [at: number, of: Of])[] };

/** Числа по времени */
function table(pulse: Pulse, names: string[], span: Span, from: number, to: number) {
  const map = new Map<number, Map<string, Row>>();
  for (const r of pulse.read(span, from, names, to)) {
    let of = map.get(r.at);
    if (!of) map.set(r.at, (of = new Map()));
    of.set(r.name, r);
  }
  return map;
}
/** С какого времени числа целы: функция от деления. Минуты живут двое суток, часы сорок, но база, которой не хватило
 *  места, выбрасывает старую половину раньше. Поэтому смотрим на первую запись, которая осталась. Сутки обычно складываются
 *  из своих часов, а час из минут. Не складываются: начало пропало, и целое идёт только с этой записи */
function aliveFrom(pulse: Pulse, { even = [] }: Kind, now: number) {
  const since = (step: number, known: number) => {
    const [span, above, big] = step < HOUR ? [SPAN.minute, SPAN.hour, HOUR] : [SPAN.hour, SPAN.day, DAY];
    const old = Math.max(now - lives(step), known);
    const first = pulse.first("", span, old);
    if (first === null) return old;
    const start = barOf(first, big);
    if (start < old) return old; // срок вышел, а не место
    const sums = (x: Span) => {
      const map = new Map<string, number>();
      for (const r of pulse.read(x, start, [...EVEN, ...even], start + big))
        map.set(r.name, (map.get(r.name) ?? 0) + r.sum);
      return map;
    };
    const parts = sums(span);
    if ([...sums(above)].some(([name, n]) => parts.get(name) !== n)) return first;
    // Раньше что-то было, а мелких чисел о нём нет. Не было ничего: сервер молчал, и терять нечего
    return pulse.first("", above, old)! < start ? start : old;
  };
  // Мелкое без крупного сверить не с чем: минуты верны, пока целы часы, а часы, пока есть их сутки
  const hours = since(HOUR, pulse.first() ?? 0);
  let minutes: number | undefined;
  return (step: number) =>
    step >= DAY ? oldest(now) : step >= HOUR ? hours : (minutes ??= since(step, Math.max(pulse.lost, hours)));
}
const ceil = (at: number, step: number) => barOf(at - 1, step) + step;

/** Самые первые сутки начали считать не с утра: с какого часа. Часов уже нет: не знаем, null */
function startOf(pulse: Pulse, day: number, alive: number) {
  if (day !== pulse.first()) return day;
  const hour = day < alive ? null : pulse.first("", SPAN.hour, day);
  return hour !== null && hour < day + DAY ? hour : null;
}
/** С какого часа вообще есть числа */
const sinceOf = (pulse: Pulse, alive: number) => {
  const first = pulse.first();
  return first === null ? null : (startOf(pulse, first, alive) ?? first);
};

/** Какое деление подходит сроку такой длины, если хозяин своего не выбрал */
const suits = (long: number) => (long <= 6 * HOUR ? QUARTER : long <= 3 * DAY ? HOUR : long <= 10 * DAY ? FOUR : DAY);

/** Срок, деления и столбики одной карточки. wanted: деление, которое выбрал хозяин. Нет или этому сроку не подходит:
 *  обычное. all: нужна вся лента, сколько бы столбиков в ней ни было */
export function cut(pulse: Pulse, kind: Kind, asked: View, now: number, wanted?: number, all = false) {
  const { span, to, past } = asked;
  const { names } = kind;
  const own = span === OWN;
  const single = !own && (past || span === "day");
  /** Самые первые сутки, о которых есть числа. 7 и 30 дней раньше них не начинаем: там было бы пусто */
  const first = pulse.first();
  const from = own || single ? asked.from : Math.max(asked.from, Math.min(first ?? to, to - DAY));
  /** Сутки срока, у одних суток вместе с кануном */
  const days = table(pulse, names, SPAN.day, dayOf(from) - (single ? DAY : 0), to);
  const whole = aliveFrom(pulse, kind, now);
  const alive = whole(HOUR);
  const lasts = (step: number) => step >= DAY || from >= whole(step);
  /** Часы с a до b. Недосчитанных суток не рисуем */
  const hourly = (a: number, b: number) => (a >= alive ? table(pulse, names, SPAN.hour, a, b) : new Map<number, Of>());
  let read: Map<number, Of> | undefined;
  /** Часы всего срока. За 7 и 30 дней по суткам они не нужны, тогда и не читаем */
  const hours = () => (read ??= hourly(from, to));
  let recent: Map<number, Of> | undefined;

  /** Где кончится деление, начатое в t. То, что идёт сейчас, срок не обрезает */
  const end = (t: number, step: number) => Math.min(barOf(t, step) + step, past ? to : Infinity);
  const isDay = (t: number, step: number) => step === DAY && dayOf(t) === t && end(t, DAY) === t + DAY;
  /** Что лежит в столбиках. Сервер не работал: не ноль, а пропуск. Идущий прямо сейчас есть всегда */
  const slices = (step: number, starts: number[]): (Slice | null)[] => {
    const parts = new Map<number, Slice["list"]>();
    if (starts.some((t) => !isDay(t, step)))
      for (const x of step < HOUR ? table(pulse, names, SPAN.minute, from, to) : hours()) {
        const t = Math.max(from, barOf(x[0], step)); // первое обрезано началом срока
        const list = parts.get(t);
        if (list) list.push(x);
        else parts.set(t, [x]);
      }
    return starts.map((t) => {
      const day = isDay(t, step);
      const of = days.get(t);
      const list = day ? of && [[t, of] as const] : parts.get(t);
      if (list) return { at: t, whole: day, list };
      return !past && t <= now && end(t, step) > now ? { at: t, whole: day, list: [] } : null;
    });
  };

  // Деления: числа за весь срок целы, столбиков не слишком много и не один
  const fit = kind.steps.filter((s) => {
    const n = barsOf(from, to, s).length;
    return lasts(s) && (all || (n > 1 && n <= MOST));
  });
  const choose = () => {
    if (wanted && fit.includes(wanted)) return wanted;
    // Часы сегодняшних суток пропали: остаётся один столбик за сутки, он с числом сойдётся
    if (!own) return single && (past || lasts(HOUR)) ? HOUR : DAY;
    const best = Math.max(suits(to - from), kind.steps[0]!);
    if (fit.includes(best)) return best;
    // Один старый час или одни старые сутки: столбик будет один
    return fit.find((s) => s > best) ?? fit.at(-1) ?? (lasts(HOUR) ? HOUR : DAY);
  };
  const step = choose();
  const starts = single && past && !hours().size ? [] : barsOf(from, to, step).filter((t) => t <= now);
  const daily = slices(DAY, barsOf(from, to, DAY));
  const began = single ? startOf(pulse, from, alive) : from;

  return {
    from,
    to,
    past,
    single,
    days,
    hourly,
    /** Сутки, из которых складываются числа карточки. Пусто: в эти сутки сервер молчал */
    daily,
    bars: slices(step, starts),
    /** Сегодняшние сутки с шести утра и до сих пор */
    today: () => slices(DAY, [dayOf(now)])[0] ?? null,
    /** С какого часа считали эти сутки. null: не знаем */
    startOf: (day: number) => startOf(pulse, day, alive),
    sliced: {
      view: { span, from, to, past, empty: past && !daily.some(Boolean), first, began: began === from ? null : began },
      step,
      starts,
      steps: starts.length ? kind.steps.filter((s) => s === step || fit.includes(s)) : [],
    } satisfies Sliced,

    /** Прогноз по часам, от идущего и до шести утра. share: какая доля идущего часа прошла. of: число за час.
     *  null: срок кончился или прошлых суток мало */
    hopes(share: number, of: (x: Of, at: number) => number | null) {
      if (past || first === null) return null;
      // С каких суток часы есть с самого утра: неполные обманули бы прогноз
      const since = Math.max(startOf(pulse, first, alive) === first ? first : first + DAY, ceil(alive, DAY));
      const known = (recent ??= table(pulse, names, SPAN.hour, dayOf(now) - HISTORY * DAY, now + 1));
      return hopes(now, since, share, (at) => {
        const x = known.get(at);
        return x ? of(x, at) : null;
      });
    },
    /** Часы прогноза по столбикам: идущему и каждому следующему до шести утра. Деление мельче часа: ни одного */
    ahead(list: number[]) {
      const last = starts.at(-1);
      if (step < HOUR || last === undefined) return [];
      const hour = barOf(now, HOUR);
      return [last, ...barsOf(end(last, step), dayOf(now) + DAY, step)].map((t) =>
        list.filter((_, i) => hour + i * HOUR >= t && hour + i * HOUR < end(t, step)),
      );
    },
  };
}

/** Чем карточка отвечает на свои адреса. null: просят непонятное */
export function replies<C>(
  kind: Kind,
  count: (pulse: Pulse, asked: View, now: number, wanted?: number, all?: boolean) => C,
) {
  type Reply = (q: URLSearchParams, pulse: Pulse, now: number) => C | null;
  /** /admin/ИМЯ: свой срок и своё деление */
  const answer: Reply = (q, pulse, now) => {
    const alive = aliveFrom(pulse, kind, now)(HOUR);
    const view = viewOf(q, sinceOf(pulse, alive), alive, now);
    const step = q.has("step") ? digits(q.get("step")) : undefined;
    if (!view || (step !== undefined && !kind.steps.includes(step))) return null;
    return count(pulse, view, now, step);
  };
  /** /admin/ИМЯ/tape: все столбики этого деления, пока их числа целы. По ним хозяин тянет график */
  const tape: Reply = (q, pulse, now) => {
    const step = digits(q.get("step"));
    if (!kind.steps.includes(step)) return null;
    const to = barOf(now, HOUR) + HOUR;
    const alive = aliveFrom(pulse, kind, now);
    // Недосчитанный столбик на краю не берём. Период стоит по часам, поэтому и четверти начинаем с часа
    const since = sinceOf(pulse, alive(HOUR)) ?? to;
    const from = Math.min(to - HOUR, Math.max(ceil(alive(step), Math.max(step, HOUR)), since));
    return count(pulse, { span: OWN, from, to, past: false }, now, step, true);
  };
  return { answer, tape };
}
