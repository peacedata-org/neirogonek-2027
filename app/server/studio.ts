/** Студия страницы хозяина: сколько вечеров и мест было занято разом, скольких не пустили и сколько шёл эфир. */
import { DAY, HOUR } from "../day.ts";
import type { StudioCard } from "../shared.ts";
import { cut, FOUR, type Kind, QUARTER, replies, type Slice } from "./card.ts";
import { about } from "./forecast.ts";
import type { Pulse, Row } from "./pulse.ts";
import type { View } from "./span.ts";

const NAMES = ["rooms", "evenings", "full", "minutes"];
const KIND: Kind = { names: NAMES, even: NAMES, steps: [QUARTER, HOUR, FOUR, DAY] };

/** Что просят и чем отвечаем, описано у cut в card.ts */
export function studio(pulse: Pulse, asked: View, now: number, wanted?: number, all = false): StudioCard {
  const at = cut(pulse, KIND, asked, now, wanted, all);
  const rows = (list: (Slice | null)[], name: string): Row[] =>
    list.flatMap((x) => x?.list.flatMap(([, of]) => of.get(name) ?? []) ?? []);
  /** Показание снимают раз в десять секунд. Крупный столбик это наибольшее из мелких, а не сумма. Не снимали: null */
  const top = (list: (Slice | null)[], name: string) =>
    rows(list, name).reduce<number | null>((max, r) => Math.max(max ?? 0, r.max), null);
  const sum = (name: string) => rows(at.daily, name).reduce((s, r) => s + r.sum, 0);
  const peak = at.bars.map((x) => top([x], "rooms"));

  // Это пик часа, а не сумма, поэтому идущий час считаем целиком, сколько бы его ни прошло
  const list = at.hopes(0, (of) => of.get("rooms")?.max ?? null);
  const most = (x: number[]) => Math.max(0, ...x);

  return {
    ...at.sliced,
    crowd: top(at.daily, "rooms") ?? 0,
    evenings: top(at.daily, "evenings") ?? 0,
    refused: sum("full"),
    minutes: sum("minutes"),
    peak,
    forecast: list && {
      most: about(most(list)),
      bars: at.ahead(list).map((x, i) => about(most(x), i ? 0 : (peak.at(-1) ?? 0))),
    },
  };
}

/** Ответы на /admin/studio и /admin/studio/tape */
export const { answer, tape } = replies(KIND, studio);
