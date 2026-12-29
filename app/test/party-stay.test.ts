/** Какие кадры миссий и премии листаются сами, а какие ждут «Дальше». Сам таймер общий для всех передач, он в server/rooms.ts */
import { expect, it } from "vite-plus/test";
import { Party } from "../server/parts/party.ts";
import type { Slide } from "../shared.ts";

const NAMES = ["Вега", "Орион", "Лира"];
function fill() {
  const p = new Party({ random: Math.random, write: async () => null }, null);
  for (const name of NAMES) p.receive({ do: "add", name }, "phone");
  return p;
}
/** Время не задано: кадр уходит сам. Ноль: стоит, пока не нажмут */
const waits = (slides: Slide[]) => slides.map((s) => [s.title, s.stay]);

it("премия: номинация листается сама, а имя ждёт аплодисментов", () => {
  const p = fill();
  const [first] = p.view("phone").guests;
  p.receive({ do: "own", id: first!.id, title: "Королева шубы" }, "phone");
  const [opening, ...rest] = p.fresh("awards");
  expect(opening!.stay).toBe(0);
  const calls = rest.filter((s) => s.tag === "В номинации" || s.tag === "Специальная награда");
  const names = rest.filter((s) => !calls.includes(s));
  expect(calls).toHaveLength(NAMES.length + 1);
  expect(waits(calls)).toEqual(calls.map((s) => [s.title, undefined]));
  expect(waits(names)).toEqual([...NAMES, "Соня"].map((name) => [name, 0]));
});

it("миссии: задание ждёт ответа гостей, а имя листается само", () => {
  const p = fill();
  for (const { id } of p.view("phone").guests) p.receive({ do: "take", id }, "phone");
  const [opening, ...rest] = p.fresh("missions");
  const total = rest.pop()!;
  expect([opening!.stay, total.stay]).toEqual([0, 0]);
  const names = rest.filter((s) => NAMES.includes(s.title));
  const tasks = rest.filter((s) => !names.includes(s));
  expect(names).toHaveLength(NAMES.length);
  expect(waits(names)).toEqual(names.map((s) => [s.title, undefined]));
  expect(waits(tasks)).toEqual(tasks.map((s) => [s.title, 0]));
});
