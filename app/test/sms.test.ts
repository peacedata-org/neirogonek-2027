import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, test } from "vite-plus/test";
import type { Judge, Why } from "../server/moderator.ts";
import { FRESH, ROUND, SmsChat, STARS } from "../server/sms.ts";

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
  expect(refused.list[0]).toMatchObject({ name: "Гость", note: "звучит недобро" });
});

test("одинаковые отказы хозяин видит одной строкой, и числа сходятся", async () => {
  const { x, clock } = chat(async (_, text) => (text.includes("сосед") ? "mean" : "private"));
  const say = async (name: string, text: string) => {
    clock.now += 60_000;
    await x.send(name, text, "p1", "ip");
  };
  await say("Рита Киров", "Привет коту");
  await say("Гость", "соседи плохие");
  await say("Рита Киров", "Привет коту");
  await say("Рита, Киров", "Привет коту"); // запятая тут и решает, поэтому это другая строка
  await say("Рита Киров", "Привет коту");
  await say("Рита Киров", "Привет собаке");
  const look = () => x.report().refused.list.map((l) => [l.name, l.text, l.times]);
  expect(look()).toEqual([
    ["Рита Киров", "Привет собаке", 1],
    ["Рита Киров", "Привет коту", 3],
    ["Рита, Киров", "Привет коту", 1],
    ["Гость", "соседи плохие", 1],
  ]);
  const { n, list } = x.report().refused;
  expect(n).toBe(6);
  expect(list[1]).toMatchObject({ at: clock.now - 60_000, note: "телефон, адрес или чужая тайна" });
});

test("причина другая: строка другая. Строк много: в числе всё равно все отказы", async () => {
  let why: Why = "mean";
  const { x } = chat(async () => why);
  await x.send("", "одно и то же", "p", "ip");
  why = "rude";
  await x.send("", "одно и то же", "p", "ip");
  expect(x.report().refused.list.map((l) => l.note)).toEqual(["мат или грубость", "звучит недобро"]);
  for (let i = 0; i < ROUND; i++) await x.send("", `слово ${i}`, `p${i}`, "ip");
  expect(x.report().refused.n).toBe(ROUND + 2);
  expect(x.report().refused.list).toHaveLength(ROUND);
});

test("гостю причина прежняя, короткая только у хозяина", async () => {
  const { x } = chat(async () => "private");
  expect(await x.send("", "звоните мне", "p1", "ip")).toMatchObject({
    say: "телефоны, адреса и чужие тайны в эфир не берём",
  });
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
  expect(x.report().gone.list[1]!.note).toBe("");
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

test("звёздочка: не устаревает, не вытесняется, ушедшее возвращает", async () => {
  const { x, clock, file } = chat();
  await x.send("Лена", "вопрос всем", "p", "ip");
  const { id } = x.air().list[0]!;
  expect(x.star(id, true)).toBe(true);
  for (let i = 0; i < ROUND + 5; i++) await x.send("", `привет номер ${i}`, `p${i}`, `ip${i}`);
  expect(x.air().list).toHaveLength(ROUND);
  expect(x.air().list[0]).toMatchObject({ text: "вопрос всем", star: true });
  expect(x.report()).toMatchObject({ stars: 1, round: ROUND, air: { n: ROUND } });
  clock.now += 30 * 24 * 3600_000;
  const again = new SmsChat(
    file,
    async () => "ok",
    () => clock.now,
  );
  expect(again.air().list.map((l) => l.text)).toEqual(["вопрос всем"]);
  again.star(id, false);
  expect(again.air().list).toEqual([]);
  again.star(id, true);
  expect(again.air().list).toHaveLength(1);
  again.drop(id);
  expect([again.air().list.length, again.report().stars, again.star(id, true)]).toEqual([0, 0, false]);
});

test("звёздочек не больше предела", async () => {
  const { x } = chat();
  for (let i = 0; i <= STARS; i++) await x.send("", `привет номер ${i}`, `p${i}`, `ip${i}`);
  expect(
    x
      .air()
      .list.map((l) => x.star(l.id, true))
      .filter(Boolean),
  ).toHaveLength(STARS);
  expect(x.say("места для звёздочки нет")).toBe(true);
  expect(x.air().list.at(-1)).toMatchObject({ boss: true });
  expect(x.air().list.at(-1)!.star).toBeUndefined();
});

test("хозяина отличает метка, а не подпись", async () => {
  const { x } = chat();
  await x.send("Админ", "я тут главный", "p", "ip");
  await x.send("Хозяин", "Где встречаете?", "p2", "ip");
  expect(x.say("Где встречаете?")).toBe(true);
  expect(x.say("где встречаете?")).toBe(false);
  expect(x.say(" !? ")).toBe(false);
  const [guest, , boss] = x.air().list;
  expect(guest!.boss).toBeUndefined();
  expect(boss).toMatchObject({ name: "Админ", boss: true, star: true });
});

test("порядок как писали, даже если модератор ответил не по порядку", async () => {
  let slow = () => {};
  const { x, clock } = chat((_, text) =>
    text.includes("раньше") ? new Promise((ok) => (slow = () => ok("ok"))) : Promise.resolve("ok"),
  );
  const first = x.send("", "написали раньше", "p1", "ip");
  clock.now += 1000;
  await x.send("", "написали позже", "p2", "ip");
  slow();
  await first;
  expect(x.air().list.map((l) => l.text)).toEqual(["написали раньше", "написали позже"]);
});
