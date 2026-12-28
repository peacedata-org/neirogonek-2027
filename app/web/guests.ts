/** Карточка «Гости»: сколько пришло и кто они. Период, деления и мышь общие, card.ts. Считает server/guests.ts */
import { DAY, dayFrom, HOUR } from "../day.ts";
import type { GuestCard } from "../shared.ts";
import { clock, date, many, num, put, split } from "./admin.ts";
import { periodCard, tonight } from "./card.ts";
import { make } from "./chart.ts";

/** Кто был: одно число и три разных его деления. Чего о старых днях не знаем, того не показываем или так и называем */
function paint(d: GuestCard) {
  const { people: p, before, view, forecast } = d;
  const own = view.span === "own";
  const single = view.span === "day" || dayFrom(view.span) !== null;
  const old = p.guests - p.known;
  const hours = (view.to - view.from) / HOUR;
  const long =
    hours > 48 && hours % 24 === 0 ? many(hours / 24, "день", "дня", "дней") : many(hours, "час", "часа", "часов");
  const notes = [
    own ? `за ${long}` : single ? "" : `за ${many(p.days, "день", "дня", "дней")}`,
    (own || single) && p.guests && !p.known ? "примерно" : "",
    before ? `накануне ${num(before.guests)}${before.began ? ` с ${clock(before.began)}` : ""}` : "",
  ];
  const pult =
    p.since === null ? "Держали пульт" : `Пульт с ${view.to - view.from <= DAY ? clock(p.since) : date(p.since)}`;
  const known = !!p.known || !p.guests;
  put(
    "guests-sum",
    make(
      "p",
      "total",
      "",
      make("b", "", num(p.guests)),
      make("span", "", notes.filter(Boolean).join(", ")),
      ...(forecast ? [tonight(forecast.guests)] : []),
    ),
    split([
      { name: "Смотрели", n: p.watched },
      { name: "от 5 минут", n: p.stayed, under: true },
      ...(known ? [{ name: pult, n: p.pults }] : []),
      { name: "Заглянули", n: p.looked },
    ]),
    split([
      { name: "Телевизоры", n: p.kinds.tv },
      { name: "Компьютеры", n: p.kinds.pc },
      { name: "Телефоны", n: p.kinds.phone },
    ]),
    ...(known
      ? [
          split([
            { name: "Впервые", n: p.fresh },
            { name: "Вернулись", n: p.known - p.fresh },
            ...(old ? [{ name: "Неизвестно", n: old }] : []),
          ]),
        ]
      : []),
  );
}

periodCard<GuestCard>({
  name: "guests",
  whose: "гостей",
  about: "Гости и те, кто смотрел, по времени",
  of: (d) => d,
  paint,
  // Цвета как в «Сколько людей»: там серым «Пришли», это те же гости, а зелёным «Эфир»
  rows: [
    { kind: "bar", name: "Гости", color: "--dim" },
    { kind: "bar", name: "Смотрели", color: "--s3" },
  ],
  lines: (d) => [d.guests, d.watched],
  hopes: (d) => d.forecast?.bars ?? null,
  rough: (d) => d.rough,
});
