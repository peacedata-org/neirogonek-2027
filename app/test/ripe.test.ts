/** Можно ли сейчас сменить страницу: каждое условие по отдельности */
import { describe, expect, test } from "vite-plus/test";
import { may, pocket, quiet, tries } from "../web/ripe.ts";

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
