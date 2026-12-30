/** Карточка «Пауза между клипами», главная метрика эфира. Период, деления и мышь общие, card.ts. Меряет паузы экран
 *  (gap.ts), считает server/gaps.ts */
import type { GapCard } from "../shared.ts";
import { clock, date, hundred, none, num, put, sheet, stat, stats } from "./admin.ts";
import { periodCard } from "./card.ts";
import { make } from "./chart.ts";
import { $ } from "./dom.ts";

const sec = (x: number | null) =>
  x === null ? "…" : `${x < 10 ? x.toFixed(1).replace(".", ",").replace(",0", "") : num(x)} с`;
const share = (part: number, all: number) => (all ? `${Math.round((part / all) * 100)}%` : "…");

function paint({ n, kept, head, lost, talk, all, wait, longest, first, start, pages }: GapCard) {
  const often = ([usual, worst]: readonly [number | null, number | null]) =>
    `${sec(usual)}, каждая десятая дольше ${sec(worst)}`;
  put(
    "gaps-sum",
    make(
      "p",
      "total",
      "",
      make("b", "", sec(all[0])),
      make("span", "", n ? `обычно, каждая десятая дольше ${sec(all[1])}` : "пауз ещё не было"),
      ...(n ? [make("span", "ahead", `Из неё ждали сам клип: ${often(wait)}`)] : []),
    ),
    stats(
      stat("Смен песни", num(n), n ? `самая долгая ${sec(longest)}` : ""),
      stat("Клип был в запасе", share(kept, n), talk ? `опоздал под голос ${num(talk)}` : ""),
      stat("Начало было готово", share(head, n)),
      stat("Клип так и не пошёл", num(lost), lost ? share(lost, n) : "", lost ? "warn" : ""),
      stat("Первый клип", sec(start[0]), first ? `всего ${num(first)}, десятый дольше ${sec(start[1])}` : ""),
    ),
  );
  put(
    "gaps-pages",
    ...(pages.length
      ? [
          make("h3", "", "По версиям страницы"),
          sheet(
            ["", "Обычно", "Десятая", "Запас", "Простой"],
            pages.map((x) => [
              make(
                "div",
                "",
                x.version.split(" ")[0] || "неизвестная",
                make("em", "", `${x.since ? `с ${date(x.since)}, ${clock(x.since)}, ` : ""}смен ${num(x.n)}`),
              ),
              sec(x.all[0]),
              sec(x.all[1]),
              share(x.kept, x.n),
              hundred(x.idle),
            ]),
            "five",
          ),
        ]
      : [none("Меряет сам экран. Страницы, открытые до обновления, о паузах не говорят")]),
  );
}

periodCard<GapCard>({
  name: "gaps",
  whose: "пауз",
  about: "Пауза между клипами по времени: обычная и та, дольше которой каждая десятая",
  of: (d) => d.gaps,
  paint,
  rows: [
    { kind: "bar", name: "Каждая десятая дольше", color: "--s2" },
    { kind: "bar", name: "Обычно", color: "--s3" },
  ],
  lines: (d) => [d.worst, d.usual],
  format: sec,
});
$("gaps").append(Object.assign(make("div"), { id: "gaps-pages" }));
