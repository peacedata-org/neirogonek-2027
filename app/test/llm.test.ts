import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { ask, crew, lies, probe } from "../server/llm.ts";

/** Что делает каждая модель: число это код ошибки, null: молчит, пока не прервут */
type Way = string | number | null;
let asked: string[] = [];
let ways: Record<string, Way> = {};
let turn = 0;
const env = () => ({ LLM_BASE_URL: "http://x", LLM_API_KEY: "k", LLM_FALLBACK: `spare${turn}` });
const say = (wait = 200) =>
  ask(env(), `main${turn}`, [], wait, (text) => {
    if (!text) throw new Error("пустой ответ");
    return text;
  });
const set = (main: Way, spare: Way) => (ways = { [`main${turn}`]: main, [`spare${turn}`]: spare });
const names = () => asked.map((x) => x.replace(/\d+/, ""));

beforeEach(() => {
  turn++; // модели каждый раз новые: память об отказах общая
  asked = [];
  vi.stubGlobal("fetch", (_: string, init: RequestInit) => {
    const { model } = JSON.parse(String(init.body)) as { model: string };
    asked.push(model);
    const way = ways[model]!;
    if (way === null)
      return new Promise((_, no) => init.signal!.addEventListener("abort", () => no(new Error("долго"))));
    if (typeof way === "number") return Promise.resolve(new Response("", { status: way }));
    return Promise.resolve(Response.json({ choices: [{ message: { content: way } }] }));
  });
});
afterEach(() => void vi.unstubAllGlobals());

test("основная отвечает: запасную не трогаем", async () => {
  set("да", "запас");
  expect(await say()).toBe("да");
  await new Promise((ok) => setTimeout(ok, 120));
  expect(names()).toEqual(["main"]);
});

test("основная отказала: сразу запасная, и минуту начинаем с неё", async () => {
  set(503, "запас");
  expect(await say()).toBe("запас");
  expect(await say()).toBe("запас");
  expect(names()).toEqual(["main", "spare", "spare"]);
});

test("пустой ответ это тоже отказ", async () => {
  set("", "запас");
  expect(await say()).toBe("запас");
});

test("основная молчит: запасная успевает в тот же срок", async () => {
  set(null, "запас");
  const since = Date.now();
  expect(await say()).toBe("запас");
  expect(Date.now() - since).toBeLessThan(180);
});

test("отказала и запасная: возвращаемся к основной", async () => {
  set(503, "запас");
  await say();
  set("да", 503);
  expect(await say()).toBe("да");
  expect(await say()).toBe("да");
  expect(names()).toEqual(["main", "spare", "spare", "main", "main"]);
});

test("молчат обе: ошибка в срок, а не вечное ожидание", async () => {
  set(null, null);
  await expect(say()).rejects.toThrow();
  expect(asked.length).toBe(2);
});

test("запасных две: идём по списку, упавшие в конце", async () => {
  const [a, b, c] = [`main${turn}`, `spare${turn}`, `third${turn}`];
  const all = { ...env(), LLM_FALLBACK: `${b}, ${c}` };
  const go = () => ask(all, a, [], 200, (text) => text);
  ways = { [a]: 503, [b]: 503, [c]: "третья" };
  expect([await go(), await go()]).toEqual(["третья", "третья"]);
  expect(names()).toEqual(["main", "spare", "third", "third"]);
  expect(crew({ ...all, LLM_MODEL: a }).map((m) => m.roles[0])).toEqual(["main", "spare", "spare"]);
});

test("основная и первая запасная молчат: третья успевает в срок", async () => {
  const [a, b, c] = [`main${turn}`, `spare${turn}`, `third${turn}`];
  ways = { [a]: null, [b]: null, [c]: "третья" };
  expect(await ask({ ...env(), LLM_FALLBACK: `${b},${c}` }, a, [], 300, (text) => text)).toBe("третья");
});

test("кто чем занят: одна модель может быть в двух ролях", () => {
  const base = { LLM_BASE_URL: "http://x", LLM_API_KEY: "k", LLM_MODEL: "a" };
  expect(crew({ ...base, LLM_FALLBACK: "b" })).toEqual([
    { name: "a", roles: ["main", "sms"] },
    { name: "b", roles: ["spare"] },
  ]);
  expect(crew({ LLM_MODEL: "a" })).toEqual([]);
});

test("проверка сама находит лежащую модель, а живую зря не спрашивает", async () => {
  set(503, "да");
  const all = { ...env(), LLM_MODEL: `main${turn}` };
  const now = Date.now();
  for (let i = 0; i < 3; i++) await probe(all, now + i * 60_000);
  expect(names()).toEqual(["main", "spare", "main", "main"]);
  expect([lies(`main${turn}`), lies(`spare${turn}`)]).toEqual([true, false]);
  set("да", "да");
  await probe(all, now + 3 * 60_000);
  expect(lies(`main${turn}`)).toBe(false);
});
