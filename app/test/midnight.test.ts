import { afterEach, describe, expect, it, vi } from "bun:test";
import {
  BEFORE,
  CHEER,
  type Eve,
  EVE_LINES,
  newYear,
  plan,
  type Rec,
  reminder,
  sceneAt,
  SPEECH,
  trueZone,
  warning,
  yearOf,
} from "../server/parts/midnight-plan.ts";
import { readRec } from "../server/midnight.ts";
import { Show } from "../server/show.ts";
import type { Song, View } from "../shared.ts";
import { TILES } from "../tiles.ts";
import { pause } from "../web/parts/midnight-store.ts";

const MIN = 60_000;
const T = Date.UTC(2026, 11, 31, 21);
const REC: Rec = { id: "mn123456789", year: 2027, size: 4e7, mark: 290, end: 345, gain: 1, source: "" };
const said = (text: string) => ({ text, voice: null, seconds: 8 });
const eve = (x: Partial<Eve> = {}): Eve => ({
  choice: "show",
  country: "ru",
  confirmed: true,
  picked: true,
  at: T,
  rec: REC,
  speech: [...SPEECH, BEFORE.show].map(said),
  cheer: said(CHEER),
  drill: false,
  off: false,
  ...x,
});

describe("когда полночь", () => {
  it("у каждого пояса своя", () => {
    const now = Date.UTC(2026, 11, 31, 10);
    expect(newYear(now, 180)).toBe(T);
    expect(newYear(now, 720)).toBe(Date.UTC(2026, 11, 31, 12));
    expect(newYear(now, 345)).toBe(Date.UTC(2026, 11, 31, 18, 15));
    expect(newYear(now, -300)).toBe(Date.UTC(2027, 0, 1, 5));
    expect(yearOf(T, 180)).toBe(2027);
  });
  it("после наступления ещё час помним эту полночь, потом ждём следующую", () => {
    expect(newYear(T + 5 * MIN, 180)).toBe(T);
    expect(newYear(T + 61 * MIN, 180)).toBe(Date.UTC(2027, 11, 31, 21));
  });
  it("врущие часы не меняют пояс, а подведённые руками на час меняют", () => {
    expect(trueZone(180, T, T)).toBe(180);
    expect(trueZone(180, T + 12 * MIN, T)).toBe(180);
    expect(trueZone(180, T + 122 * MIN, T)).toBe(300);
    expect(trueZone(240, T - 59 * MIN, T)).toBe(180);
    expect(trueZone(180, 0, T)).toBe(180);
    expect(trueZone(720, T + 600 * MIN, T)).toBe(720);
  });
});

describe("напоминания о полуночи", () => {
  it("за полчаса уточняем страну, но не тревожим тех, кто уже выбрал", () => {
    const when = T - 30 * MIN;
    const undecided = eve({ choice: "bells", picked: false, confirmed: false, rec: null });
    expect(reminder(undecided, when - 1)).toBeUndefined();
    expect(reminder(undecided, when)).toBe("choose");
    expect(reminder(eve({ confirmed: false }), when)).toBe("choose");
    expect(reminder(eve(), when)).toBeUndefined();
    for (const choice of ["bells", "tv"] as const)
      expect(reminder(eve({ choice, confirmed: false, rec: null }), T - MIN)).toBeUndefined();
  });
  it("Россия: предупреждаем за 15 минут, если запись ещё не появилась", () => {
    const e = eve({ rec: null });
    const when = T - 15 * MIN;
    expect(reminder(e, when - 1)).toBeUndefined();
    expect(reminder(e, when)).toBe("missing");
    expect(reminder({ ...e, rec: REC }, when)).toBeUndefined();
  });
  for (const country of ["by", "kz", "ua"] as const)
    it(`${country}: за полчаса предупреждаем и при автовыборе, и при ручном выборе страны`, () => {
      const e = eve({ country, rec: null });
      const auto = eve({ country, choice: "bells", picked: false, confirmed: false, rec: null });
      const when = T - 30 * MIN;
      for (const state of [e, auto]) {
        expect(reminder(state, when - 1)).toBeUndefined();
        expect(reminder(state, when)).toBe("missing");
      }
      for (const choice of ["bells", "tv"] as const) expect(reminder({ ...e, choice }, when)).toBeUndefined();
      expect(reminder({ ...e, drill: true }, when)).toBeUndefined();
      expect(reminder(e, T)).toBeUndefined();
    });
});

describe("расписание", () => {
  it("метка записи попадает ровно в полночь", () => {
    const p = plan(eve())!;
    expect(p.film! + REC.mark * 1000).toBe(T);
    expect(sceneAt(p, p.film! - 1)).toBe("host");
    expect(sceneAt(p, T)).toBe("film");
    expect(sceneAt(p, p.party)).toBe("party");
    expect(sceneAt(p, p.to)).toBe("");
  });
  it("речь кончается до записи, реплики не наезжают", () => {
    const p = plan(eve())!;
    const speech = p.lines.slice(0, -1);
    speech.forEach((x, i) => expect(x.from + x.said.seconds * 1000).toBeLessThan(speech[i + 1]?.from ?? p.film!));
    expect(p.from).toBeLessThan(speech[0]!.from);
  });
  it("нет записи или она сломалась: бьют наши часы, пустого экрана нет", () => {
    const none = plan(eve({ rec: null }))!;
    expect([none.film, none.clock]).toEqual([null, T - MIN]);
    expect(sceneAt(none, T)).toBe("clock");
    const bad = plan(eve(), true)!;
    expect(sceneAt(bad, plan(eve())!.film! + 1)).toBe("clock");
  });
  it("обычный канал и выход убирают полночь совсем", () => {
    expect(plan(eve({ choice: "tv" }))).toBe(null);
    expect(plan(eve({ off: true }))).toBe(null);
  });
  it("предупреждает за 10 и за 3 минуты и обещает сохранить игру", () => {
    const { from } = plan(eve())!;
    expect(warning(eve(), from - 10 * MIN + 1000, true)).toMatch(/10 минут.*Игру сохраним/);
    expect(warning(eve(), from - 3 * MIN + 1000, false)).toMatch(/^Через 3 минуты: [^.]*$/);
    expect(warning(eve(), from - 6 * MIN, true)).toBe("");
    expect(warning(eve({ rec: null }), T, true)).toBe("");
  });
});

it("закачка расходится во времени и успевает до начала", () => {
  const starts = (left: number) => [0, 0.5, 0.999].map((x) => pause(0, left * MIN, () => x)! / MIN);
  expect(starts(300)).toEqual([0, 22.5, 44.955]);
  expect(starts(30)[2]).toBeLessThan(20);
  expect(starts(5)[2]).toBeLessThan(2);
  expect(pause(0, 30_000)).toBe(null);
});

it("кривое описание записи в эфир не идёт", () => {
  expect(readRec(JSON.stringify(REC))).toEqual(REC);
  for (const bad of [{ mark: 400 }, { mark: "5" }, { id: "../../etc/x" }, { gain: 3 }, { size: 0 }])
    expect(readRec(JSON.stringify({ ...REC, ...bad }))).toBe(null);
  expect(readRec("{")).toBe(null);
});

it("Аркадий поздравляет без запретных тем, каждая реплика помещается в голос", () => {
  const all = EVE_LINES.join(" ");
  expect(all).not.toMatch(/смерт|умер|утрат|потер|ушедш|болез|болел|врач|суд[аеу]?\b/i);
  for (const x of EVE_LINES) expect(x.length).toBeLessThan(400);
});

describe("запись к полуночи занимает место, пока лежит", () => {
  const song = (clip: string) => ({ clip, words: false }) as View["song"];
  const file = (size: number) => ({ size }) as Blob;
  const night = plan(eve({ drill: true }))!;
  /** Страница, у которой запись уже есть. disk: лежала в памяти браузера с прошлого раза */
  async function page(disk: boolean) {
    vi.useFakeTimers({ now: night.from });
    vi.resetModules();
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
    vi.spyOn(URL, "revokeObjectURL").mockReturnValue();
    vi.stubGlobal("fetch", async (url: string) => {
      const size = { [`/clip/${REC.id}`]: REC.size, "/clip/long": 90e6, "/clip/usual": 70e6 }[url]!;
      const r = new Response(null, { headers: { "Content-Length": String(size) } });
      return Object.assign(r, { blob: async () => file(size) });
    });
    const box = { keys: async () => [], match: async () => ({ blob: async () => file(REC.size) }) };
    vi.stubGlobal("caches", disk ? { open: async () => box } : undefined);
    const ahead = await import("../web/ahead.ts");
    const store = (await import("../web/parts/midnight-store.ts")).makeStore(() => true);
    for (let i = 0; i < 3; i++) {
      store.tick(eve({ drill: true, speech: [said("слово")] }), night, Date.now());
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(store.film(REC.id)).toBe("blob:x");
    /** Кладёт следующий клип в запас. Влез ли */
    const takes = async (clip: string) => {
      await vi.advanceTimersByTimeAsync(61_000);
      ahead.stock(["x"], [song(clip)], true);
      await vi.advanceTimersByTimeAsync(0);
      return !!ahead.ready(clip);
    };
    return { store, takes };
  }
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  for (const [name, disk] of [
    ["приехала из сети", false],
    ["нашлась на диске", true],
  ] as const)
    it(name, async () => {
      const { store, takes } = await page(disk);
      expect([await takes("long"), await takes("usual")]).toEqual([false, true]);
      store.close();
      expect(await takes("long")).toBe(true); // запись отпустили, и место снова общее
    });
  it("ушли к обычному ТВ: место снова общее, а передумали, и запись на месте", async () => {
    const { store, takes } = await page(true);
    store.rest();
    expect([store.film(REC.id), await takes("long")]).toEqual([null, true]);
    store.tick(eve({ drill: true, speech: [said("слово")] }), night, Date.now());
    await vi.advanceTimersByTimeAsync(0);
    expect(store.film(REC.id)).toBe("blob:x");
  });
});

describe("эфир после полуночи", () => {
  const songs = Array.from({ length: 12 }, (_, i): Song => ({
    id: `s${i}`,
    artist: `a${i}`,
    title: `t${i}`,
    year: null,
    group: i % 3 ? "ru" : "ng",
    must: false,
    clip: `c${i}`,
    shift: 0,
    words: false,
    gain: 1,
  }));
  it("ставит новогоднюю песню и снимает паузу", () => {
    const s = new Show(songs, TILES);
    s.do({ a: "go", x: "clip" });
    s.do({ a: "play" });
    s.giveWay();
    s.celebrate();
    expect([s.s.paused, s.s.mode, s.cur.group]).toEqual([false, "clip", "ng"]);
  });
  it("игру не трогает", () => {
    const list = [{ id: "q", kind: "k", text: "t", answer: "a" }];
    const s = new Show(songs, TILES, {}, Math.random, () => list);
    s.do({ a: "go", x: "clip" });
    s.do({ a: "tile", x: "reviews" });
    const { n } = s.s;
    s.giveWay();
    s.celebrate();
    expect([s.s.mode, s.s.n, s.s.game?.phase]).toEqual(["game", n, "rules"]);
  });
  it("пояс с телефона важнее и сохраняется", () => {
    const s = new Show(songs, TILES);
    expect(s.do({ a: "zone", x: 300 })).toBe(true);
    expect(s.do({ a: "zone", x: 9999 })).toBe(false);
    expect(new Show(songs, TILES, JSON.parse(JSON.stringify(s.s))).zone).toBe(300);
  });
});

it("время телевизора идёт по серверу и верит самому быстрому сообщению", async () => {
  vi.resetModules();
  const { now, sync } = await import("../web/time.ts");
  expect(Math.abs(now() - Date.now())).toBeLessThan(50);
  sync(T - 900);
  sync(T);
  sync(T - 400);
  expect(Math.abs(now() - T)).toBeLessThan(50);
});
