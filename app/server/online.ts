/** График «Сколько людей» на странице хозяина: кто был на сайте разом и сколько пришло. Делим время так, как попросили. */
import { DAY, dayOf, HOUR, MINUTE } from "../day.ts";
import type { Moment } from "../shared.ts";
import { KEEP, type Pulse, type Row, SPAN } from "./pulse.ts";

/** Деление графика, мс → из каких чисел собираем. Минуты живут двое суток, часы сорок дней, сутки больше года */
const STEPS = new Map([
  [MINUTE, SPAN.minute],
  [5 * MINUTE, SPAN.minute],
  [15 * MINUTE, SPAN.minute],
  [HOUR, SPAN.hour],
  [DAY, SPAN.day],
]);
/** Гостей считали по-разному, но никогда разом: складываем, как в period.ts */
const CAME = ["land:", "guest:", "who:guest:"];

/** Наибольшее за каждое деление и сколько пришло. Сервер не работал: деления нет.
 *  since: только с этого времени, страница дозапрашивает хвост. null: такого деления нет */
export function online(pulse: Pulse, step: number, since: number, now: number): Moment[] | null {
  const span = STEPS.get(step);
  if (span === undefined) return null;
  const start = (at: number) => (step === DAY ? dayOf(at) : at - (at % step));
  const from = start(Math.max(since, now - KEEP[span]));
  const map = new Map<number, Map<string, Row>>();
  for (const prefix of ["now:", "rooms", "evenings", ...CAME])
    for (const r of pulse.read(span, from, prefix)) {
      const at = start(r.at);
      const cell = map.get(at) ?? new Map<string, Row>();
      map.set(at, cell);
      const old = cell.get(r.name);
      cell.set(r.name, old ? { ...r, sum: old.sum + r.sum, n: old.n + r.n, max: Math.max(old.max, r.max) } : r);
    }
  return [...map]
    .sort(([a], [b]) => a - b)
    .map(([at, cell]) => {
      const top = (name: string) => cell.get(name)?.max ?? null;
      const came = [...cell.values()].reduce((n, r) => (CAME.some((p) => r.name.startsWith(p)) ? n + r.sum : n), 0);
      const people = [top("now:all"), top("now:hello"), top("now:air"), top("now:pult")] as const;
      // Показания снимают вместе. Комнаты сняли чаще, чем людей: людей начали считать посреди этого деления или позже
      const times = (name: string) => cell.get(name)?.n ?? 0;
      if (times("now:all") >= times("rooms")) return [at, ...people, came];
      // До 26 декабря 2026 считали только комнаты: вечера и пробы на лендинге. Пультов тогда не знали
      const [rooms, evenings] = [top("rooms"), top("evenings")];
      const hello = rooms === null || evenings === null ? null : Math.max(0, rooms - evenings);
      const more = (a: number | null, b: number | null) => (a === null || b === null ? (a ?? b) : Math.max(a, b));
      return [at, more(people[0], rooms), more(people[1], hello), more(people[2], evenings), people[3], came];
    });
}
