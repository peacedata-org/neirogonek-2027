/** Зрители страницы хозяина: на скольких экранах включили эфир и что было дальше. Каждый шаг записан на тот час, когда вечер
 *  открыли, и только по часам и суткам: минут у зрителей нет. */
import { DAY, dayFrom, HOUR } from "../day.ts";
import type { WayCard } from "../shared.ts";
import { cut, FOUR, type Kind, type Of, replies, type Slice } from "./card.ts";
import { add, grown, passed, range } from "./forecast.ts";
import { LISTENED, type Pulse } from "./pulse.ts";
import type { View } from "./span.ts";

const KINDS = ["tv", "pc", "phone"] as const;
const STEPS = ["open", "pair", "on", ...LISTENED.map(String), "back"];
/** С этих суток видно, кто вернулся. Раньше вечер на другой день просто не считали */
const RETURNS = dayFrom("2026-12-28")!;
const KIND: Kind = { names: ["rooms", "way:"], even: ["way:"], steps: [HOUR, FOUR, DAY] };

/** Что просят и чем отвечаем, описано у cut в card.ts */
export function viewers(pulse: Pulse, asked: View, now: number, wanted?: number, all = false): WayCard {
  const at = cut(pulse, KIND, asked, now, wanted, all);
  const { from, to } = at;
  const get = (of: Of, step: string, kinds: readonly string[] = KINDS) =>
    add(kinds.map((k) => of.get(`way:${step}:${k}`)?.sum ?? 0));
  const count = (list: (Slice | null)[], step: string, kinds?: readonly string[]) =>
    add(list.flatMap((x) => (x ? x.list.map(([, of]) => get(of, step, kinds)) : [])));
  const kind = (k: string) => STEPS.map((step) => count(at.daily, step, [k]));
  const line = (step: string) => at.bars.map((x) => x && count([x], step));
  const [on, pair] = [line("on"), line("pair")];

  const forecast = (): WayCard["forecast"] => {
    const [come, hold] = [at.hopes(passed(now), (of) => get(of, "on")), at.hopes(passed(now), (of) => get(of, "pair"))];
    if (!come || !hold) return null;
    const have = pair.at(-1) ?? 0;
    const viewers = grown(at.ahead(come), on.at(-1) ?? 0);
    const pults = grown(at.ahead(hold), have);
    return {
      on: range(count([at.today()], "on"), add(come)),
      // Телефон подключают и к вечеру, который так и не включили. Ждать таких заранее нечего, а кто уже есть, тот есть
      bars: viewers.map((n, i) => [n, Math.max(i ? 0 : have, Math.min(n, pults[i]!))]),
    };
  };

  return {
    ...at.sliced,
    kinds: { tv: kind("tv"), pc: kind("pc"), phone: kind("phone") },
    returns: from >= RETURNS ? from : to > RETURNS ? RETURNS : null,
    on,
    pair,
    forecast: forecast(),
  };
}

/** Ответы на /admin/ways и /admin/ways/tape */
export const { answer, tape } = replies(KIND, viewers);
