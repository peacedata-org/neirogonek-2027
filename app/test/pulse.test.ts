import { describe, expect, it } from "bun:test";
import { AD } from "../ad.ts";
import { PLACE } from "../day.ts";
import { same, ticket, valid } from "../server/admin.ts";
import { hear, visit } from "../server/beat.ts";
import { browserOf, kindOf } from "../server/device.ts";
import { HOSTS, use } from "../server/geo.ts";
import { Homes, signs, type Vitals } from "../server/health.ts";
import { CALMLY } from "../server/idle.ts";
import { clean, FAR, Journal, journal } from "../server/journal.ts";
import { DAY, dayOf, HOUR, type Mark, MINUTE, Pulse, pulse, type Row, shortRoom, SPAN } from "../server/pulse.ts";
import { Show } from "../server/show.ts";
import { Stalls } from "../server/stalls.ts";
import { census, type Glance, Watch } from "../server/watch.ts";
import type { Song } from "../shared.ts";
import { TILES } from "../tiles.ts";
import { spotOf } from "../web/fail.ts";

const ROOM = "AbCdEfGh12345678";
const NOON = Date.UTC(2026, 11, 31, 9); // полдень в Москве

function shelf() {
  const rows: Row[] = [];
  const marks = new Map<string, Mark>();
  let broken = false;
  return {
    rows,
    marks,
    fail: (on: boolean) => (broken = on),
    add(more: Row[], list: Mark[]) {
      if (broken) throw new Error("диск полон");
      rows.push(...more.map((r) => ({ ...r })));
      for (const m of list) marks.set(m.id, { ...m });
    },
    mark: (id: string) => marks.get(id) ?? null,
    read: (span: number, from: number, prefix: string | string[] = "", to = Infinity) =>
      rows.filter(
        (r) => r.span === span && r.at >= from && r.at < to && [prefix].flat().some((x) => r.name.startsWith(x)),
      ),
    first: (prefix = "") =>
      rows
        .filter((r) => r.span === SPAN.day && r.name.startsWith(prefix))
        .reduce<number | null>((a, r) => Math.min(a ?? r.at, r.at), null),
  };
}
const place = (area: string, net: string) => ({ area, net, host: false });
const sum = (p: Pulse, name: string, span: 0 | 1 | 2 = SPAN.day) =>
  p
    .read(span, 0, name)
    .filter((r) => r.name === name)
    .reduce((s, r) => s + r.sum, 0);

describe("счётчики", () => {
  it("сутки меняются в шесть утра, новогодняя ночь остаётся одним днём", () => {
    const eve = Date.UTC(2026, 11, 31, 20, 30); // 23:30
    expect(dayOf(eve)).toBe(dayOf(eve + 6 * HOUR));
    expect(dayOf(eve + 7 * HOUR)).toBe(dayOf(eve) + DAY);
    expect(new Date(dayOf(eve)).toISOString()).toBe("2026-12-31T03:00:00.000Z");
  });

  it("один вечер считается один раз и после перезапуска, шаг пишется на час открытия", () => {
    let now = NOON;
    const base = shelf();
    const a = new Pulse(() => now);
    a.open(base);
    a.step(ROOM, "open", "pc");
    a.step(ROOM, "open", "pc");
    a.flush();
    now += 3 * HOUR;
    const b = new Pulse(() => now);
    b.open(base);
    b.step(ROOM, "open", "tv");
    b.step(ROOM, "on");
    b.flush();
    expect(sum(b, "way:open:pc")).toBe(1);
    expect(sum(b, "way:open:tv")).toBe(0);
    expect(b.read(SPAN.hour, 0, "way:on:pc").map((r) => r.at)).toEqual([NOON]);
  });

  it("телевизор вернулся в свой вечер на другие сутки: снова открыт и включён, первая песня не удваивается", () => {
    let now = NOON;
    const base = shelf();
    const a = new Pulse(() => now);
    a.open(base);
    a.step(ROOM, "open", "tv");
    a.step(ROOM, "on");
    a.started(ROOM, "песня", 1);
    for (let i = 0; i < 6; i++) a.listened(ROOM);
    now += 2 * HOUR;
    a.step(ROOM, "open", "tv"); // обрыв связи в те же сутки
    a.flush();
    now = NOON + DAY;
    const b = new Pulse(() => now);
    b.open(base);
    b.step(ROOM, "open", "tv");
    b.step(ROOM, "on");
    for (let i = 0; i < 6; i++) b.listened(ROOM);
    const days = (name: string) => b.read(SPAN.day, 0, name).map((r) => [r.at, r.sum]);
    for (const x of ["open", "on", "5"])
      expect(days(`way:${x}:tv`), x).toEqual([
        [dayOf(NOON), 1],
        [dayOf(NOON) + DAY, 1],
      ]);
    expect(days("stayed:песня")).toEqual([[dayOf(NOON), 1]]);
    // Вернулся один раз, во вторые сутки
    expect(days("way:back:tv")).toEqual([[dayOf(NOON) + DAY, 1]]);
  });

  it("вернулись это часть включивших: открывал, но не включал, ещё не вернулся", () => {
    let now = NOON;
    const p = new Pulse(() => now);
    const got = () => ["open", "on", "back"].map((x) => sum(p, `way:${x}:pc`));
    p.step(ROOM, "open", "pc");
    now += DAY;
    p.step(ROOM, "open", "pc");
    p.step(ROOM, "on");
    expect(got()).toEqual([2, 1, 0]);
    now += DAY;
    p.step(ROOM, "open", "pc");
    p.step(ROOM, "open", "pc");
    expect(got()).toEqual([3, 2, 1]);
  });

  it("ссылке вечер засчитан один раз, а кто был у нас до неё, не засчитан совсем", () => {
    let now = NOON;
    const base = shelf();
    const p = new Pulse(() => now);
    p.open(base);
    const got = (tag: string) => ["open", "on", "pair"].map((x) => sum(p, `tag:${x}:${tag}`));
    p.step(ROOM, "open", "tv");
    p.tagged(ROOM, "вк", now);
    p.step("другая", "open", "tv");
    now += DAY;
    p.step(ROOM, "open", "tv");
    p.tagged(ROOM, "вк", now - DAY);
    p.step(ROOM, "on");
    p.step(ROOM, "pair");
    p.step("другая", "open", "tv");
    p.tagged("другая", "тг", now);
    expect([got("вк"), got("тг")]).toEqual([
      [1, 1, 1],
      [0, 0, 0],
    ]);
    now += DAY;
    p.step(ROOM, "open", "tv");
    p.step(ROOM, "pair");
    expect([got("вк"), sum(p, "way:pair:tv")]).toEqual([[1, 1, 1], 2]);
  });

  it("телефон пришёл в старый вечер без экрана: пультов не больше, чем открытых вечеров", () => {
    let now = NOON;
    const p = new Pulse(() => now);
    p.step(ROOM, "pair");
    p.step(ROOM, "on");
    expect([sum(p, "way:pair:tv"), sum(p, "way:on:tv")]).toEqual([0, 0]);
    now += HOUR;
    p.step(ROOM, "open", "pc");
    p.step(ROOM, "pair");
    expect(["open", "pair", "on"].map((x) => sum(p, `way:${x}:pc`))).toEqual([1, 1, 1]);
    expect(sum(p, "way:pair:tv")).toBe(0);
    expect(p.read(SPAN.hour, 0, "way:pair:pc").map((r) => r.at)).toEqual([NOON + HOUR]);
  });

  it("счётчикам не хватило места: зрителей по местам не больше, чем всех", () => {
    const p = new Pulse(() => NOON);
    p.step(ROOM, "open");
    for (let i = 0; i < 4996; i++) p.tally(`шум ${i}`);
    p.step(ROOM, "on", undefined, place("Москва", "Билайн"));
    expect([sum(p, "way:on:tv"), sum(p, "geo:on:Москва|Билайн")]).toEqual([1, 0]);
  });

  it("место: зритель это включённый вечер, один раз за сутки, на день, когда его открыли", () => {
    let now = NOON;
    const p = new Pulse(() => now);
    const [home, dacha] = [place("Москва", "Билайн"), place("Тверская область", "МТС")];
    p.step(ROOM, "pair");
    p.step(ROOM, "open", "tv", home);
    p.step(ROOM, "open", "pc", dacha);
    expect(p.read(SPAN.day, 0, "geo:")).toEqual([]); // открыли, но не включили: ещё не зритель
    p.step(ROOM, "on", undefined, home);
    p.step(ROOM, "on", undefined, dacha);
    p.listened(ROOM, dacha);
    p.listened(ROOM);
    p.step("другой вечер 0001", "open", "tv", null);
    expect([sum(p, "geo:on:Москва|Билайн"), sum(p, "geo:on:Тверская область|МТС")]).toEqual([1, 0]);
    expect([sum(p, "geo:min:Тверская область|МТС"), sum(p, "minutes")]).toEqual([1, 2]);
    now += DAY;
    p.step(ROOM, "open", "tv", dacha);
    p.step(ROOM, "open", "tv", dacha);
    const days = p.read(SPAN.day, 0, "geo:on:").map((r) => [r.at, r.name, r.sum]);
    expect(days).toEqual([
      [dayOf(NOON), "geo:on:Москва|Билайн", 1],
      [dayOf(NOON) + DAY, "geo:on:Тверская область|МТС", 1],
    ]);
    // Мельче суток не пишем: по часу и провайдеру маленького города вечер можно было бы узнать
    for (const span of [SPAN.minute, SPAN.hour]) expect(p.read(span, 0, "geo:")).toEqual([]);
  });
  it("разделители в чужих именах строку не ломают", () => {
    const p = new Pulse(() => NOON);
    p.placed("drop", place("Москва|x", "Сеть: | дома"));
    p.placed("drop", null);
    p.placed("drop", undefined);
    expect(p.read(SPAN.day, 0, "geo:").map((r) => r.name)).toEqual(["geo:drop:Москваx|Сеть  дома"]);
  });

  it("минуты прослушивания открывают шаги 5 и 30", () => {
    const p = new Pulse(() => NOON);
    p.step(ROOM, "open", "tv");
    for (let i = 0; i < 31; i++) p.listened(ROOM);
    expect([sum(p, "way:5:tv"), sum(p, "way:30:tv"), sum(p, "way:60:tv"), sum(p, "minutes")]).toEqual([1, 1, 0, 31]);
  });

  it("база не пишется: числа ждут в памяти и доходят потом, ошибок наружу нет", () => {
    const base = shelf();
    const p = new Pulse(() => NOON);
    p.open(base);
    base.fail(true);
    p.count("ask");
    p.flush();
    expect(p.trouble).toBe("диск полон");
    p.count("ask");
    expect(sum(p, "ask")).toBe(2);
    base.fail(false);
    p.flush();
    expect(p.trouble).toBe("");
    expect(sum(p, "ask")).toBe(2);
    expect(base.rows.filter((r) => r.name === "ask" && r.span === SPAN.day)).toHaveLength(1);
  });

  it("номер комнаты никуда не попадает", () => {
    const base = shelf();
    const p = new Pulse(() => NOON);
    p.open(base);
    p.step(ROOM, "open", "tv");
    p.flush();
    expect(JSON.stringify([base.rows, [...base.marks]])).not.toContain(ROOM);
    expect(shortRoom(ROOM)).toMatch(/^[0-9a-f]{8}$/);
  });

  it("показания: среднее и пик", () => {
    const p = new Pulse(() => NOON);
    p.gauge("rooms", 10);
    p.gauge("rooms", 30);
    p.gauge("rooms", NaN);
    expect(p.read(SPAN.minute, 0, "rooms")[0]).toMatchObject({ sum: 40, n: 2, max: 30 });
  });
});

describe("клип ждёт сеть", () => {
  let now = 0;
  /** Комната, где идёт песня n. got: сколько остановок посчитано у каждого места с прошлого раза */
  function room(name: string) {
    now = NOON;
    const s = new Stalls("", () => now);
    const [a, b] = [`${name} А`, `${name} Б`];
    const got = () => [a, b].map((x) => sum(pulse, `geo:stall:${x}|Сеть`));
    return { s, a: () => ({ place: place(a, "Сеть") }), b: () => ({ place: place(b, "Сеть") }), got };
  }
  it("один раз на песню и экран: пошёл снова, стоит долго, песню сменили, экран закрыли", () => {
    const { s, a, b, got } = room("раз");
    const [one, two] = [a(), b()];
    s.hear(one, { n: 1, stuck: true }, 1);
    expect(got()).toEqual([0, 0]); // рано: вдруг клип не открылся
    now += 3000;
    s.hear(one, { n: 1, pos: 5 }, 1);
    for (let i = 0; i < 5; i++, now += 5000) s.hear(one, { n: 1, stuck: true }, 1);
    expect(got()).toEqual([1, 0]);
    s.hear(two, { n: 1, stuck: true }, 1);
    now += 5000;
    s.hear(two, { n: 1, stuck: true }, 1);
    expect(got()).toEqual([1, 0]);
    now += 5000;
    s.hear(two, { n: 1, stuck: true }, 1);
    expect(got()).toEqual([1, 1]);
    s.hear(one, { n: 2, stuck: true }, 2);
    s.hear(two, { n: 3 }, 3); // «Дальше»: ждать не стали
    expect(got()).toEqual([2, 1]);
    s.hear(one, { n: 3, stuck: true }, 3);
    s.leave(one);
    s.leave(two);
    expect(got()).toEqual([3, 1]);
  });
  it("клип не открылся: это не сеть, хотя сначала экран говорит просто, что стоит", () => {
    const { s, a, got } = room("сломан");
    const one = a();
    s.hear(one, { n: 1, stuck: true }, 1);
    now += 4000;
    s.hear(one, { n: 1, stuck: true }, 1);
    now += 1000;
    s.hear(one, { n: 1, broken: true, stuck: true }, 1);
    for (let i = 0; i < 5; i++, now += 5000) s.hear(one, { n: 1, stuck: true }, 1);
    s.hear(one, { n: 2, stuck: true }, 2);
    s.hear(one, { n: 2, broken: true, ended: true }, 2);
    s.hear(one, { n: 3 }, 3);
    s.leave(one);
    expect(got()).toEqual([0, 0]);
  });
  it("связь оборвалась вместе с клипом: вернувшийся экран второй раз не считаем, а соседний считаем", () => {
    const { s, a, got } = room("обрыв");
    const back = (old?: object) => {
      const fresh = a();
      if (old) s.leave(old);
      s.hear(fresh, { n: 1, stuck: true }, 1);
      now += 9000;
      s.hear(fresh, { n: 1, stuck: true }, 1);
      return fresh;
    };
    const first = back();
    expect(got()).toEqual([1, 0]);
    const second = back(first);
    // Сервер ещё не знает, что прежняя связь оборвалась
    now += 11_000;
    const third = back();
    expect(got()).toEqual([1, 0]);
    s.leave(second);
    // Два телевизора в одном доме, оба на связи
    const near = a();
    s.hear(near, { n: 1, stuck: true }, 1);
    now += 4000;
    s.hear(third, { n: 1, stuck: true }, 1);
    now += 4000;
    s.hear(near, { n: 1, stuck: true }, 1);
    expect(got()).toEqual([2, 0]);
  });
  it("пульт, проба и слова о другой песне не в счёт", () => {
    const { s, a, got } = room("чужие");
    const was = pulse.read(SPAN.day, 0, "geo:stall:").length;
    for (const who of [{}, { place: null }]) {
      s.hear(who, { n: 1, stuck: true }, 1);
      now += 9000;
      s.hear(who, { n: 1, stuck: true }, 1);
      s.leave(who);
    }
    const one = a();
    s.hear(one, { n: 7, stuck: true }, 1);
    now += 9000;
    s.hear(one, { n: 7, stuck: true }, 1);
    s.leave(one);
    expect([pulse.read(SPAN.day, 0, "geo:stall:").length - was, ...got()]).toEqual([0, 0, 0]);
  });
});

describe("наблюдатель за эфиром", () => {
  const SONGS = Array.from({ length: 30 }, (_, i): Song => ({
    id: `w${i}`,
    artist: `a${i}`,
    title: `t${i}`,
    year: null,
    group: "ru",
    must: false,
    clip: `clip${i}`,
    shift: 0,
    words: true,
    gain: 1,
  }));
  const got = (name: string) => sum(pulse, name);
  const all = (prefix: string) => pulse.read(SPAN.day, 0, prefix).reduce((s, r) => s + r.sum, 0);

  it("отличает пропуск от дослушанной песни, клипы гостей не называет", () => {
    const show = new Show(SONGS, TILES);
    const w = new Watch("комната-песен", false);
    const go = (a: string, x?: string) => (show.do({ a, x }), w.did({ a, x }), w.see(show));
    w.see(show);
    const first = show.cur.id;
    go("ok");
    expect(got(`song:${first}`)).toBe(1);
    show.report({ n: show.s.n, pos: 40, dur: 200 });
    w.see(show);
    go("next");
    expect(got(`skip:${first}`)).toBe(1);
    const second = show.cur.id;
    show.report({ n: show.s.n, pos: 195, dur: 200 });
    w.see(show);
    show.report({ n: show.s.n, ended: true });
    w.see(show);
    expect(got(`skip:${second}`)).toBe(0);
    const third = show.cur.id;
    w.fail(show);
    w.fail(show); // экран ждёт на той же песне и пробует снова: сбой один
    show.report({ n: show.s.n, ended: true, broken: true });
    w.see(show);
    expect([got(`skip:${third}`), got(`broken:${third}`)]).toEqual([0, 1]);
    show.addSong({ ...SONGS[0]!, id: "link:секрет" });
    go("playNow", "link:секрет");
    expect(all("song:link")).toBe(1);
    expect(JSON.stringify(pulse.read(SPAN.day, 0))).not.toContain("секрет");
  });

  it("реклама: первый и второй показ, пропуск, прерванный игрой не в счёт, в песни не идёт", () => {
    const show = new Show(SONGS, TILES, { on: true, mode: "clip", ad: { from: 0, shown: 0, now: "soon" } });
    // Полдень: у полуночи рекламы нет
    show.zone = 720 - (new Date().getUTCHours() * 60 + new Date().getUTCMinutes());
    show.ad = { ...SONGS[0]!, ...AD };
    const w = new Watch("вечер-с-рекламой", false);
    const seen = () => ["first", "second", "skip"].map((x) => all(`way:ad-${x}:`));
    const end = () => (show.report({ n: show.s.n, ended: true }), w.see(show, "ended"));
    const links = all("song:link");
    w.opened("tv");
    w.see(show);
    end();
    show.do({ a: "guide" });
    w.see(show);
    expect(seen()).toEqual([0, 0, 0]);
    show.do({ a: "go", x: "clip" });
    end();
    end();
    expect(seen()).toEqual([1, 0, 0]);
    show.s.ad.now = "soon";
    end();
    show.do({ a: "next" });
    w.see(show);
    expect(seen()).toEqual([1, 1, 1]);
    expect(all("song:link")).toBe(links);
  });

  it("реклама на пульте: комната идёт в счёт один раз, чужое и пробы не идут", () => {
    const rooms = (x: string) => all(`way:ad-${x}:`);
    const [one, two, demo] = [new Watch("реклама-1", false), new Watch("реклама-2", false), new Watch("проба", true)];
    for (const w of [one, two, demo]) w.opened("tv");
    for (const w of [one, one, two, demo]) w.ad("link");
    two.ad("window", true);
    for (const x of ["first", "чужое", 1]) one.ad(x);
    expect([rooms("link"), rooms("window")]).toEqual([2, 0]);
  });

  it("конец клипа без последнего отчёта о позиции не пропуск, свайп и отмена считаются отдельно", () => {
    const show = new Show(
      SONGS.map((s) => ({ ...s, id: "end-" + s.id })),
      TILES,
    );
    const w = new Watch("вечер-с-концом", false);
    w.see(show);
    show.do({ a: "ok" });
    w.see(show);
    const first = show.cur.id;
    const next = show.s.order[1]!;
    w.did({ a: "later", x: next });
    w.did({ a: "recall", x: next });
    show.report({ n: show.s.n, ended: true });
    w.see(show, "ended");
    expect([got(`firstEnd:${first}`), got(`skip:${first}`), got(`later:${next}`), got(`recall:${next}`)]).toEqual([
      1, 0, 1, 1,
    ]);
  });

  it("учебный заказ и смена первой песни не портят статистику выбора", () => {
    const show = new Show(
      SONGS.map((s) => ({ ...s, id: "tutorial-" + s.id })),
      TILES,
    );
    const w = new Watch("учебный-вечер", false);
    w.see(show);
    show.do({ a: "ok" });
    w.see(show);
    const first = show.cur.id;
    const next = show.s.order[4]!;
    const order = { a: "add", x: next, lesson: true };
    show.do(order);
    w.did(order);
    w.see(show, "lesson");
    show.do({ a: "next" });
    w.see(show, "lesson");
    expect([got(`order:${next}`), got(`skip:${first}`), got(`firstSkip:${first}`)]).toEqual([0, 0, 0]);
    expect([got(`lessonOrder:${next}`), got(`lessonSkip:${first}`), got(`firstLesson:${first}`)]).toEqual([1, 1, 1]);
    show.do({ a: "next" });
    w.see(show);
    expect(got(`skip:${next}`)).toBe(1);
  });

  it("проба на лендинге и «Особый момент» в счёт не идут", () => {
    const before = all("song:") + all("game:");
    const show = new Show(SONGS, TILES);
    const demo = new Watch("проба", true);
    demo.see(show);
    show.do({ a: "ok" });
    demo.see(show);
    const w = new Watch("тайна", false);
    w.see(show);
    show.begin([{ kind: "ring", tag: "", title: "имя" }] as never, null);
    w.see(show);
    show.do({ a: "stop" });
    w.see(show);
    expect(all("song:") + all("game:")).toBe(before);
  });

  it("программа в счёт не идёт, пока в её вечер не зашёл человек", () => {
    const w = new Watch("вечер-программы", false);
    const before = all("way:") + all("tag:");
    w.opened("pc", true);
    w.paired(true);
    w.tagged("hello|vk", 0);
    expect(all("way:") + all("tag:")).toBe(before);
    w.opened("tv");
    w.opened("pc", true);
    w.paired();
    expect(all("way:")).toBeGreaterThan(before);
  });

  it("перепись сходится: вечера и пробы это занятые места, занятия это вечера", () => {
    /** За всеми экранами и пультами люди */
    const look = (x: Omit<Glance, "people">): Glance => ({ ...x, people: { screens: x.screens, remotes: x.remotes } });
    const x = census([
      look({ demo: false, doing: "clip", screens: ["tv", "pc"], remotes: ["phone", "phone"], heard: true }),
      look({ demo: false, doing: "wait", screens: ["phone"], remotes: [], heard: false }),
      look({ demo: false, doing: "pause", screens: [], remotes: ["pc"], heard: false }),
      look({ demo: false, doing: "wait", screens: [], remotes: [], heard: false }),
      look({ demo: true, doing: "clip", screens: ["pc"], remotes: ["phone"], heard: true }),
    ]);
    expect(x).toEqual({
      taken: 5,
      rooms: 4,
      demos: 1,
      tv: 1,
      pc: 1,
      phone: 1,
      remotes: 3,
      doing: { clip: 1, wait: 1, off: 2 },
      people: {
        all: 8,
        from: { hello: 1, air: 3, pult: 4 },
        kinds: { tv: 1, pc: 3, phone: 4 },
        doing: { clip: 3, wait: 1, pult: 4 },
      },
    });
    const add = (parts: Record<string, number>) => Object.values(parts).reduce((a, b) => a + b, 0);
    expect(add(x.doing)).toBe(x.rooms);
    for (const parts of [x.people.from, x.people.kinds, x.people.doing]) expect(add(parts)).toBe(x.people.all);
    expect(census([]).people).toEqual({
      all: 0,
      from: { hello: 0, air: 0, pult: 0 },
      kinds: { tv: 0, pc: 0, phone: 0 },
      doing: {},
    });
  });
});

describe("журнал", () => {
  it("вырезает ссылки, адреса, номера и чужие слова", () => {
    const x = clean(
      "ERROR: [youtube] dQw4w9WgXcQ: Video unavailable https://youtu.be/dQw4w9WgXcQ 192.168.1.20 /srv/data/links/a.mp4",
    );
    expect(x).toBe("ERROR: [youtube] Video unavailable [ссылка] [адрес] a.mp4");
    expect(clean("room AbCdEfGh12345678 код 123456")).toBe("room [номер] код #");
    const y = clean('Unexpected token "Мама печёт пирог" in JSON, Вася', true);
    expect(y).not.toMatch(/[а-яё]{2}/i);
    expect(y).toContain("Unexpected token");
    for (const ip of ["fdab:abcd::1", "2a00:abcd::a", "2001:db8:1:2:3:4:5:6", "::1", "fe80::"])
      expect(clean(`connection to ${ip} failed`)).toBe("connection to [адрес] failed");
    expect(clean("ip:2a00:abcd::a")).toBe("ip:[адрес]");
    for (const fine of ["PipelineStatus::DECODE at tv.js:12:5", "в 12:30:45", "a:b:c"]) expect(clean(fine)).toBe(fine);
  });

  it("беда через датацентр это другая запись", () => {
    const j = new Journal(() => NOON);
    j.note("warn", "Экран", "TypeError: x", `Chrome 138, телевизор, ${FAR}`, true);
    j.note("warn", "Экран", "TypeError: x", "Chrome 138, телевизор", true);
    j.note("warn", "Экран", "TypeError: x", "Chrome 138, телевизор", true);
    expect(j.list().map((x) => [x.place.endsWith(FAR), x.n]).sort()).toEqual([[false, 2], [true, 1]]); // prettier-ignore
  });

  it("одинаковые сворачивает, ищет и фильтрует", () => {
    let now = NOON;
    const j = new Journal(() => now);
    j.version = "abc";
    j.note("error", "Голос", "ответ 500");
    now += MINUTE;
    j.note("error", "Голос", "ответ 502");
    j.note("info", "Сервер", "Запущен");
    expect(j.list({ level: "error" })).toMatchObject([
      { n: 2, first: NOON, last: now, text: "ответ 502", version: "abc" },
    ]);
    expect(j.list({ q: "сервер ЗАПУЩЕН" })).toHaveLength(1);
    expect(j.list({ q: "нет такого" })).toHaveLength(0);
  });
});

describe("вести со страниц", () => {
  const TV = "Mozilla/5.0 (Linux; Android 9; MiTV-AXSO0) AppleWebKit/537.36 Chrome/138.0.0.0 Safari/537.36";
  const PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36";
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1";
  it("узнаёт устройство и браузер", () => {
    expect([TV, PC, IPHONE].map((x) => kindOf(x))).toEqual(["tv", "pc", "phone"]);
    expect(kindOf(PC, "m")).toBe("phone");
    // Движок у Яндекса на телевизоре бывает на годы старше самого браузера
    const BEAMER =
      "Mozilla/5.0 (Linux; Android 13; wv) Version/4.0 Chrome/101.0.4951.61 YaBrowser/26.8.1.703 (lite) TV";
    expect([TV, IPHONE, "", `${PC} YaBrowser/24`, BEAMER].map(browserOf)).toEqual([
      "Chrome 138",
      "Safari 18",
      "браузер неизвестен",
      "YaBrowser 24 (Chrome 143)",
      "YaBrowser 26 (Chrome 101)",
    ]);
  });
  it("принимает только знакомое", () => {
    expect(hear({ tour: "quit", at: 5, of: 28 }, PC, "1")).toBe(true);
    for (const x of [
      null,
      5,
      {},
      { come: 1 },
      { here: 0 },
      { here: 4, was: "" },
      { here: "guest", was: "" },
      { here: 0, was: "вчера" },
      { here: 0, was: "2026-02-31 1" },
      { here: 0, was: "2026-02-28 7" },
      { tour: "x", of: 5 },
      { tour: "quit", of: 5 },
      { tour: "start", of: 1e9 },
      { fail: "x", page: "constructor" },
    ])
      expect(hear(x, PC, "1")).toBe(false);
    expect(hear({ here: 0, was: "" }, "Googlebot/2.1", "1")).toBe(false);
    expect(hear({ here: 0, was: "" }, PC.replace("Chrome", "HeadlessChrome"), "1")).toBe(false);
    expect(hear({ here: 0, was: "" }, PC, "1")).toMatch(/^\d{4}-\d\d-\d\d \d+$/);
  });
  describe("клип не открылся", () => {
    const song = (clip: string, title: string) => ({ clip, artist: "Проверочный хор", title }) as Song;
    // Названия и номера разнятся одними цифрами: записи всё равно разные
    const [one, two] = [song("AbCdEfGh-01", "Зима 1"), song("AbCdEfGh-02", "Зима 2")] as const;
    const songs = new Map([one, two].map((s) => [s.clip, s]));
    const WHY =
      "DECODE, address, net 1, ready 1 (PipelineStatus::PIPELINE_ERROR_DECODE), server 206, first DECODE, blob";
    const LOST = "NETWORK, blob, net 3, ready 0, server silent, first DECODE, blob";
    let ip = 0;
    const say = (more: object, agent = TV, page = "clip") =>
      expect(hear({ fail: WHY, at: "", page, ...more }, agent, `клип ${++ip}`, songs)).toBe(true);
    /** Записи, которые появились или прибавили после действия */
    const news = (act: () => void) => {
      const was = new Map(journal.list().map((x) => [x.key, x.n]));
      act();
      return journal
        .list()
        .map((x) => ({ ...x, n: x.n - (was.get(x.key) ?? 0) }))
        .filter((x) => x.n);
    };

    it("песню называет каталог, запись одна на песню, причину и браузер", () => {
      const list = news(() => {
        say({ clip: one.clip, sec: 63 });
        say({ clip: one.clip, sec: 7, fail: WHY.replace("ready 1", "ready 0") });
        say({ clip: one.clip, sec: 64, fail: LOST });
        say({ clip: one.clip, sec: 64 }, IPHONE);
        say({ clip: one.clip, sec: 63 });
        say({ clip: two.clip, sec: 63 });
      });
      const [first, second] = ["Проверочный хор — Зима 1, AbCdEfGh-01", "Проверочный хор — Зима 2, AbCdEfGh-02"];
      expect(list.every((x) => x.source === "Клип не открылся")).toBe(true);
      expect(list.map((x) => `${x.n} ${x.place} ${x.text}`).sort()).toEqual(
        [
          `3 Chrome 138, телевизор ${first}, 63 с: ${WHY}`,
          `1 Chrome 138, телевизор ${first}, 64 с: ${LOST}`,
          `1 ${browserOf(IPHONE)}, телефон ${first}, 64 с: ${WHY}`,
          `1 Chrome 138, телевизор ${second}, 63 с: ${WHY}`,
        ].sort(),
      );
      expect(journal.list({ q: "ХОР зима 2," })).toHaveLength(1);
    });
    it("браузер не пустил видео: одна тихая запись на все песни, а испорченный файл и чужой ответ сервера остаются бедой", () => {
      const why = "SOURCE, address, net 3, ready 0 (MEDIA_ELEMENT_ERROR: Format error)";
      const shut = `${why}, server 206, stock 2 clips, 34 MB, slipped 0, disk 1 of 2640 MB, first ${why}`;
      const list = news(() => {
        for (const s of [one, two]) say({ clip: s.clip, sec: 0, fail: shut }, PC);
        say({ fail: `opener, ${why}, server 206, stock 0 clips, 0 MB, slipped 1, disk 0 of 0 MB` }, PC);
      });
      expect(list.map((x) => [x.level, x.source, x.n])).toEqual([["info", "Браузер зрителя", 3]]);
      const ours = [
        shut.replace("server 206", "server 404"),
        shut.replaceAll("MEDIA_ELEMENT_ERROR: Format error", "DEMUXER_ERROR_COULD_NOT_OPEN: open context failed"),
        shut.replaceAll("ready 0 ", "ready 0, no codec "),
        `opener, ${why}`,
      ];
      for (const fail of ours)
        expect(news(() => say({ clip: one.clip, sec: 0, fail }, PC)).map((x) => x.level)).toEqual(["warn"]);
    });
    it("браузер берёт куски клипа не с того места: одна тихая запись, обходим это сами", () => {
      const list = news(() => {
        for (let i = 0; i < 2; i++) say({ fail: "clip parts are shifted" });
      });
      expect(list.map((x) => [x.level, x.source, x.n])).toEqual([["info", "Браузер зрителя", 2]]);
      expect(list[0]!.text).toMatch(/^Берёт куски клипа не с того места/);
    });
    it("новая версия посреди вечера не вышла, играет прежняя: запись тихая", () => {
      const list = news(() => say({ fail: "Fresh page: does not play", page: "screen", clip: undefined }, TV));
      expect(list.map((x) => [x.level, x.source, x.text])).toEqual([
        ["info", "Новая версия", "Осталась прежняя страница: Fresh page: does not play"],
      ]);
    });
    it("реплика оборвалась на экране: запись тихая, одна на причину", () => {
      const list = news(() => {
        for (const x of ["stall, 5.9 of 12.0 s", "stall, 2.1 of 9.4 s", "link, 3.0 of 12.0 s"])
          say({ fail: `Voice cut: ${x}`, page: "screen", clip: undefined }, TV);
      });
      expect(list.map((x) => `${x.level} ${x.source} ${x.n}`).sort()).toEqual(["info Голос 1", "info Голос 2"]);
    });
    it("запись голоса не открылась из памяти, играем по адресу: запись тихая", () => {
      const fail = "Voice by address: memory refused (MEDIA_ELEMENT_ERROR: Format error)";
      const list = news(() => say({ fail, page: "screen", clip: undefined }, TV));
      expect(list.map((x) => [x.level, x.source, x.text])).toEqual([
        ["info", "Голос", `Из памяти запись не открылась, играем по адресу: ${fail}`],
      ]);
    });
    it("ответ с клипом замолчал: тихая запись, дежурного не будит", () => {
      const fail = "Clip went silent: net 2, ready 2";
      const list = news(() => say({ fail, page: "clip", clip: undefined }, TV));
      expect(list.map((x) => `${x.level} ${x.source} ${x.n}`)).toEqual(["info Клип замолчал 1"]);
    });
    it("экран не дошёл до зеркала: тихая запись, а подвело посреди клипа: предупреждение", () => {
      const told = (fail: string) =>
        news(() => say({ fail, page: "clip", clip: undefined }, TV)).map((x) => [x.level, x.source, x.text]);
      expect(told("mirror is out of reach")).toEqual([
        ["info", "Зеркала", "Экран до зеркала не дошёл, берёт клипы с главного сервера: mirror is out of reach"],
      ]);
      expect(told("mirror let us down")).toEqual([["warn", "Клип не открылся", "mirror let us down"]]);
    });
    it("клип брали в обход: тихая запись, удача и неудача порознь", () => {
      const list = news(() => {
        for (const x of ["arrived", "no better"])
          say({ fail: `Clip took a detour: ${x}`, page: "clip", clip: undefined }, TV);
      });
      expect(list.map((x) => `${x.level} ${x.source} ${x.n}`)).toEqual(["info Клип в обход 1", "info Клип в обход 1"]);
    });
    it("ошибка в чужом файле или в коде, вставленном в страницу: тихая запись, а наши файлы и ошибки без места остаются бедой", () => {
      const fail = "TypeError: Cannot read properties of undefined (reading 'x')";
      const at = (spot: string, page = "screen") =>
        news(() => hear({ fail, page, at: spot }, PC, `чужой ${++ip}`, songs)).map((x) => [x.level, x.source]);
      for (const spot of [
        "200.js:1:761",
        "content-script.js:1:5",
        "inject.bundle.js:7",
        "m:1:19",
        "tv:12:3",
        "hello:1:5",
      ])
        for (const page of ["hello", "screen"]) expect(at(spot, page)).toEqual([["info", "Браузер зрителя"]]);
      for (const spot of ["index-CYfjitCd.js:1:761", "moment-frame-DCE85soQ.js:1:7", "p-4LSDjNbM.js:2:1", ""])
        expect(at(spot)).toEqual([["warn", "Экран"]]);
    });
    it("чужой код в самой странице: место видно и на главной, где у адреса нет имени", () => {
      const quiet = ["info", "Браузер зрителя"];
      for (const [path, want, as] of [
        ["", "hello:1:1325", quiet],
        ["?t=vk#top", "hello:1:1325", quiet],
        ["m?t=vk", "m:1:1325", quiet],
        ["assets/hello-B0vTXFfW.js", "hello-B0vTXFfW.js:1:1325", ["warn", "Лендинг"]],
      ] as const) {
        const at = spotOf({ filename: `https://example.com/${path}`, lineno: 1, colno: 1325 });
        const list = news(() => hear({ fail: `беда ${path}`, page: "hello", at }, PC, `место ${++ip}`, songs));
        expect(list.map((x) => [x.level, x.source, x.place.split(", ")[0]])).toEqual([[...as, want]]);
      }
    });
    it("адрес вместо имени файла в журнал не проходит, имя с версией проходит", () => {
      for (const [at, want] of [
        ["192.0.2.1:123", "Chrome 138, телевизор"],
        ["192.0.2.1.js:123", "Chrome 138, телевизор"],
        ["tv-1.2.3.js:12:5", "tv-1.2.3.js:12:5, Chrome 138, телевизор"],
      ])
        expect(news(() => hear({ fail: `беда ${at}`, page: "screen", at }, TV, "9", songs))[0]!.place).toBe(want!);
    });
    it("из-за VPN: видно в записи, а страна и провайдер нет", () => {
      const ask = (org: string) => {
        use({
          city: { get: () => ({ country: { iso_code: "NL" } }) } as never,
          asn: { get: () => ({ autonomous_system_organization: org }) },
        });
        return news(() => hear({ fail: WHY, page: "clip", clip: two.clip }, TV, "192.0.2.77", songs)).map(
          (x) => x.place,
        );
      };
      const [far, near] = [ask("Hetzner Online GmbH"), ask("Ziggo B.V.")];
      use({});
      expect([far, near]).toEqual([[`Chrome 138, телевизор, ${HOSTS.replace("Д", "д")}`], ["Chrome 138, телевизор"]]);
      expect(JSON.stringify(journal.list())).not.toMatch(/Hetzner|Ziggo|Нидерланды|192\.0/);
    });
    it("выдуманная причина новых записей не плодит", () => {
      const made = ["DECODER, x", "DECODEDECODE", "ZZZZ", "zzzz", "NONE, address"];
      expect(news(() => made.forEach((fail) => say({ clip: two.clip, fail }))).map((x) => x.n)).toEqual([made.length]);
    });
    it("чужой номер и подделка в журнал не попадают", () => {
      const fakes = [
        "Vasya-Pupki",
        "",
        "<img src=x onerror=alert(1)>",
        "Вася".repeat(300),
        "__proto__",
        "constructor",
        { clip: one.clip },
        [one.clip],
        ` ${one.clip}`,
        null,
        7,
        true,
      ];
      const list = news(() => fakes.forEach((clip, i) => say({ clip, sec: i })));
      expect(list.map((x) => [x.text, x.n])).toEqual([[`Не песня из каталога, 11 с: ${WHY}`, fakes.length]]);
    });
    it("секунда только целая, на негодную не смотрим", () => {
      const bad = ["63", -1, 1.5, 1e9, null, { a: 1 }, "<b>"];
      const list = news(() => bad.forEach((sec) => say({ clip: one.clip, sec })));
      expect(list.map((x) => [x.text, x.n])).toEqual([[`Проверочный хор — Зима 1, AbCdEfGh-01: ${WHY}`, bad.length]]);
    });
    it("старая страница и опенинг без номера, у других ошибок песни нет", () => {
      const list = news(() => {
        say({});
        say({ fail: "opener, SOURCE, address, net 3, ready 0" });
        say({ fail: "x is not a function", clip: one.clip, sec: 5 }, TV, "screen");
      });
      expect(list.map((x) => x.text).sort()).toEqual(
        [WHY, "opener, SOURCE, address, net 3, ready 0", "x is not a function"].sort(),
      );
    });
  });
  it("один гость за сутки один раз и на одном месте", () => {
    // 5:59 и 6:00 по Москве далёкого дня: в общем счётчике больше никого нет
    const at = Date.UTC(2030, 0, 1, 2, 59);
    const now = () => ["guest:pc", "fresh", "pult", "saw", "stayed"].map((x) => sum(pulse, `who:${x}`));
    const start = now();
    const plus = () => now().map((x, i) => x - start[i]!);
    const [looked, pult, saw, stayed] = Object.values(PLACE) as [number, number, number, number];
    const today = "2029-12-31";
    expect(visit(looked, "", "pc", at)).toBe(`${today} ${MINUTE}`);
    expect(plus()).toEqual([1, 1, 0, 0, 0]);
    visit(looked, `${today} 0`, "pc", at); // обновили страницу
    visit(pult, `${today} 0`, "pc", at);
    expect(plus()).toEqual([1, 1, 1, 0, 0]);
    visit(looked, `${today} 1`, "pc", at); // пульт открыл лендинг и остался пультом
    expect(plus()).toEqual([1, 1, 1, 0, 0]);
    visit(saw, `${today} 1`, "pc", at); // сам сел смотреть: на двух местах сразу его нет
    expect(plus()).toEqual([1, 1, 0, 1, 0]);
    visit(stayed, `${today} 2`, "pc", at);
    visit(pult, `${today} 3`, "pc", at);
    expect(plus()).toEqual([1, 1, 0, 1, 1]);
    expect(visit(saw, `${today} 3`, "pc", at + MINUTE)).toBe(`2030-01-01 ${DAY}`); // новые сутки
    expect(plus()).toEqual([2, 1, 0, 2, 1]);
    visit(pult, "бывал", "pc", at); // заходил, когда мест ещё не помнили
    visit(looked, today, "pc", at);
    expect(plus()).toEqual([4, 1, 1, 2, 1]);
    visit(stayed, "", "pc", at); // сразу на высокое место: и на нижних двух он тоже посчитан
    expect(plus()).toEqual([5, 2, 1, 3, 2]);
  });
  it("планшет узнаём по экрану, телевизор с ним не путаем", () => {
    const TAB = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36";
    const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
    expect([TAB, IPAD].map((x) => kindOf(x, "", true))).toEqual(["phone", "phone"]);
    expect([TAB, IPAD].map((x) => kindOf(x))).toEqual(["tv", "pc"]);
    expect([TV, PC].map((x) => kindOf(x, "", true))).toEqual(["tv", "pc"]);
  });
});

describe("вход хозяина", () => {
  const KEY = "ключ-ключ-ключ-ключ";
  it("подпись живёт 30 дней и умирает вместе с ключом", () => {
    const t = ticket(KEY, NOON);
    expect(t).not.toContain(KEY);
    expect(valid(KEY, t, NOON + 29 * DAY)).toBe(true);
    expect(valid(KEY, t, NOON + 31 * DAY)).toBe(false);
    expect(valid("другой ключ", t, NOON)).toBe(false);
    expect(valid(KEY, `${NOON + 99 * DAY}.${t.split(".")[1]}`, NOON)).toBe(false);
    for (const x of ["", ".", "1.2", "undefined"]) expect(valid(KEY, x, NOON)).toBe(false);
    expect([same("а", "а"), same("а", "аб")]).toEqual([true, false]);
  });
});

const FINE: Vitals = {
  rooms: 20,
  limit: 200,
  screens: 20,
  refused: 0,
  drops: 0,
  torn: 0,
  broken: 0,
  failed: 0,
  idle: CALMLY,
  voice: 0,
  brain: 0,
  models: [],
  brainLimit: 0,
  clip: 0,
  robot: false,
  memory: 0.4,
  own: 0.2,
  disk: 0.5,
  cpu: 0.1,
  lag: 3,
  errors: 0,
  crashed: false,
  trouble: "",
};
describe("строка здоровья", () => {
  const fine = FINE;
  it("молчит, когда всё хорошо, и называет беду первой", () => {
    expect(signs(fine)).toEqual([]);
    expect(signs({ ...fine, drops: 3 })).toEqual([]); // пара телевизоров выключилась
    // Рвётся у одного: письма не будет, на странице хозяина видно
    expect(signs({ ...fine, drops: 9, torn: 1 })[0]!.level).toBe("warn");
    expect(signs({ ...fine, drops: 9, torn: 3 })[0]!.level).toBe("bad");
    const x = signs({ ...fine, voice: 5, refused: 2 });
    expect(x.map((s) => s.level)).toEqual(["bad", "warn"]);
    expect(x[0]!.what).toContain("Студия полна");
    for (const one of [
      { disk: 0.98 },
      { own: 0.95 },
      { lag: 1500 },
      { crashed: true },
      { trouble: "x" },
      { robot: true },
    ])
      expect(signs({ ...fine, ...one })).toHaveLength(1);
  });
});

describe("модели нейросети", () => {
  const crew = (main: boolean, spare: boolean, sms = false): Vitals["models"] => [
    { name: "a", roles: ["main"], down: main },
    { name: "b", roles: ["spare"], down: spare },
    { name: "c", roles: ["sms"], down: sms },
  ];
  const look = (models: Vitals["models"]) => signs({ ...FINE, models }).map((s) => `${s.level} ${s.what}`);
  it("одна лежит: видно какая. Лежат обе: пишем хозяину", () => {
    expect(look(crew(false, false))).toEqual([]);
    expect(look(crew(true, false))).toEqual(["warn Модель a не отвечает"]);
    expect(look(crew(false, true))).toEqual(["warn Модель b не отвечает"]);
    expect(look(crew(false, false, true))).toEqual(["warn Модель c не отвечает"]);
    expect(look(crew(true, true))).toEqual(["bad Нейросеть не отвечает, Аркадий говорит заготовками"]);
  });
  it("модель одна и лежит: тоже пишем", () => {
    const [one] = signs({ ...FINE, brain: 5, models: [{ name: "a", roles: ["main", "sms"], down: true }] });
    expect(one!.level).toBe("bad");
  });
});

describe("клипы не открываются", () => {
  const seen = (rooms: number, failed: number, broken: number) =>
    signs({ ...FINE, rooms, failed, broken }).map((s) => s.level)[0] ?? "тихо";
  it("один телефон не тревога, а беда у многих тревога", () => {
    expect(seen(20, 1, 2)).toBe("тихо"); // две битые песни пропустили и смотрят дальше
    expect(seen(20, 1, 8)).toBe("warn"); // 26 декабря так зажглась красная
    expect(seen(20, 2, 8)).toBe("warn");
    expect(seen(20, 3, 3)).toBe("bad");
    expect(seen(200, 5, 6)).toBe("warn"); // при полной студии по одному сбою бывает всегда
    expect(seen(200, 40, 40)).toBe("bad");
    expect(seen(20, 0, 8)).toBe("warn"); // сервер перезапустили: вечера забыл, числа в базе
  });
  it("вечер выходит из счёта через десять минут, а пока стоит, остаётся", () => {
    let now = NOON;
    const homes = new Homes(() => now);
    homes.add("а");
    homes.add("а");
    homes.add("б");
    expect(homes.size).toBe(2);
    now += 9 * MINUTE;
    homes.add("а");
    now += 2 * MINUTE;
    expect(homes.size).toBe(1);
  });
  it("причина доходит до журнала целиком, а адреса и номера нет", () => {
    const why = "SOURCE, address, net 3, ready 0, server 206, first DECODE, blob";
    const chrome = "PipelineStatus::DEMUXER_ERROR_COULD_NOT_OPEN: FFmpegDemuxer: open context failed";
    expect(clean(`${why} (${chrome})`, true)).toBe(`${why} (${chrome})`);
    const x = clean("404: https://site.ru/clip/ah8cIW6KWPM?v=1 /clip/ah8cIW6KWPM AbCdEfGh12345678AbCdEfGh", true);
    expect(x).not.toMatch(/ah8c|site|AbCd/);
  });
});
