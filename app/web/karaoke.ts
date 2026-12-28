/** Слова песни: строки мягко поднимаются снизу вверх. */
import type { Line } from "../shared.ts";
import { $ } from "./dom.ts";

export type Shown = { cur: number; next: number; soon: boolean; count: number };

/** После такой паузы перед строкой идёт отсчёт 3, 2, 1 */
const PAUSE = 5;

const NOTHING: Shown = { cur: -1, next: -1, soon: false, count: 0 };

/** Какие строки показывать в момент t. soon: строка ещё не началась, готовимся петь. */
export function pick(lines: Line[], t: number, from = -1): Shown {
  // Между тиками обычно остаёмся на той же строке. После перемотки назад ищем с начала.
  let i = from >= 0 && lines[from]!.start <= t ? from : -1;
  while (i + 1 < lines.length && lines[i + 1]!.start <= t) i++;
  const now = lines[i];
  const next = lines[i + 1];
  if (now && t < now.end + 0.5) {
    // Уже показанную перед вступлением вторую строку не убираем в начале длинной первой.
    const below = next && (next.start - now.end < 4 || next.start - t < 6);
    return { cur: i, next: below ? i + 1 : -1, soon: false, count: 0 };
  }
  if (next && next.start - t < 3) {
    const after = lines[i + 2];
    const count = next.start - (now?.end ?? 0) >= PAUSE ? Math.ceil(next.start - t) : 0;
    return { cur: i + 1, next: after && after.start - next.end < 4 ? i + 2 : -1, soon: true, count };
  }
  return NOTHING;
}

const box = $("kar");
let lines: Line[] = [];
let shown: Shown | null = null;
const rows = new Map<number, HTMLElement>();

export function setLines(next: Line[]) {
  lines = next;
  shown = null;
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
  const prev = shown;
  // Пока идёт отсчёт, cur указывает на будущую строку.
  const from = prev ? prev.cur - (prev.soon ? 1 : 0) : -1;
  const p = t === null ? NOTHING : pick(lines, t, from);
  shown = p;
  if (p.count !== prev?.count) drawCount(p.count);
  if (prev && p.cur === prev.cur && p.next === prev.next && p.soon === prev.soon) return;
  $("tv").classList.toggle("sung", p.cur >= 0);
  const below = p.next >= 0 ? row(p.next) : null;
  const current = p.cur >= 0 ? row(p.cur) : null;
  // Обе строки уже в DOM. Одним расчётом раскладки фиксируем высоты и старт анимации.
  const under = below ? below.offsetHeight * 0.68 : 0;
  const height = current ? current.offsetHeight + under : 0;
  if (below) {
    below.className = "next";
    below.style.setProperty("--y", "0px");
  }
  if (current) {
    current.className = p.soon ? "soon" : "cur";
    current.style.setProperty("--y", `${-under}px`);
    digit.style.setProperty("--over", `${height}px`); // на телефоне отсчёт стоит прямо над строкой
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
