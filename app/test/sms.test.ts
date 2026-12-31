import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, test } from "bun:test";
import { type Judge, LATER, type Why, WHY } from "../server/moderator.ts";
import { FRESH, ROUND, SmsChat, STARS } from "../server/sms.ts";
import { SMS_PAUSE } from "../shared.ts";

/** Каждый телефон в своём вечере, если не сказано иначе */
const guest = (me: string, room = `вечер ${me}`, ip = "ip") => ({ me, ip, room });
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
  expect(await x.send(" Лена ", "мама, привет", guest("p1"))).toMatchObject({ ok: true });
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
  expect(await x.send("", "вы все плохие", guest("p1"))).toMatchObject({ ok: false, refused: true });
  expect(news).toEqual([]);
  const { air, gone, refused } = x.report();
  expect([air.n, gone.n, refused.n]).toEqual([0, 0, 1]);
  expect(refused.list[0]).toMatchObject({ name: "Гость", note: "звучит недобро" });
});

test("одинаковые отказы хозяин видит одной строкой, и числа сходятся", async () => {
  const { x, clock } = chat(async (_, text) => (text.includes("сосед") ? "mean" : "private"));
  const say = async (name: string, text: string) => {
    clock.now += 60_000;
    await x.send(name, text, guest("p1"));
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
  await x.send("", "одно и то же", guest("p"));
  why = "rude";
  await x.send("", "одно и то же", guest("другой"));
  expect(x.report().refused.list.map((l) => l.note)).toEqual(["мат или пошлость", "звучит недобро"]);
  for (let i = 0; i < ROUND; i++) await x.send("", `слово ${i}`, guest(`p${i}`));
  expect(x.report().refused.n).toBe(ROUND + 2);
  expect(x.report().refused.list).toHaveLength(ROUND);
});

test("гостю причина прежняя, короткая только у хозяина", async () => {
  const { x } = chat(async () => "private");
  expect(await x.send("", "звоните мне", guest("p1"))).toMatchObject({
    say: "телефоны, адреса и чужие тайны в эфир не берём",
  });
});

test("модератор молчит: сообщение не выходит, и это не отказ", async () => {
  const { x } = chat(async () => null);
  const a = await x.send("", "привет всем", guest("p1"));
  expect(a.ok).toBe(false);
  expect(a.refused).toBeUndefined();
  expect(x.air().list).toEqual([]);
});

test("правила срабатывают до нейросети", async () => {
  let asked = 0;
  const { x } = chat(async () => (asked++, "ok"));
  expect(await x.send("", "заходи на site.ru", guest("p1"))).toMatchObject({
    ok: false,
    refused: true,
    say: WHY.link,
  });
  expect(asked).toBe(0);
});

test("повторы, частота и два сообщения разом", async () => {
  const { x, clock } = chat();
  await x.send("", "С Новым годом!", guest("p1"));
  expect(await x.send("", "с новым  ГОДОМ", guest("p2"))).toMatchObject({ ok: false, refused: true });
  // Один телефон в двух вечерах сразу: паузы у них разные, а очередь к модератору у телефона одна
  const both = await Promise.all([x.send("", "раз раз", guest("p3", "а")), x.send("", "два два", guest("p3", "б"))]);
  expect(both.map((a) => a.ok)).toEqual([true, false]);
  expect(await x.send("Лена", "С Новым годом!", guest("p2"))).toMatchObject({ ok: true }); // поздравляют все
  // Предел на телефон только от роботов: в одном вечере в него не упереться
  for (let i = 2; i <= 60; i++)
    expect(await x.send("", `номер ${i}`, guest("p3", `вечер ${i}`))).toMatchObject({ ok: true });
  expect(await x.send("", "номер 61", guest("p3", "ещё"))).toMatchObject({ ok: false });
  expect(x.wait("ещё")).toBe(0); // до модератора не дошло: вечер не закрываем
  clock.now += 4000;
  expect(await x.send("", "номер 61", guest("p3", "ещё"))).toMatchObject({ ok: true });
});

test("с одного вечера раз в десять секунд, соседний вечер не ждёт", async () => {
  let asked = 0;
  const { x, clock } = chat(async () => (asked++, "ok"));
  let told = 0;
  const say = (text: string, me: string, room: string) => x.send("", text, guest(me, room), () => told++);
  expect(await say("первое", "мама", "дом")).toMatchObject({ ok: true });
  expect([told, x.wait("дом"), x.wait("сосед")]).toEqual([1, SMS_PAUSE, 0]);
  clock.now += 3000;
  // Второй телефон обогнал кнопку: вежливо, без причины отказа и без нейросети
  const early = await say("второе", "папа", "дом");
  expect(early).toEqual({ type: "sent", ok: false, say: LATER.pause });
  expect([asked, told, x.wait("дом")]).toEqual([1, 1, SMS_PAUSE - 3000]); // и пауза от этого не растёт
  expect(x.report().refused.n).toBe(0);
  expect(await say("третье", "сын", "сосед")).toMatchObject({ ok: true });
  clock.now += SMS_PAUSE - 3001;
  expect(await say("второе", "папа", "дом")).toMatchObject({ ok: false });
  clock.now += 1;
  expect(x.wait("дом")).toBe(0);
  expect(await say("второе", "папа", "дом")).toMatchObject({ ok: true });
});

test("два телефона разом: идёт первое, а второе ждёт своей очереди", async () => {
  const { x } = chat();
  const both = await Promise.all([
    x.send("", "раз раз", guest("мама", "дом")),
    x.send("", "два два", guest("папа", "дом")),
  ]);
  expect(both.map((a) => a.ok)).toEqual([true, false]);
  expect(x.air().list.map((l) => l.text)).toEqual(["раз раз"]);
});

test("пауза идёт и после отказа, а до модератора не дошло: паузы нет", async () => {
  const { x, clock } = chat(async () => "mean");
  const wait = async (text: string, room: string) => {
    await x.send("", text, guest("p", room));
    return x.wait(room);
  };
  expect(await wait("вы все плохие", "отказ")).toBe(SMS_PAUSE);
  expect(await wait("заходи на site.ru", "правила")).toBe(SMS_PAUSE);
  expect(await wait("!!!", "пустое")).toBe(0);
  expect(await wait("я", "буква")).toBe(0);
  x.say("Где встречаете?"); // сообщение хозяина вечера не касается
  x.turn(false);
  expect(await wait("привет", "выключен")).toBe(0);
  clock.now += SMS_PAUSE;
  expect(x.wait("отказ")).toBe(0);
});

test("такое уже есть в эфире: паузы нет", async () => {
  const { x } = chat();
  await x.send("", "С Новым годом!", guest("p1"));
  await x.send("", "С Новым годом!", guest("p2", "дом"));
  expect(x.wait("дом")).toBe(0);
});

test("модератор молчит: паузу снимаем, но не чужую", async () => {
  const answers: ((x: null) => void)[] = [];
  const { x, clock } = chat(() => new Promise((ok) => answers.push(ok)));
  let told = 0;
  const say = (me: string) => x.send("", `пишет ${me}`, guest(me, "дом"), () => told++);
  const quick = say("мама");
  expect([told, x.wait("дом")]).toEqual([1, SMS_PAUSE]);
  answers[0]!(null);
  expect(await quick).toMatchObject({ ok: false, say: LATER.silent });
  expect([told, x.wait("дом")]).toEqual([2, 0]);
  // Молчал дольше паузы, и за это время написал сосед по дивану
  const slow = say("мама");
  clock.now += SMS_PAUSE + 1000;
  const next = say("папа");
  answers[1]!(null);
  await slow;
  expect([told, x.wait("дом")]).toEqual([4, SMS_PAUSE]);
  answers[2]!(null);
  await next;
  expect([told, x.wait("дом")]).toEqual([5, 0]);
});

test("перезапуск сервера: паузы нет, сообщения на месте", async () => {
  const { x, clock, file } = chat();
  await x.send("", "первое", guest("p", "дом"));
  const again = new SmsChat(
    file,
    async () => "ok",
    () => clock.now,
  );
  expect(again.wait("дом")).toBe(0);
  expect(await again.send("", "второе", guest("p", "дом"))).toMatchObject({ ok: true });
  expect(again.air().list).toHaveLength(2);
});

test("«соси»: отвечает модератор, на экраны не выходит, хозяин видит, что ответили", async () => {
  let asked = 0;
  const { x, news } = chat(async () => (asked++, "ok"));
  expect(await x.send("Вова", "Сосите все", guest("p1"))).toEqual({
    type: "sent",
    ok: false,
    say: "Сам соси",
    retort: true,
  });
  expect([asked, news]).toEqual([0, []]);
  expect(x.report().refused.list[0]).toMatchObject({ text: "Сосите все", note: "ответили „сам соси“" });
  expect(await x.send("Вова", "соси чупа-чупс", guest("p2"))).toMatchObject({ ok: true });
  expect(asked).toBe(1);
});

test("после отказа за грубость те же буквы не проходят, а модератор помнит, что было", async () => {
  const asked: [text: string, before?: string[]][] = [];
  const mean = (text: string) => /^Лёша (бяка|жадина)/.test(text);
  const { x, clock } = chat(async (_, text, before) => {
    asked.push([text, before?.map((b) => b.said)]);
    return mean(text) ? "mean" : "ok";
  });
  const say = (text: string, me = "p1", name = "Оля") => x.send(name, text, guest(me, `вечер ${asked.length} ${text}`));
  expect(await say("Лёша бяка")).toMatchObject({ refused: true });
  // Пробел и точка не помогают, нейросеть второй раз не спрашиваем
  for (const text of ["Лёша бя ка", "лёша б.я.к.а"])
    expect(await say(text)).toMatchObject({ refused: true, say: WHY.mean });
  expect(asked).toEqual([["Лёша бяка", []]]);
  // Другое сообщение решает нейросеть, но знает, что было. Чужому телефону прошлое не припоминаем
  expect(await say("Лёша молодец")).toMatchObject({ ok: true });
  expect(asked[1]![1]).toEqual(["Оля: Лёша бяка"]);
  expect(await say("Лёша бя ка", "p2")).toMatchObject({ ok: true });
  expect(asked[2]![1]).toEqual([]);
  // Помним три разных отказа: повторы одного и того же остальные не вытесняют
  await say("Лёша жадина");
  for (const text of ["Лёша жа дина", "Лёша жад ина", "Лёша ж адина"]) await say(text);
  await say("Лёша, прости");
  expect(asked.at(-1)![1]).toEqual(["Оля: Лёша бяка", "Оля: Лёша жадина"]);
  clock.now += 10 * 60_000;
  await say("Лёша, с праздником");
  expect(asked.at(-1)![1]).toEqual([]);
});

test("грубой была подпись: исправил её, и тот же текст проходит", async () => {
  const { x } = chat(async (name) => (name === "Бяка" ? "mean" : "ok"));
  expect(await x.send("Бяка", "Всем привет", guest("p1", "а"))).toMatchObject({ refused: true });
  expect(await x.send("Оля", "Всем привет", guest("p1", "б"))).toMatchObject({ ok: true });
});

test("правила придрались к знакам: то же без знаков решает нейросеть", async () => {
  const asked: unknown[] = [];
  const { x } = chat(async (_, __, before) => (asked.push(before), "ok"));
  expect(await x.send("", "С*Новым*годом!", guest("p1", "а"))).toMatchObject({ refused: true });
  expect(await x.send("", "С Новым годом!", guest("p1", "б"))).toMatchObject({ ok: true });
  expect(asked).toEqual([[]]);
});

test("хозяин пустил отказанное: телефону его больше не припоминаем", async () => {
  const seen: number[] = [];
  const { x } = chat(async (_, text, before = []) => (seen.push(before.length), text === "Лёша бяка" ? "mean" : "ok"));
  await x.send("", "Лёша бяка", guest("p1", "а"));
  expect(x.pass(x.report().refused.list[0]!.id)).toBe(true);
  await x.send("", "Лёша, привет", guest("p1", "б"));
  expect(seen).toEqual([0, 0]);
});

test("хозяин пустил прежнее, пока модератор думал над новым: в память оно не возвращается", async () => {
  const seen: (string[] | undefined)[] = [];
  let during = () => {};
  const { x } = chat(async (_, text, before) => {
    seen.push(before?.map((b) => b.said));
    during();
    return text.startsWith("Лёша") ? "mean" : "ok";
  });
  await x.send("", "Лёша бяка", guest("p1", "а"));
  during = () => void x.pass(x.report().refused.list[0]!.id);
  await x.send("", "Лёша жадина", guest("p1", "б"));
  during = () => {};
  await x.send("", "всем привет", guest("p1", "в"));
  expect(seen.at(-1)).toEqual(["Гость: Лёша жадина"]);
});

test("отказ не за грубость не припоминаем: человек мог просто поправить", async () => {
  const before: unknown[] = [];
  const { x } = chat(async (_, text, was) => (before.push(was), text === "раз два" ? "private" : "ok"));
  await x.send("", "раз два", guest("p1", "а"));
  expect(await x.send("", "раз, два", guest("p1", "б"))).toMatchObject({ ok: true });
  expect(before).toEqual([[], []]);
});

test("экран получает последние, старое уходит", async () => {
  const { x, clock } = chat();
  for (let i = 0; i < ROUND + 5; i++) await x.send("", `привет номер ${i}`, guest(`p${i}`));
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
  for (let i = 0; i <= ROUND; i++) await x.send("", `привет номер ${i}`, guest(`p${i}`));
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
  await x.send("", "первое слово", guest("p1"));
  await x.send("", "второе слово", guest("p2"));
  x.drop(x.air().list[0]!.id);
  expect(news.at(-1)).toEqual(["второе слово"]);
  x.turn(false);
  expect(x.air()).toMatchObject({ on: false, list: [] });
  expect(await x.send("", "третье слово", guest("p3"))).toEqual({ type: "sent", ok: false, say: LATER.off });
  expect((JSON.parse(readFileSync(file, "utf8")) as { on: boolean }).on).toBe(false);
});

test("хозяин пускает непрошедшее: идёт как новое, на полный срок, и переживает перезапуск", async () => {
  let why: Why | "ok" = "hack";
  const { x, clock, news, file } = chat(async () => why);
  for (let i = 0; i < 3; i++) await x.send("Влад ис лав", "Всем любви!", guest(`p${i}`));
  await x.send("", "другое", guest("p"));
  clock.now += FRESH + 1;
  why = "ok";
  await x.send("Лена", "привет", guest("p4"));
  clock.now += 1000;
  const row = x.report().refused.list.find((l) => l.times === 3)!;
  expect(x.pass(row.id)).toBe(true);
  expect(news.at(-1)).toEqual(["привет", "Всем любви!"]);
  expect(x.report().air.list[0]).toMatchObject({ id: row.id, name: "Влад ис лав", at: clock.now, note: "", can: true });
  expect([x.report().refused.n, x.pass(row.id), x.pass("нет такого")]).toEqual([1, false, false]);
  const again = new SmsChat(
    file,
    async () => "ok",
    () => clock.now,
  );
  expect(again.air().list.map((l) => l.text)).toEqual(["привет", "Всем любви!"]);
  // Промахнулся кнопкой: убирается как любое другое, и второй раз «В эфир» ему уже не нажать
  x.drop(row.id);
  expect([news.at(-1), x.report().gone.list[0]!.note, x.pass(row.id)]).toEqual([["привет"], "убрали вы", false]);
});

test("пускаем то, что гость уже отправил ещё раз и прошло: второго такого же нет", async () => {
  let why: Why | "ok" = "hack";
  const { x } = chat(async () => why);
  await x.send("Влад", "Всем любви!", guest("p1"));
  why = "ok";
  await x.send("Влад", "Всем любви!", guest("p2"));
  expect(x.pass(x.report().refused.list[0]!.id)).toBe(true);
  expect([x.report().air.n, x.report().refused.n]).toEqual([1, 0]);
});

test("пускаем то, что прошло со второго раза, но уже вытеснено: на экраны возвращается", async () => {
  let why: Why | "ok" = "hack";
  const { x } = chat(async () => why);
  await x.send("Влад", "Всем любви!", guest("p"));
  why = "ok";
  await x.send("Влад", "Всем любви!", guest("ещё раз"));
  for (let i = 0; i < ROUND; i++) await x.send("", `привет номер ${i}`, guest(`p${i}`));
  const shown = () => x.air().list.filter((l) => l.text === "Всем любви!").length;
  expect(shown()).toBe(0);
  expect(x.pass(x.report().refused.list[0]!.id)).toBe(true);
  expect([shown(), x.air().list.at(-1)!.text, x.report().refused.n]).toEqual([1, "Всем любви!", 0]);
});

test("звёздочка: не устаревает, не вытесняется, ушедшее возвращает", async () => {
  const { x, clock, file } = chat();
  await x.send("Лена", "вопрос всем", guest("p"));
  const { id } = x.air().list[0]!;
  expect(x.star(id, true)).toBe(true);
  for (let i = 0; i < ROUND + 5; i++) await x.send("", `привет номер ${i}`, guest(`p${i}`));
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
  for (let i = 0; i <= STARS; i++) await x.send("", `привет номер ${i}`, guest(`p${i}`));
  expect(
    x
      .air()
      .list.map((l) => x.star(l.id, true))
      .filter(Boolean),
  ).toHaveLength(STARS);
});

test("хозяина отличает метка, а не подпись", async () => {
  const { x } = chat();
  await x.send("Админ", "я тут главный", guest("p"));
  await x.send("Хозяин", "Где встречаете?", guest("p2"));
  expect(x.say("Где встречаете?")).toBe(true);
  expect(x.say("где встречаете?")).toBe(false);
  expect(x.say(" !? ")).toBe(false);
  const [first, , boss] = x.air().list;
  expect(first!.boss).toBeUndefined();
  expect(boss).toMatchObject({ name: "Админ", boss: true });
  expect(boss!.star).toBeUndefined(); // звёздочку хозяин ставит сам
  expect(x.star(boss!.id, true)).toBe(true);
});

test("порядок как писали, даже если модератор ответил не по порядку", async () => {
  let slow = () => {};
  const { x, clock } = chat((_, text) =>
    text.includes("раньше") ? new Promise((ok) => (slow = () => ok("ok"))) : Promise.resolve("ok"),
  );
  const first = x.send("", "написали раньше", guest("p1"));
  clock.now += 1000;
  await x.send("", "написали позже", guest("p2"));
  slow();
  await first;
  expect(x.air().list.map((l) => l.text)).toEqual(["написали раньше", "написали позже"]);
});
