/** Зеркало закрыто у провайдера: запрос оборвали или он молчит. Ответ 404 и остальное про зеркала в ahead.test.ts */
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import type { View } from "../shared.ts";

const M1 = "https://m1.example.org";
const given: NonNullable<View["mirrors"]> = [{ host: M1, since: 1, clips: ["a", "b"] }];
let page: typeof import("../web/ahead.ts");
/** Что спрашивали по сети и как на это отвечают */
let asked: string[] = [];
let answer: () => Promise<Response>;
const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("location", { origin: "https://show.example.org", pathname: "/tv" });
  asked = [];
  vi.stubGlobal("fetch", (url: string, { signal }: RequestInit = {}) => {
    asked.push(url);
    const cut = new Promise<never>((_, fail) => signal?.addEventListener("abort", () => fail(new Error("прервано"))));
    cut.catch(() => {});
    return Promise.race([answer(), cut]);
  });
  vi.resetModules();
  page = await import("../web/ahead.ts");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test.each<[string, () => Promise<Response>]>([
  ["оборвали", () => Promise.reject(new TypeError("Failed to fetch"))],
  ["молчит", () => new Promise(() => {})],
])("проба не прошла, запрос %s: песня с главного сервера, больше не пробует", async (_, how) => {
  answer = how;
  page.guide(given);
  await pass();
  expect([asked, page.nearest("a")]).toEqual([[`${M1}/clip/a`], "/clip/a"]);
  // Срок пробы шесть секунд: до него и после песня одинаково идёт с главного сервера
  await pass(5000);
  expect(page.nearest("a")).toBe("/clip/a");
  await pass(2000);
  expect(page.nearest("a")).toBe("/clip/a");
  page.guide(given);
  await pass(120_000);
  expect([asked.length, page.nearest("a")]).toEqual([1, "/clip/a"]);
});
