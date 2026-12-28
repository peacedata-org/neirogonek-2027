/** Карточка «Зрители»: на скольких экранах включили эфир и что было дальше. Период, деления и мышь общие, card.ts. Считает
 *  server/viewers.ts */
import { HOUR } from "../day.ts";
import type { WayCard } from "../shared.ts";
import { add, date, key, num, put, sheet } from "./admin.ts";
import { periodCard, tonight } from "./card.ts";
import { make } from "./chart.ts";

/** Каждое число складывается из телевизоров, компьютеров и телефонов */
function paint({ kinds, returns, view, forecast }: WayCard) {
  const ways = [kinds.tv, kinds.pc, kinds.phone];
  const all = (i: number) => ways.map((w) => w[i]!);
  const step = (name: string | Node, i: number, known = true): [string | Node, ...string[]] => [
    name,
    ...[add(all(i)), ...all(i)].map((n) => (known ? num(n) : "—")),
  ];
  key("ways", num(add(all(2))));
  const returned = make("span", "", "вернулись");
  // Начали считать посреди срока: видно, с какого числа
  if (returns !== null && returns > view.from) returned.append(make("em", "", `с ${date(returns)}`));
  const table = sheet(
    ["", "Всего", "ТВ", "ПК", "Телефон"],
    [
      step("Включили", 2),
      step(returned, 6, returns !== null),
      step("5 минут", 3),
      step("30 минут", 4),
      step("Час", 5),
      step("С пультом", 1),
      step("Открыли", 0),
    ],
    Math.max(...all(0)) < 10_000 ? "five" : "five long",
  ) as HTMLTableElement;
  table.rows[1]!.className = "on";
  table.rows[2]!.className = "back";
  put("ways-sum", table, ...(forecast ? [make("p", "", "", tonight(forecast.on, "Включат "))] : []));
}

periodCard<WayCard>({
  name: "ways",
  whose: "зрителей",
  about: "На скольких экранах включили эфир и подключили пульт, по времени",
  least: HOUR, // минут у зрителей нет
  of: (d) => d.ways,
  paint,
  // Цвета те же, что у «Эфира» и «Пультов» в «Сколько людей»
  rows: [
    { kind: "bar", name: "Включили", color: "--s3" },
    { kind: "bar", name: "С пультом", color: "--s1" },
  ],
  lines: (d) => [d.on, d.pair],
  hopes: (d) => d.forecast?.bars ?? null,
});
