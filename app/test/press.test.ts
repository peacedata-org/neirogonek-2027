import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import type { Command, ToServer, View } from "../shared.ts";

vi.stubGlobal("window", { addEventListener() {} });
vi.stubGlobal("matchMedia", () => ({ matches: true }));
const { mountPresses } = await import("../web/press.ts");

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const START = {
  on: true,
  paused: false,
  mode: "clip",
  panel: null,
  card: null,
  intro: false,
  n: 1,
  seek: 0,
  pos: 50,
  vol: 60,
  mute: false,
  song: { id: "a", moved: 0 },
  up: ["b", "c", "d", "e"],
  q: 0,
  loved: [],
  game: null,
  story: null,
} as unknown as View;
const with_ = (v: View, more: object) => ({ ...v, ...more }) as View;

/** Пульт на связи. old: сервер прежней версии, «did» не шлёт */
function phone(old = false) {
  let view = START;
  let missed = 0;
  let alive = true;
  let since = 0;
  const posted: { m: Command; id: number }[] = [];
  const presses = mountPresses({
    post(m: ToServer) {
      const { do: c, id = -1 } = m as { do: Command; id?: number };
      if (id > 0) posted.push({ m: c, id });
      else if (!old) presses.did(id); // проверка связи, не нажатие
      return true;
    },
    heard: () => (alive ? Date.now() : since),
    changed() {},
    missed: () => missed++,
  });
  const state = (more: object = {}) => presses.state((view = with_(view, more)));
  state();
  return {
    state,
    press: (a: string, x?: string | number, more: Partial<Command> = {}) =>
      presses.press({ a, x, ...more }, view, [], undefined),
    did: (k: number) => presses.did(posted.at(k)!.id),
    cut() {
      alive = false;
      since = Date.now();
      presses.lost();
    },
    /** Связь вернулась, и вот что теперь в эфире */
    back(more: object = {}) {
      alive = true;
      state(more);
    },
    /** Что ушло с прошлого раза */
    take: () => posted.splice(0).map(({ m }) => (m.x === undefined ? m.a : `${m.a} ${m.x}`)),
    waits: presses.waits,
    downgrade: () => (old = true),
    missed: () => missed,
  };
}
const wait = (ms: number) => vi.advanceTimersByTime(ms);

test("«Сейчас» дошло, а песню уже сменили: второй раз не включаем", () => {
  const p = phone();
  p.press("playNow", "b", { n: 1 });
  expect(p.take()).toEqual(["playNow b"]);
  p.cut();
  wait(3000);
  p.back({ n: 3, song: { id: "c", moved: 0 } });
  expect([p.take(), p.missed()]).toEqual([[], 0]);
  expect(p.waits("playNow")).toBe(false);
});
test("«Сейчас» и «Дальше» не дошли: уходят ещё раз", () => {
  for (const [a, x] of [["playNow", "b"], ["next"], ["prev"]] as const) {
    const p = phone();
    p.press(a, x, { n: 1 });
    p.cut();
    p.back();
    expect(p.take()).toHaveLength(2);
  }
});
test("громкость крутили дважды: после обрыва важна последняя", () => {
  const p = phone();
  p.press("vol", 95);
  p.press("vol", 5);
  expect(p.take()).toEqual(["vol 95", "vol 5"]);
  p.cut();
  p.back();
  expect(p.take()).toEqual(["vol 5"]);
});
test("перемотали дважды, дошла первая: повторяем вторую, а дошедшую не трогаем", () => {
  const p = phone();
  p.press("seek", 65, { n: 1 });
  p.press("seek", 80, { n: 1 });
  p.take();
  p.cut();
  wait(2000);
  p.back({ seek: 1, pos: 67 });
  expect(p.take()).toEqual(["seek 80"]);
  p.cut();
  wait(2000);
  p.back({ seek: 2, pos: 81.5 });
  expect([p.take(), p.waits("seek"), p.missed()]).toEqual([[], false, 0]);
});
test("сдвиг слов, очки и сердечко второй раз не шлём: честно говорим, что не дошло", () => {
  for (const [a, x] of [
    ["shift", 0.2],
    ["score", 0],
    ["love", "b"],
    ["menu", undefined],
  ] as const) {
    const p = phone();
    p.press(a, x);
    p.take();
    p.cut();
    p.back();
    expect([p.take(), p.missed()]).toEqual([[], 1]);
  }
});
test("сердечко и «Меню» дошли, потерялся ответ: зря не пугаем", () => {
  const p = phone();
  p.press("love", "b");
  p.press("menu");
  p.cut();
  p.back({ loved: ["b"], mode: "menu" });
  expect(p.missed()).toBe(0);
});
test("первая команда нового пульта: чужое нажатие её не подтверждает", () => {
  const p = phone();
  expect(p.press("menu")).toBe(true);
  wait(400);
  p.state({ vol: 30 });
  expect([p.press("menu"), p.waits("menu")]).toEqual([false, true]);
  p.did(0);
  expect([p.take(), p.waits("menu")]).toEqual([["menu"], false]);
});
test("первая команда потерялась: говорим и о ней", () => {
  const p = phone();
  p.press("menu");
  wait(4000);
  p.state({ vol: 30 });
  expect(p.waits("menu")).toBe(true);
  wait(5000);
  expect([p.waits("menu"), p.missed()]).toEqual([false, 1]);
});
test("прежний сервер: кнопка отпускает сама и о потере не врёт", () => {
  const p = phone(true);
  p.press("menu");
  p.state({ vol: 30 });
  wait(7000);
  expect([p.waits("menu"), p.missed()]).toEqual([false, 0]);
  p.press("menu");
  wait(2600);
  expect([p.waits("menu"), p.missed()]).toEqual([false, 0]);
});
test("сервер откатили на прежний: кнопка не ждёт ответа, которого не будет", () => {
  const p = phone();
  p.press("menu");
  p.did(0);
  expect(p.waits("menu")).toBe(false);
  p.cut();
  p.downgrade();
  p.back();
  p.press("menu");
  wait(7500);
  expect([p.waits("menu"), p.missed()]).toEqual([false, 0]);
});
test("в игре сменилась фоновая песня: нажатие без связи всё равно уходит", () => {
  const game = { phase: "question", step: 1, score: [0, 0] };
  const p = phone();
  p.state({ mode: "game", game });
  p.cut();
  p.press("ok");
  p.back({ n: 2 });
  expect([p.take(), p.missed()]).toEqual([["ok"], 0]);
});
test("нажали без связи, а на экране уже другое: не шлём", () => {
  const p = phone();
  p.cut();
  p.press("ok");
  p.back({ n: 2 });
  expect([p.take(), p.missed()]).toEqual([[], 1]);
});
test("песню двигают дважды подряд: уходят оба шага, по порядку", () => {
  const p = phone();
  expect(p.press("place", "d", { after: "b" })).toBe(true);
  expect(p.press("place", "d", { after: "a" })).toBe(true);
  expect(p.take()).toHaveLength(2);
});
test("заказали, отменили и заказали снова: уходят все три", () => {
  const p = phone();
  for (const a of ["add", "drop", "add"]) expect(p.press(a, "d")).toBe(true);
  expect(p.press("add", "d")).toBe(false);
  expect(p.take()).toEqual(["add d", "drop d", "add d"]);
});
test("порядок держим и в повторах: последнее слово за последним нажатием", () => {
  // Обе дошли: «Без звука» отменила громкость, и по эфиру кажется, что оно пропало
  const p = phone();
  p.press("mute", 1);
  p.press("vol", 5);
  p.take();
  p.cut();
  p.back({ vol: 5, mute: false });
  expect(p.take()).toEqual(["mute 1", "vol 5"]);
  // Заказали и передумали, а не дошло ни то, ни другое
  const q = phone();
  q.press("add", "d");
  q.press("drop", "d");
  q.take();
  q.cut();
  q.back();
  expect(q.take()).toEqual(["add d", "drop d"]);
});
test("нажатие старше пятнадцати секунд не повторяем", () => {
  const p = phone();
  p.press("next", undefined, { n: 1 });
  p.take();
  p.cut();
  wait(16_000);
  p.back();
  expect([p.take(), p.missed()]).toEqual([[], 1]);
});
