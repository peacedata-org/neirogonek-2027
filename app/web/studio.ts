/** Карточка «Студия»: сколько вечеров и мест было занято разом. Период, деления и мышь общие, card.ts. Считает
 *  server/studio.ts */
import type { AdminData, StudioCard } from "../shared.ts";
import { key, num, put, stat, stats } from "./admin.ts";
import { periodCard } from "./card.ts";

function paint({ crowd, evenings, refused, minutes, forecast }: StudioCard, { limit }: AdminData) {
  key("studio", refused ? `не пустили ${num(refused)}` : `пик ${num(crowd)} из ${num(limit)}`, refused ? "bad" : "");
  // Прогноз по местам: пунктиром на графике, а главное число рядом с нынешним пиком
  const most = forecast?.most ?? 0;
  put(
    "studio-sum",
    stats(
      stat("Пик вечеров", num(evenings)),
      stat("Пик мест", num(crowd), `из ${num(limit)}${most > crowd ? `, к 6:00 ≈ ${num(most)}` : ""}`),
      stat("Не пустили", num(refused), "", refused ? "bad" : ""),
      stat("Эфир шёл", minutes < 120 ? `${num(minutes)} мин` : `${num(minutes / 60)} ч`),
    ),
  );
}

periodCard<StudioCard>({
  name: "studio",
  whose: "студии",
  about: "Наибольшее число занятых мест по времени",
  of: (d) => d.studio,
  paint,
  rows: [{ kind: "area", name: "Занято мест", color: "--ink" }],
  lines: (d) => [d.peak],
  hopes: (d) => d.forecast?.bars.map((n) => [n]) ?? null,
  limit: (d) => ({ name: "Предел", value: d.limit }),
});
