/** Гости страницы хозяина: сколько пришло, кто они, столбики по времени и прогноз. Сутки, 7 и 30 дней и свой период
 *  считает одно место, поэтому один и тот же день даёт одни и те же числа, как бы его ни выбрали. */
import { barOf, barsOf, DAY, dayOf, HOUR, lives, MINUTE } from "../day.ts";
import type { AdminData, GuestCard } from "../shared.ts";
import { about, HISTORY, hopes, passed, range } from "./forecast.ts";
import { type Pulse, SPAN, type Span } from "./pulse.ts";
import { digits, oldest, OWN, type View, viewOf } from "./span.ts";

const KINDS = ["tv", "pc", "phone"] as const;
const QUARTER = 15 * MINUTE;
const FOUR = 4 * HOUR;
/** Деления графика */
const STEPS = [QUARTER, HOUR, FOUR, DAY];
/** Столбиков больше не разглядеть */
const MOST = 200;
/** Имена счётчиков, из которых складываются гости. rooms пишется всегда, по нему видно, что сервер работал */
const NAMES = ["rooms", "land:", "guest:", "fresh:", "seen:", "pult", "way:on:", "way:5:", "who:"];
/** Из них те, что пишутся сразу в минуты, часы и сутки: крупное деление равно сумме мелких, пока мелкие целы */
const EVEN = NAMES.filter((x) => x !== "rooms" && !x.startsWith("way:"));

/** Числа по времени: имя счётчика и сумма */
function table(pulse: Pulse, span: Span, from: number, to: number) {
  const map = new Map<number, Map<string, number>>();
  for (const { at, name, sum } of pulse.read(span, from, NAMES, to)) {
    let of = map.get(at);
    if (!of) map.set(at, (of = new Map()));
    of.set(name, sum);
  }
  return map;
}
/** С какого времени числа для этого деления целы. Минуты живут двое суток, часы сорок, но база, которой не хватило места,
 *  выбрасывает старую половину раньше. Поэтому смотрим на первую запись, которая осталась. Сутки обычно складываются из
 *  своих часов, а час из минут. Не складываются: начало пропало, и целое идёт только с этой записи */
export function aliveFrom(pulse: Pulse, step: number, now: number) {
  if (step >= DAY) return oldest(now);
  const [span, above, big] = step < HOUR ? [SPAN.minute, SPAN.hour, HOUR] : [SPAN.hour, SPAN.day, DAY];
  // Мелкое без крупного сверить не с чем: минуты верны, пока целы часы, а часы, пока есть их сутки
  const known = span === SPAN.minute ? Math.max(pulse.lost, aliveFrom(pulse, HOUR, now)) : (pulse.first() ?? 0);
  const old = Math.max(now - lives(step), known);
  const first = pulse.first("", span, old);
  if (first === null) return old;
  const start = barOf(first, big);
  if (start < old) return old; // срок вышел, а не место
  const sums = (x: Span) => {
    const map = new Map<string, number>();
    for (const r of pulse.read(x, start, EVEN, start + big)) map.set(r.name, (map.get(r.name) ?? 0) + r.sum);
    return map;
  };
  const parts = sums(span);
  if ([...sums(above)].some(([name, n]) => parts.get(name) !== n)) return first;
  // Раньше что-то было, а мелких чисел о нём нет. Не было ничего: сервер молчал, и терять нечего
  return pulse.first("", above, old)! < start ? start : old;
}
/** Часы срока. alive: с какого времени они целы, недосчитанных суток не рисуем */
const hourly = (pulse: Pulse, from: number, to: number, alive: number) =>
  from >= alive ? table(pulse, SPAN.hour, from, to) : new Map<number, Map<string, number>>();
const ceil = (at: number, step: number) => barOf(at - 1, step) + step;

/** Самые первые сутки начали считать не с утра: с какого часа. Часов уже нет: не знаем, null */
function startOf(pulse: Pulse, day: number, alive: number) {
  return day === pulse.first() ? ([...hourly(pulse, day, day + DAY, alive).keys()][0] ?? null) : day;
}

/** С каких суток часы есть с самого утра: неполные обманули бы прогноз. null: чисел ещё нет */
export function fullFrom(pulse: Pulse, now: number, alive = aliveFrom(pulse, HOUR, now)) {
  const first = pulse.first();
  if (first === null) return null;
  return Math.max(startOf(pulse, first, alive) === first ? first : first + DAY, ceil(alive, DAY));
}

/** Какое деление подходит сроку такой длины, если хозяин своего не выбрал */
const suits = (long: number) => (long <= 6 * HOUR ? QUARTER : long <= 3 * DAY ? HOUR : long <= 10 * DAY ? FOUR : DAY);

/** wanted: деление, которое выбрал хозяин. Нет или этому сроку не подходит: обычное. whole: нужна вся лента, сколько бы
 *  столбиков в ней ни было */
export function guests(pulse: Pulse, asked: View, now: number, wanted?: number, whole = false): GuestCard {
  const { span, to, past } = asked;
  const own = span === OWN;
  const single = !own && (past || span === "day");
  /** Самые первые сутки, о которых есть числа. 7 и 30 дней раньше них не начинаем: там было бы пусто */
  const first = pulse.first();
  const from = own || single ? asked.from : Math.max(asked.from, Math.min(first ?? to, to - DAY));
  const days = table(pulse, SPAN.day, dayOf(from) - (single ? DAY : 0), to);
  const [alive, minutes] = [HOUR, QUARTER].map((x) => aliveFrom(pulse, x, now)) as [number, number];
  const lasts = (step: number) => from >= (step < HOUR ? minutes : step < DAY ? alive : 0);

  // Гостей считали трижды: вкладки лендинга (land), 25 декабря в 16:22 разные браузеры (guest), в 16:43 они же,
  // но каждый на одном месте (who). Складываем всё в один ряд здесь, при чтении, сами числа в базе не трогаем
  const turn = pulse.first("who:");
  const turning = turn === null ? null : hourly(pulse, turn, turn + DAY, alive);
  /** С какого часа считаем разные браузеры. Часов уже нет: с каких суток */
  const edge = [...(turning ?? [])].find(([, of]) => [...of.keys()].some((x) => /^(guest|who):/.test(x)))?.[0] ?? turn;
  const each = (key: string) => KINDS.map((k) => `${key}:${k}`);
  /** Кто был за минуту, час или сутки t. known: о скольких знаем, впервые ли они и держали ли пульт */
  const cell = (t: number, of?: Map<string, number>) => {
    const get = (...names: string[]) => names.reduce((s, x) => s + (of?.get(x) ?? 0), 0);
    const rough = get(...each("land"));
    // Счётчики сменяли друг друга и разом не работали, поэтому гостей можно сложить даже внутри одного часа.
    // Вечера же считают до сих пор: в час, когда счёт сменился, берём большее из двух, а не сумму
    const either = (old: string, ...fresh: string[]) => {
      const was = get(...each(old));
      if (edge === null || t < edge) return was;
      return t === edge && rough ? Math.max(was, get(...fresh)) : get(...fresh);
    };
    return {
      kinds: KINDS.map((k) => get(`land:${k}`, `guest:${k}`, `who:guest:${k}`)),
      rough,
      known: get(...each("guest"), ...each("who:guest")),
      fresh: get(...each("fresh"), "who:fresh"),
      watched: either("way:on", ...each("seen:1"), "who:saw"),
      stayed: either("way:5", ...each("seen:5"), "who:stayed"),
      pults: get("pult", "who:pult"),
    };
  };
  type Who = ReturnType<typeof cell>;
  const all = (x: Who) => x.kinds.reduce((a, b) => a + b, 0);
  const merge = (list: Who[]) =>
    list.reduce(
      (a, b) => ({
        kinds: a.kinds.map((n, i) => n + b.kinds[i]!),
        rough: a.rough + b.rough,
        known: a.known + b.known,
        fresh: a.fresh + b.fresh,
        watched: a.watched + b.watched,
        stayed: a.stayed + b.stayed,
        pults: a.pults + b.pults,
      }),
      cell(0),
    );
  /** Держим числа в берегах: смотрели и пульты вместе не больше гостей, тогда «заглянули» это остаток и всё сходится.
   *  Прежний счёт был грубее. А в куске суток гость, что пришёл раньше, досмотрел уже сейчас: смотревших больше, чем пришло,
   *  и пульт его ушёл в минус, потому что он пересел смотреть */
  const tidy = (x: Who): Who => {
    const watched = Math.min(x.watched, all(x));
    const pults = Math.max(0, Math.min(x.pults, all(x) - watched));
    return { ...x, watched, pults, stayed: Math.min(x.stayed, watched), fresh: Math.min(x.fresh, x.known) };
  };
  const cells = (rows: Map<number, Map<string, number>>) => [...rows].map(([at, of]) => [at, cell(at, of)] as const);
  /** Целые сутки. Те, когда счёт сменился, складываем по часам */
  const full = (t: number) =>
    tidy(t === turn && turning?.size ? merge(cells(turning).map(([, x]) => x)) : cell(t, days.get(t)));
  /** Где кончится деление, начатое в t. То, что идёт сейчас, срок не обрезает */
  const end = (t: number, step: number) => Math.min(barOf(t, step) + step, past ? to : Infinity);
  /** Числа по делениям. Первое обрезано началом срока */
  const pile = (rows: Map<number, Map<string, number>>, step: number) => {
    const map = new Map<number, Who[]>();
    for (const [at, x] of cells(rows)) {
      const t = Math.max(from, barOf(at, step));
      const list = map.get(t);
      if (list) list.push(x);
      else map.set(t, [x]);
    }
    return map;
  };
  const hours = own || single || wanted ? hourly(pulse, from, to, alive) : new Map<number, Map<string, number>>();
  /** Столбики. Сервер не работал: не ноль, а пропуск. Идущий прямо сейчас есть всегда */
  const bars = (step: number, starts: number[]) => {
    const parts = pile(step < HOUR ? table(pulse, SPAN.minute, from, to) : hours, step);
    return starts.map((t) => {
      const going = !past && t <= now && end(t, step) > now;
      if (step === DAY && dayOf(t) === t && end(t, DAY) === t + DAY) return days.has(t) || going ? full(t) : null;
      const list = parts.get(t);
      if (!list) return going ? cell(0) : null;
      return step === DAY ? tidy(merge(list)) : merge(list);
    });
  };

  // Кто был. Складываем по суткам: 7 и 30 дней и свой период это сумма, одного гостя в разные дни не узнать
  const there = bars(DAY, barsOf(from, to, DAY)).filter((x) => x !== null);
  const x = merge(there);
  const total = all(x);
  const [tv, pc, phone] = x.kinds as [number, number, number];
  const people: AdminData["people"] = {
    days: single ? 1 : there.length,
    guests: total,
    kinds: { tv, pc, phone },
    known: x.known,
    since: edge !== null && x.rough && x.known && (turning?.size || !single) ? edge : null,
    fresh: x.fresh,
    watched: x.watched,
    stayed: x.stayed,
    pults: x.pults,
    looked: total - x.watched - x.pults,
  };

  // Деления: числа за весь срок целы, столбиков не слишком много и не один
  const steps = STEPS.filter((s) => {
    const n = barsOf(from, to, s).length;
    return lasts(s) && (whole || (n > 1 && n <= MOST));
  });
  // Часы сегодняшних суток пропали: остаётся один столбик за сутки, он с числом сойдётся
  const best = own ? suits(to - from) : single && (past || lasts(HOUR)) ? HOUR : DAY;
  const choose = () => {
    if (wanted && steps.includes(wanted)) return wanted;
    if (!own || steps.includes(best)) return best;
    // Один старый час или одни старые сутки: столбик будет один
    return steps.find((s) => s > best) ?? steps.at(-1) ?? (lasts(HOUR) ? HOUR : DAY);
  };
  const step = choose();
  const starts = single && past && !hours.size ? [] : barsOf(from, to, step).filter((t) => t <= now);
  const who = bars(step, starts);

  /** Накануне: сколько было гостей и с какого часа, если считали не с утра */
  const compare = (): AdminData["before"] => {
    const day = from - DAY;
    if (!single || !days.has(day)) return null;
    const began = startOf(pulse, day, alive);
    return { guests: all(full(day)), began: began === day ? null : began };
  };

  const forecast = (): AdminData["forecast"] => {
    const since = past ? null : fullFrom(pulse, now, alive);
    if (since === null) return null;
    const today = dayOf(now);
    const hour = barOf(now, HOUR);
    const known = new Map(cells(table(pulse, SPAN.hour, today - HISTORY * DAY, now + 1)));
    const count = (of: (x: Who) => number) =>
      hopes(now, since, passed(now), (at) => {
        const y = known.get(at);
        return y ? of(y) : null;
      });
    const [come, see] = [count(all), count((y) => y.watched)];
    if (!come || !see) return null;
    const both = [come, see.map((n, i) => Math.min(n, come[i]!))];
    /** Сколько ещё придёт с a до b. Прибавляем к тому, что уже есть */
    const rest = (list: number[], a: number, b: number) =>
      list.reduce((s, n, i) => (hour + i * HOUR >= a && hour + i * HOUR < b ? s + n : s), 0);
    const last = who.at(-1);
    const slots = barsOf(end(starts.at(-1)!, step), today + DAY, step);
    return {
      guests: range(all(full(today)), rest(come, hour, today + DAY)),
      bars:
        step < HOUR
          ? []
          : [starts.at(-1)!, ...slots].map((t, i) => {
              const have = !i && last ? [all(last), last.watched] : [0, 0];
              const [a, b] = both.map((list, k) => about(have[k]! + rest(list, t, end(t, step)), have[k]));
              return [a!, b!];
            }),
    };
  };

  const began = single ? startOf(pulse, from, alive) : from;
  return {
    view: { span, from, to, past, empty: past && !there.length, first, began: began === from ? null : began },
    before: compare(),
    people,
    guests: who.map((y) => y && all(y)),
    watched: who.map((y) => y && y.watched),
    rough: who.map((y) => !!y?.rough),
    step,
    starts,
    steps: starts.length ? STEPS.filter((s) => s === step || steps.includes(s)) : [],
    forecast: forecast(),
  };
}

/** С какого часа вообще есть числа */
const sinceOf = (pulse: Pulse, alive: number) => {
  const first = pulse.first();
  return first === null ? null : (startOf(pulse, first, alive) ?? first);
};
/** Ответ на /admin/guests. null: просят непонятное */
export function answer(q: URLSearchParams, pulse: Pulse, now: number): GuestCard | null {
  const alive = aliveFrom(pulse, HOUR, now);
  const view = viewOf(q, sinceOf(pulse, alive), alive, now);
  const step = q.has("step") ? digits(q.get("step")) : undefined;
  if (!view || (step !== undefined && !STEPS.includes(step))) return null;
  return guests(pulse, view, now, step);
}
/** Ответ на /admin/guests/tape: все столбики этого деления, пока их числа целы. По ним хозяин тянет график */
export function tape(q: URLSearchParams, pulse: Pulse, now: number): GuestCard | null {
  const step = digits(q.get("step"));
  if (!STEPS.includes(step)) return null;
  const to = barOf(now, HOUR) + HOUR;
  // Недосчитанный столбик на краю не берём. Период стоит по часам, поэтому и четверти начинаем с часа
  const since = sinceOf(pulse, aliveFrom(pulse, HOUR, now)) ?? to;
  const from = Math.min(to - HOUR, Math.max(ceil(aliveFrom(pulse, step, now), Math.max(step, HOUR)), since));
  return guests(pulse, { span: OWN, from, to, past: false }, now, step, true);
}
