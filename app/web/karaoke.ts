/** Слова песни: строки мягко поднимаются снизу вверх. */
import type { Line } from "../shared.ts";
import { $ } from "./dom.ts";

export type Shown = { cur: number; next: number; soon: boolean; count: number };

/** После такой паузы перед строкой идёт отсчёт 3, 2, 1 */
const PAUSE = 5;

const NOTHING: Shown = { cur: -1, next: -1, soon: false, count: 0 };

/** Какие строки показывать в момент t. soon: строка ещё не началась, готовимся петь. */
export function pick(lines: Line[], t: number): Shown {
  let i = -1;
  while (i + 1 < lines.length && lines[i + 1]!.start <= t) i++;
  const now = lines[i];
  const next = lines[i + 1];
  if (now && t < now.end + 0.5) return { cur: i, next: next && next.start - t < 6 ? i + 1 : -1, soon: false, count: 0 };
  if (next && next.start - t < 3) {
    const after = lines[i + 2];
    const count = next.start - (now?.end ?? 0) >= PAUSE ? Math.ceil(next.start - t) : 0;
    return { cur: i + 1, next: after && after.start - next.end < 4 ? i + 2 : -1, soon: true, count };
  }
  return NOTHING;
}

const box = $("kar");
let lines: Line[] = [];
let shown = "";
const rows = new Map<number, HTMLElement>();

export function setLines(next: Line[]) {
  lines = next;
  shown = "";
  rows.clear();
  box.textContent = "";
}

function row(i: number) {
  let e = rows.get(i);
  if (!e) {
    e = document.createElement("div");
    e.textContent = lines[i]!.text;
    box.append(e);
    rows.set(i, e);
    e.getBoundingClientRect(); // чтобы строка въехала, а не появилась сразу на месте
  }
  return e;
}

const digit = $("count");
function drawCount(n: number) {
  digit.textContent = n ? String(n) : "";
  if (!n) return;
  // Перезапуск анимации: каждая цифра подпрыгивает
  digit.classList.remove("pop");
  digit.getBoundingClientRect();
  digit.classList.add("pop");
}

export function drawKaraoke(t: number | null) {
  const p = t === null ? NOTHING : pick(lines, t);
  const key = `${p.cur} ${p.next} ${p.soon} ${p.count}`;
  if (key === shown) return;
  shown = key;
  drawCount(p.count);
  $("tv").classList.toggle("sung", p.cur >= 0);
  const below = p.next >= 0 ? row(p.next) : null;
  if (below) {
    below.className = "next";
    below.style.setProperty("--y", "0px");
  }
  if (p.cur >= 0) {
    const e = row(p.cur);
    e.className = p.soon ? "soon" : "cur";
    const under = below ? below.offsetHeight * 0.68 : 0;
    e.style.setProperty("--y", `${-under}px`);
    digit.style.setProperty("--over", `${e.offsetHeight + under}px`); // на телефоне отсчёт стоит прямо над строкой
  }
  for (const [i, e] of rows) {
    if (i === p.cur || i === p.next || e.className === "past") continue;
    e.className = "past";
    setTimeout(() => {
      if (e.className !== "past") return;
      e.remove();
      if (rows.get(i) === e) rows.delete(i);
    }, 600);
  }
}
