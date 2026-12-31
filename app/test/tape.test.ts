/** Запас голоса: какая запись играет из памяти, какую уже отпустили и что делать с зависшей закачкой. Сеть поддельная */
import { afterEach, beforeEach, expect, test, vi } from "bun:test";

vi.stubGlobal("location", { origin: "https://show.example.org", pathname: "/tv" });
const { makeTape } = await import("../web/tape.ts");

type Ask = { name: string; signal: AbortSignal; give: () => void; tear: () => void };
let asks: Ask[] = [];
let alive: string[] = [];
let made = 0;
const real = { fetch: globalThis.fetch, make: URL.createObjectURL, free: URL.revokeObjectURL };

beforeEach(() => {
  asks = [];
  alive = [];
  vi.useFakeTimers();
  globalThis.fetch = ((path: string, { signal }: { signal: AbortSignal }) =>
    new Promise((ok, no) => {
      const tear = () => no(new Error("оборвалась"));
      signal.addEventListener("abort", tear);
      asks.push({ name: path.replace("/voice/", ""), signal, give: () => ok(new Response("звук")), tear });
    })) as unknown as typeof fetch;
  URL.createObjectURL = () => {
    const url = `blob:${++made}`;
    alive.push(url);
    return url;
  };
  URL.revokeObjectURL = (url) => void (alive = alive.filter((x) => x !== url));
});
afterEach(() => {
  vi.useRealTimers();
  globalThis.fetch = real.fetch;
  URL.createObjectURL = real.make;
  URL.revokeObjectURL = real.free;
});
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const names = () => asks.map((x) => x.name);
const come = async () => {
  asks.at(-1)!.give();
  await settle();
};

test("ответ приехал раньше, чем прозвучал вопрос: вопрос всё равно играем из памяти", async () => {
  const tape = makeTape();
  tape.take("ask");
  await come();
  tape.take("answer");
  await come();
  const [ask, answer] = [tape.url("ask"), tape.url("answer")];
  expect(alive).toEqual([ask, answer]);
  // Обе уже здесь: сервер называет их снова, а мы второй раз не качаем
  tape.take("ask");
  tape.take("answer");
  expect(names()).toEqual(["ask", "answer"]);
});

test("третья запись отпускает самую старую, уход со страницы отпускает все", async () => {
  const tape = makeTape();
  for (const name of ["one", "two", "three"]) {
    tape.take(name);
    await come();
  }
  expect(tape.url("one")).toBe("/voice/one");
  expect(alive).toEqual([tape.url("two"), tape.url("three")]);
  tape.close();
  expect(alive).toEqual([]);
});

test("закачка зависла: снимаем её и просим снова, после третьей неудачи ждём, пока сервер назовёт запись ещё раз", async () => {
  const tape = makeTape();
  tape.take("line");
  vi.advanceTimersByTime(14_000);
  await settle();
  expect(asks.length).toBe(1);
  vi.advanceTimersByTime(2000);
  await settle();
  expect(asks[0]!.signal.aborted).toBe(true);
  expect(names()).toEqual(["line", "line"]);
  await come();
  expect(alive).toEqual([tape.url("line")]);

  tape.take("lost");
  for (let i = 0; i < 5; i++) {
    asks.at(-1)!.tear();
    await settle();
  }
  expect(names().filter((x) => x === "lost").length).toBe(3);
  tape.take("lost");
  expect(names().filter((x) => x === "lost").length).toBe(4);
});

test("реплика началась раньше записи: играем по адресу, закачку снимаем и не повторяем", async () => {
  const tape = makeTape();
  tape.take("late");
  expect(tape.url("late")).toBe("/voice/late");
  await settle();
  expect(asks[0]!.signal.aborted).toBe(true);
  vi.advanceTimersByTime(60_000);
  await settle();
  expect(asks.length).toBe(1);
  expect(alive).toEqual([]);
});

test("сервер вернулся к записи, которая уже здесь: чужую закачку снимаем, а вытесняем потом не её", async () => {
  const tape = makeTape();
  for (const name of ["one", "two"]) {
    tape.take(name);
    await come();
  }
  tape.take("three");
  tape.take("one");
  await settle();
  expect(asks.at(-1)!.signal.aborted).toBe(true);
  expect(names()).toEqual(["one", "two", "three"]);
  tape.take("four");
  await come();
  expect(tape.url("two")).toBe("/voice/two");
  expect(alive).toEqual([tape.url("one"), tape.url("four")]);
});
