/** Как страница телевизора обходится с зеркалами: когда пробует, когда верит и когда больше не трогает */
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import type { View } from "../shared.ts";

const M1 = "https://m1.example.org";
const M2 = "https://m2.example.org";
type Ahead = typeof import("../web/ahead.ts");
let page: Ahead;
/** Что спрашивали по сети и как на это отвечают */
let asked: string[] = [];
let answer: (url: string, probe: boolean, cut: Promise<never>) => Response | Promise<Response>;
const piece = () => new Response(new Uint8Array(200_000), { status: 206 });
const given = (host = M1, since = 1, clips = ["a", "b"]): NonNullable<View["mirrors"]> => [{ host, since, clips }];
/** Время идёт, и ответы доходят */
const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const song = (clip: string) => ({ clip, words: false }) as View["song"];

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("location", { origin: "https://show.example.org", pathname: "/tv" });
  asked = [];
  answer = piece;
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    asked.push(url);
    const { signal } = init;
    const cut = new Promise<never>((_, fail) => signal?.addEventListener("abort", () => fail(new Error("прервано"))));
    cut.catch(() => {});
    return Promise.race([answer(url, new Headers(init.headers).has("range"), cut), cut]);
  });
  vi.stubGlobal("Math", Object.assign(Object.create(Math), { random: () => 0.5 }));
  vi.resetModules();
  page = await import("../web/ahead.ts");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("страницу только что открыли: пробует сразу и потом берёт оттуда песню", async () => {
  page.guide(given());
  expect(page.nearest("a")).toBe("/clip/a");
  await pass();
  expect([page.nearest("a"), page.nearest("b"), page.nearest("c")]).toEqual([
    `${M1}/clip/a`,
    `${M1}/clip/b`,
    "/clip/c",
  ]);
  expect(asked).toEqual([`${M1}/clip/a`]);
});

test("экран давно открыт: новое зеркало пробует вразнобой, в течение минуты", async () => {
  await pass(100_000);
  page.guide(given());
  await pass(29_000);
  expect(asked).toEqual([]);
  await pass(1500);
  expect([asked.length, page.nearest("a")]).toEqual([1, `${M1}/clip/a`]);
});

test("подвело только этот экран: не трогает. Пропало и вернулось: пробует снова", async () => {
  page.guide(given());
  await pass(100_000);
  expect(page.leave(`${M1}/clip/a`)).toBe(true);
  page.guide(given());
  await pass(120_000);
  expect([asked.length, page.nearest("a")]).toEqual([1, "/clip/a"]);
  page.guide(undefined);
  page.guide(given(M1, 2));
  await pass(29_000);
  expect(asked.length).toBe(1);
  await pass(1500);
  expect([asked.length, page.nearest("a")]).toEqual([2, `${M1}/clip/a`]);
});

test("проба не прошла: больше не пробует, пока зеркало не вернётся", async () => {
  answer = () => new Response("нет", { status: 404 });
  page.guide(given());
  await pass();
  page.guide(given());
  await pass(120_000);
  expect([asked.length, page.nearest("a")]).toEqual([1, "/clip/a"]);
});

test("зеркало пропало и вернулось, а экрана это не задело: верит сразу. Подведёт теперь: уже не простит", async () => {
  page.guide(given());
  await pass();
  page.guide(undefined);
  expect(page.nearest("a")).toBe("/clip/a");
  page.guide(given(M1, 2));
  expect(page.nearest("a")).toBe(`${M1}/clip/a`);
  page.leave(`${M1}/clip/a`);
  page.guide(given(M1, 2));
  await pass(120_000);
  expect([asked.length, page.nearest("a")]).toEqual([1, "/clip/a"]);
});

test("зеркало убрали раньше, чем до него дошла очередь: не пробует, а вернут, и снова в очередь", async () => {
  await pass(100_000);
  page.guide(given());
  page.guide(undefined);
  await pass(60_000);
  expect(asked).toEqual([]);
  page.guide(given());
  await pass(31_000);
  expect(asked.length).toBe(1);
});

test("зеркал два: у каждого свои песни и своя вина", async () => {
  page.guide([...given(M1, 1, ["a"]), ...given(M2, 1, ["b"])]);
  await pass();
  expect([page.nearest("a"), page.nearest("b")]).toEqual([`${M1}/clip/a`, `${M2}/clip/b`]);
  page.leave(`${M1}/clip/a`);
  expect([page.nearest("a"), page.nearest("b")]).toEqual(["/clip/a", `${M2}/clip/b`]);
});

test("закачка в запас замерла: ждёт срок по размеру клипа, дальше берёт с главного сервера", async () => {
  const size = 5_000_000;
  // Заголовки пришли, а тело не кончится, пока не прервут
  const frozen = (cut: Promise<never>) => {
    const r = new Response(null, { headers: { "Content-Length": String(size) } });
    return Object.assign(r, { blob: () => cut });
  };
  answer = (url, probe, cut) => (probe ? piece() : url.startsWith(M1) ? frozen(cut) : new Response("клип"));
  page.guide(given());
  await pass();
  page.stock(["x"], [song("a")], true);
  await pass(49_000);
  expect(asked).toEqual([`${M1}/clip/a`, `${M1}/clip/a`]);
  await pass(2000);
  // Спросил у главного сервера два байта: отвечает, значит виновато зеркало
  expect(asked.slice(2)).toEqual(["/clip/a"]);
  page.stock(["x"], [song("a")], true);
  await pass();
  expect(asked.slice(3)).toEqual(["/clip/a"]);
  expect(page.ready("a")).toBeDefined();
});

test("главному серверу срока нет: медленная закачка идёт сколько нужно", async () => {
  let done = (_: Response) => {};
  answer = () => new Promise((ok) => (done = ok));
  page.stock(["x"], [song("a")], true);
  await pass(600_000);
  done(new Response("клип"));
  await pass();
  expect([asked, !!page.ready("a")]).toEqual([["/clip/a"], true]);
});

/** Клип с зеркала качается, пока не прервут или не отпустят */
async function loading() {
  let done = (_: Blob) => {};
  const cuts: string[] = [];
  answer = (url, probe, cut) => {
    if (probe) return piece();
    cut.catch(() => cuts.push(url));
    const blob = () => Promise.race([new Promise<Blob>((ok) => (done = ok)), cut]);
    return Object.assign(new Response(null, { headers: { "Content-Length": "5000000" } }), { blob });
  };
  page.guide(given(M1, 1, ["a"]));
  await pass();
  page.stock(["x"], [song("a")], true);
  await pass();
  return { cuts, finish: () => done(new Blob(["клип"])) };
}
test("песню отдали другому зеркалу, а прежнее живо: закачка с него доходит до конца", async () => {
  const { cuts, finish } = await loading();
  page.guide([...given(M2, 1, ["a"]), ...given(M1, 1, [])]);
  await pass();
  expect(cuts).toEqual([]);
  finish();
  await pass();
  expect(page.ready("a")).toBeDefined();
});
test("прежнее зеркало пропало, песню взяло другое: закачку с пропавшего бросает и берёт заново", async () => {
  const { cuts } = await loading();
  page.guide(given(M2, 1, ["a"]));
  await pass();
  expect(cuts).toEqual([`${M1}/clip/a`]);
  page.stock(["x"], [song("a")], true);
  await pass();
  expect(asked.at(-1)).toBe(`${M2}/clip/a`);
});
test("зеркало без песен этого вечера не пробует, пока они не появятся", async () => {
  page.guide(given(M1, 1, []));
  await pass();
  expect(asked).toEqual([]);
  page.guide(given());
  await pass();
  expect(asked).toEqual([`${M1}/clip/a`]);
});

const sung = (clip: string) => ({ clip, words: true }) as View["song"];
test("слова зависли: клип ждёт их десять секунд и встаёт в запас без них, а запас идёт дальше", async () => {
  answer = (url) => (url.startsWith("/words/") ? new Promise(() => {}) : new Response("клип"));
  page.stock(["x"], [sung("a"), song("b")], true);
  await pass(9000);
  expect(page.ready("a")).toBeUndefined();
  await pass(1500);
  expect(page.ready("a")).toMatchObject({ lines: null });
  page.stock(["x"], [sung("a"), song("b")], true);
  await pass();
  expect(page.ready("b")).toMatchObject({ lines: [] });
});
test("слова зависли, а песня уже не нужна: место в очереди свободно сразу", async () => {
  answer = (url) => (url.startsWith("/words/") ? new Promise(() => {}) : new Response("клип"));
  page.stock(["x"], [sung("a")], true);
  await pass(1000);
  page.stock(["x"], [song("b")], true);
  await pass();
  page.stock(["x"], [song("b")], true);
  await pass();
  expect([page.ready("a"), !!page.ready("b")]).toEqual([undefined, true]);
});
test("слова дошли: они в запасе вместе с клипом", async () => {
  const lines = [{ t: 1, text: "ла" }];
  answer = (url) => (url.startsWith("/words/") ? Response.json({ status: "ok", lines }) : new Response("клип"));
  page.stock(["x"], [sung("a")], true);
  await pass();
  expect(page.ready("a")).toMatchObject({ lines });
});
