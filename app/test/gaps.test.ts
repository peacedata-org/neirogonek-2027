/** Пауза между клипами на сервере: что принимаем от экрана, как считаем обычную и худшую, как делим по версиям */
import { describe, expect, it } from "bun:test";
import { QUARTER } from "../server/card.ts";
import { answer, gaps, hear, reaches, sane } from "../server/gaps.ts";
import { DAY, dayOf, HOUR, Pulse, type Row, SPAN } from "../server/pulse.ts";
import { spanOf } from "../server/span.ts";

const NOON = Date.UTC(2026, 11, 28, 9); // полдень в Москве
const [OLD, NEW] = ["aaaaaaaaaaaa", "bbbbbbbbbbbb"];
/** page: какую страницу сервер отдаёт с самого начала. Пусто: никакой */
function base(page = NEW) {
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
  p.page(page, "2222222 2026-12-28");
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
    const gap = { all: 3, wait: 1, talk: 0, kept: true, head: false, first: false, swap: false, lost: false };
    expect(sane({ all: 3, wait: 1, kept: true, name: "Маша" })).toEqual(gap);
    expect(sane({ all: 3, wait: 9, kept: 1, lost: true })).toEqual({ ...gap, wait: 3, kept: false, lost: true });
    expect(sane({ all: 1e9, wait: 1e9, talk: 1e9 })).toMatchObject({ all: 600, wait: 600, talk: 600 });
    expect(sane({ all: 3, wait: 1, head: true })).toMatchObject({ kept: false, head: true });
    expect(sane({ all: 9, wait: 5, talk: 7 })).toMatchObject({ wait: 5, talk: 5 }); // под голос не дольше, чем ждали
    expect(sane({ all: 9, wait: 5, talk: -1 })).toMatchObject({ talk: 0 });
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
    expect(rows.filter((r) => r.name.startsWith("gap:"))).toEqual([]);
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
    x.say([0.3, 0.3], { head: true }); // клипа в запасе не было, было только начало
    const d = x.look();
    expect([d.n, d.kept, d.head, d.lost, d.swap, d.first]).toEqual([14, 10, 2, 1, 1, 2]);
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
    const x = base("");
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
    x.p.flush();
    x.pass(3 * DAY);
    const p = x.open();
    p.page(NEW, "3333333 2026-12-31");
    p.flush();
    expect(p.pages().get(NEW)).toMatchObject({ version: "2222222 2026-12-28", since: NOON });
    expect(x.rows.filter((r) => r.name.startsWith("page:"))).toHaveLength(1); // перезапуск ничего не пишет
  });
  it("откатились: прежняя страница снова сверху, а выкладка у неё та же, что была", () => {
    const x = base("");
    const old = ["1111111 2026-12-27", NOON] as const;
    x.p.page(OLD, old[0]);
    for (let i = 0; i < 4; i++) {
      x.pass(HOUR);
      x.p.page(`cccccccccc0${i}`, `c${i}`);
      x.say([3], {}, `cccccccccc0${i}`);
    }
    x.pass(HOUR);
    x.p.page(OLD, "4444444 2026-12-28");
    x.say([1], {}, OLD);
    x.p.flush();
    for (const p of [x.p, x.open()])
      expect(gaps(p, spanOf("day", NOON), NOON + 5 * HOUR).pages.map((v) => [v.version, v.since, v.n])).toEqual([
        [...old, 1],
        ["c3", NOON + 4 * HOUR, 1],
        ["c2", NOON + 3 * HOUR, 1],
      ]);
  });
  it("в базе нет ни комнаты, ни места", () => {
    const x = base();
    x.say([3], { lost: true, swap: true });
    x.p.flush();
    expect(new Set(x.rows.map((r) => r.name))).toEqual(
      new Set([
        `page:${NEW}|2222222 2026-12-28`,
        `gap:all:3:${NEW}`,
        `gap:wait:3:${NEW}`,
        `gap:lost:${NEW}`,
        `gap:swap:${NEW}`,
      ]),
    );
  });
  it("чужие метки: сколько бы их ни прислали, в базе и на странице они одной строкой", () => {
    const x = base("");
    x.p.page(OLD, "1111111 2026-12-27");
    x.pass(HOUR);
    x.p.page(NEW, "2222222 2026-12-28");
    for (let i = 0; i < 300; i++) x.say([3], { lost: true }, `f${i}`);
    x.say([3], {}, OLD); // страница из прошлой выкладки своя
    x.say([3]);
    x.p.flush();
    const names = new Set(x.rows.flatMap((r) => (r.name.startsWith("gap:") ? [r.name.split(":").at(-1)] : [])));
    expect([...names].sort()).toEqual([OLD, NEW, "none"]);
    expect(x.look().pages.map((v) => [v.version, v.n])).toEqual([
      ["2222222 2026-12-28", 1],
      ["1111111 2026-12-27", 1],
      ["", 300],
    ]);
  });
  it("мусор уже лежит в базе: страница хозяина всё равно считается быстро", () => {
    const x = base();
    x.say([3]);
    x.p.flush();
    for (let i = 0; i < 6000; i++)
      for (const name of ["all", "wait"]) x.rows.push({ span: SPAN.day, at: dayOf(NOON), name: `gap:${name}:3:f${i}`, sum: 3, n: 1, max: 3 }); // prettier-ignore
    const since = performance.now();
    const d = x.look();
    // Один проход это единицы миллисекунд, проход на каждую метку это десять секунд
    expect(performance.now() - since).toBeLessThan(1500);
    expect(d.pages.map((v) => v.n)).toEqual([1, 6000]);
  });
  it("и своих меток помним только последние", () => {
    const x = base("");
    for (let i = 0; i < 60; i++) {
      x.p.page(`p${i}`, `v${i}`);
      x.pass(HOUR);
    }
    const known = [...x.p.pages().keys()];
    expect([known.length, known[0], known.at(-1)]).toEqual([20, "p59", "p40"]);
    // Откатились совсем далеко: она снова своя, а выкладка у неё прежняя
    x.p.page("p5", "v60");
    expect([...x.p.pages()][0]).toMatchObject(["p5", { version: "v5", since: NOON + 5 * HOUR }]);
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
