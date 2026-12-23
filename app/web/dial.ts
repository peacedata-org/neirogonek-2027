/** Часы на заставке «На ТВ»: слева сколько до Нового года, справа циферблат. Вид как у настроечной таблицы. */
import { $ } from "./dom.ts";
import { local } from "./zone.ts";

const INK = "#17241f";
const ring = (x: number) =>
  `<circle cx="${x}" cy="190" r="152" fill="#eadfb8"/><circle cx="${x}" cy="190" r="146" fill="none" stroke="${INK}" stroke-width="8"/>`;
const marks = Array.from({ length: 60 }, (_, i) => {
  const hour = i % 5 === 0;
  return `<path d="M0-134v${hour ? 20 : 8}" stroke-width="${hour ? 8 : 3}" transform="rotate(${i * 6})"/>`;
}).join("");
const face = `<g transform="translate(1410 190)"><g stroke="${INK}">${marks}</g><g stroke="${INK}" stroke-linecap="round"><path d="M0 16V-68" stroke-width="15"/><path d="M0 20V-106" stroke-width="9"/></g><path d="M0 28V-116" stroke="#c3222f" stroke-width="4" stroke-linecap="round"/><circle r="11" fill="${INK}"/><circle r="4" fill="#eadfb8"/></g>`;
const line = (y: number, size: number) =>
  `<text x="190" y="${y}" font-size="${size}" font-weight="700" text-anchor="middle" fill="${INK}"></text>`;

const box = $("dial");
box.innerHTML = ring(190) + ring(1410) + face + line(140, 26) + line(206, 62) + line(256, 38);
const [hour, minute] = box.querySelectorAll("g > g:nth-child(2) > path");
const second = box.querySelector("g > path:nth-child(3)")!;
const texts = box.querySelectorAll("text");

/** Крупная строка и мелкая под ней */
export function remains(d: Date): [title: string, big: string, small: string] {
  if (d.getMonth() === 0 && d.getDate() < 15) return ["С Новым", String(d.getFullYear()), "годом!"];
  const all = Math.ceil((new Date(d.getFullYear() + 1, 0, 1).getTime() - d.getTime()) / 1000);
  const days = Math.floor(all / 86_400);
  const hours = Math.floor(all / 3600) % 24;
  const minutes = Math.floor(all / 60) % 60;
  const title = "До Нового года";
  if (days) return [title, `${days} дн.`, `${hours} ч ${minutes} мин`];
  if (hours) return [title, `${hours} ч`, `${minutes} мин`];
  return [title, `${minutes}:${String(all % 60).padStart(2, "0")}`, minutes ? "минут" : "секунд"];
}
export function drawDial() {
  const d = local();
  const [h, m, s] = [d.getHours(), d.getMinutes(), d.getSeconds()];
  hour!.setAttribute("transform", `rotate(${(h % 12) * 30 + m / 2})`);
  minute!.setAttribute("transform", `rotate(${m * 6 + s / 10})`);
  second.setAttribute("transform", `rotate(${s * 6})`);
  remains(d).forEach((text, i) => {
    if (texts[i]!.textContent !== text) texts[i]!.textContent = text;
  });
}
