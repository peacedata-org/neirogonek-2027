import { expect, test } from "vite-plus/test";
import { type News, Pace } from "../web/pace.ts";

/** Часы, которые двигаем сами, и песня, которая идёт */
function start(pos = 100) {
  let now = 1000;
  const pace = new Pace(() => now);
  const song: News = { n: 1, seek: 0, pos, going: true };
  pace.tell(song);
  const go = (s: number) => ((now += s), pace.get());
  const tell = (more: Partial<News>) => (pace.tell(Object.assign(song, more)), pace.get());
  return { pace, go, tell };
}
/** Самый большой шаг назад за эти секунды */
function worst(go: (s: number) => number, seconds: number) {
  let last = go(0);
  let back = 0;
  for (let k = 0; k < seconds * 10; k++) {
    const x = go(0.1);
    back = Math.max(back, last - x);
    last = x;
  }
  return back;
}

test("отчёт опоздал: назад не прыгаем, а сходимся за пять секунд", () => {
  const { go, tell } = start();
  go(5);
  expect(tell({ pos: 103 })).toBeCloseTo(105);
  expect(worst(go, 5)).toBe(0);
  expect(go(0)).toBeCloseTo(108);
});
test("экран впереди: догоняем без прыжка", () => {
  const { go, tell } = start();
  go(5);
  expect(tell({ pos: 107 })).toBeCloseTo(105);
  expect(go(5)).toBeCloseTo(112);
});
test("разошлись сильно: верим экрану сразу", () => {
  const { go, tell } = start();
  go(5);
  expect(tell({ pos: 102 })).toBeCloseTo(102);
});
test("чужое нажатие приносит старую секунду: время идёт как шло", () => {
  const { go, tell } = start();
  go(4);
  expect(tell({})).toBeCloseTo(104);
  expect(go(1)).toBeCloseTo(105);
});
test("после обрыва состояние приносит секунду из прошлого отчёта: назад не идём", () => {
  const { go, tell } = start();
  go(7);
  expect(tell({ pos: 103, old: true })).toBeCloseTo(107);
  expect(tell({ pos: 111, old: true })).toBeCloseTo(111);
});
test("новостей нет: считаем восемь секунд и встаём", () => {
  const { go, tell } = start();
  expect(go(20)).toBeCloseTo(108);
  expect(tell({})).toBeCloseTo(108);
  expect(tell({ pos: 120 })).toBeCloseTo(120);
});
test("экран встал: стоим и мы, потом с того же места", () => {
  const { go, tell } = start();
  go(5);
  expect(tell({ pos: 103.5, going: false })).toBeCloseTo(105);
  expect(go(30)).toBeCloseTo(105);
  tell({ going: true });
  expect(go(1)).toBeCloseTo(106);
});
test("пауза и снова: стоявшие секунды не считаем", () => {
  const { go, tell } = start();
  go(2);
  tell({ going: false });
  go(60);
  tell({ going: true });
  expect(go(1)).toBeCloseTo(103);
});
test("новая песня и чужая перемотка ставятся сразу", () => {
  const { go, tell } = start();
  go(2);
  expect(tell({ seek: 1, pos: 101 })).toBeCloseTo(101);
  expect(tell({ n: 2, pos: 0 })).toBeCloseTo(0);
});
test("своя перемотка: старые отчёты в пути нас не сбивают", () => {
  const { pace, go, tell } = start();
  pace.set(150);
  go(1);
  expect(tell({ pos: 101 })).toBeCloseTo(151);
  go(1);
  expect(tell({ seek: 1, pos: 150 })).toBeCloseTo(152);
  pace.free();
  expect(pace.get()).toBeCloseTo(152);
  expect(worst(go, 5)).toBe(0);
  expect(go(0)).toBeCloseTo(155);
});
test("своя перемотка не дошла: возвращаемся к экрану", () => {
  const { pace, go, tell } = start();
  pace.set(150);
  go(5);
  tell({ pos: 105 });
  pace.free();
  expect(pace.get()).toBeCloseTo(105);
});
test("перемотали, а тут новая песня: берём её время", () => {
  const { pace, tell } = start();
  pace.set(150);
  expect(tell({ n: 2, pos: 0 })).toBeCloseTo(0);
  pace.free();
  expect(pace.get()).toBeCloseTo(0);
});
