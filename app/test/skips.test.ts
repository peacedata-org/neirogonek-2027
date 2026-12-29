import { describe, expect, it } from "bun:test";
import { DAY } from "../day.ts";
import { Pulse, type Row, SPAN } from "../server/pulse.ts";
import { makeOrder, Show } from "../server/show.ts";
import { dull, sift } from "../server/skips.ts";
import type { Song } from "../shared.ts";
import { TILES } from "../tiles.ts";

const NOW = Date.UTC(2026, 11, 30, 12);
const row = (name: string, sum: number, at = 0): Row => ({ span: SPAN.day, at, name, sum, n: sum, max: 1 });
/** Сколько раз звучала и сколько раз её переключили */
const rows = (id: string, played: number, skipped: number, lesson = 0) => [
  row(`song:${id}`, played),
  row(`skip:${id}`, skipped),
  row(`lessonSkip:${id}`, lesson),
];
const song = (id: string, more: Partial<Song> = {}): Song => ({
  id,
  artist: `a${id}`,
  title: id,
  year: null,
  group: "ru",
  must: false,
  clip: id,
  shift: 0,
  words: true,
  gain: 1,
  ...more,
});
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe("песни, которые переключают", () => {
  it("восемь пропусков из десяти, и не меньше десяти показов", () => {
    const all = [
      ...rows("плохая", 10, 8),
      ...rows("терпимая", 100, 79),
      ...rows("редкая", 9, 9),
      ...rows("ни разу", 0, 0),
    ];
    expect([...dull(all)]).toEqual(["плохая"]);
  });
  it("дни складываются, а смены в туториале не в счёт", () => {
    expect(dull([...rows("a", 6, 5), ...rows("a", 6, 5)]).has("a")).toBe(true);
    // Двенадцать раз звучала, но четыре из них в туториале: показов мало
    expect(dull(rows("a", 12, 8, 4)).has("a")).toBe(false);
    expect(dull(rows("a", 14, 8, 4)).has("a")).toBe(true);
  });
  it("смотрим неделю, новогодние не трогаем, а исправилась: пометку снимаем", () => {
    const pulse = new Pulse(() => NOW);
    const bad = (id: string, at: number) => {
      for (let i = 0; i < 12; i++) for (const what of ["song", "skip"]) pulse.tally(`${what}:${id}`, at);
    };
    bad("давно", NOW - 7 * DAY);
    bad("неделю", NOW - 6 * DAY);
    bad("сейчас", NOW - DAY);
    bad("ёлка", NOW);
    bad("снег", NOW);
    const songs = [
      song("давно", { dull: true }),
      song("неделю"),
      song("сейчас"),
      song("ёлка", { group: "ng" }),
      song("снег", { tags: ["настр:новогоднее"] }),
      song("новая"),
    ];
    sift(songs, pulse, NOW);
    expect(songs.filter((s) => s.dull).map((s) => s.id)).toEqual(["неделю", "сейчас"]);
  });
  it("стоят ближе к концу, а заказ и сердечко их поднимают", () => {
    const list = Array.from({ length: 60 }, (_, i) => song(`s${i}`, { must: i < 20, dull: i < 3 }));
    for (let i = 1; i < 20; i++)
      for (const hour of [undefined, 20, 1]) {
        const order = makeOrder(list, seeded(i), hour);
        expect(order).toHaveLength(60);
        expect(order.slice(-3).toSorted(), `${i} ${hour}`).toEqual(["s0", "s1", "s2"]);
      }
    // На полке она одна, но первой всё равно не выйдет
    const few = [song("одна", { tags: ["настр:ретро"], dull: true }), ...list.slice(3, 13)];
    for (let i = 1; i < 20; i++) expect(makeOrder(few, seeded(i), 20).at(-1)).toBe("одна");
    expect(makeOrder([few[0]!], seeded(1), 20)).toEqual(["одна"]);
    const show = new Show(list, TILES, { on: true, mode: "clip" }, seeded(3));
    show.do({ a: "love", x: "s1" });
    show.do({ a: "add", x: "s0" });
    expect(show.view().up.slice(0, 2)).toEqual(["s0", "s1"]);
  });
});
