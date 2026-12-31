/** Что видит каждый телефон: свои заказы, клипы по ссылке, их названия, отказы и отмена.
 *  И что бывает при плохой связи: ответы на нажатия и экраны, которые ждут клип. Запуск: bun test test/rooms.spec.ts */
import { expect, onTestFinished, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Fail, SAY } from "../server/errors.ts";
import { TILES } from "../tiles.ts";
import { idle } from "../server/idle.ts";
import { ownComment } from "../server/own-comment.ts";
import { pulse, SPAN } from "../server/pulse.ts";
import { writeJson } from "../server/files.ts";
import { WEAK, WORDS } from "../server/weak.ts";
import { STUDIO } from "../server/limits.ts";
import { ending, voicing } from "../web/aloud.ts";
import { readable } from "../server/voice.ts";
import { gameTurn, type Progress, type Report as Said, SMS_PAUSE } from "../shared.ts";
import { clock, studio, wait, until, LINGER, songs, ANNA, tube, idOf, pair, told, exact, time } from "./studio.ts";

clock();

test("сбор вопросов: экран считает, удаление и перезапуск не обходят порог старта", async () => {
  const first = studio();
  const { room, tv, anna, boris } = await first.evening();
  await anna.send({ do: { a: "collect" } });
  await anna.send({ own: { text: "Кто пёк пирог?", answer: "Лена" } });
  await boris.send({ own: { text: "Кто нарядил ёлку?", answer: "Саша" } });
  await anna.send({ own: { text: "Кто нашёл подарок?", answer: "  " } });
  await boris.send({ do: { a: "own" } });
  expect(tv.view()).toMatchObject({ ownCount: 2, mode: "studio", game: null });
  expect(tv.view().own).toBeUndefined();
  expect(tv.all.join()).not.toContain("пирог");
  await boris.send({ own: { text: "Кто нашёл подарок?", answer: "Костя" } });
  expect(tv.view()).toMatchObject({ ownCount: 3, mode: "studio" });
  await anna.send({ drop: anna.view().own![0]!.id });
  expect(tv.view().ownCount).toBe(2);
  first.rooms.finish();
  const later = studio({ dir: first.dir });
  const again = await later.evening(room);
  await again.tv.send({ do: { a: "ok" } });
  expect(again.tv.view()).toMatchObject({ ownCount: 2, mode: "studio", game: null });
  await again.anna.send({ own: { text: "Кто готовил салат?", answer: "Лиза" } });
  await again.tv.send({ do: { a: "ok" } });
  expect(again.tv.view().game).toMatchObject({ name: "own", phase: "rules", total: 3 });
  later.rooms.finish();
});

test("сбор с двух пультов: счёт сразу, реплики по очереди, даже после третьего вопроса", async () => {
  const ready = new Set<string>();
  const tasks: string[] = [];
  let release!: () => void;
  const held = new Promise<void>((ok) => (release = ok));
  const { evening, rooms } = studio({
    write: async (task, facts) => {
      tasks.push(JSON.stringify({ task, facts }));
      await held;
      return "Я уже под столом!";
    },
    voice: {
      ready: (x) => (ready.has(x) ? "voice" : null),
      seconds: () => 0.1,
      say: async (x) => {
        ready.add(x);
        return "voice";
      },
    },
  });
  const { tv, anna, boris } = await evening();
  await anna.post({ whisper: "Тайный факт" });
  for (const text of ["Кто ведёт вечер?", "Где ёлка?"]) await anna.post({ own: { text, answer: "За кадром" } });
  await anna.send({ do: { a: "collect" } });
  await anna.send({ own: { text: "Не принято", answer: " " } });
  expect(tasks).toHaveLength(0);
  await anna.post({ own: { text: "Кто готовил пирог?", answer: "Семён" } });
  await boris.send({ own: { text: "Чья кошка?", answer: "Марусина" } });
  expect(tv.view()).toMatchObject({ ownCount: 4, say: null });
  expect(anna.view().own).toHaveLength(4);
  release();
  await wait(150);
  const first = tv.view();
  expect(first).toMatchObject({ voice: "voice", sayn: 1 });
  expect(first.say).toContain("Я уже под столом!");
  await wait(1500);
  expect(tv.view()).toMatchObject({ voice: "voice", sayn: 2 });
  expect(tv.view().say).not.toBe(first.say);
  expect(tasks).toHaveLength(2);
  for (const data of [tasks.join(), tv.all.join()]) expect(data).not.toMatch(/Тайный факт|пирог|Семён|кошка|Марусина/);
  rooms.finish();
});

test("голос недоступен: готовая запись или субтитры, без повторных вызовов", async () => {
  const text = "Кто пёк пирог?";
  const { fallback } = await ownComment(text, 1, () => null);
  let calls = 0;
  const { evening, rooms } = studio({
    write: async () => "Я уже под столом!",
    voice: {
      ready: (line) => (line === fallback ? "saved" : null),
      seconds: () => null,
      say: async () => {
        calls++;
        throw new Error("Нет связи");
      },
    },
  });
  const { tv, anna } = await evening();
  await anna.send({ do: { a: "collect" } });
  await anna.send({ own: { text, answer: "Лена" } });
  expect(tv.view()).toMatchObject({ say: fallback, voice: "saved" });
  await anna.post({ own: { text: "Где подарок?", answer: "У ёлки" } });
  await anna.send({ drop: anna.view().own![0]!.id });
  expect(tv.view()).toMatchObject({ ownCount: 1, voice: null, sayn: 2 });
  expect(tv.view().say).toBeTruthy();
  expect(tv.view().say).not.toContain("Я уже под столом!");
  expect(calls).toBe(1);
  rooms.finish();
});

test("модель не отвечает: гость не ждёт, а Аркадий успевает сказать заготовку", async () => {
  const { evening, rooms } = studio({ write: () => new Promise(() => {}) });
  const { tv, anna } = await evening();
  const text = "Зачем коту коробка?";
  const { fallback } = await ownComment(text, 1, () => null);
  await anna.send({ do: { a: "collect" } });
  await anna.send({ own: { text, answer: "Поспать" } });
  expect(tv.view()).toMatchObject({ ownCount: 1, say: null });
  await wait(2000);
  expect(tv.view()).toMatchObject({ say: fallback, voice: null });
  rooms.finish();
});

test("задержанный голос не оживает после удаления, смены сбора или начала правил", async () => {
  const release: (() => void)[] = [];
  const { evening, rooms } = studio({
    voice: {
      ready: () => null,
      seconds: () => null,
      say: (text) =>
        text.includes("Аркадий Мандаринов")
          ? Promise.resolve(null)
          : new Promise((ok) => release.push(() => ok("voice"))),
    },
  });
  const { tv, anna } = await evening();
  const collect = { do: { a: "collect" } };
  await anna.send(collect);
  await anna.send({ own: { text: "Кто принёс салат?", answer: "Вася" } });
  await anna.send({ drop: anna.view().own![0]!.id });
  release.shift()!();
  await wait();
  expect(tv.view()).toMatchObject({ say: null, ownCount: 0 });
  await anna.send({ own: { text: "Кто любил петь?", answer: "Саша" } });
  await anna.send({ do: { a: "back" } });
  await anna.send(collect);
  release.shift()!();
  await wait();
  expect(tv.view().say).toBeNull();
  await anna.send({ own: { text: "Кто открыл окно?", answer: "Соня" } });
  await anna.send({ own: { text: "Где конфеты?", answer: "На столе" } });
  await anna.send({ do: { a: "own" } });
  expect(tv.view().game?.phase).toBe("rules");
  expect(tv.view().say).toContain("Аркадий Мандаринов");
  const before = tv.view().sayn;
  for (const done of release) done();
  await wait(150);
  expect(tv.view().sayn).toBe(before);
  expect(tv.view().say).toContain("Аркадий Мандаринов");
  rooms.finish();
});

test("старое меню: цифры пульта, стрелки и ОК открывают ту плитку, которую видно", async () => {
  const { enter, rooms } = studio({ quiz: [{ id: "q", kind: "Вопрос", text: "Что?", answer: "Да" }] });
  const old = await enter("same", "before", true, { legacyMenu: true, noPotter: true });
  const tv = await enter("same", "now", true);
  const remote = await enter("same", ANNA);
  await old.send({ do: { a: "ok" } });
  await old.send({ do: { a: "menu" } });
  await old.send({ do: { a: "ok" } });
  expect(old.view().game?.name).toBe("battle");
  await remote.send({ do: { a: "menu" } });
  await remote.send({ do: { a: "right" } }); // по раскладке первого телевизора, а он старый
  const orders = TILES.findIndex((t) => t.action === "orders");
  expect([old.view().sel, tv.view().sel]).toEqual([1, orders]);
  await old.send({ do: { a: "ok" } });
  expect([old.view().card, tv.view().card]).toEqual([1, orders]);
  await remote.send({ do: { a: "tile", x: "frame" } });
  expect(tv.view().game?.name).toBe("frame");
  await remote.send({ do: { a: "tile", x: 0 } });
  expect(tv.view().game?.name).toBe("battle");
  rooms.finish();
});

test("страница до Гарри Поттера сохраняет номера кнопок, ОК и сбор вопросов", async () => {
  const { enter, rooms } = studio();
  const old = await enter("same", "before", true, { noPotter: true });
  const tv = await enter("same", "now", true);
  const remote = await enter("same", ANNA, false, { noPotter: true });
  const last = TILES.length - 1;
  await old.send({ do: { a: "ok" } });
  await old.send({ do: { a: "menu" } });
  await old.send({ do: { a: "up" } });
  await old.send({ do: { a: "right" } });
  expect([old.view().sel, tv.view().sel]).toEqual([last + 1, last + 2]);
  await old.send({ do: { a: "ok" } });
  expect(tv.view().qr).toBe(true);
  await old.send({ do: { a: "back" } });
  await old.send({ do: { a: "up" } });
  await old.send({ do: { a: "ok" } });
  expect([old.view().card, remote.view().card, tv.view().card]).toEqual([last, last, last + 1]);
  await old.send({ do: { a: "back" } });
  await old.send({ do: { a: "up" } });
  expect(TILES.filter((t) => t.game !== "potter")[old.view().sel]?.game).toBe("movies");
  rooms.finish();
});

test("страница, где Гарри Поттер ещё последний, открывает ту плитку, которую видно", async () => {
  const { enter, rooms } = studio({ quiz: [{ id: "q", kind: "Вопрос", text: "Что?", answer: "Да" }] });
  const old = await enter("same", "before", true, { potterLast: true });
  const tv = await enter("same", "now", true);
  await old.send({ do: { a: "ok" } });
  await old.send({ do: { a: "menu" } });
  await old.send({ do: { a: "right" } });
  expect([old.view().sel, TILES[tv.view().sel]?.game]).toEqual([1, "battle"]);
  await old.send({ do: { a: "ok" } });
  expect(tv.view().game?.name).toBe("battle");
  await old.send({ do: { a: "tile", x: "potter" } });
  expect(tv.view().game?.name).toBe("potter");
  await old.send({ do: { a: "stop" } });
  expect([old.view().sel, tv.view().sel]).toEqual([TILES.length - 1, 1]);
  rooms.finish();
});

test("в файле вечера со старым порядком плиток выбранная остаётся той же", async () => {
  const { dir, rooms, evening } = studio();
  const { room } = await evening();
  rooms.finish();
  const file = `${dir}/rooms/${room}.json`;
  const old = JSON.parse(readFileSync(file, "utf8"));
  delete old.menu;
  writeJson(file, { ...old, on: true, mode: "menu", card: null, sel: 1 });
  for (let i = 0; i < 2; i++) {
    const next = studio({ dir });
    const tv = await next.enter(room, "tv", true);
    expect(TILES[tv.view().sel]?.game).toBe("battle");
    next.rooms.finish();
  }
});

test("в старом файле вечера сбор вопросов не превращается в стол заказов", async () => {
  const { dir, rooms, evening } = studio();
  const { room } = await evening();
  rooms.finish();
  const file = `${dir}/rooms/${room}.json`;
  const old = JSON.parse(readFileSync(file, "utf8"));
  delete old.menuSize;
  delete old.menu;
  writeJson(file, { ...old, on: true, mode: "studio", card: 10, sel: 14 });
  for (let i = 0; i < 2; i++) {
    const next = studio({ dir });
    const tv = await next.enter(room, "tv", true);
    expect(tv.view()).toMatchObject({ card: TILES.length, sel: TILES.length + 4 });
    next.rooms.finish();
  }
});

test("ролик рекламы получает только страница, которая умеет поставить его на место кадра", async () => {
  const open = { clip: "ad", at: 0, gain: 1, mute: false, v: "1" };
  const card = { id: "frame:1", kind: "Что за кадром?", source: "Реклама", text: "Что?", answer: "1. Да", note: "Ха!" };
  const { enter, rooms } = studio({ quiz: [{ ...card, picture: "frame1.webp", reveal: "scene1.webp", open }] });
  const old = await enter("same", "before", true, { noAds: true });
  const tv = await enter("same", "now", true);
  const remote = await enter("same", ANNA);
  await tv.send({ do: { a: "ok" } });
  await remote.send({ do: { a: "tile", x: "frame" } });
  await remote.send({ do: { a: "open" } });
  await remote.send({ do: { a: "open" } });
  for (const screen of [old, tv]) {
    expect(screen.view().game).toMatchObject({ phase: "answer", answer: "1. Да", picture: "scene1.webp" });
  }
  expect([old.view().game!.media, tv.view().game!.media, remote.view().game!.media]).toEqual([null, open, open]);
  rooms.finish();
});

test("после очка ждём, пока Аркадий договорит на всех оставшихся экранах", async () => {
  const quiz = ["a", "b"].map((id) => ({ id, kind: "Вопрос", text: "Что?", answer: "Да" }));
  const { enter, rooms, evening } = studio({
    quiz,
    voice: { ready: () => "voice", seconds: () => 0.1, say: async () => null },
  });
  const { room, tv, anna } = await evening();
  const second = await enter(room, "second", true);
  const third = await enter(room, "third", true);
  await tv.send({ do: { a: "ok" } });
  await anna.send({ do: { a: "tile", x: "battle" } });
  await anna.send({ do: { a: "open" } });
  await anna.send({ do: { a: "open" } });
  await anna.send({ do: { a: "score", x: 0 } });
  const { sayn: reaction } = tv.view();
  const turn = gameTurn("open", anna.view());
  await tv.post({ reaction, speaking: true });
  await second.post({ reaction, speaking: true });
  await third.post({ reaction, speaking: true });
  await anna.post({ reaction, speaking: true }); // пульт не воспроизводит реплику
  await wait(2800); // расчётное время уже вышло
  await tv.post({ reaction, speaking: false });
  await third.leave();
  await second.send({ reaction: reaction - 1, speaking: false });
  expect(tv.view().game?.phase).toBe("react");
  await second.send({ reaction, speaking: false });
  expect(tv.view().game).toMatchObject({ phase: "ask", step: 1 });
  await anna.send({ do: { a: "open", turn } });
  expect(tv.view().game?.phase).toBe("ask");
  rooms.finish();
});

test("в игре экран заранее знает запись следующей реплики, пульт нет, а после ответа называть ещё нечего", async () => {
  // Имя записи здесь сами слова: видно, какую реплику назвали
  const quiz = [1, 2].map((n) => ({
    id: "frame:" + n,
    kind: "Что за кадром?",
    source: "Кино",
    text: "Вопрос " + n + "?",
    answer: "1. Да",
    picture: "frame" + n + ".webp",
  }));
  const { rooms, evening } = studio({ quiz, voice: { ...voiced, ready: readable } });
  const { tv, anna } = await evening();
  await tv.send({ do: { a: "ok" } });
  await anna.send({ do: { a: "tile", x: "frame" } });
  const step = async () => {
    const { soon } = tv.view();
    await anna.send({ do: { a: "open" } });
    return [tv.view().game?.phase, soon, tv.view().say ?? "молчит"] as const;
  };
  const [ask, question, asked] = await step();
  expect([ask, question]).toEqual(["ask", asked]);
  const [answer, reply, told] = await step();
  expect([answer, reply]).toEqual(["answer", told]);
  expect(tv.view().soon).toBeUndefined();
  await anna.send({ do: { a: "score", x: 0 } });
  expect(tv.view().game?.phase).toBe("react");
  const [again, next, heard] = await step();
  expect([again, next]).toEqual(["ask", heard]);
  expect(next).not.toBe(question);
  expect(JSON.stringify(anna.view())).not.toContain('"soon":"');
  rooms.finish();
});

/** Вечер на двух экранах, и Аркадий объявляет песню. first и second получили перебивку, words это она */
async function announced(more: Parameters<typeof studio>[0] = {}) {
  const all = studio(more);
  const { room, tv: first, anna, boris } = await all.evening();
  const second = await all.enter(room, "second", true);
  await anna.send({ do: { a: "ok" } });
  const tell = (more: object) => first.send({ tv: { n: first.view().n, dur: 200, ...more } });
  await tell({ pos: 150 });
  const early = { tv: first.view(), all: anna.all.join() };
  await tell({ pos: 193, near: true });
  const { sayn, say: words, intro } = first.view();
  expect([intro, second.view().intro, anna.view().intro]).toEqual([true, true, true]);
  expect(words).toBeTruthy();
  return { ...all, room, first, second, anna, boris, tell, early, sayn, words: words! };
}
const voiced = { ready: () => "voice", seconds: () => 12, say: async () => "voice" };

test("перебивка на двух экранах: первый договорил, второй доигрывает, приказ обрывает и его", async () => {
  const { rooms, first, second, anna, sayn, words } = await announced();
  await first.send({ do: { a: "said", x: sayn - 1 } }); // это о прошлой реплике
  expect(first.view().intro).toBe(true);
  await first.send({ do: { a: "said", x: sayn } });
  for (const tv of [first, second]) expect(tv.view()).toMatchObject({ intro: false, say: words, sayn });
  expect(anna.view()).toMatchObject({ intro: false, say: null }); // пульт старое за живое не выдаёт
  await anna.send({ do: { a: "talks", x: 0 } });
  expect(second.view().say).toBeNull();
  rooms.finish();

  const old = await announced();
  await old.first.send({ do: { a: "hush" } }); // страница, открытая до обновления
  for (const x of [old.first, old.second, old.anna]) expect(x.view()).toMatchObject({ intro: false, say: null });
  old.rooms.finish();
});

test("экран отстал по связи: договорённую перебивку не начинает, а начатую доигрывает", async () => {
  const { rooms, room, enter, first, second, anna, early, sayn } = await announced();
  const started = second.view();
  expect([early.tv.told, started.told]).toEqual([false, false]);
  expect(voicing(started, early.tv, 0)).toBe("start");
  expect(ending(started, sayn)).toEqual({ a: "said", x: sayn });
  expect(ending(started, sayn - 1)).toBeNull(); // договорил прошлую, а эта ещё впереди

  await first.send({ do: ending(first.view(), sayn) });
  expect(voicing(second.view(), started, 0)).toBe("go on");
  expect(ending(second.view(), sayn)).toBeNull();
  const back = await enter(room, "late", true);
  await wait();
  expect(back.view()).toMatchObject({ told: true, sayn });
  expect(voicing(back.view(), early.tv, 0)).toBe("stop"); // связь пропала ещё до перебивки
  expect(voicing(back.view(), null, 0)).toBe("go on"); // страницу открыли заново
  expect(anna.all.join()).not.toContain('"told"');
  rooms.finish();

  // Сервер откатили на прежний: поля told нет, said он не поймёт
  const { told: _, ...old } = started;
  expect(voicing(old, early.tv, 0)).toBe("start");
  expect(ending(old, sayn)).toEqual({ a: "hush" });
});

test("перебивка, о конце которой никто не сказал: через срок она кончается сама, на паузе срок стоит", async () => {
  const { rooms, first, anna, words } = await announced({ voice: voiced });
  await anna.send({ do: { a: "play", x: 0 } });
  await wait(60_000);
  expect(first.view().intro).toBe(true);
  await anna.send({ do: { a: "play", x: 1 } });
  await wait(25_000);
  expect(first.view().intro).toBe(true);
  await wait(15_000);
  // Не приказ: экран, который всё ещё говорит, не обрываем
  expect([first.view().intro, first.view().say, anna.view().intro]).toEqual([false, words, false]);
  rooms.finish();
});

test("перезапуск сервера посреди перебивки: реплика та же, срок вышел раньше запуска: её нет", async () => {
  const { dir, rooms, room, sayn, words } = await announced({ voice: voiced });
  rooms.finish();
  const file = `${dir}/rooms/${room}.json`;
  const saved = JSON.parse(readFileSync(file, "utf8")) as { aloud: { at: number } };
  const back = studio({ dir, voice: voiced });
  const tv = await back.enter(room, "first", true);
  await wait();
  expect(tv.view()).toMatchObject({ intro: true, say: words, sayn, voice: "voice" });
  expect(tv.view()).not.toHaveProperty("aloud");
  await tv.send({ do: { a: "said", x: sayn } }); // договорил без связи и повторил, когда вернулся
  expect(tv.view().intro).toBe(false);
  back.rooms.finish();

  const other = "late-room-0000001";
  saved.aloud.at -= 60_000;
  writeJson(`${dir}/rooms/${other}.json`, saved);
  const late = await studio({ dir, voice: voiced }).enter(other, "first", true);
  await wait();
  expect(late.view()).toMatchObject({ intro: false, say: null, sayn });
});

test("запись перебивки экран узнаёт заранее, а пульт ни её, ни слов не видит", async () => {
  const { rooms, first, early, words } = await announced({ voice: voiced });
  expect(early.tv.soon).toBe("voice");
  expect(early.tv.say).not.toBe(words); // там ещё приветствие
  expect(early.all).not.toContain('"soon"');
  expect(early.all).not.toContain(words);
  expect(first.view().soon).toBeUndefined(); // уже звучит
  rooms.finish();

  // Следующей поставили другую песню: приготовленные слова не о ней
  const { rooms: next, evening } = studio({ voice: voiced });
  const { tv, anna } = await evening();
  await anna.send({ do: { a: "ok" } });
  await tv.send({ tv: { n: tv.view().n, pos: 150, dur: 200 } });
  expect(tv.view().soon).toBe("voice");
  await anna.send({ do: { a: "add", x: anna.view().up[5]! } });
  expect(tv.view().soon).toBeUndefined();
  next.finish();
});

test("перезапуск посреди реплики о вопросе: её договаривают, и она кончается в свой срок", async () => {
  const voice = { ...voiced, seconds: () => 3 };
  const { dir, rooms, evening } = studio({ voice });
  const { room, tv, anna } = await evening();
  await anna.send({ do: { a: "collect" } });
  await anna.send({ own: { text: "Кто пёк пирог?", answer: "Лена" } });
  await until(() => tv.view().say);
  const { say, sayn } = tv.view();
  await wait(1000);
  rooms.finish();
  const next = studio({ dir, voice });
  const back = await next.enter(room, "tv", true);
  await wait();
  expect(back.view()).toMatchObject({ say, sayn });
  await wait(1500);
  expect(back.view().say).toBe(say);
  await wait(2500);
  expect(back.view().say).toBeNull();
  next.rooms.finish();
});

test("два пульта и телевизор: одно очко и один переход, даже если нажатия пришли вразнобой", async () => {
  const quiz = ["a", "b"].map((id) => ({ id, kind: "Вопрос", text: "Что?", answer: "Да" }));
  const { rooms, evening } = studio({ quiz });
  const { tv, anna, boris } = await evening();
  await tv.send({ do: { a: "ok" } });
  await anna.send({ do: { a: "tile", x: "battle" } });
  await anna.send({ do: { a: "open" } });
  await anna.send({ do: { a: "open" } });
  const score = { do: { a: "score", x: 0, turn: gameTurn("score", anna.view()) } };
  const ok = { do: { a: "ok", turn: gameTurn("ok", tv.view()) } };
  await anna.post(score);
  await tv.send(ok);
  expect(tv.view().game).toMatchObject({ phase: "react", score: [1, 0] });
  const next = { do: { a: "open", turn: gameTurn("open", boris.view()) } };
  await boris.post(next);
  await anna.send(next);
  expect(anna.view().game).toMatchObject({ phase: "ask", step: 1 });
  await anna.send({ do: { a: "open" } });
  await boris.send(score); // та же кнопка, но уже другой вопрос
  expect(boris.view().game).toMatchObject({ phase: "answer", score: [1, 0] });
  rooms.finish();
});

test("СМС-чат: паузу видят все пульты вечера, телевизор и соседи о ней не знают", async () => {
  const { rooms, enter, evening } = studio();
  const { room, tv, anna, boris } = await evening();
  const far = await enter("другой вечер", "tv", true);
  const cat = await enter("другой вечер", ANNA);
  await wait();
  const people = [tv, anna, boris, far, cat];
  const count = () => people.map((x) => x.all.length);
  const before = count();
  const last = (x: typeof anna) => x.news().at(-1)!;
  await anna.send({ sms: { name: "", text: "мама, привет" } });
  await until(() => last(anna).type === "sent" && last(tv).type === "mine");
  // Каждому пульту одно состояние, писавшему ещё и ответ, экрану только «это написали здесь»
  expect(count().map((n, i) => n - before[i]!)).toEqual([1, 2, 1, 0, 0]);
  const left = [anna, boris].map((x) => x.view().smsWait!);
  for (const ms of left) expect(ms > SMS_PAUSE - 2000 && ms <= SMS_PAUSE).toBe(true);
  expect([tv, far, cat].map((x) => x.view().smsWait)).toEqual([undefined, undefined, undefined]);
  // Открыли посреди паузы: остаток, а не вся пауза
  const late = await enter(room, "phone-of-vera-01");
  await until(() => late.view());
  expect(late.view().smsWait).toBeLessThan(left[0]!);
  // Обогнали кнопку
  await boris.send({ sms: { name: "", text: "и я" } });
  await until(() => last(boris).type === "sent");
  expect(last(boris)).toMatchObject({ ok: false });
  expect(last(boris)).not.toHaveProperty("refused");
  await cat.send({ sms: { name: "", text: "привет от соседей" } });
  await until(() => last(cat).type === "sent");
  expect(last(cat)).toMatchObject({ ok: true });
  rooms.finish();
});

test("СМС-чат: ответ приходит вслед за паузой, модератор промолчал: паузу сняли", async () => {
  const { rooms, evening } = studio();
  const { anna, boris } = await evening();
  await anna.post({ do: { a: "vp" } }); // рассылка только что была, следующая чуть подождёт
  await anna.post({ sms: { name: "", text: "соси" } });
  await until(() => anna.news().at(-1)!.type === "sent");
  const [state, answer] = anna.news().slice(-2);
  expect(state).toHaveProperty("smsWait");
  expect(answer).toEqual({ type: "sent", ok: false, say: "Сам соси", retort: true });
  rooms.finish();

  const quiet = await evening();
  await quiet.anna.post({ sms: { name: "", text: "молчи, модератор" } });
  await until(() => quiet.boris.view().smsWait && quiet.anna.view().smsWait);
  await until(() => quiet.anna.news().at(-1)!.type === "sent");
  expect([quiet.anna, quiet.boris].map((x) => x.view().smsWait)).toEqual([undefined, undefined]);
  expect(quiet.anna.news().at(-1)).toMatchObject({ type: "sent", ok: false });
  expect(boris.view().smsWait).toBeGreaterThan(0); // а в первом вечере своя
  rooms.finish();
});

test("новый вечер наследует только номера активных кадров и вопросов про Гарри Поттера", async () => {
  const { dir, rooms, evening } = studio();
  const { room } = await evening();
  rooms.finish();
  const file = (id: string) => `${dir}/rooms/${id}.json`;
  const read = (id: string) => JSON.parse(readFileSync(file(id), "utf8"));
  writeJson(file(room), {
    ...read(room),
    used: ["frame:199", "frame:129", "own:1", "potter:Кино:1:0", "potter:нет"],
    facts: [{ text: "Барсик" }],
  });

  const next = studio({ dir });
  const tv = await next.enter("fresh", "tv", true, { previous: room });
  next.rooms.finish();
  const state = read("fresh");
  expect(state.used).toEqual(["frame:199", "potter:Кино:1:0"]);
  expect(state.facts).toEqual([]);
  expect(JSON.stringify(state)).not.toContain(room);
  expect(tv.view()).not.toHaveProperty("used");
});

test("заказы видит только тот телефон, что заказал, коды телефонов не видит никто", async () => {
  const { dir, rooms, evening } = studio();
  const { room, tv, anna, boris } = await evening();
  const [a, b, c] = anna.view().up.slice(20) as [string, string, string];
  await anna.send({ do: { a: "add", x: a } });
  await boris.send({ do: { a: "add", x: b } });
  await anna.send({ do: { a: "add", x: c } });
  expect([anna.view().orders, boris.view().orders, tv.view().orders]).toEqual([[a, c], [b], undefined]);
  await boris.send({ do: { a: "drop", x: a } });
  expect(anna.view().orders).toEqual([c]);
  await boris.send({ do: { a: "recall", x: a } });
  expect([anna.view().orders, boris.view().orders, anna.view().up.slice(0, 3)]).toEqual([[a, c], [b], [a, b, c]]);
  const heard = [...tv.all, ...anna.all, ...boris.all].join("\n");
  expect(heard).not.toMatch(/phone-of|owners/);
  expect(tv.all.join()).not.toMatch(/"asked"|"orders"/);

  // Сервер выключили и включили
  rooms.finish();
  const { parts, ...rest } = JSON.parse(readFileSync(`${dir}/rooms/${room}.json`, "utf8")) as Record<string, unknown>;
  expect(JSON.stringify(parts)).toContain(ANNA);
  // Всё, кроме parts, прежняя версия сервера разослала бы всем: откатимся, и коды увидят гости
  expect(JSON.stringify(rest)).not.toContain("phone-of");
  const again = await studio({ dir }).evening(room);
  expect([again.anna.view().orders, again.boris.view().orders]).toEqual([[a, c], [b]]);
  expect(Object.keys(again.boris.view())).not.toContain("who"); // отпечаток адреса тоже не для гостей
});

test("постороннее поле в файле вечера: не видит ни телевизор, ни телефон, и в файле оно не остаётся", async () => {
  const { dir, rooms, evening } = studio();
  const { room, anna } = await evening();
  const x = anna.view().up[20]!;
  await anna.send({ do: { a: "add", x } });
  await anna.send({ do: { a: "vol", x: 35 } });
  rooms.finish();
  // Так лежали хозяева в пробной версии, а вторым может оказаться что угодно
  const file = `${dir}/rooms/${room}.json`;
  const saved = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  writeJson(file, { ...saved, owners: { [x]: ANNA }, secret: { of: ANNA } });
  const later = studio({ dir });
  const again = await later.evening(room);
  await again.anna.send({ do: { a: "vp" } });
  const heard = [again.tv, again.anna, again.boris].flatMap((one) => one.all).join();
  expect(heard).not.toMatch(/phone-of|secret|owners|"who"/);
  expect([again.boris.view().q, again.boris.view().vol]).toEqual([1, 40]);
  later.rooms.finish();
  expect(readFileSync(file, "utf8")).not.toContain("secret");
});

test("заказов больше сорока: телефону вся очередь, телевизору столько же, сколько раньше", async () => {
  const { evening } = studio();
  const { tv, anna } = await evening();
  const ids = songs.map((s) => s.id).filter((x) => x !== anna.view().song.id);
  await Promise.all(ids.slice(0, 50).map((x) => anna.post({ do: { a: "add", x } })));
  await wait();
  expect([anna.view().q, anna.view().up.slice(0, 50), tv.view().up.length]).toEqual([50, ids.slice(0, 50), 40]);
});

test("все ушли, пока клип качался: вечер жив, новые заказы целы, клип на месте", async () => {
  const { dir, fake, evening } = studio();
  const { room, tv, anna, boris } = await evening();
  await anna.send({ link: tube("e") });
  for (const x of [tv, anna, boris]) await x.leave();
  await wait(LINGER * 3);
  const back = await evening(room);
  const x = back.boris.view().up[20]!;
  await back.boris.send({ do: { a: "add", x } });
  fake.runs[0]!.done();
  await wait();
  expect([back.boris.view().orders, back.anna.view().orders]).toEqual([[x], [idOf(tube("e"))]]);
  // Клип доехал, когда дома никого: вечер ушёл из памяти, но ничего не потерял
  await back.anna.send({ link: tube("f") });
  for (const one of [back.tv, back.anna, back.boris]) await one.leave();
  await wait(LINGER * 3);
  fake.runs[1]!.done();
  await wait(LINGER * 3);
  const after = await evening(room);
  expect(after.anna.view().orders).toEqual([idOf(tube("e")), idOf(tube("f"))]);
  await after.boris.send({ do: { a: "drop", x } });
  await wait(400);
  expect(readFileSync(`${dir}/rooms/${room}.json`, "utf8").match(/"q": \d+/)![0]).toBe('"q": 2');
});

test("вечер ушёл из памяти: старый поверх нового ничего не пишет", async () => {
  const { dir, evening } = studio();
  const { room, tv, anna, boris } = await evening();
  await anna.send({ ask: "Как дела?" }); // ответ придёт, когда никого уже нет
  for (const x of [tv, anna, boris]) await x.leave();
  await wait(LINGER * 2);
  const back = await evening(room);
  await back.boris.send({ do: { a: "add", x: back.boris.view().up[20]! } });
  await wait(400);
  const saved = JSON.parse(readFileSync(`${dir}/rooms/${room}.json`, "utf8")) as { q: number; facts: unknown[] };
  expect([saved.q, saved.facts]).toEqual([1, []]);
});

test("порядок меняет любой телефон: заказ остаётся за хозяином, своя песня встаёт в заказы", async () => {
  const { anna, boris } = await studio().evening();
  const [a, b, c] = anna.view().up.slice(20) as [string, string, string];
  await anna.send({ do: { a: "add", x: a } });
  await anna.send({ do: { a: "add", x: b } });
  await boris.send({ do: { a: "place", x: b, after: anna.view().song.id } });
  await boris.send({ do: { a: "place", x: c, after: b } });
  expect([anna.view().up.slice(0, anna.view().q), anna.view().orders, boris.view().orders]).toEqual([
    [b, c, a],
    [b, a],
    [c],
  ]);
});

test("шаги загрузки телевизору не шлём", async () => {
  const { fake, evening } = studio();
  const { tv, anna, boris } = await evening();
  const before = tv.all.length;
  await anna.send({ link: tube("g") });
  fake.runs[0]!.report("load", "Соня");
  await wait();
  expect([boris.asked()[0]!.title, tv.all.length]).toEqual(["Соня", before]);
  await anna.send({ drop: idOf(tube("g")) });
  expect([boris.asked(), tv.all.length]).toEqual([[], before]);
  await anna.send({ link: tube("h") });
  fake.runs[1]!.done(new Fail("gone"));
  await wait();
  expect([anna.asked()[0]!.state, boris.asked(), tv.all.length]).toEqual(["fail", [], before]);
});

test("клип по ссылке: сначала площадка, потом название, хозяин только у автора", async () => {
  const { fake, evening } = studio();
  const { tv, anna, boris } = await evening();
  const link = tube("a");
  await anna.send({ link: `Смотри, что нашлось: ${link}&t=5` });
  const row = { id: idOf(link), artist: "", title: "Клип с YouTube", state: "wait" as const };
  expect(anna.asked()).toEqual([{ ...row, note: expect.any(String) as string, mine: true }]);
  expect(boris.asked()).toEqual([{ ...row, note: expect.any(String) as string }]);
  fake.runs[0]!.report("load", "Соня мурчит");
  await wait();
  expect([anna.asked()[0]!.title, boris.asked()[0]!.title]).toEqual(["Соня мурчит", "Соня мурчит"]);
  fake.runs[0]!.report("prep");
  await wait();
  expect(anna.asked()[0]!.title).toBe("Соня мурчит");
  // Чужую загрузку не отменить
  await boris.send({ drop: row.id });
  expect(boris.asked()[0]!.state).toBe("wait");
  fake.runs[0]!.done();
  await wait();
  const ready = { id: row.id, artist: "Кошка Соня", title: "Мурчание", state: "ready" as const };
  expect([anna.asked(), boris.asked()]).toEqual([[{ ...ready, mine: true }], [ready]]);
  expect([anna.view().orders, boris.view().orders, tv.view().up[0]]).toEqual([[row.id], [], row.id]);
});

test("подпись до названия у каждой площадки своя, голого адреса нет", async () => {
  const { evening } = studio();
  const { anna } = await evening();
  for (const link of [
    "https://rutube.ru/video/9a7881df5ce273173b49fdeedbf16e1f/",
    "https://vk.com/video-1_2",
    "https://ok.ru/video/12345",
  ])
    await anna.send({ link });
  expect(anna.asked().map((x) => x.title)).toEqual(["Клип с Rutube", "Клип из VK Видео", "Клип из OK"]);
});

test("отказ получает только автор, и убрать его может он же", async () => {
  const { fake, evening } = studio();
  const { tv, anna, boris } = await evening();
  const before = [tv.all.length, boris.all.length];
  await anna.send({ link: "https://evil.com/video" });
  expect(anna.asked()).toMatchObject([{ title: "Клип по ссылке", state: "fail", note: SAY.link, mine: true }]);
  expect([tv.all.length, boris.all.length]).toEqual(before);
  await anna.send({ drop: anna.asked()[0]!.id });
  await anna.send({ link: tube("b") });
  expect([anna.asked().length, boris.asked().length]).toEqual([1, 1]);
  fake.runs[0]!.done(new Fail("gone"));
  await wait();
  // Помощник отказал: гость видит первую причину
  expect(anna.asked()).toMatchObject([{ title: "Клип с YouTube", state: "fail", note: SAY.bot, mine: true }]);
  expect(boris.asked()).toEqual([]);
  await boris.send({ drop: anna.asked()[0]!.id });
  expect(anna.asked().length).toBe(1);
  await anna.send({ drop: anna.asked()[0]!.id });
  expect(anna.asked()).toEqual([]);
});

test("автор передумал: строка пропала у всех, загрузка остановлена, в очередь ничего не встало", async () => {
  const { fake, evening } = studio();
  const { anna, boris } = await evening();
  await anna.send({ link: tube("c") });
  await anna.send({ drop: idOf(tube("c")) });
  expect([anna.asked(), boris.asked()]).toEqual([[], []]);
  expect([fake.runs[0]!.signal.aborted, fake.links.busy]).toEqual([true, 0]);
  fake.runs[0]!.done(); // загрузчик не послушался и всё равно докачал
  await wait();
  expect([anna.view().q, anna.asked()]).toEqual([0, []]);
  // Прислали снова: всё с начала
  await anna.send({ link: tube("c") });
  expect(fake.runs.length).toBe(2);
  fake.runs[1]!.done();
  await wait();
  expect(anna.view().orders).toEqual([idOf(tube("c"))]);
});

test("ролик ждут двое: один передумал, второй своё получит", async () => {
  const { fake, evening } = studio();
  const [one, two] = [await evening(), await evening()];
  const link = tube("d");
  await one.anna.send({ link });
  await one.boris.send({ link });
  await two.anna.send({ link });
  expect([fake.runs.length, one.boris.asked()[0]!.mine]).toEqual([1, true]);
  // В одной комнате: у передумавшего строка осталась, но уже не его
  await one.anna.send({ drop: idOf(link) });
  expect([one.anna.asked()[0]!.mine, one.boris.asked()[0]!.mine]).toEqual([undefined, true]);
  // Вся комната передумала: соседи ждут дальше
  await one.boris.send({ drop: idOf(link) });
  expect([one.anna.asked(), one.boris.asked(), fake.runs[0]!.signal.aborted]).toEqual([[], [], false]);
  fake.runs[0]!.done();
  await wait();
  expect([one.anna.view().q, two.anna.view().orders]).toEqual([0, [idOf(link)]]);
});

test("ролик уже есть в эфире: сразу в очереди и чей-то", async () => {
  const { fake, evening } = studio();
  const { anna, boris } = await evening();
  const song = songs.find((s) => s.id === anna.view().up[30])!;
  await boris.send({ link: `https://youtu.be/${song.clip}?si=x` });
  expect(boris.asked()).toEqual([{ id: song.id, artist: song.artist, title: song.title, state: "ready", mine: true }]);
  expect([boris.view().orders, anna.view().orders, fake.runs.length]).toEqual([[song.id], [], 0]);
});

const stuck = { stuck: true };

test("ответ на нажатие приходит только нажавшему и после нового состояния", async () => {
  const { anna, boris, first } = await pair();
  const dids = (x: typeof anna) => x.news().flatMap((m) => (m.type === "did" ? [m.id] : []));
  // Три нажатия подряд, рассылка отложена. К каждому ответу громкость на пульте уже новая
  for (const id of [1, 2, 3]) await anna.post({ do: { a: "vp" }, id });
  await wait();
  let vol = 0;
  for (const m of anna.news()) {
    if (m.type === "state") vol = m.vol;
    if (m.type === "did") expect(vol).toBeGreaterThanOrEqual(60 + 5 * m.id);
  }
  expect([vol, dids(anna)]).toEqual([75, [1, 2, 3]]);
  // Менять нечего: отвечаем сразу и никого не беспокоим
  const before = [anna, boris, first].map((x) => x.all.length);
  await anna.send({ do: { a: "play", x: 1 }, id: 4 });
  await anna.send({ do: { a: "next", n: 99 }, id: 5 });
  await anna.send({ do: { a: "ерунда" }, id: 6 });
  expect(dids(anna)).toEqual([1, 2, 3, 4, 5, 6]);
  expect([anna, boris, first].map((x) => x.all.length)).toEqual([before[0]! + 3, before[1]!, before[2]!]);
  // Номер не номер: команду выполняем, но не отвечаем
  for (const id of ["7", null, NaN, 1.5, -1, 1e999, {}, [8], true]) await anna.send({ do: { a: "vm" }, id });
  expect([anna.view().vol, dids(anna).length, dids(boris), dids(first)]).toEqual([30, 6, [], []]);
});

test("двое нажали «Дальше»: опоздавший получает ответ, когда уже видит новую песню", async () => {
  const { anna, boris } = await pair();
  const { n } = anna.view();
  await anna.post({ do: { a: "vp" } });
  await anna.post({ do: { a: "next", n }, id: 1 });
  await boris.post({ do: { a: "next", n }, id: 1 });
  await wait();
  expect([anna.view().n, boris.view().n]).toEqual([n + 1, n + 1]);
  expect(
    boris
      .news()
      .slice(-2)
      .map((m) => m.type),
  ).toEqual(["state", "did"]);
});

test("рассылка ждёт, но не для него: телевизору отвечаем сразу", async () => {
  const { anna, first } = await pair();
  // Отказ видит только автор ссылки
  for (const link of ["https://evil.com/1", "https://evil.com/2"]) await anna.post({ link });
  await first.post({ do: { a: "play", x: 1 }, id: 5 });
  expect(first.news().at(-1)).toEqual({ type: "did", id: 5 });
  await anna.post({ do: { a: "play", x: 1 }, id: 6 });
  expect(anna.news().at(-1)!.type).toBe("state");
  await wait();
  expect(anna.news().at(-1)).toEqual({ type: "did", id: 6 });
});

test("полночь: только старый выбор сбрасывается, следующая смена переживает перезапуск", async () => {
  const first = studio();
  const { room, anna } = await first.evening();
  await anna.send({ do: { a: "zone", x: 300 } });
  first.rooms.finish();
  const file = `${first.dir}/rooms/${room}.json`;
  const old = JSON.parse(readFileSync(file, "utf8"));
  delete old.eveRussia2027;
  writeJson(file, { ...old, eve: "tv", country: "kz", eveOff: 123 });
  const updated = studio({ dir: first.dir });
  const current = await updated.evening(room);
  expect(current.tv.view().midnight).toMatchObject({ choice: "show", country: "ru", picked: false });
  expect(current.anna.view().zone).toBe(300);
  await current.anna.send({ do: { a: "eve", x: "bells" } });
  updated.rooms.finish();
  const again = studio({ dir: first.dir });
  expect((await again.evening(room)).tv.view().midnight).toMatchObject({ choice: "bells", picked: true });
  again.rooms.finish();
});

test("полночь: первый экран начинает с России независимо от места, после перезапуска остаётся выбор гостя", async () => {
  const first = studio();
  const cases = [
    { area: "Казахстан", pick: { a: "country", x: "by" }, expected: { choice: "show", country: "by" } },
    { area: "Украина", pick: { a: "eve", x: "bells" }, expected: { choice: "bells" } },
    { area: null, pick: { a: "eve", x: "tv" }, expected: { choice: "tv" } },
  ].map((item) => ({ ...item, room: crypto.randomUUID() }));
  for (const { room, area, pick, expected } of cases) {
    const place = area ? { area, net: "Сеть", host: false } : null;
    const tv = await first.enter(room, "tv", true, { place });
    const phone = await first.enter(room, ANNA);
    await wait();
    for (const x of [tv, phone]) expect(x.view().midnight).toMatchObject({ choice: "show", country: "ru" });
    await phone.send({ do: pick });
    expect(tv.view().midnight).toMatchObject(expected);
  }
  first.rooms.finish();
  const later = studio({ dir: first.dir });
  for (const { room, expected } of cases) {
    const tv = await later.enter(room, "tv", true, { place: { area: "Москва", net: "Сеть", host: false } });
    await wait();
    expect(tv.view().midnight).toMatchObject(expected);
  }
  later.rooms.finish();
});

test("полночь забрала команду: ответ сразу, а «Без звука» делает, что просили", async () => {
  const { anna, first, say } = await pair();
  await anna.send({ do: { a: "drill", x: "short" }, id: 1 });
  await wait(1100);
  const { n, paused, mute } = anna.view();
  const before = anna.all.length;
  await anna.post({ do: { a: "play", x: 0 }, id: 2 });
  await anna.post({ do: { a: "next", n }, id: 3 });
  expect(anna.news().slice(before)).toEqual([
    { type: "did", id: 2 },
    { type: "did", id: 3 },
  ]);
  // Песня другая: опоздало даже то, что полночь пропускает
  await anna.send({ do: { a: "mute", x: 1, n: n + 1 } });
  await anna.send({ do: { a: "eve", x: "off", n: n + 1 } });
  expect([anna.view().mute, anna.view().midnight!.drill]).toEqual([mute, true]);
  for (const _ of "12") await anna.send({ do: { a: "mute", x: 1 } });
  expect([anna.view().n, anna.view().paused, anna.view().mute]).toEqual([n, paused, true]);
  // Песня в это время стоит
  await say(first, 50);
  await wait(600);
  await anna.send({ do: { a: "vm" } });
  expect(anna.view().pos).toBe(50);
});

test("первый завис и очнулся, второй в это время вёл: назад не отматываем", async () => {
  const { first, second, anna, say, lag } = await pair();
  await say(first, 50);
  await say(second, 50);
  second.silent(2000);
  await say(first, 52, stuck);
  expect(lag()).toBe(1);
  // Очнулся раньше, чем второй успел что-то сказать
  await say(first, 52);
  expect(lag()).toBe("идёт");
  await say(second, 55);
  expect([time(anna), told(second)]).toEqual([55, [50]]);
  expect(told(first)).toEqual([55]);
  // Догнал, но часы так и ведёт второй
  await say(first, 60.2);
  await say(second, 60);
  expect([time(anna), told(first), told(second)]).toEqual([60, [55, 60], [50]]);
});

test("оба зависли и очнулись по очереди: время стоит, потом идёт с того же места", async () => {
  const { first, second, anna, say, lag } = await pair();
  await say(first, 50);
  await say(second, 50);
  await say(first, 52, stuck);
  await say(second, 80);
  await say(second, 82, stuck);
  expect([lag(), time(anna)]).toEqual(["стоит", 82]);
  const states = anna.all.length;
  // Стоят дальше: пустая длина ничего не портит, рассылать нечего
  await say(first, 0, { ...stuck, dur: undefined });
  await say(second, 82, stuck);
  expect([lag(), time(anna), anna.view().dur]).toEqual(["стоит", 82, 200]);
  expect(
    anna
      .news()
      .slice(states)
      .filter((m) => m.type === "state"),
  ).toEqual([]);
  // Первым очнулся отставший: сначала догоняет, время назад не идёт
  await say(first, 52.5);
  expect([lag(), time(anna), told(first).at(-1)]).toEqual([1, 82, 82]);
  await say(first, 84);
  expect([lag(), time(anna)]).toEqual([1, 84]);
  // Второй очнулся следом: ведёт уже первый
  await say(second, 82.1);
  expect([lag(), time(anna)]).toEqual(["идёт", 84]);
});

test("завис ведущий, а второй экран открыт до обновления и о зависании не говорит", async () => {
  const { first, second, anna, say, lag } = await pair();
  await say(first, 50);
  await say(second, 50);
  await say(first, 52, stuck);
  // Прежняя страница играет: ведёт она
  await say(second, 55);
  expect([lag(), time(anna)]).toEqual([1, 55]);
  // И сама встала: место то же, что пять секунд назад
  second.silent(5000);
  await say(second, 55);
  expect(lag()).toBe("стоит");
  // Первый очнулся далеко позади: пока догоняет, время комнаты стоит
  await say(first, 40);
  expect(lag()).toBe(1);
  await wait(600);
  await anna.send({ do: { a: "vp" } });
  expect([anna.view().pos, told(first).at(-1)]).toEqual([55, 55]);
  await say(first, 57);
  expect([lag(), time(anna)]).toEqual([1, 57]);
  second.silent(5000);
  await say(second, 55.4);
  expect([lag(), time(anna)]).toEqual(["идёт", 57]);
});

test("новость о зависании приходит всем один раз, один экран это «стоит»", async () => {
  const { evening } = studio();
  const { tv, anna } = await evening();
  await anna.send({ do: { a: "ok" } });
  const say = (more: Partial<Said>) => tv.send({ tv: { n: 1, pos: 50, dur: 200, ...more } });
  await say({});
  const before = anna.news().filter((m) => m.type === "state").length;
  const seen = [];
  for (const more of [stuck, stuck, stuck, { pos: 50.3 }, { pos: 51 }]) {
    await say(more);
    seen.push(anna.news().filter((m) => m.type === "state").length - before);
  }
  expect(seen).toEqual([1, 1, 1, 2, 2]);
  await say(stuck);
  expect(anna.view()).toMatchObject({ still: true, pos: 50 });
  // На паузе стоять положено, а после неё экран расскажет о себе заново
  await anna.send({ do: { a: "play", x: 0 } });
  expect(anna.view().still).toBeUndefined();
  await say({});
  tv.silent(5000);
  await anna.send({ do: { a: "play", x: 1 } });
  await say({});
  expect(anna.view().still).toBeUndefined();
  await say(stuck);
  expect(anna.view().still).toBe(true);
});

test("ведущий закрылся: часы достаются играющему, а не тому, кто только очнулся", async () => {
  const { room, enter, first, second, anna, say } = await pair();
  const third = await enter(room, "tv-3", true);
  for (const x of [first, second, third]) await say(x, 80);
  await say(second, 50, stuck);
  await first.leave();
  await say(second, 50.2);
  expect([time(anna), told(third).at(-1)]).toEqual([80, 80]);
  await say(third, 82);
  expect([time(anna), told(second).at(-1)]).toEqual([82, 82]);
  // Остался один отставший: время идёт по нему, другого уже нет
  await third.leave();
  await say(second, 51);
  expect(time(anna)).toBe(51);
  // Гости отмотали назад: это не отставание
  await anna.send({ do: { a: "seek", x: 10 } });
  // Отчёт с прежнего места был уже в пути: ползунок не отскакивает
  await say(second, 51.5);
  expect(time(anna)).toBe(10);
  await say(second, 10.2);
  await say(second, 11);
  expect(time(anna)).toBe(11);
});

/** Песня прошла около стольких секунд. Проверки идут разом, поэтому с запасом */
const about = (x: number, want: number) => {
  expect(x).toBeGreaterThanOrEqual(want - 0.15);
  expect(x).toBeLessThan(want + 1);
};
test("нажал любой гость: время у всех настоящее, а не с последнего отчёта экрана", async () => {
  const { room, enter, first, anna, boris, say } = await pair();
  await say(first, 50);
  await wait(900);
  await boris.send({ do: { a: "vp" } });
  for (const x of [anna, boris, first]) about(x.view().pos, 51);
  expect(anna.view().pos).toBe(boris.view().pos);
  // Вошёл новый телефон или телевизор: и ему сразу настоящее
  await wait(500);
  const late = await enter(room, "tv-late", true);
  await wait();
  about(late.view().pos, 51.6);
  // Пауза: место то, где нажали, и дальше оно стоит
  await anna.send({ do: { a: "play", x: 0 } });
  const { pos } = anna.view();
  about(pos, 51.7);
  await wait(700);
  await boris.send({ do: { a: "vm" } });
  expect([anna.view().pos, boris.view().pos]).toEqual([pos, pos]);
  // Сняли паузу: пошло с этого места, хотя экран ещё ничего не сказал
  await anna.send({ do: { a: "play", x: 1 } });
  await wait(600);
  await boris.send({ do: { a: "vp" } });
  about(anna.view().pos, pos + 0.7);
});

test("клип ждут все или экран закрыли: время в сообщениях стоит", async () => {
  const { first, second, anna, say, lag } = await pair();
  await say(first, 50);
  await say(second, 50);
  await say(second, 50.1, stuck);
  await say(first, 50.2, stuck);
  expect(lag()).toBe("стоит");
  await wait(600);
  await anna.send({ do: { a: "vp" } });
  expect(anna.view().pos).toBe(50.2);
  // Пошло, и экраны закрыли: место запомнили то, где закрыли
  await say(first, 60);
  await wait(500);
  for (const x of [first, second]) await x.leave();
  await wait();
  const { pos } = anna.view();
  about(pos, 60.5);
  await wait(500);
  await anna.send({ do: { a: "vm" } });
  expect(anna.view().pos).toBe(pos);
});

test("ведущий споткнулся и о зависании сказать не успел: второго назад не тянет", async () => {
  const { first, second, anna, say } = await pair();
  await say(first, 50);
  await say(second, 50);
  await say(first, 60);
  second.silent(10_000);
  await say(first, 58);
  await say(second, 60.4);
  expect(told(second)).toEqual([50, 60]);
  expect([time(anna), told(first).at(-1)]).toEqual([60, 60]);
});

test("песня сменилась, пока экран стоял: считаем заново", async () => {
  const { first, second, anna, say, lag, next } = await pair();
  await say(first, 50);
  await say(second, 50);
  await say(second, 51, stuck);
  expect(lag()).toBe(1);
  const { n } = anna.view();
  await next();
  expect(lag()).toBe("идёт");
  // Опоздавшее слово о прошлой песне
  await say(second, 51, { ...stuck, n });
  expect([lag(), time(anna)]).toEqual(["идёт", 0]);
  // Новый клип не открылся ни у кого
  await say(first, 0, { ...stuck, dur: undefined });
  await say(second, 0, { ...stuck, dur: undefined });
  expect([lag(), anna.view().n, time(anna)]).toEqual(["стоит", n + 1, 0]);
  await say(second, 1);
  expect([lag(), time(anna)]).toEqual([1, 1]);
});

test("зависший экран закрыли или он пропал молча: его больше не ждём", async () => {
  const { room, enter, first, second, anna, boris, say } = await pair();
  const lag = () => [anna, boris].map((x) => [x.view().still, x.view().late, x.view().tvs]);
  await say(second, 50);
  await say(first, 50);
  await say(first, 50, stuck);
  expect(lag()).toEqual([
    [undefined, 1, 2],
    [undefined, 1, 2],
  ]);
  await first.leave();
  await wait();
  expect(lag()).toEqual([
    [undefined, undefined, 1],
    [undefined, undefined, 1],
  ]);
  // Играющий ушёл, остался один зависший
  const third = await enter(room, "tv-3", true);
  await say(third, 0, stuck);
  expect(lag()[0]).toEqual([undefined, 1, 2]);
  await second.leave();
  await wait();
  expect(lag()[0]).toEqual([true, undefined, 1]);
  // Обрыв без прощания: через двенадцать секунд слово экрана уже ничего не значит
  third.silent(12_000);
  await wait(1100);
  expect(lag()[0]).toEqual([undefined, undefined, 1]);
});

test("клип не открылся у одного: у второго песня не прерывается", async () => {
  const { first, second, anna, say, lag } = await pair();
  await say(first, 50);
  await say(second, 50);
  const { n } = anna.view();
  await say(first, 0, { dur: undefined, broken: true, ended: true });
  expect([anna.view().n, lag(), time(anna)]).toEqual([n, 1, 50]);
  // Ни у кого: берём следующую
  await say(second, 0, { dur: undefined, broken: true, ended: true });
  expect(anna.view().n).toBe(n + 1);
});

test("старая страница ведёт и зависла у конца песни: последние секунды второй не повторяет", async () => {
  const { first, second, anna, say, lag } = await pair();
  await say(first, 193);
  await say(second, 193);
  for (const x of [first, second]) x.silent(1300);
  // Под конец обе говорят раз в секунду, и первая с одного и того же места
  for (let i = 0; i < 6; i++) {
    await say(first, 194.3, { near: true });
    await say(second, 194.3 + i, { near: true });
    for (const x of [first, second]) x.silent(1000);
  }
  expect(lag()).toBe(1);
  expect(time(anna)).toBe(199);
  // К месту, с которого первая не движется, второй не зовут. О 194-й секунде сказало состояние: там вступил Аркадий
  expect(told(second)).toEqual([193]);
  expect(told(first).at(-1)).toBe(199);
});

test("ошибка одного экрана песню не меняет, даже если другой немного отстал", async () => {
  const { first, second, anna, say, lag } = await pair();
  await say(first, 85);
  await say(second, 82);
  const { n } = anna.view();
  await say(first, 0, { pos: undefined, dur: undefined, broken: true, ended: true });
  expect([anna.view().n, lag()]).toEqual([n, 1]);
  // Второй и дальше ведёт с места комнаты: догоняет, а не тянет назад
  await say(second, 83);
  expect([time(anna), told(second).at(-1)]).toEqual([85, 85]);
  await say(second, 86);
  expect(time(anna)).toBe(86);
  // Экран с ошибкой решил, что связи нет, и ушёл вперёд один
  await first.send({ tv: { n, ended: true, alone: true } });
  await second.send({ tv: { n, ended: true, alone: true } });
  expect(anna.view().n).toBe(n + 1);
});

test("экран ушёл вперёд один: пока другой играет ту же песню, она не меняется", async () => {
  const { first, second, anna, say } = await pair();
  await say(first, 85);
  await say(second, 85);
  const { n } = anna.view();
  await first.send({ tv: { n, ended: true, alone: true } });
  await second.send({ tv: { n, ended: true, alone: true } });
  expect(anna.view().n).toBe(n);
  // Обрыв был настоящий: песня и у второго вот-вот кончится
  await say(second, 193);
  await say(first, 193);
  await first.send({ tv: { n, ended: true, alone: true } });
  expect(anna.view().n).toBe(n + 1);
  // О новой никто ещё не говорил: и её этот экран уже доиграл
  await first.send({ tv: { n: n + 1, ended: true, alone: true } });
  expect(anna.view().n).toBe(n + 2);
});

test("новый клип у одного сломан, а второй ещё молчит: ждём второго", async () => {
  const { first, second, anna, say, next } = await pair();
  await say(first, 50);
  await next();
  const { n } = anna.view();
  const broken = { pos: undefined, dur: undefined, broken: true, ended: true };
  await say(first, 0, broken);
  expect(anna.view().n).toBe(n);
  await say(second, 1);
  await say(first, 0, broken);
  expect([anna.view().n, anna.view().late]).toEqual([n, 1]);
  // Не играет ни у кого: дальше
  await say(second, 0, broken);
  expect(anna.view().n).toBe(n + 1);
  // Второй так и не заговорил: ждём его недолго
  await say(first, 0, broken);
  expect(anna.view().n).toBe(n + 1);
  await wait(3000);
  await say(first, 0, broken);
  expect(anna.view().n).toBe(n + 2);
});

test("клип сломан на всех экранах: песня меняется сразу и один раз, а играет хоть один, не меняется", async () => {
  const { room, enter, first, second, anna, say, next } = await pair();
  const broken = { pos: undefined, dur: undefined, broken: true, ended: true };
  await say(first, 50);
  await next();
  const { n } = anna.view();
  const now = () => anna.view().n - n;
  await say(first, 0, broken);
  // Экран ждёт и повторяет, что стоит. Клип от этого не починился
  await say(first, 0, { pos: undefined, dur: undefined, ...stuck });
  expect(now()).toBe(0);
  await say(second, 0, broken);
  expect(now()).toBe(1);
  // Повтор о прошлой песне новую не трогает, а новая ломается в другом порядке
  await first.send({ tv: { n, ...broken } });
  expect(now()).toBe(1);
  await say(second, 0, broken);
  await say(first, 0, broken);
  expect(now()).toBe(2);
  // Посреди песни так же. Третий играет: он один и решает
  const third = await enter(room, "tv-3", true);
  for (const x of [first, second, third]) await say(x, 85);
  await wait(3000);
  await say(first, 0, broken);
  await say(second, 0, broken);
  expect([now(), anna.view().late]).toEqual([2, 2]);
  await say(third, 0, broken);
  expect(now()).toBe(3);
  // Остался один, и поломка прошлой песни часы новой не останавливает
  for (const x of [second, third]) await x.leave();
  await say(first, 5);
  await first.send({ tv: { n: n + 2, ...broken } });
  await wait(500);
  await anna.send({ do: { a: "vp" } });
  about(exact(anna), 5.5);
  expect(now()).toBe(3);
}, 15_000);

test("битые клипы подряд: после третьей песни стоим, пока кто-то не заиграет или гость не нажмёт", async () => {
  const { first, second, anna, say, next } = await pair();
  const lost = { pos: undefined, dur: undefined, broken: true };
  await say(first, 50);
  await next();
  const { n } = anna.view();
  const now = () => anna.view().n - n;
  /** Сломан у обоих. Первый уже насчитал своё и сам песню больше не меняет, второй считает иначе */
  const fall = async (ended = true) => {
    await say(first, 0, { ...lost, ended });
    await say(second, 0, { ...lost, ended: true });
  };
  await fall();
  await fall();
  expect(now()).toBe(2);
  for (const ended of [false, true, true]) await fall(ended);
  expect(now()).toBe(2);
  // Файл открылся, но с места не сдвинулся: это ещё не «играет»
  await say(second, 0);
  await fall();
  expect(now()).toBe(2);
  // Гость листает дальше сам: снова три попытки
  await next();
  expect(now()).toBe(3);
  for (let i = 0; i < 4; i++) await fall();
  expect(now()).toBe(5);
  // Клип починился и заиграл, хотя бы и не у ведущего
  await say(second, 4);
  for (let i = 0; i < 4; i++) await fall();
  expect(now()).toBe(7);
});

test("два «ОК» телевизора подряд это одна пауза", async () => {
  const { first, anna, say } = await pair();
  await say(first, 50);
  for (let i = 0; i < 2; i++) await first.post({ do: { a: "ok", x: 0 } });
  await wait();
  expect(anna.view().paused).toBe(true);
  for (let i = 0; i < 2; i++) await first.post({ do: { a: "play", x: 1 } });
  await wait();
  expect(anna.view().paused).toBe(false);
});

test("у одного клип сломан, у второго ждёт сеть: немного подождём и сменим", async () => {
  const { first, second, anna, say } = await pair();
  const broken = { pos: undefined, dur: undefined, broken: true, ended: true };
  const { n } = anna.view();
  for (const x of [first, second]) await say(x, 80);
  await wait(3000);
  await say(second, 83, stuck);
  await say(first, 0, broken);
  expect(anna.view().n).toBe(n);
  await wait(3000);
  await say(second, 83, stuck);
  expect(anna.view().n).toBe(n);
  await say(first, 0, broken);
  expect(anna.view().n).toBe(n + 1);
}, 15_000);

test("короткая перемотка: запоздалый отчёт её не отменяет, экраны получают новое место", async () => {
  for (const [from, to] of [
    [50, 46],
    [50, 53],
    [50, 49.5],
  ] as const) {
    const { first, second, anna, say } = await pair();
    for (const x of [first, second]) await say(x, from);
    // Рассылка отложена, а отчёты о прежнем месте уже в пути
    await anna.post({ do: { a: "vp" } });
    await anna.post({ do: { a: "seek", x: to } });
    for (const x of [first, second]) await x.post({ tv: { n: 1, pos: from + 0.4, dur: 200 } });
    await wait();
    for (const x of [first, second, anna]) expect([x.view().seek, x.view().pos]).toEqual([1, to]);
    // И после рассылки тоже. Кто перемотал первым, тот и ведёт
    if (Math.abs(to - from) > 1) await say(first, from + 0.6);
    expect(exact(anna)).toBe(to);
    await say(second, to + 0.1);
    await wait(500);
    await say(second, to + 0.7);
    about(exact(anna), to + 0.7);
    expect(told(first).at(-1)).toBe(Math.floor(to + 0.7));
    // Первый перемотки так и не сделал: остальных за собой не тянет
    await say(first, from + 1.5);
    about(exact(anna), to + 0.7);
  }
});

test("зависли оба, второй раньше: время комнаты назад не идёт", async () => {
  const { first, second, anna, say, lag } = await pair();
  for (const x of [first, second]) await say(x, 80);
  for (const x of [first, second]) x.silent(4900);
  await say(first, 84, stuck);
  await say(second, 81, stuck);
  expect([lag(), exact(anna), told(first).every((x) => x >= 84)]).toEqual(["стоит", 84, true]);
  // Очнулся тот, что позади: сначала догоняет
  await say(second, 81.2);
  expect([exact(anna), told(second).at(-1)]).toEqual([84, 84]);
  await say(second, 84.3);
  expect([lag(), time(anna)]).toEqual([1, 84]);
  // Гости отмотали сами: можно и назад, хотя первый всё стоит
  await anna.send({ do: { a: "seek", x: 20 } });
  await say(first, 20, stuck);
  await say(second, 20.2);
  expect([lag(), time(anna)]).toEqual([1, 20]);
});

test("после перемотки экран говорит ровно с нового места: это не зависание, и время идёт", async () => {
  const { first, second, anna, say, lag } = await pair();
  for (const x of [first, second]) await say(x, 50);
  await anna.send({ do: { a: "seek", x: 150 } });
  await wait(400);
  for (const x of [first, second]) await say(x, 150);
  await wait(500);
  await anna.send({ do: { a: "vp" } });
  about(anna.view().pos, 150.7);
  for (const x of [first, second]) await say(x, 154);
  // Перемотали чуть назад, пока второй стоял: идём с нового места, а не с самого дальнего
  await say(second, 154.5, stuck);
  await anna.send({ do: { a: "seek", x: 153 } });
  await say(first, 153);
  about(exact(anna), 153);
  // Перемотали далеко, а «стою» с прежнего места было уже в пути: оно никого не держит
  await anna.send({ do: { a: "seek", x: 20 } });
  await say(second, 20);
  await say(first, 155, stuck);
  expect([lag(), time(anna)]).toEqual(["идёт", 20]);
  first.silent(3500);
  await say(first, 20);
  expect([lag(), time(anna)]).toEqual(["идёт", 20]);
  // А вот страница, открытая до обновления, и правда встала сразу после перемотки
  await anna.send({ do: { a: "seek", x: 60 } });
  await say(first, 60);
  first.silent(5000);
  await say(first, 60);
  expect(lag()).toBe(1);
});

test("новая песня: часы ведёт тот, кто сказал о ней первым, а не ведущий прошлой", async () => {
  const { first, second, anna, say, next } = await pair();
  await say(first, 50);
  await say(second, 50);
  const { n } = anna.view();
  await next();
  await first.send({ tv: { n, pos: 51, dur: 200 } }); // слово о прошлой песне роль не продлевает
  await say(second, 1);
  expect([time(anna), (anna.news().at(-1) as Progress).dur]).toEqual([1, 200]);
  await say(first, 0.2);
  expect([time(anna), told(first).at(-1)]).toEqual([1, 1]);
});

test("в загадке с отрывком и в уроке песня и не должна идти: это не зависание", async () => {
  const media = { clip: "c", at: 5, gain: 1, mute: false };
  const quiz = [{ id: "q", kind: "Вопрос от своих", text: "Что это?", answer: "Песня", ask: media, open: media }];
  const { first, second, anna, say, lag } = await pair(quiz);
  const stands = async () => {
    for (const x of [first, second]) await say(x, 50, stuck);
    return lag();
  };
  expect(await stands()).toBe("стоит");
  const { sel } = anna.view();
  expect(sel).toBe(0);
  await anna.send({ do: { a: "guide" } });
  expect([anna.view().story!.name, lag(), await stands()]).toEqual(["guide", "идёт", "идёт"]);
  await anna.send({ do: { a: "stop" } });
  // Клип откроется заново, и экран скажет, как он
  expect([anna.view().mode, lag()]).toEqual(["clip", "идёт"]);
  await anna.send({ do: { a: "tile", x: "battle" } });
  // Правила: песня идёт фоном и может ждать сеть
  expect(await stands()).toBe("стоит");
  for (let i = 0; i < 5 && !anna.view().game!.media; i++) await anna.send({ do: { a: "ok" } });
  expect([anna.view().game!.media, lag(), await stands()]).toEqual([media, "идёт", "идёт"]);
  await anna.send({ do: { a: "go", x: "tv" } });
  expect(await stands()).toBe("идёт");
});

/** Простой и просмотр страницы с этой меткой: у каждой проверки своя, соседние идут одновременно */
function halts(mark: string) {
  pulse.page(mark, `${mark.slice(0, 7)} 2026-12-28`);
  const sum = (what: string) => pulse.read(SPAN.day, 0, `halt:${what}:${mark}`).reduce((all, { sum }) => all + sum, 0);
  return { stood: () => sum("sec"), watched: () => sum("min"), stops: () => sum("stop") + sum("first") };
}
const LIE = { all: 600, wait: 600, kept: false };

test("простой: экран не насчитает больше, чем его смотрели, и о чужой песне не расскажет", async () => {
  const { rooms, enter } = studio();
  const mark = "0a0a0a0a0a0a";
  const { stood, watched } = halts(mark);
  const born: number[] = [];
  const all: Awaited<ReturnType<typeof enter>>[] = [];
  /** Сколько секунд все вечера вместе на связи */
  const real = () => born.reduce((all, at) => all + (Date.now() - at) / 1000, 0);
  for (let i = 0; i < 3; i++) {
    born.push(Date.now());
    const tv = await enter(crypto.randomUUID(), "", true, { mark });
    all.push(tv);
    const was = stood();
    // Вечер ещё не включили: смотреть нечего
    await tv.send({ tv: { n: tv.view().n, pos: 1, dur: 200, gap: LIE } });
    expect(stood()).toBe(was);
    await tv.send({ do: { a: "ok" } });
    const { n } = tv.view();
    for (const x of [n, n, n, n + 1, n + 40, n - 7, -1, 0.5])
      await tv.send({ tv: { n: x, pos: 1, dur: 200, gap: LIE } });
  }
  expect(idle(pulse, Date.now()).level).toBe(null); // троих лжецов мало, чтобы разбудить хозяина
  // Один вечер закрыли раньше, чем прошла минута: его время тоже в счёте
  await all[0]!.leave();
  await wait(LINGER * 4);
  await rooms.minute();
  expect(stood()).toBeGreaterThan(0);
  expect(stood()).toBeLessThanOrEqual(watched() * 60 + 0.001);
  expect(watched() * 60).toBeLessThan(real());
});

test("простой: песня с чужим номером не в счёт", async () => {
  const { enter } = studio();
  const mark = "0b0b0b0b0b0b";
  const { stood } = halts(mark);
  const tv = await enter(crypto.randomUUID(), "", true, { mark });
  await tv.send({ do: { a: "ok" } });
  await wait(300);
  const { n } = tv.view();
  for (const x of [n + 1, n + 40, n - 7, -1, 0, 0.5]) await tv.send({ tv: { n: x, pos: 1, dur: 200, gap: LIE } });
  expect(stood()).toBe(0);
});

test("простой: сервер перезапустили, пока ждали клип, и дважды это время не сложено", async () => {
  const first = studio();
  const mark = "0c0c0c0c0c0c";
  const { stood } = halts(mark);
  const room = crypto.randomUUID();
  const tv = await first.enter(room, "", true, { mark });
  await tv.send({ do: { a: "ok" } });
  await tv.send({ do: { a: "next" } });
  await wait(200);
  const born = Date.now();
  // Та же страница вернулась к новому серверу и рассказывает обо всём ожидании, а прежний его уже сложил
  const back = await studio({ dir: first.dir }).enter(room, "", true, { mark });
  await wait();
  expect(back.view()).toMatchObject({ on: true, mode: "clip" });
  const was = stood();
  await back.send({ tv: { n: back.view().n, pos: 0.1, dur: 200, gap: { all: 13, wait: 13, kept: false } } });
  expect(stood() - was).toBeLessThan((Date.now() - born) / 1000);
});

test("простой: страницу сменили посреди минуты, и у каждой версии свои секунды и свои минуты", async () => {
  const { rooms, enter } = studio();
  const [old, fresh] = ["0e0e0e0e0e0e", "0f0f0f0f0f0f"];
  const [was, now] = [halts(old), halts(fresh)];
  const [room, screen] = [crypto.randomUUID(), "screen-of-the-hall"];
  const first = await enter(room, "", true, { mark: old, screen });
  await first.send({ do: { a: "ok" } });
  await wait(600);
  const { n } = first.view();
  await first.send({ tv: { n, pos: 20, dur: 200, stuck: true } });
  await first.send({ tv: { n, pos: 20.2, dur: 200 } });
  // Новая страница подключилась, прежняя ушла
  const second = await enter(room, "", true, { mark: fresh, screen });
  await first.leave();
  const swapped = Date.now();
  await wait(200);
  await second.send({ tv: { n, pos: 21, dur: 200 } });
  await rooms.minute();
  const after = (Date.now() - swapped) / 1000;
  expect(was.watched() * 60).toBeGreaterThan(0.6);
  expect(was.stood()).toBeGreaterThan(0);
  expect(was.stood()).toBeLessThanOrEqual(was.watched() * 60 + 0.001);
  expect(now.watched() * 60).toBeGreaterThan(0.2);
  expect(now.watched() * 60).toBeLessThan(after + 0.05);
  expect(now.stood()).toBe(0);
});

test("слабая связь: подсказка только на экране, который ждёт, только поверх клипа и один раз", async () => {
  const real = { ...WEAK };
  onTestFinished(() => void Object.assign(WEAK, real));
  Object.assign(WEAK, { neighbor: 0.15, enough: 0.2 }); // короткие остановки, чтобы их уместилось много
  const media = { clip: "c", at: 5, gain: 1, mute: false };
  const quiz = [{ id: "q", kind: "Вопрос от своих", text: "Что это?", answer: "Песня", ask: media, open: media }];
  const { dir, enter } = studio({ quiz });
  const room = crypto.randomUUID();
  const hall = await enter(room, "", true, { screen: "screen-of-the-hall", kind: "tv" });
  const other = await enter(room, "", true, { screen: "screen-in-the-room", kind: "pc" });
  const anna = await enter(room, ANNA);
  await anna.send({ do: { a: "ok" } });
  await anna.send({ do: { a: "hush" } }); // под голосом Аркадия ожидание не в счёт
  /** Клип стоит треть секунды и идёт дальше */
  const stop = async (tv: typeof hall, more: Partial<Said>) => {
    await tv.send({ tv: { n: tv.view().n, pos: 5, dur: 200, ...stuck, ...more } });
    await wait(330);
    await tv.send({ tv: { n: tv.view().n, pos: 5.1, dur: 200 } });
  };
  const seen = () => [hall, other, anna].map((x) => x.view().weak);
  await stop(hall, {}); // страница, открытая до обновления, о буфере молчит
  expect(seen()).toEqual([undefined, undefined, undefined]);
  // Оба вечера ждут данные. Минутная статистика ещё не знает об этом.
  const next = await enter(crypto.randomUUID(), "", true, { screen: "screen-next-door", kind: "tv" });
  await next.send({ do: { a: "ok" } });
  await next.send({ do: { a: "hush" } });
  await next.send({ tv: { n: next.view().n, pos: 5, dur: 200, ...stuck, empty: true } });
  await wait(180);
  await next.send({ tv: { n: next.view().n, pos: 5.1, dur: 200 } });
  await stop(hall, { empty: true });
  expect(seen()).toEqual([undefined, undefined, undefined]);
  await next.leave();
  await stop(hall, { empty: true });
  expect(seen()).toEqual([WORDS.tv, undefined, undefined]);
  await anna.send({ do: { a: "play", x: 0 } });
  expect([hall.view().paused, hall.view().weak]).toEqual([true, undefined]);
  await anna.send({ do: { a: "play", x: 1 } });
  expect([hall.view().paused, hall.view().weak]).toEqual([false, WORDS.tv]);
  for (const [a, x, mode] of [
    ["tile", "battle", "game"],
    ["go", "menu", "menu"],
    ["go", "rest", "rest"],
    ["go", "tv", "tv"],
  ]) {
    await anna.send({ do: { a, x } });
    expect([hall.view().mode, hall.view().weak]).toEqual([mode!, undefined]);
  }
  await anna.send({ do: { a: "go", x: "clip" } });
  // На вечер один счёт: соседнему экрану тут же то же самое не говорим. И сервер, запущенный заново, об этом помнит
  await stop(other, { empty: true });
  expect(other.view().weak).toBe(undefined);
  const file = () => JSON.parse(readFileSync(`${dir}/rooms/${room}.json`, "utf8")) as { parts: { weak?: number[] } };
  await until(() => file().parts.weak?.length === 1);
  const back = await studio({ dir }).enter(room, "", true, { screen: "screen-of-the-hall", kind: "tv" });
  await stop(back, { empty: true });
  expect([back.view().mode, back.view().weak]).toEqual(["clip", undefined]);
  // Новой компании в той же комнате подсказываем заново, а вернули прошлую: её счёт прежний
  await hall.send({ tv: { n: hall.view().n, pos: 5, dur: 200, ...stuck, empty: true } });
  await wait(330);
  await anna.send(anew);
  await until(() => file().parts.weak?.length === 0);
  await anna.send({ evening: "back" });
  await until(() => file().parts.weak?.length === 1);
  await anna.send(anew);
  await until(() => file().parts.weak?.length === 0);
  await wait(600); // нажатия сразу после смены вечера ещё о прежнем
  await anna.send({ do: { a: "ok" } });
  await anna.send({ do: { a: "hush" } });
  await stop(hall, {});
  expect([hall.view().mode, hall.view().weak]).toEqual(["clip", undefined]); // прежнее ожидание сюда не перешло
  await stop(hall, { empty: true });
  expect(seen()).toEqual([WORDS.tv, undefined, undefined]);
  // Встали и соседи: дело в нас, совет про роутер убираем, не дожидаясь срока
  const third = await enter(crypto.randomUUID(), "", true, { screen: "screen-upstairs", kind: "tv" });
  await third.send({ do: { a: "ok" } });
  await third.send({ do: { a: "hush" } });
  await stop(third, { empty: true });
  await until(() => !hall.view().weak);
  await third.leave();
  // Проба на лендинге
  const demo = await enter(crypto.randomUUID(), "", true, { demo: true, screen: "screen-of-a-guest", kind: "pc" });
  await demo.send({ do: { a: "ok" } });
  await demo.send({ do: { a: "hush" } });
  await stop(demo, { empty: true });
  expect([demo.view().mode, demo.view().weak]).toEqual(["clip", undefined]);
});

test("простой: в меню и игре песня только фон, ни остановок, ни минут просмотра", async () => {
  const media = { clip: "c", at: 5, gain: 1, mute: false };
  const quiz = [{ id: "q", kind: "Вопрос от своих", text: "Что это?", answer: "Песня", ask: media, open: media }];
  const { rooms, enter } = studio({ quiz });
  const mark = "0d0d0d0d0d0d";
  const { stood, watched, stops } = halts(mark);
  const tv = await enter(crypto.randomUUID(), "", true, { mark });
  await tv.send({ do: { a: "ok" } });
  await tv.send({ do: { a: "go", x: "menu" } });
  await rooms.minute();
  const [seen, was] = [watched(), stood()];
  const stop = async (pos: number) => {
    await tv.send({ tv: { n: tv.view().n, pos, dur: 200, stuck: true } });
    await tv.send({ tv: { n: tv.view().n, pos: pos + 0.2, dur: 200 } });
  };
  await stop(20);
  expect(tv.view().mode).toBe("menu");
  await tv.send({ do: { a: "tile", x: "battle" } });
  expect(tv.view().mode).toBe("game");
  await tv.send({ do: { a: "next" } });
  await stop(30);
  await rooms.minute();
  expect([watched() - seen, stood() - was, stops()]).toEqual([0, 0, 0]);
  // Вернулись к клипу: считаем снова, и не с меню, а с возвращения
  const born = Date.now();
  await tv.send({ do: { a: "go", x: "clip" } });
  await wait(200);
  await stop(40);
  await rooms.minute();
  const real = (Date.now() - born) / 1000 + 1e-9; // дробные секунды складываются с хвостом
  for (const s of [stood() - was, (watched() - seen) * 60]) {
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThanOrEqual(real);
  }
});

test("откуда смотрят: зритель и минуты на ведущий экран, остановка на свой, проба и робот никуда", async () => {
  const { rooms, enter } = studio();
  const room = crypto.randomUUID();
  const at = (area: string) => ({ place: { area, net: "Сеть", host: false } });
  const got = () =>
    ["А", "Б", "В"].map((x) =>
      ["on", "min", "stall"].map((what) =>
        pulse.read(SPAN.day, 0, `geo:${what}:Город ${x}|Сеть`).reduce((s, r) => s + r.sum, 0),
      ),
    );
  const first = await enter(room, "", true, at("Город А"));
  const second = await enter(room, "", true, at("Город Б"));
  await first.send({ do: { a: "ok" } });
  const { n } = first.view();
  await second.send({ tv: { n, pos: 10, dur: 200 } });
  await first.send({ tv: { n, pos: 9.5, dur: 200, stuck: true } });
  await rooms.minute();
  expect(got()).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 0]]); // prettier-ignore
  await first.leave();
  await rooms.minute();
  expect(got()).toEqual([[1, 0, 1], [0, 2, 0], [0, 0, 0]]); // prettier-ignore
  // Места у проб и программ нет, оно и не появляется
  for (const more of [{ demo: true }, { robot: true }]) {
    const x = await enter(crypto.randomUUID(), "", true, { ...more, place: null });
    await x.send({ do: { a: "ok" } });
  }
  await rooms.minute();
  expect(got()).toEqual([[1, 0, 1], [0, 3, 0], [0, 0, 0]]); // prettier-ignore
  // Ведёт программа, а человек смотрит рядом: минута его
  const mixed = crypto.randomUUID();
  const robot = await enter(mixed, "", true, { robot: true, place: null });
  await enter(mixed, "", true, at("Город В"));
  await robot.send({ do: { a: "ok" } });
  await robot.send({ tv: { n: robot.view().n, pos: 5, dur: 200 } });
  await second.leave();
  await rooms.minute();
  expect(got()[2]).toEqual([1, 1, 0]);
});

/** Страница на экране меняется на новую: пока прежняя не ушла, связей с ним две, а экран один (web/swap.ts) */
test("новая страница на том же экране: для всех он один, и песня идёт дальше", async () => {
  const { enter, rooms } = studio();
  const screen = "abcdefghabcdefgh";
  const old = await enter("swap", "tv-old", true, { screen });
  const anna = await enter("swap", ANNA);
  await anna.send({ do: { a: "ok" } });
  const counted = () => anna.news().flatMap((m) => (m.type === "state" ? [`${m.tvs} ${m.remotes}`] : []));
  const seen = counted().length;
  const n = anna.view().n;
  await old.send({ tv: { n, pos: 30, dur: 200 } });
  await anna.send({ do: { a: "next" } });
  // Новая подключилась, прежняя ещё ждёт рядом
  const fresh = await enter("swap", "tv-new", true, { screen });
  await wait();
  expect([fresh.view().n, fresh.view().tvs]).toEqual([n + 1, 1]);
  await fresh.send({ tv: { n: n + 1, pos: 2, dur: 200 } });
  await old.leave();
  await wait(1200);
  await anna.send({ do: { a: "vp" } });
  expect(anna.view().pos).toBeGreaterThan(3); // прежняя ушла, а часы эфира не остановились
  // Следующая новая не вышла и ушла, эта осталась
  const bad = await enter("swap", "tv-bad", true, { screen });
  await wait();
  await bad.leave();
  await wait();
  expect(new Set(counted().slice(seen))).toEqual(new Set(["1 1"]));
  // А экран с другим номером это и правда второй
  await enter("swap", "tv-2", true, { screen: "zzzzzzzzzzzzzzzz" });
  await wait();
  expect(anna.view().tvs).toBe(2);
  rooms.finish();
});

/** Вечер, который уже идёт: играет tv, гости заказали две песни */
async function party() {
  const all = studio();
  const { room, tv, anna, boris } = await all.evening();
  await anna.send({ do: { a: "ok" } });
  const [a, b] = anna.view().up.slice(20) as [string, string];
  await anna.send({ do: { a: "add", x: a } });
  await anna.send({ do: { a: "add", x: b } });
  const saved = () =>
    JSON.parse(readFileSync(`${all.dir}/rooms/${room}.json`, "utf8")) as { on: boolean; q: number; facts: unknown[] };
  return { ...all, room, tv, anna, boris, orders: [a, b], saved };
}
const anew = { evening: "new" };
const back = { evening: "back" };

test("новый вечер: сброс на месте, никого никуда не переносит и лишнего не рассылает", async () => {
  const { rooms, tv, anna, boris } = await party();
  await anna.send({ do: { a: "vol", x: 35 } });
  await anna.send({ whisper: "Кот Барсик" });
  expect([anna.view().evening, anna.view().facts!.length]).toEqual(["new", 1]);
  const { n } = anna.view();
  await anna.send(anew);
  for (const x of [tv, anna, boris])
    expect(x.view()).toMatchObject({ on: false, q: 0, vol: 35, evening: "back", n: n + 100 });
  expect([anna.view().orders, boris.view().orders, anna.view().facts]).toEqual([[], [], []]);
  for (const x of [tv, anna, boris]) expect(x.news().map((m) => m.type)).not.toContain("move");
  expect([...tv.all, ...anna.all, ...boris.all].join()).not.toMatch(/"past"|phone-of|owners/);
  expect(tv.all.join()).not.toContain('"facts"');
  rooms.finish();
});

test("новый вечер нажали вдвоём: сброс один, и прошлый возвращается целым", async () => {
  const { rooms, tv, anna, boris, orders } = await party();
  const { n, song } = anna.view();
  await tv.send({ tv: { n, pos: 50, dur: 200 } });
  await Promise.all([anna.post(anew), boris.post(anew)]);
  await wait();
  expect(anna.view()).toMatchObject({ n: n + 100, on: false, evening: "back" });
  await anna.send(back);
  expect(anna.view()).toMatchObject({ n: n + 200, on: true, evening: "new", orders, song: { id: song.id } });
  expect(anna.view().pos).toBeGreaterThanOrEqual(50);
  expect(anna.view().pos).toBeLessThan(55);
  for (const m of [back, { evening: "x" }, { evening: null }]) await boris.send(m);
  expect(boris.view()).toMatchObject({ n: n + 200, on: true, evening: "new" });
  rooms.finish();
});

test("новый вечер: опоздавшие нажатия и отчёты экрана его не двигают и не включают", async () => {
  const { rooms, tv, anna, boris } = await party();
  const { n } = anna.view();
  await Promise.all([
    anna.post(anew),
    tv.post({ tv: { n, pos: 60, dur: 200 } }),
    tv.post({ tv: { n, ended: true } }),
    boris.post({ do: { a: "next", n } }),
    boris.post({ do: { a: "next" } }),
    boris.post({ do: { a: "ok" } }),
    boris.post({ do: { a: "vp" } }),
  ]);
  await wait();
  expect(anna.view()).toMatchObject({ n: n + 100, on: false, pos: 0, vol: 65 });
  await wait(600);
  await boris.send({ do: { a: "ok" } });
  expect(anna.view().on).toBe(true);
  rooms.finish();
});

test("новый вечер: сказанное о другом вечере его не трогает", async () => {
  const { rooms, room, dir, anna, boris } = await party();
  const file = () => readFileSync(`${dir}/rooms/${room}.json`, "utf8");
  const draft = { to: "Маша", from: "Петя", words: "", ask: "", song: null };
  const first = anna.view().era;
  expect(first).toBe(0);
  await boris.send(anew);
  const { era } = anna.view();
  expect(era).toBeGreaterThan(0);
  // Черновик и заказ ушли с телефона, пока он ещё видел прошлый вечер
  await anna.send({ part: "moment", data: { do: "save", draft }, era: first });
  await anna.send({ whisper: "Кот Барсик", era: first });
  expect(anna.view()).toMatchObject({ facts: [], parts: { moment: { draft: null, kept: false } } });
  expect(file()).not.toMatch(/Маша|Барсик/);
  // Вопрос «Вернуть?» висит у Анны, а Борис тем временем вернул вечер и начал ещё один
  await boris.send({ ...back, era });
  expect(anna.view()).toMatchObject({ era: first, on: true });
  await boris.send({ ...anew, era: first });
  const last = anna.view().era;
  expect(last).toBeGreaterThan(era!);
  await anna.send({ ...back, era });
  expect(anna.view()).toMatchObject({ era: last, on: false, evening: "back" });
  await wait(600);
  await anna.send({ do: { a: "ok" }, id: 7, era });
  expect(anna.view().on).toBe(false);
  expect(anna.news()).toContainEqual({ type: "did", id: 7 }); // кнопка не ждёт зря
  await anna.send({ do: { a: "ok" }, era: last });
  expect(anna.view().on).toBe(true);
  await anna.send({ part: "moment", data: { do: "save", draft }, era: last });
  await until(() => file().includes("Маша"));
  rooms.finish();
  // Номер вечера переживает перезапуск
  const later = studio({ dir });
  expect((await later.evening(room)).anna.view().era).toBe(last);
  later.rooms.finish();
});

test("новый вечер: на вопрос прошлой компании Аркадий уже не отвечает", async () => {
  const { rooms, tv, anna, boris, saved } = await party();
  await anna.post({ ask: "Как дела?" });
  await anna.send(anew);
  await wait(LINGER * 6 + 200);
  expect([tv, anna, boris].flatMap((x) => x.all).join()).not.toMatch(/Угу|Барсик/);
  expect(anna.view()).toMatchObject({ say: null, thinking: false, facts: [] });
  expect(saved().facts).toEqual([]);
  rooms.finish();
});

test("новый вечер: клип прошлого больше не качается и в очередь не встаёт", async () => {
  const { rooms, fake, anna, boris } = await party();
  await anna.send({ link: tube("j") });
  await anna.send(anew);
  expect([fake.runs[0]!.signal.aborted, anna.asked(), boris.asked()]).toEqual([true, [], []]);
  fake.runs[0]!.done();
  await wait();
  expect([anna.view().q, anna.asked()]).toEqual([0, []]);
  await anna.send(back);
  expect(anna.asked()).toMatchObject([{ state: "fail", mine: true }]);
  expect([boris.asked(), anna.view().q]).toEqual([[], 2]);
  rooms.finish();
});

test("новый вечер: сервер выключили сразу после сброса, в файле уже новый", async () => {
  const { dir, room, anna, saved } = await party();
  await anna.send({ whisper: "Кот Барсик" });
  await anna.post(anew);
  expect(saved()).toMatchObject({ on: false, q: 0, facts: [] });
  expect(readFileSync(`${dir}/rooms/${room}.json`, "utf8")).not.toContain("phone-of");
  const later = studio({ dir });
  const again = await later.evening(room);
  expect(again.anna.view()).toMatchObject({ on: false, q: 0, facts: [], orders: [], evening: "new" });
  later.rooms.finish();
});

test("проба: нового вечера нет", async () => {
  const { rooms, enter } = studio();
  const room = crypto.randomUUID();
  await enter(room, "tv", true, { demo: true });
  const anna = await enter(room, ANNA);
  await anna.send({ do: { a: "ok" } });
  const { n } = anna.view();
  expect(anna.view()).not.toHaveProperty("evening");
  await anna.send(anew);
  await anna.send(back);
  expect(anna.view()).toMatchObject({ n, on: true });
  rooms.finish();
});

test("новый вечер перед полуночью: начать уже нельзя, а вернуть случайно сброшенный можно", async () => {
  const { rooms, room, anna } = await party();
  // Двигаем полночь, а не часы: часы общие с комнатами соседних проверок
  type Inside = { rooms: Map<string, Promise<{ eve(): object }>> };
  const inside = (await (rooms as unknown as Inside).rooms.get(room))!;
  const eve = inside.eve.bind(inside);
  const midnight = (minutes: number) => {
    const at = Date.now() + minutes * 60_000;
    inside.eve = () => ({ ...eve(), at });
  };
  midnight(11);
  await anna.send(anew);
  expect(anna.view()).toMatchObject({ on: false, evening: "back" });
  midnight(8);
  await anna.send(back);
  expect(anna.view().on).toBe(true);
  expect(anna.view()).not.toHaveProperty("evening");
  await anna.send(anew);
  expect(anna.view().on).toBe(true);
  rooms.finish();
});

// Не concurrent: срок общий на все проверки
test("новый вечер: вышел срок, прошлый уже не вернуть", async () => {
  const { regret } = STUDIO;
  STUDIO.regret = 100;
  try {
    const { rooms, anna } = await party();
    await anna.send(anew);
    await wait(60);
    await anna.send(back); // срок вышел только что, часы комнаты этого ещё не заметили
    expect(anna.view().on).toBe(false);
    await until(() => anna.view().evening === "new");
    const { n } = anna.view();
    await anna.send(back);
    expect(anna.view()).toMatchObject({ n, on: false, q: 0 });
    rooms.finish();
  } finally {
    STUDIO.regret = regret;
  }
});
