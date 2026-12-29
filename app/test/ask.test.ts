/** Темп запросов страницы хозяина: пока ждём, молчим, после удачи отдыхаем, после сбоя пробуем скорее */
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { asker } from "../web/ask.ts";

const FRESH = 20_000;
/** Запросы, которые ждут ответа */
let waiting: ((r: Response | null) => void)[] = [];
beforeEach(() => {
  waiting = [];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubGlobal(
    "fetch",
    () => new Promise<Response>((ok, no) => waiting.push((r) => (r ? ok(r) : no(new TypeError("нет сети"))))),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

it("пока ждём ответ, второй раз не спрашиваем, сколько бы ни прошло", async () => {
  const x = asker<number>(FRESH);
  expect(x.due()).toBe(true);
  const got = x.ask("/a");
  expect(x.due()).toBe(false);
  pass(FRESH * 2);
  expect(x.due()).toBe(false);
  waiting[0]!(Response.json(7));
  expect(await got).toEqual({ data: 7, status: 200 });
});
it("после удачи спрашиваем через положенный срок, и считаем его от ответа", async () => {
  const x = asker<number>(FRESH);
  const got = x.ask("/a");
  pass(5000);
  waiting[0]!(Response.json(7));
  await got;
  expect(x.due()).toBe(false);
  pass(FRESH - 1);
  expect(x.due()).toBe(false);
  pass(1);
  expect(x.due()).toBe(true);
});
it("после сбоя ждём три секунды, а не весь срок", async () => {
  for (const [answer, status] of [
    [new Response(null, { status: 503 }), 503],
    [null, 0],
  ] as const) {
    waiting = [];
    const x = asker<number>(FRESH);
    const got = x.ask("/a");
    waiting[0]!(answer);
    expect(await got).toEqual({ data: null, status });
    expect(x.due()).toBe(false);
    pass(2999);
    expect(x.due()).toBe(false);
    pass(1);
    expect(x.due()).toBe(true);
  }
});
it("ответ на прежний вопрос не нужен и новому не мешает", async () => {
  const x = asker<number>(FRESH);
  const [old, fresh] = [x.ask("/a"), x.ask("/b")];
  waiting[0]!(Response.json(1));
  expect(await old).toBeNull();
  expect(x.due()).toBe(false); // новый ещё в пути
  waiting[1]!(Response.json(2));
  expect(await fresh).toEqual({ data: 2, status: 200 });
});
it("передумали: спросить можно сразу, а опоздавший ответ ничего не меняет", async () => {
  const x = asker<number>(FRESH);
  const got = x.ask("/a");
  x.drop();
  expect(x.due()).toBe(true);
  waiting[0]!(Response.json(1));
  expect(await got).toBeNull();
  expect(x.due()).toBe(true);
});
