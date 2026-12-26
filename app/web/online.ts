/** График «Сколько людей»: время тянут пальцем или мышью, сближают щипком или колесом. Деления свои, рисует graph.ts. */
import { lives, MINUTE } from "../day.ts";
import type { Moment } from "../shared.ts";
import { $, all } from "./dom.ts";
import { Graph } from "./graph.ts";

const FRESH = 20_000;
const AGAIN = 3000;
/** Сколько делений видно сначала */
const VIEW = 120;
const LINES = [
  ["Всего", "--ink"],
  ["Лендинг", "--s2"],
  ["Эфир", "--s3"],
  ["Пульты", "--s1"],
  ["Пришли", "--dim"],
] as const;
const num = (x: number) => Math.round(x).toLocaleString("ru");
const graph = new Graph(true);
$("online").append(graph.root);

let step = 5 * MINUTE;
try {
  const kept = Number(sessionStorage.getItem("step"));
  if (document.querySelector(`[data-step="${kept}"]`)) step = kept;
} catch {
  // память закрыта: начнём с пяти минут
}
/** Какое деление нарисовано. Ответ мог ещё не прийти, тогда оно не то, что выбрали */
let drawn = 0;
let points = new Map<number, Moment>();
let asked = 0;
/** Когда спрашивать снова */
let next = 0;
let busy = false;

/** Все деления подряд. Сервер молчал: там пустое место, иначе время до и после склеилось бы */
function fill() {
  const known = [...points.keys()];
  const starts: number[] = [];
  for (let at = known[0] ?? 0; at <= (known.at(-1) ?? -1); at += drawn) starts.push(at);
  graph.set({
    about: "Сколько людей было на сайте разом и сколько пришло",
    starts,
    step: drawn,
    rows: LINES.map(([name, color], i) => ({
      name,
      color,
      kind: !i ? "area" : i < 4 ? "line" : "bar",
      pane: i < 4 ? 0 : 1,
      values: starts.map((at) => points.get(at)?.[i + 1] ?? null),
    })),
    format: num,
    whole: true,
  });
}
/** Целиком при смене деления, дальше только хвост. Дописали справа: место, куда хозяин долистал, библиотека держит сама */
async function load() {
  busy = true;
  const mine = ++asked;
  const whole = drawn !== step || !points.size;
  const last = whole ? 0 : [...points.keys()].at(-1)!;
  const list = await fetch(`/admin/online?step=${step}&since=${last}`, { signal: AbortSignal.timeout(9000) })
    .then((r) => (r.ok ? (r.json() as Promise<Moment[]>) : null))
    .catch(() => null);
  if (mine !== asked) return; // уже выбрали другое деление
  busy = false;
  next = Date.now() + (list ? FRESH : AGAIN);
  if (!list) return;
  if (whole) {
    points = new Map();
    drawn = step;
  }
  for (const p of list) points.set(p[0], p);
  // Страница открыта неделями, а сервер старое уже забыл: забываем и мы
  const edge = ([...points.keys()].at(-1) ?? 0) - lives(step);
  for (const at of points.keys()) if (at < edge) points.delete(at);
  fill();
  if (whole) graph.view(VIEW);
}
function mark() {
  for (const b of all("[data-step]")) b.setAttribute("aria-pressed", String(Number(b.dataset.step) === step));
}
for (const b of all("[data-step]"))
  b.onclick = () => {
    step = Number(b.dataset.step);
    try {
      sessionStorage.setItem("step", String(step));
    } catch {
      // память закрыта
    }
    mark();
    // Нажали на то же деление: вернулись к последним числам
    if (step === drawn) graph.toEnd();
    void load();
  };
mark();

/** Зовут, когда со связи пришли свежие числа. Чаще раза в двадцать секунд не спрашиваем, после неудачи через три */
export function freshen() {
  if (!busy && Date.now() >= next) void load();
}
