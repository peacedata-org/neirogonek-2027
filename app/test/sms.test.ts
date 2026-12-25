import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, test } from "vite-plus/test";
import type { Judge } from "../server/moderator.ts";
import { FRESH, ROUND, SmsChat } from "../server/sms.ts";

const fresh = () => `${mkdtempSync(`${tmpdir()}/sms-`)}/sms.json`;
function chat(judge: Judge = async () => "ok", file = fresh()) {
  const clock = { now: 1_800_000_000_000 };
  const x = new SmsChat(file, judge, () => clock.now);
  const news: string[][] = [];
  x.tell = (n) => news.push(n.list.map((l) => l.text));
  return { x, clock, news, file };
}

test("прошло: видят все экраны, переживает перезапуск", async () => {
  const { x, news, file } = chat();
  expect(await x.send(" Лена ", "мама, привет", "p1", "ip")).toMatchObject({ ok: true });
  expect(news).toEqual([["мама, привет"]]);
  const again = new SmsChat(
    file,
    async () => "ok",
    () => 1_800_000_000_000,
  );
  expect(again.air().list[0]).toMatchObject({ name: "Лена", text: "мама, привет" });
  expect(Object.keys(again.air().list[0]!).sort()).toEqual(["id", "name", "text"]);
});

test("не прошло: причина видна, на экраны ничего не уходит", async () => {
  const { x, news } = chat(async () => "mean");
  expect(await x.send("", "вы все плохие", "p1", "ip")).toMatchObject({ ok: false, refused: true });
  expect(news).toEqual([]);
  const { air, gone, refused } = x.report();
  expect([air.n, gone.n, refused.n]).toEqual([0, 0, 1]);
  expect(refused.list[0]).toMatchObject({ name: "Гость", note: expect.stringContaining("недобро") });
});

test("модератор молчит: сообщение не выходит, и это не отказ", async () => {
  const { x } = chat(async () => null);
  const a = await x.send("", "привет всем", "p1", "ip");
  expect(a.ok).toBe(false);
  expect(a.refused).toBeUndefined();
  expect(x.air().list).toEqual([]);
});

test("правила срабатывают до нейросети", async () => {
  let asked = 0;
  const { x } = chat(async () => (asked++, "ok"));
  expect(await x.send("", "заходи на site.ru", "p1", "ip")).toMatchObject({ ok: false, refused: true });
  expect(asked).toBe(0);
});

test("повторы, частота и два сообщения разом", async () => {
  const { x, clock } = chat();
  await x.send("", "С Новым годом!", "p1", "ip");
  expect(await x.send("", "с новым  ГОДОМ", "p2", "ip")).toMatchObject({ ok: false, refused: true });
  const both = await Promise.all([x.send("", "раз раз", "p3", "ip"), x.send("", "два два", "p3", "ip")]);
  expect(both.map((a) => a.ok)).toEqual([true, false]);
  expect(await x.send("Лена", "С Новым годом!", "p2", "ip")).toMatchObject({ ok: true }); // поздравляют все
  // Болтать не мешаем: предел только от роботов
  for (let i = 2; i <= 60; i++) expect(await x.send("", `номер ${i}`, "p3", "ip")).toMatchObject({ ok: true });
  expect(await x.send("", "номер 61", "p3", "ip")).toMatchObject({ ok: false });
  clock.now += 4000;
  expect(await x.send("", "номер 61", "p3", "ip")).toMatchObject({ ok: true });
});

test("экран получает последние, старое уходит", async () => {
  const { x, clock } = chat();
  for (let i = 0; i < ROUND + 5; i++) await x.send("", `привет номер ${i}`, `p${i}`, `ip${i}`);
  expect(x.air().list).toHaveLength(ROUND);
  expect(x.air().list.at(-1)!.text).toBe(`привет номер ${ROUND + 4}`);
  clock.now += FRESH + 1;
  expect(x.air().list).toEqual([]);
});

test("хозяин видит, что ещё в эфире, а что уже нет", async () => {
  const { x, clock } = chat();
  const look = () => {
    const r = x.report();
    return [r.air.n, r.gone.n, r.gone.list[0]?.note];
  };
  for (let i = 0; i <= ROUND; i++) await x.send("", `привет номер ${i}`, `p${i}`, `ip${i}`);
  expect(look()).toEqual([ROUND, 1, "вытеснили новые"]);
  const last = x.report().air.list[0]!;
  expect(last.text).toBe(`привет номер ${ROUND}`);
  x.drop(last.id);
  expect(look()).toEqual([ROUND, 1, "убрали вы"]); // место занял вытесненный
  clock.now += FRESH;
  expect(look()).toEqual([0, ROUND + 1, "убрали вы"]);
  expect(x.report().gone.list[1]!.note).toBe("своё отходило");
});

test("хозяин убирает сообщение и выключает строку", async () => {
  const { x, news, file } = chat();
  await x.send("", "первое слово", "p1", "ip");
  await x.send("", "второе слово", "p2", "ip");
  x.drop(x.air().list[0]!.id);
  expect(news.at(-1)).toEqual(["второе слово"]);
  x.turn(false);
  expect(x.air()).toMatchObject({ on: false, list: [] });
  expect(await x.send("", "третье слово", "p3", "ip")).toMatchObject({ ok: false });
  expect((JSON.parse(readFileSync(file, "utf8")) as { on: boolean }).on).toBe(false);
});
