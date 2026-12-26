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
const READ = ["now:", "rooms", "evenings", ...CAME];

/** Наибольшее за каждое деление и сколько пришло. Сервер не работал: деления нет.
 *  since: только с этого времени, страница дозапрашивает хвост. null: такого деления нет */
export function online(pulse: Pulse, step: number, since: number, now: number): Moment[] | null {
  const span = STEPS.get(step);
  if (span === undefined) return null;
  const start = (at: number) => (step === DAY ? dayOf(at) : at - (at % step));
  const from = start(Math.max(since, now - KEEP[span]));
  const map = new Map<number, { came: number; rows: Map<string, Pick<Row, "n" | "max">> }>();
  for (const r of pulse.read(span, from, READ)) {
    const at = start(r.at);
    let cell = map.get(at);
    if (!cell) map.set(at, (cell = { came: 0, rows: new Map() }));
    if (CAME.some((p) => r.name.startsWith(p))) {
      cell.came += r.sum;
      continue;
    }
    const old = cell.rows.get(r.name);
    if (old) Object.assign(old, { n: old.n + r.n, max: Math.max(old.max, r.max) });
    else cell.rows.set(r.name, { n: r.n, max: r.max });
  }
  return [...map]
    .sort(([a], [b]) => a - b)
    .map(([at, { came, rows }]) => {
      const top = (name: string) => rows.get(name)?.max ?? null;
      const people = [top("now:all"), top("now:hello"), top("now:air"), top("now:pult")] as const;
      // Показания снимают вместе. Комнаты сняли чаще, чем людей: людей начали считать посреди этого деления или позже
      const times = (name: string) => rows.get(name)?.n ?? 0;
      if (times("now:all") >= times("rooms")) return [at, ...people, came];
      // До 26 декабря 2026 считали только комнаты: все и вечера. Пультов тогда не знали, а лендинг из двух пиков не вычесть:
      // они могли быть в разное время
      const more = (a: number | null, b: number | null) => (a === null || b === null ? (a ?? b) : Math.max(a, b));
      return [at, more(people[0], top("rooms")), people[1], more(people[2], top("evenings")), people[3], came];
    });
}
