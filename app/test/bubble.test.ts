import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { makeBubble } from "../web/bubble.ts";

/** Страницы здесь нет: хватает того, что облако трогает само */
type Fake = {
  textContent: string;
  className: string;
  classList: object;
  prepend: () => void;
  querySelector: () => Fake;
};
let cloud: Fake;
const fake = (): Fake => {
  const names = new Set<string>();
  const classList = {
    add: (x: string) => names.add(x),
    remove: (x: string) => names.delete(x),
    toggle: (x: string, on: boolean) => (on ? names.add(x) : names.delete(x)),
    contains: (x: string) => names.has(x),
  };
  return { textContent: "", className: "", classList, prepend: () => {}, querySelector: () => cloud };
};
beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  cloud = fake();
  const box = fake();
  vi.stubGlobal("document", { getElementById: () => box, querySelector: () => box, createElement: fake });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const line = (id: string, more = {}) => ({ id, name: "", text: id, ...more });
/** Секунда за секундой. free: свободен ли экран */
function run(bubble: ReturnType<typeof makeBubble>, seconds: number, free = (_: string) => true) {
  const shown: string[] = [];
  let was = false;
  for (let i = 0; i < seconds; i++) {
    vi.advanceTimersByTime(1000);
    bubble.step(free(cloud.textContent));
    const on = (cloud.classList as DOMTokenList).contains("on");
    if (on && !was) shown.push(cloud.textContent);
    was = on;
  }
  return shown;
}

test("своё раньше чужих, чужие по порядку", () => {
  const b = makeBubble();
  b.news({ type: "sms", on: true, list: ["раз", "два", "своё"].map((x) => line(x)) });
  b.mine("своё");
  expect(run(b, 50).slice(0, 3)).toEqual(["своё", "раз", "два"]);
});

test("своё дочитали, и тут же пауза: второй раз вперёд чужих не лезет", () => {
  const b = makeBubble();
  b.news({ type: "sms", on: true, list: [line("чужое"), line("своё")] });
  b.mine("своё");
  b.step(true);
  vi.advanceTimersByTime(20_000);
  b.step(false);
  expect(run(b, 30)[0]).toBe("чужое");
});

test("своё прервали: выходит снова и первым", () => {
  const b = makeBubble();
  b.news({ type: "sms", on: true, list: [line("чужое"), line("своё")] });
  b.mine("своё");
  b.step(true);
  vi.advanceTimersByTime(1000);
  b.step(false);
  expect(run(b, 40).slice(0, 2)).toEqual(["своё", "чужое"]);
});

test("обычное три раза, со звёздочкой и дальше, раз в двадцать минут", () => {
  const b = makeBubble();
  b.news({ type: "sms", on: true, list: [line("обычное"), line("избранное", { star: true })] });
  const shown = run(b, 65 * 60);
  const times = (x: string) => shown.filter((y) => y === x).length;
  expect(times("обычное")).toBe(3);
  expect(times("избранное")).toBe(5);
});

test("чат выключили у всех и включили: показанное трижды не выходит снова", () => {
  const b = makeBubble();
  const list = [line("обычное")];
  b.news({ type: "sms", on: true, list });
  expect(run(b, 20 * 60).filter((x) => x === "обычное")).toHaveLength(3);
  b.news({ type: "sms", on: false, list: [] });
  run(b, 5);
  b.news({ type: "sms", on: true, list });
  expect(run(b, 20 * 60)).not.toContain("обычное");
});

test("новая версия страницы не показывает заново то, что уже показала прежняя", () => {
  const news = { type: "sms" as const, on: true, list: [line("a"), line("b")] };
  const old = makeBubble();
  old.news(news);
  const first = run(old, 60);
  expect(first).toContain("a");
  const next = makeBubble();
  next.recall(old.shown());
  next.news({ type: "sms", on: true, list: [...news.list, line("c")] });
  expect(run(next, 60)).toEqual(["c"]);
});
test("память от прежней страницы непонятна: начинаем с чистого листа", () => {
  for (const junk of [undefined, null, "a", [1, null], [["a"]], [{ id: "a" }]]) {
    const next = makeBubble();
    next.recall(junk);
    next.news({ type: "sms", on: true, list: [line("a")] });
    expect(run(next, 30)).toContain("a");
  }
});
