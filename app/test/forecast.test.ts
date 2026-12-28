import { describe, expect, it } from "vite-plus/test";
import { about, ahead, type Hours, range } from "../server/forecast.ts";

/** Сутки, где каждый час одинаков, и часы, которые отличаются */
const day = (n: number, other: Record<number, number | null> = {}): Hours =>
  Array.from({ length: 24 }, (_, h) => (h in other ? other[h]! : n));
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

describe("прогноз до шести утра", () => {
  it("прошлых суток меньше двух: прогноза нет", () => {
    expect(ahead([], [5], 0)).toBeNull();
    expect(ahead([day(10)], [5], 0)).toBeNull();
    expect(ahead([day(10), null, null], [5], 0)).toBeNull();
    expect(ahead([null, day(10), day(10)], [5], 0)).not.toBeNull();
  });

  it("сутки только начались: обычный день целиком, вчера весит 1, позавчера 0,7", () => {
    const list = ahead([day(10), day(27)], [0], 0)!;
    expect(list).toHaveLength(24);
    for (const n of list) expect(n).toBeCloseTo((10 + 27 * 0.7) / 1.7);
    // Суток между ними не знаем: вес по возрасту, а не по месту в списке
    expect(ahead([day(10), null, day(27)], [0], 0)![5]).toBeCloseTo((10 + 27 * 0.49) / 1.49);
  });

  it("каждый час ждём по своему часу прошлых суток", () => {
    const list = ahead([day(1, { 16: 90 }), day(1, { 16: 90 })], [1, 1, 1], 0)!;
    expect(list[14]).toBeCloseTo(90);
    expect(sum(list)).toBeCloseTo(21 + 90);
  });

  it("час, когда сервер лежал, это не ноль: среднее по остальным суткам", () => {
    expect(ahead([day(10, { 3: null }), day(20)], [0], 0)![3]).toBeCloseTo(20);
    expect(ahead([day(10, { 3: null }), day(20, { 3: null })], [0], 0)![3]).toBe(0);
  });

  it("всплеск угасает: за два часа вдвое. Провал тоже, и ниже нуля не бывает", () => {
    const calm = [day(10), day(10)];
    const list = ahead(calm, [10, 40, 60, 0], 0)!; // два полных часа выше обычного на 30 и 50
    [1, 2, 3, 4].forEach((k, j) => expect(list[j]).toBeCloseTo(10 + 40 * 0.5 ** (k / 2)));
    expect(list.at(-1)).toBeLessThan(10.1);
    expect(ahead([day(1, { 5: 100 }), day(1, { 5: 100 })], [1, 1, 1, 1, 1, 0, 0], 0)!.every((n) => n >= 0)).toBe(true);
  });

  it("один полный час: избыток по нему одному, ни одного: нет. Час без сервера не провал", () => {
    const calm = [day(10), day(10)];
    expect(ahead(calm, [30, 0], 0)![0]).toBeCloseTo(10 + 20 * 0.5 ** 0.5);
    expect(ahead(calm, [30], 0)![0]).toBeCloseTo(10);
    expect(ahead(calm, [10, 30, null, 0], 0)![0]).toBeCloseTo(10 + 20 * 0.5 ** 0.5);
  });

  it("середина часа: от текущего осталась только непрошедшая доля", () => {
    const list = ahead([day(10), day(10)], [10, 10, 7], 0.75)!;
    expect(list[0]).toBeCloseTo(2.5);
    expect(list[1]).toBeCloseTo(10);
    expect(list).toHaveLength(22);
  });

  it("конец суток: ждать почти нечего", () => {
    const list = ahead([day(10), day(10)], day(10), 0.9)!;
    expect(list).toHaveLength(1);
    expect(range(240, sum(list))).toEqual([240, 240, 240]); // 241 до двух цифр это 240
  });

  it("коридор: остаток вдвое меньше и вдвое больше, до двух цифр и не меньше того, что уже есть", () => {
    expect(range(200, 400)).toEqual([600, 400, 1000]);
    expect(range(244, 586)).toEqual([830, 540, 1400]);
    expect(range(1023, 8)).toEqual([1023, 1023, 1023]);
    expect([about(0.4), about(7.6), about(99.4), about(137), about(1460), about(137, 143)]).toEqual([0, 8, 99, 140, 1500, 143]); // prettier-ignore
  });
});
