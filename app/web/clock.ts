import { fillClock } from "./air/snow-clock.ts";
import { $ } from "./dom.ts";
import { local } from "./zone.ts";

// На слабых ТВ плавное движение внутри SVG-маски слишком дорого. Хватает общего секундного тика.
export function drawClock() {
  if (!document.hidden) fillClock($("cl"), local());
}

/** Отсчёт до Нового года: каждые 15 минут, в последний час каждые 5. */
export function countdown(d = local()) {
  const minutes = Math.ceil((new Date(d.getFullYear() + 1, 0, 1).getTime() - d.getTime()) / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  const party = d.getMonth() === 0 && d.getDate() < 15;
  const left = `${days ? `${days} дн. ` : ""}${days || hours ? `${hours} ч ` : ""}${minutes % 60} мин`;
  return {
    title: party ? "" : "До Нового года",
    text: party ? "С Новым годом!" : left,
    due: d.getMinutes() % (minutes <= 60 ? 5 : 15) === 0 && d.getSeconds() < 14,
  };
}
