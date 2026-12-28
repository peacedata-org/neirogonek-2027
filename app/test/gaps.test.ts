/** Пауза между клипами на сервере: что принимаем от экрана, как считаем обычную и худшую, как делим по версиям */
import { describe, expect, it } from "vite-plus/test";
import { QUARTER } from "../server/card.ts";
import { answer, gaps, hear, reaches, sane } from "../server/gaps.ts";
import { DAY, dayOf, HOUR, Pulse, type Row, SPAN } from "../server/pulse.ts";
import { spanOf } from "../server/span.ts";

const NOON = Date.UTC(2026, 11, 28, 9); // полдень в Москве
const [OLD, NEW] = ["aaaaaaaaaaaa", "bbbbbbbbbbbb"];
function base() {
  const rows: Row[] = [];
  let now = NOON;
  const store = {
    add: (more: Row[]) => void rows.push(...more.map((r) => ({ ...r }))),
    mark: () => null,
    read: (span: number, from: number, prefix: string | string[] = "", to = Infinity) =>
      rows.filter(
        (r) => r.span === span && r.at >= from && r.at < to && [prefix].flat().some((x) => r.name.startsWith(x)),
      ),
    first: (prefix = "", span: number = SPAN.day, from = 0) =>
      rows
        .filter((r) => r.span === span && r.at >= from && r.name.startsWith(prefix))
        .reduce<number | null>((a, r) => Math.min(a ?? r.at, r.at), null),
  };
  const open = () => {
    const p = new Pulse(() => now);
    p.open(store);
    return p;
  };
  const p = open();
  return {
    p,
    rows,
    open,
    pass: (ms: number) => (now += ms),
    /** Экран рассказал о паузах такой длины */
    say(list: number[], more: object = {}, mark = NEW) {
      for (const s of list) hear({ mark }, { all: s, wait: s, kept: false, ...more }, p);
    },
    look: () => gaps(p, spanOf("day", now), now),
    ask: (query: string) => answer(new URLSearchParams(query), p, now),
  };
}
/** Сколько раз подряд */
const times = (n: number, s: number) => Array.from({ length: n }, () => s);

describe("что прислал экран", () => {
  it("числа режем, лишнего не берём", () => {
    const gap = { all: 3, wait: 1, kept: true, first: false, swap: false, lost: false };
    expect(sane({ all: 3, wait: 1, kept: true, name: "Маша" })).toEqual(gap);
    expect(sane({ all: 3, wait: 9, kept: 1, lost: true })).toEqual({ ...gap, wait: 3, kept: false, lost: true });
    expect(sane({ all: 1e9, wait: 1e9 })).toMatchObject({ all: 600, wait: 600 });
  });
  it.each([
    [undefined],
    [null],
    ["7"],
    [{}],
    [{ all: 1 }],
    [{ all: "3", wait: 1 }],
    [{ all: -1, wait: 0 }],
    [{ all: 1, wait: -1 }],
    [{ all: NaN, wait: 0 }],
  ])("%j это не пауза", (x) => expect(sane(x)).toBeNull());
  it("пробный эфир и робот в счёт не идут", () => {
    const { p, rows } = base();
    const gap = { all: 3, wait: 3, kept: false };
    hear({ demo: true, mark: NEW }, gap, p);
    hear({ robot: true, mark: NEW }, gap, p);
    p.flush();
    expect(rows).toEqual([]);
  });
});

describe("обычная и каждая десятая", () => {
  it("пауз не было: числа нет", () => expect(reaches(new Map(), 0.5)).toBeNull());
  it("девять гладких смен не прячут одну плохую", () => {
    const x = base();
    x.say([...times(17, 0.3), 25, 25, 28]);
    const d = x.look();
    expect(d.n).toBe(20);
    expect(d.all[0]).toBeLessThan(0.5);
    expect(d.all[1]).toBeGreaterThanOrEqual(15);
    expect(d.all[1]).toBeLessThanOrEqual(28);
    expect(d.longest).toBe(28);
  });
  it("число не дальше, чем на ширину корзины, от настоящего", () => {
    const x = base();
    const list = Array.from({ length: 200 }, (_, i) => (i * 37) % 200).map((i) => 0.2 + (i / 200) ** 3 * 20);
    x.say(list);
    const sorted = [...list].sort((a, b) => a - b);
    const { all } = x.look();
    expect(Math.abs(all[0]! - sorted[100]!)).toBeLessThan(0.3);
    expect(Math.abs(all[1]! - sorted[180]!)).toBeLessThan(1);
  });
  it("вся пауза и ожидание отдельно, первый клип сам по себе", () => {
    const x = base();
    for (let i = 0; i < 10; i++) hear({ mark: NEW }, { all: 8, wait: 0.4, kept: true }, x.p);
    x.say([12, 12], { first: true });
    x.say([40], { lost: true });
    x.say([3], { swap: true });
    const d = x.look();
    expect([d.n, d.kept, d.lost, d.swap, d.first]).toEqual([12, 10, 1, 1, 2]);
    expect(d.all[0]).toBeGreaterThan(7);
    expect(d.wait[0]).toBeLessThan(0.5);
    expect(d.start[0]).toBeGreaterThanOrEqual(10);
    expect(d.longest).toBe(40);
  });
});

describe("по времени и по версиям", () => {
  it("каждый столбик считает только свои паузы", () => {
    const x = base();
    x.say(times(5, 0.2));
    x.pass(2 * HOUR);
    x.say(times(5, 20));
    const d = x.look();
    const at = (ms: number) => d.starts.findIndex((s) => s === ms);
    expect(d.usual[at(NOON)]).toBeLessThan(0.5);
    expect(d.usual[at(NOON + 2 * HOUR)]).toBeGreaterThanOrEqual(15);
    expect(d.usual[at(NOON + HOUR)]).toBeNull();
  });
  it("до выкладки и после: свежая сверху, версия с датой", () => {
    const x = base();
    x.p.page(OLD, "1111111 2026-12-27");
    x.say(times(10, 6), {}, OLD);
    x.pass(HOUR);
    x.p.page(NEW, "2222222 2026-12-28");
    x.say(times(10, 0.3));
    // Прежнюю страницу ещё не закрыли, а третья себя не назвала
    x.say(times(2, 6), {}, OLD);
    x.say([1], {}, "");
    const { pages } = x.look();
    expect(pages.map((v) => [v.version, v.since, v.n])).toEqual([
      ["2222222 2026-12-28", NOON + HOUR, 10],
      ["1111111 2026-12-27", NOON, 12],
      ["", 0, 1],
    ]);
    expect(pages[0]!.all[0]).toBeLessThan(0.5);
    expect(pages[1]!.all[0]).toBeGreaterThanOrEqual(5);
  });
  it("сервер сменили, а страница прежняя: версия у неё остаётся первая", () => {
    const x = base();
    x.p.page(NEW, "2222222 2026-12-28");
    x.p.flush();
    x.pass(3 * DAY);
    const p = x.open();
    p.page(NEW, "3333333 2026-12-31");
    expect(p.pages().get(NEW)).toEqual({ version: "2222222 2026-12-28", since: NOON });
  });
  it("в базе нет ни комнаты, ни места", () => {
    const x = base();
    x.say([3], { lost: true, swap: true });
    x.p.flush();
    expect(new Set(x.rows.map((r) => r.name))).toEqual(
      new Set([`gap:all:3:${NEW}`, `gap:wait:3:${NEW}`, `gap:lost:${NEW}`, `gap:swap:${NEW}`]),
    );
  });
  it("дробные секунды складываются с хвостом, а мелкие деления от этого не пропадают", () => {
    const x = base();
    for (let i = 0; i < 90; i++) {
      x.p.count("land:tv");
      x.say([0.1, 0.2, 0.7]);
      x.pass(60_000);
    }
    expect(x.look().steps).toContain(QUARTER);
  });
  it("свой период и деление, а чепуху не считаем", () => {
    const x = base();
    x.say([2]);
    x.pass(2 * HOUR);
    x.say([2]);
    expect(x.ask(`from=${dayOf(NOON)}&step=${HOUR}`)).toMatchObject({ n: 2, step: HOUR });
    expect(x.ask("from=вчера")).toBeNull();
  });
});
