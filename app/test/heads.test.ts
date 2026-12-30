/** Начала следующих песен: что и когда страница берёт заранее, а когда уступает канал песне, которая играет */
import { afterEach, beforeEach, describe, expect, test, vi } from "bun:test";
import type { View } from "../shared.ts";
import { HEAD, lead } from "../web/heads.ts";

type Ahead = typeof import("../web/ahead.ts");
let page: Ahead;
/** Что просили по сети: «a» это начало, «a весь» целый клип */
let asked: string[];
/** Чьи закачки прервали */
let cuts: string[];
/** Как сервер отдаёт начало. Целый клип приходит сразу */
let head: (clip: string) => Response | Promise<Response>;
/** Браузер берёт куски верно. sick: не с того места, silent: проверка не прошла */
let browser: "good" | "sick" | "silent";
const good = () => new Response("начало", { status: 206, headers: { ETag: '"1"' } });
const never = () => new Promise<Response>(() => {});
const song = (clip: string) => ({ clip, words: false }) as View["song"];
const NEXT = ["a", "b", "c", "d"].map(song);
const DAY = new Date(2026, 11, 31, 20, 0);
const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
/** Взгляд страницы, как в эфире: раз в секунду. Отвечает, ждать ли целым клипам */
async function look(more: { n?: number; left?: number; goes?: boolean; at?: Date } = {}, next = NEXT) {
  const wait = page.heads(["x"], next, { n: 1, left: 20, goes: true, at: DAY, ...more });
  await pass(1000);
  return wait;
}
const looks = async (times: number, ...how: Parameters<typeof look>) => {
  for (let i = 0; i < times; i++) await look(...how);
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("location", { origin: "https://show.example.org", pathname: "/m" });
  [asked, cuts, head, browser] = [[], [], good, "good"];
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    const clip = url.replace("/clip/", "");
    const range = new Headers(init.headers).get("range");
    if (clip.startsWith("toon.ask")) {
      const fits = browser === "good" || (browser === "sick" && clip.includes("skew=1"));
      return browser === "silent"
        ? Promise.reject(new TypeError("Failed to fetch"))
        : Promise.resolve(new Response(fits ? "ftyp" : "мусор", { status: 206 }));
    }
    asked.push(range === HEAD ? clip : `${clip} весь`);
    const cut = new Promise<never>((_, no) =>
      init.signal?.addEventListener("abort", () => no(new Error("прервано")), { once: true }),
    );
    let done = false;
    cut.catch(() => done || cuts.push(clip));
    const answer = Promise.resolve(range === HEAD ? head(clip) : new Response("клип"));
    const end = () => (done = true);
    void answer.then(end, end);
    return Promise.race([answer, cut]);
  });
  vi.resetModules();
  page = await import("../web/ahead.ts");
  await page.weigh();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("порядок", () => {
  test("четыре начала по одному, по очереди, и каждое один раз", async () => {
    await looks(8);
    expect(asked).toEqual(["a", "b", "c", "d"]);
    expect(NEXT.map((s) => page.headed(s.clip))).toEqual([true, true, true, true]);
  });
  test("пока одно едет, второе не начинаем", async () => {
    head = never;
    await looks(5);
    expect(asked).toEqual(["a"]);
  });
  test("песня сменилась: берём только ту, что добавилась в очередь", async () => {
    await looks(5);
    await looks(3, { n: 2 }, [...NEXT.slice(1), song("e")]);
    expect(asked.slice(4)).toEqual(["e"]);
  });
  test("клип, который уже играет или целиком лежит в запасе, пропускаем", async () => {
    page.stock(["x"], [song("a")], true);
    await pass();
    expect(page.ready("a")).toBeDefined();
    await looks(4, {}, [song("x"), ...NEXT.slice(0, 2)]);
    expect(asked).toEqual(["a весь", "b"]);
    expect(page.headed("a")).toBe(false);
  });
  test("файл заменили: адрес другой, и начало берём заново", async () => {
    await looks(2, {}, [song("a")]);
    page.note([{ clip: "a", v: "2" }]);
    expect(page.headed("a")).toBe(false);
    await looks(2, {}, [song("a")]);
    expect(asked).toEqual(["a", "a?v=2"]);
  });
});

describe("канал сначала песне, которая играет", () => {
  test("начинаем с пятнадцати секунд впереди", async () => {
    await look({ left: 14.9 });
    expect(asked).toEqual([]);
    await look({ left: 15 });
    expect(asked).toEqual(["a"]);
  });
  test("осталось меньше пяти: бросаем, а накопится снова, берём то же начало", async () => {
    head = never;
    await look();
    await look({ left: 5 });
    expect(cuts).toEqual([]);
    await look({ left: 4.9 });
    expect(cuts).toEqual(["a"]);
    head = good;
    await look({ left: 14 });
    expect(asked).toEqual(["a"]);
    await look();
    expect([asked, page.headed("a")]).toEqual([["a", "a"], true]);
  });
  test("песня стоит, на паузе или экран скрыт: новых не начинаем, начатое доезжает", async () => {
    await look({ goes: false });
    expect(asked).toEqual([]);
    let give = (_: Response) => {};
    head = () => new Promise((ok) => (give = ok));
    await look();
    await look({ goes: false });
    give(good());
    await look({ goes: false });
    expect([asked, cuts, page.headed("a")]).toEqual([["a"], [], true]);
  });
  test("плеер открывает клип сам: закачку бросаем раньше него", async () => {
    head = never;
    await look();
    page.yieldTo("a");
    await pass();
    expect(cuts).toEqual(["a"]);
  });
  test.each<[string, () => unknown]>([
    ["страница уходит из эфира", () => page.closeStock()],
    ["эфир уходит новой странице", () => page.bequeath()],
    ["песню сняли с очереди", () => look({}, NEXT.slice(1))],
  ])("%s: закачку бросаем", async (_, act) => {
    head = never;
    await look();
    await act();
    await pass();
    expect(cuts).toEqual(["a"]);
  });
});

describe("песню переключили, а прежняя ещё стихает", () => {
  test("чужое начало бросаем и берём её, а потом очередь идёт дальше по одному", async () => {
    head = (clip) => (clip === "a" ? never() : good());
    await look();
    page.rush("z");
    await pass();
    expect([asked, cuts, page.headed("z")]).toEqual([["a", "z"], ["a"], true]);
    head = never;
    await looks(3, { n: 2 });
    expect(asked).toEqual(["a", "z", "a"]);
  });
  test("не успело: плеер открывает клип сам", async () => {
    head = never;
    page.rush("z");
    page.yieldTo("z");
    await pass();
    expect([cuts, page.headed("z")]).toEqual([["z"], false]);
  });
  test("начало уже взято или едет: второй раз не просим", async () => {
    await look();
    page.rush("a");
    head = never;
    await look();
    page.rush("b");
    await pass();
    expect([asked, cuts]).toEqual([["a", "b"], []]);
  });
  test("клип лежит или едет целиком: начала не просим, а чужое бросаем", async () => {
    page.stock(["x"], [song("c")], true);
    page.rush("c"); // ещё едет
    await pass();
    head = never;
    page.rush("z");
    page.rush("c"); // уже здесь
    await pass();
    expect([asked, cuts]).toEqual([["c весь", "z"], ["z"]]);
  });
});

describe("не вышло", () => {
  test("не уложилось в десять секунд: до следующей песни не трогаем, остальные берём", async () => {
    head = (clip) => (clip === "a" ? never() : good());
    await looks(10);
    expect(asked).toEqual(["a"]);
    await looks(5);
    expect(asked).toEqual(["a", "b", "c", "d"]);
    head = good;
    await look({ n: 2 });
    expect(asked.slice(4)).toEqual(["a"]);
  });
  test.each<[string, () => Response | Promise<Response>]>([
    ["клип гостя: ETag у него нет", () => new Response("начало", { status: 206 })],
    ["сервер прислал не кусок", () => new Response("клип", { headers: { ETag: '"1"' } })],
    ["нет связи", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("%s: начало не взято, и раз в секунду его не просим", async (_, bad) => {
    head = (clip) => (clip === "a" ? bad() : good());
    await looks(6);
    expect(asked).toEqual(["a", "b", "c", "d"]);
    expect([page.headed("a"), page.headed("b")]).toEqual([false, true]);
  });
  test("запас о срыве не знает: пауз у него не прибавилось, и клип он берёт целиком", async () => {
    head = () => Promise.reject(new TypeError("Failed to fetch"));
    await looks(4);
    vi.stubGlobal("navigator", {});
    const shelf = page.stocked();
    await pass(1000);
    expect(await shelf).toMatch(/^stock 0 clips, 0 MB, slipped 0,/);
    page.stock(["x"], [song("a")], true);
    await pass();
    expect([asked.at(-1), !!page.ready("a")]).toEqual(["a весь", true]);
  });
});

describe("кому начала не берём", () => {
  test("браузер берёт куски не с того места: никогда", async () => {
    vi.resetModules();
    page = await import("../web/ahead.ts");
    browser = "sick";
    await looks(5);
    expect([asked, await look()]).toEqual([[], false]);
  });
  test("браузер ещё не проверен: ждём, а переспрашиваем раз за песню", async () => {
    vi.resetModules();
    page = await import("../web/ahead.ts");
    browser = "silent";
    await looks(3);
    browser = "good";
    await looks(3);
    expect(asked).toEqual([]);
    await looks(2, { n: 2 });
    expect(asked).toEqual(["a"]);
  });
  test("за полчаса до полуночи и полчаса после: канал сервера нужен всем", async () => {
    for (const at of [new Date(2026, 11, 31, 23, 30), new Date(2027, 0, 1, 0, 29)])
      expect(await look({ at })).toBe(false);
    expect(asked).toEqual([]);
    await look({ at: new Date(2027, 0, 1, 0, 30) });
    expect(asked).toEqual(["a"]);
  });
});

describe("целые клипы", () => {
  test("ждут, пока начала едут, а потом идут сами", async () => {
    const waits = [];
    for (let i = 0; i < 6; i++) waits.push(await look());
    expect(waits).toEqual([true, true, true, true, false, false]);
  });
  test("на слабой связи начал не дождаться: целые едут, как раньше", async () => {
    expect(await look({ left: 8 })).toBe(false);
    expect(asked).toEqual([]);
  });
  test("на паузе и около полуночи начал не будет, и ждать нечего", async () => {
    expect([await look({ goes: false }), await look({ at: new Date(2026, 11, 31, 23, 45) })]).toEqual([false, false]);
  });
  test("целый клип уже едет: начало подождёт", async () => {
    const { fetch } = globalThis;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      new Headers(init?.headers).has("range") ? fetch(url, init) : (asked.push("весь"), never()),
    );
    page.stock(["x"], [song("a")], true);
    expect(await look()).toBe(false);
    expect(asked).toEqual(["весь"]);
  });
});

test("сколько секунд впереди у песни", () => {
  const player = (currentTime: number, list: [number, number][], src = "https://show.example.org/clip/a") =>
    ({
      ...{ src, currentTime, duration: 200 },
      buffered: { length: list.length, start: (i: number) => list[i]![0], end: (i: number) => list[i]![1] },
    }) as unknown as HTMLMediaElement;
  expect(lead(player(10, [[0, 32]]))).toBe(22);
  expect(lead(player(100, [[0, 30], [99.8, 118]]))).toBe(18); // prettier-ignore
  expect(lead(player(50, [[0, 30]]))).toBe(0);
  expect(lead(player(0, []))).toBe(0);
  expect(lead(player(190, [[150, 199.8]]))).toBe(Infinity);
  expect(lead(player(10, [], "blob:https://show.example.org/1"))).toBe(Infinity);
});
