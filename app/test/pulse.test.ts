import { describe, expect, it } from "vite-plus/test";
import { same, ticket, valid } from "../server/admin.ts";
import { hear } from "../server/beat.ts";
import { browserOf, kindOf } from "../server/device.ts";
import { signs, type Vitals } from "../server/health.ts";
import { clean, Journal } from "../server/journal.ts";
import { DAY, dayOf, HOUR, type Mark, MINUTE, Pulse, pulse, type Row, shortRoom, SPAN } from "../server/pulse.ts";
import { Show } from "../server/show.ts";
import { census, Watch } from "../server/watch.ts";
import type { Song } from "../shared.ts";
import { TILES } from "../tiles.ts";
import { nice } from "../web/chart.ts";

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
    read: (span: number, from: number, prefix = "", to = Infinity) =>
      rows.filter((r) => r.span === span && r.at >= from && r.at < to && r.name.startsWith(prefix)),
    first: () =>
      rows.filter((r) => r.span === SPAN.day).reduce<number | null>((a, r) => Math.min(a ?? r.at, r.at), null),
  };
}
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
    show.report({ n: show.s.n, ended: true, broken: true });
    w.see(show);
    expect([got(`skip:${third}`), got(`broken:${third}`)]).toEqual([0, 1]);
    show.addSong({ ...SONGS[0]!, id: "link:секрет" });
    go("playNow", "link:секрет");
    expect(all("song:link")).toBe(1);
    expect(JSON.stringify(pulse.read(SPAN.day, 0))).not.toContain("секрет");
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

  it("перепись: пробы отдельно, пустые комнаты не вечера", () => {
    const x = census([
      { demo: false, doing: "clip", screens: ["tv", "pc"], remotes: 2, here: 4, heard: true },
      { demo: false, doing: "wait", screens: [], remotes: 0, here: 0, heard: false },
      { demo: true, doing: "clip", screens: ["pc"], remotes: 1, here: 2, heard: true },
    ]);
    expect(x).toMatchObject({ rooms: 1, demos: 1, empty: 1, tv: 1, pc: 1, phone: 0, remotes: 2, doing: { clip: 1 } });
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
    expect([TV, IPHONE, "", `${PC} YaBrowser/24`].map(browserOf)).toEqual([
      "Chrome 138",
      "Safari 18",
      "браузер неизвестен",
      "YaBrowser 24",
    ]);
  });
  it("принимает только знакомое", () => {
    expect(hear({ come: 1 }, PC, "1")).toBe(true);
    expect(hear({ tour: "quit", at: 5, of: 28 }, PC, "1")).toBe(true);
    for (const x of [
      null,
      5,
      {},
      { come: 2 },
      { tour: "x", of: 5 },
      { tour: "quit", of: 5 },
      { tour: "start", of: 1e9 },
      { fail: "x", page: "constructor" },
    ])
      expect(hear(x, PC, "1")).toBe(false);
    expect(hear({ come: 1 }, "Googlebot/2.1", "1")).toBe(false);
    expect(hear({ come: 1 }, PC.replace("Chrome", "HeadlessChrome"), "1")).toBe(false);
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

describe("строка здоровья", () => {
  const fine: Vitals = {
    rooms: 20,
    limit: 200,
    screens: 20,
    refused: 0,
    drops: 0,
    torn: 0,
    broken: 0,
    voice: 0,
    brain: 0,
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

it("верх оси круглый", () => {
  expect([0, 1, 3, 7, 12, 180, 200].map(nice)).toEqual([1, 1, 4, 10, 20, 200, 200]);
});
