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
test("экран впереди: встаём рядом сразу", () => {
  const { go, tell } = start();
  go(5);
  expect(tell({ pos: 107 })).toBeCloseTo(107);
  expect(go(5)).toBeCloseTo(112);
});
test("вечер открылся кино: пока длины нет, время стоит, а первое место ставим сразу", () => {
  let now = 0;
  const pace = new Pace(() => now);
  pace.tell({ n: 1, seek: 0, pos: 0, going: false });
  now += 15;
  expect(pace.get()).toBe(0);
  pace.tell({ n: 1, seek: 0, pos: 6.7, going: true });
  expect(pace.get()).toBeCloseTo(6.7);
  now += 5;
  expect(pace.get()).toBeCloseTo(11.7);
});
test("долгая пауза в счёт не идёт: после неё с места в эфире", () => {
  const { go, tell } = start();
  tell({ going: false });
  go(60);
  expect(tell({ going: true, pos: 101 })).toBeCloseTo(101);
  expect(go(5)).toBeCloseTo(106);
});
test("разошлись сильно: верим экрану сразу", () => {
  const { go, tell } = start();
  go(5);
  expect(tell({ pos: 102 })).toBeCloseTo(102);
});
test("чужое нажатие приносит место песни на сейчас: время идёт как шло", () => {
  const { go, tell } = start();
  go(4);
  expect(tell({ pos: 103.8 })).toBeCloseTo(104);
  expect(tell({ pos: 103.8 })).toBeCloseTo(104);
  expect(go(5)).toBeCloseTo(108.8);
});
test("клип встал: место экрана ставим сразу, даже если оно позади", () => {
  const { go, tell } = start();
  go(7);
  expect(tell({ pos: 105, going: false })).toBeCloseTo(105);
  expect(go(30)).toBeCloseTo(105);
  expect(tell({ going: true })).toBeCloseTo(105);
  expect(go(1)).toBeCloseTo(106);
});
test("перемотали, а клип у экрана встал: ждём там же, где он", () => {
  const { pace, go, tell } = start();
  pace.set(150);
  go(3);
  tell({ seek: 1, pos: 150, going: false });
  pace.free();
  expect(pace.get()).toBeCloseTo(150);
  expect(go(3)).toBeCloseTo(150);
});
test("новостей нет: считаем восемь секунд и встаём", () => {
  const { go, tell } = start();
  expect(go(20)).toBeCloseTo(108);
  expect(tell({})).toBeCloseTo(108);
  expect(tell({ pos: 120 })).toBeCloseTo(120);
});
test("песня стоит: ровно то место, что в эфире, и потом с него же", () => {
  const { go, tell } = start();
  go(5);
  expect(tell({ pos: 103.5, going: false })).toBeCloseTo(103.5);
  expect(tell({ pos: 102 })).toBeCloseTo(102);
  expect(go(30)).toBeCloseTo(102);
  tell({ going: true });
  expect(go(1)).toBeCloseTo(103);
});
test("на паузе вторая перемотка не дошла: показываем первую", () => {
  const { pace, tell } = start(50);
  tell({ going: false });
  pace.set(65);
  pace.set(70);
  tell({ seek: 1, pos: 65 });
  expect(pace.get()).toBeCloseTo(70);
  pace.free();
  expect(pace.get()).toBeCloseTo(65);
});
test("пауза и снова: стоявшие секунды не считаем", () => {
  const { go, tell } = start();
  go(2);
  tell({ going: false, pos: 102 });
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
/** Нажали +15 трижды. Дорога в одну сторону road секунд, отчёты раз в пять. Сколько раз время шагнуло назад */
function road(way: number) {
  const { pace, go, tell } = start(5);
  let [last, back] = [0, 0];
  const run = (s: number) => {
    for (let k = 0; k < s * 10; k++) {
      const x = go(0.1);
      back = Math.max(back, last - x);
      last = x;
    }
  };
  for (let k = 0; k < 3; k++) pace.set(pace.get() + 15);
  expect(pace.get()).toBeCloseTo(50);
  last = pace.get();
  run(way);
  tell({ pos: 5 + way / 2 }); // отчёт, который вышел раньше нажатия
  run(way);
  for (let k = 1; k < 4; k++) {
    pace.tell({ n: 1, seek: k, pos: 5 + 15 * k, going: true });
    if (k === 3) pace.free();
    tell({ seek: k, pos: 5 + 15 * k });
  }
  for (const at of [1, 5, 10, 15]) {
    run(at === 1 ? 1 : at === 5 ? 4 : 5);
    tell({ pos: 50 + at });
  }
  run(5);
  return { back, off: last - 70 };
}
test("своя перемотка на плохой связи: экран тронулся позже нас, назад не прыгаем", () => {
  for (const way of [0.1, 1.2, 1.5, 3]) {
    const { back, off } = road(way);
    expect(back).toBe(0);
    expect(off).toBeCloseTo(0);
  }
});
test("ответ на перемотку потерялся: новость состарилась, учитываем и это", () => {
  const { pace, go, tell } = start();
  pace.set(150);
  go(1);
  tell({ seek: 1, pos: 150 });
  go(6);
  pace.free();
  expect(pace.get()).toBeCloseTo(157);
  expect(go(5)).toBeCloseTo(161);
});
test("перемотали сразу после чужой и дальней: верим экрану", () => {
  const { pace, go, tell } = start();
  pace.set(150);
  go(1);
  tell({ seek: 2, pos: 20 });
  pace.free();
  expect(pace.get()).toBeCloseTo(20);
});
test("своя перемотка не дошла: возвращаемся к экрану", () => {
  const { pace, go, tell } = start();
  pace.set(150);
  go(5);
  tell({ pos: 105 });
  pace.free();
  expect(pace.get()).toBeCloseTo(105);
});
test("перемотка на паузе не дошла: возвращаемся, хотя новостей не было", () => {
  const { pace, go, tell } = start(50);
  tell({ going: false });
  pace.set(95);
  go(8);
  pace.free();
  expect(pace.get()).toBeCloseTo(50);
  expect(go(120)).toBeCloseTo(50);
  pace.set(52);
  pace.free();
  expect(pace.get()).toBeCloseTo(50);
});
test("перемотка на ходу не дошла, новостей не было: песня тем временем шла", () => {
  const { pace, go } = start(50);
  pace.set(95);
  go(3);
  pace.free();
  expect(pace.get()).toBeCloseTo(53);
});
test("перемотали, а тут новая песня: берём её время", () => {
  const { pace, tell } = start();
  pace.set(150);
  expect(tell({ n: 2, pos: 0 })).toBeCloseTo(0);
  pace.free();
  expect(pace.get()).toBeCloseTo(0);
});
