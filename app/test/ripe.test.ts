/** Можно ли сейчас сменить страницу: каждое условие по отдельности */
import { describe, expect, test } from "vite-plus/test";
import { type Air, between, may, night, pocket, quiet, resting, slept, tries } from "../web/ripe.ts";

const MINUTE = 60_000;

describe("не ходим по кругу", () => {
  const now = Date.UTC(2026, 11, 31, 18);
  test("первый раз можно, и с испорченной памятью тоже", () => {
    for (const text of [null, "", "{", "[]", '{"at":"вчера"}']) expect(may(tries(text), "b", now)).toBe(true);
  });
  test("одну метку пробуем один раз, даже через час", () => {
    expect(may({ at: now - 60 * MINUTE, marks: ["a", "b"] }, "b", now)).toBe(false);
  });
  test("другую метку не раньше, чем через десять минут", () => {
    const was = { marks: ["b"] };
    expect(may({ ...was, at: now - 9 * MINUTE }, "c", now)).toBe(false);
    expect(may({ ...was, at: now - 10 * MINUTE }, "c", now)).toBe(true);
  });
  test("часы телевизора подвели назад: это не запрет навсегда", () => {
    expect(may({ at: now + 60 * MINUTE, marks: [] }, "c", now)).toBe(true);
  });
});

describe("вечер не включён", () => {
  const free = { off: true, wide: false, open: false, calm: 2 * MINUTE };
  test("рядом никого: обновляемся", () => expect(quiet(free)).toBe(true));
  test.each([
    ["вечер идёт или связи нет", { off: false }],
    ["экран развёрнут", { wide: true }],
    ["открыт набор кода", { open: true }],
    ["только что трогали", { calm: MINUTE - 1 }],
  ])("%s: остаёмся", (_, more) => expect(quiet({ ...free, ...more })).toBe(false));
});

describe("пульт", () => {
  const free = { back: 100, touched: false, open: false, typed: false, air: false };
  test("вернулись из фона: обновляемся", () => expect(pocket(free)).toBe(true));
  test.each([
    ["не уходил", { back: Infinity }],
    ["вернулись давно", { back: 11_000 }],
    ["уже нажимают", { touched: true }],
    ["открыта шторка", { open: true }],
    ["набирают текст", { typed: true }],
    ["эфир идёт на этом же телефоне", { air: true }],
  ])("%s: остаётся прежним", (_, more) => expect(pocket({ ...free, ...more })).toBe(false));
});

describe("вечер идёт, песня сменилась", () => {
  const at = new Date(2026, 11, 31, 21, 15);
  const free: Air = {
    linked: true,
    seen: true,
    clip: true,
    paused: false,
    still: 0,
    woke: false,
    talk: false,
    open: false,
    held: false,
    scene: false,
    at,
  };
  test("всё спокойно: меняем страницу", () => expect(between(free)).toBe(true));
  test.each<[string, Partial<Air>]>([
    ["связи нет", { linked: false }],
    ["вкладка скрыта", { seen: false }],
    ["пауза, меню, игра или передача", { clip: false }],
    ["Аркадий говорит", { talk: true }],
    ["поверх клипа что-то открыто", { open: true }],
    ["кнопку пульта держат", { held: true }],
    ["заставка, момент или полночь", { scene: true }],
    ["скоро полночь", { at: new Date(2026, 11, 31, 23, 40) }],
  ])("%s: остаёмся", (_, more) => expect(between({ ...free, ...more })).toBe(false));
  test("на паузе песня не сменится, это другое правило", () => {
    expect(between({ ...free, clip: false, paused: true, still: 5 * MINUTE })).toBe(false);
    expect(resting({ ...free, still: 5 * MINUTE })).toBe(false);
  });
  const rest: Air = { ...free, clip: false, paused: true, still: MINUTE };
  test("минуту стоим на паузе, и рядом никого: меняем", () => expect(resting(rest)).toBe(true));
  test.each<[string, Partial<Air>]>([
    ["вечер идёт, в игре или в передаче", { paused: false }],
    ["только что нажали или листают меню", { still: MINUTE - 1 }],
    ["связи нет", { linked: false }],
    ["вкладка скрыта", { seen: false }],
    ["пауза застала Аркадия на полуслове", { talk: true }],
    ["открыт набор кода", { open: true }],
    ["кнопку пульта держат", { held: true }],
    ["«Особый момент» или полночь", { scene: true }],
    ["скоро полночь", { at: new Date(2026, 11, 31, 23, 40) }],
  ])("на паузе %s: остаёмся", (_, more) => expect(resting({ ...rest, ...more })).toBe(false));
  test("проснулся на паузе: минуту не ждём, но и рядом с нажатием не моргаем", () => {
    expect([4999, 5000].map((still) => resting({ ...rest, woke: true, still }))).toEqual([false, true]);
  });
  test("проснулся: связь, что была до сна, не в счёт, пока сервер не отзовётся", async () => {
    const { linked, sync, unheard } = await import("../web/time.ts");
    sync(Date.now());
    expect(linked()).toBe(true);
    unheard();
    expect(linked()).toBe(false);
    sync(Date.now());
    expect(linked()).toBe(true);
  });
  test("спал, если молчал пять минут: скрытую вкладку браузер будит раз в минуту", () => {
    const now = Date.UTC(2026, 11, 31, 18);
    expect([now - MINUTE, now - 5 * MINUTE, now + MINUTE, 0].map((was) => slept(was, now))).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });
  test("полчаса до полуночи и полчаса после не трогаем в любой день", () => {
    const say = (h: number, m: number) => night(new Date(2026, 11, 30, h, m));
    expect([say(23, 29), say(23, 30), say(23, 59), say(0, 0), say(0, 29), say(0, 30)]).toEqual([
      false,
      true,
      true,
      true,
      true,
      false,
    ]);
  });
});
