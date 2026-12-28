/** Гости страницы хозяина: сколько пришло, кто они, столбики по времени и прогноз. Сутки, 7 и 30 дней и свой период
 *  считает одно место, поэтому один и тот же день даёт одни и те же числа, как бы его ни выбрали. */
import { DAY, dayOf, HOUR } from "../day.ts";
import type { AdminData, GuestCard } from "../shared.ts";
import { cut, EVEN, FOUR, type Kind, type Of, QUARTER, replies, type Slice } from "./card.ts";
import { add, grown, passed, range } from "./forecast.ts";
import type { Pulse } from "./pulse.ts";
import type { View } from "./span.ts";

const KINDS = ["tv", "pc", "phone"] as const;
const KIND: Kind = { names: ["rooms", "way:on:", "way:5:", ...EVEN], steps: [QUARTER, HOUR, FOUR, DAY] };

/** Что просят и чем отвечаем, описано у cut в card.ts */
export function guests(pulse: Pulse, asked: View, now: number, wanted?: number, all = false): GuestCard {
  const at = cut(pulse, KIND, asked, now, wanted, all);
  const { from, single, days } = at;

  // Гостей считали трижды: вкладки лендинга (land), 25 декабря в 16:22 разные браузеры (guest), в 16:43 они же,
  // но каждый на одном месте (who). Складываем всё в один ряд здесь, при чтении, сами числа в базе не трогаем
  const turn = pulse.first("who:");
  const turning = turn === null ? null : at.hourly(turn, turn + DAY);
  /** С какого часа считаем разные браузеры. Часов уже нет: с каких суток */
  const edge = [...(turning ?? [])].find(([, of]) => [...of.keys()].some((x) => /^(guest|who):/.test(x)))?.[0] ?? turn;
  const each = (key: string) => KINDS.map((k) => `${key}:${k}`);
  /** Кто был за минуту, час или сутки t. known: о скольких знаем, впервые ли они и держали ли пульт */
  const cell = (t: number, of?: Of) => {
    const get = (...names: string[]) => names.reduce((s, x) => s + (of?.get(x)?.sum ?? 0), 0);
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
  const sum = (x: Who) => x.kinds.reduce((a, b) => a + b, 0);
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
    const watched = Math.min(x.watched, sum(x));
    const pults = Math.max(0, Math.min(x.pults, sum(x) - watched));
    return { ...x, watched, pults, stayed: Math.min(x.stayed, watched), fresh: Math.min(x.fresh, x.known) };
  };
  const cells = (list: Iterable<readonly [number, Of]>) => [...list].map(([t, of]) => cell(t, of));
  /** Целые сутки. Те, когда счёт сменился, складываем по часам */
  const full = (t: number) => tidy(t === turn && turning?.size ? merge(cells(turning)) : cell(t, days.get(t)));
  /** Столбик: целые сутки, их кусок или просто часы и минуты */
  const bar = (x: Slice | null, piece = false) => {
    if (!x) return null;
    if (x.whole) return full(x.at);
    const got = merge(cells(x.list));
    return piece ? tidy(got) : got;
  };

  // Кто был. Складываем по суткам: 7 и 30 дней и свой период это сумма, одного гостя в разные дни не узнать
  const there = at.daily.flatMap((x) => bar(x, true) ?? []);
  const x = merge(there);
  const total = sum(x);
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

  const { step } = at.sliced;
  const who = at.bars.map((y) => bar(y, step === DAY));

  /** Накануне: сколько было гостей и с какого часа, если считали не с утра */
  const compare = (): AdminData["before"] => {
    const day = from - DAY;
    if (!single || !days.has(day)) return null;
    const began = at.startOf(day);
    return { guests: sum(full(day)), began: began === day ? null : began };
  };

  const forecast = (): AdminData["forecast"] => {
    const [come, see] = [
      at.hopes(passed(now), (of, t) => sum(cell(t, of))),
      at.hopes(passed(now), (of, t) => cell(t, of).watched),
    ];
    if (!come || !see) return null;
    const last = who.at(-1);
    // Сколько ещё придёт, прибавляем к тому, что уже есть
    const [guests, watched] = [
      grown(at.ahead(come), last ? sum(last) : 0),
      grown(at.ahead(see.map((n, i) => Math.min(n, come[i]!))), last?.watched ?? 0),
    ];
    return {
      guests: range(sum(full(dayOf(now))), add(come)),
      bars: guests.map((n, i) => [n, watched[i]!]),
    };
  };

  return {
    ...at.sliced,
    before: compare(),
    people,
    guests: who.map((y) => y && sum(y)),
    watched: who.map((y) => y && y.watched),
    rough: who.map((y) => !!y?.rough),
    forecast: forecast(),
  };
}

/** Ответы на /admin/guests и /admin/guests/tape */
export const { answer, tape } = replies(KIND, guests);
