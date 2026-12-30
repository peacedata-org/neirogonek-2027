/** Пауза между клипами: что в неё входит, что в ней ожидание клипа и чего не считаем вовсе */
import { afterEach, beforeEach, describe, expect, test, vi } from "bun:test";
import type { Place, Talk } from "../web/gap.ts";

type Module = typeof import("../web/gap.ts");
/** Окно, которое держит эфир. Страницы в нём сменяются, а оно остаётся */
let home: { performance: { now: () => number }; gap?: unknown };
let doc: { hidden: boolean };
let now = 0;
const TICK = 80;

/** Страница телевизора. heir: встала на место прежней */
async function open(heir = false) {
  vi.resetModules();
  const own = heir ? {} : home;
  vi.stubGlobal("window", own);
  vi.stubGlobal("parent", home);
  vi.stubGlobal("location", { hash: heir ? "#fresh-AbCdEfGh12345678" : "", origin: "https://show.example.org" });
  const { makeGap } = (await import("../web/gap.ts")) as Module;
  return makeGap();
}
/** Экран: плеер, в котором время идёт, только пока клип правда играет */
async function screen() {
  const it = {
    gap: await open(),
    place: "clip" as Place,
    n: 1,
    set: true,
    talk: "" as Talk,
    kept: false,
    head: false,
    goes: false,
    player: { src: "a", currentTime: 0, seeking: false, ended: false },
    said: [] as object[],
    /** Столько секунд так всё и стоит или идёт */
    pass(s: number) {
      for (let left = Math.round((s * 1000) / TICK); left > 0; left--) {
        now += TICK;
        if (it.goes) it.player.currentTime += TICK / 1000;
        it.gap.step(
          it.place,
          it.n,
          it.set,
          it.talk,
          it.player as HTMLMediaElement,
          () => it.kept,
          () => it.head,
        );
        for (let x = it.gap.news(); x.gap; x = it.gap.news()) {
          it.said.push(x.gap);
          it.gap.sent();
        }
      }
      return it;
    },
    /** Клип доиграл */
    end: () => Object.assign(it.player, { ended: true }) && Object.assign(it, { goes: false }),
    /** Сервер назвал следующую песню, но в плеере ещё прежняя */
    next: (kept = false) => Object.assign(it, { n: it.n + 1, set: false, kept }),
    /** Новый клип поставлен, но ещё не идёт */
    load: () =>
      Object.assign(it, { set: true, goes: false, player: { src: `${it.n}`, currentTime: 0, seeking: false, ended: false } }), // prettier-ignore
    go: () => Object.assign(it, { goes: true }),
  };
  return it;
}
type Screen = Awaited<ReturnType<typeof screen>>;
/** Вечер, где первая песня уже идёт */
async function singing() {
  const x = await screen();
  x.go().pass(5);
  x.said.length = 0;
  return x;
}
const near = (s: number) => expect.closeTo(s, 0) as number;
/** Сошлось с точностью до двух взглядов на плеер */
function told(x: Screen, all: number, wait: number, more: object = {}) {
  expect(x.said).toEqual([{ all: near(all), wait: near(wait), kept: false, ...more }]);
  const [gap] = x.said as [{ all: number; wait: number }];
  expect(Math.abs(gap.all - all)).toBeLessThan(0.17);
  expect(Math.abs(gap.wait - wait)).toBeLessThan(0.17);
}

beforeEach(() => {
  now = 0;
  home = { performance: { now: () => now } };
  doc = { hidden: false };
  vi.stubGlobal("document", doc);
});
afterEach(() => vi.unstubAllGlobals());

describe("что считаем", () => {
  test("песня доиграла, следующая грузилась три секунды", async () => {
    const x = await singing();
    x.end().pass(0.4);
    x.next().load().pass(3);
    x.go().pass(5);
    told(x, 3.4, 3.4);
  });
  test("клип в плеере и даже «играет», но с места не сдвинулся: пауза ещё идёт", async () => {
    const x = await singing();
    x.end().next().load();
    x.pass(8);
    expect(x.said).toEqual([]);
    x.go().pass(1);
    told(x, 8, 8);
  });
  test("песню сменили с пульта: стихает прежняя, это пауза, но не ожидание", async () => {
    const x = await singing();
    x.next().pass(0.8); // прежняя ещё стихает
    x.load().pass(1.2);
    x.go().pass(5);
    told(x, 2, 1.2);
  });
  test("«дальше» нажали здесь: пауза от нажатия, а не от ответа сервера", async () => {
    const x = await singing();
    x.gap.press("next", true, false);
    x.pass(0.56);
    x.next(true).load().pass(0.16);
    x.go().pass(5);
    told(x, 0.72, 0.16, { kept: true });
  });
  test("клипа в запасе нет, но начало взяли: об этом сказано, а про следующую, без начала, молчим", async () => {
    const x = await singing();
    x.end().next();
    x.head = true;
    x.load().pass(0.16);
    x.go().pass(1);
    x.head = false;
    x.end().next().load().pass(0.4);
    x.go().pass(1);
    expect(x.said).toMatchObject([{ kept: false, head: true }, { kept: false }]);
    expect(x.said[1]).not.toHaveProperty("head");
  });
  test("нажатие относится к одной смене: следующую сделали с телефона, и прошлое время в неё не входит", async () => {
    const x = await singing();
    x.gap.press("next", true, false);
    x.pass(0.24);
    x.next(true).load().pass(0.16);
    x.go().pass(1);
    x.next(true).load().pass(0.16);
    x.go().pass(5);
    expect(x.said).toHaveLength(2);
    const [first, second] = x.said as [{ all: number }, { all: number }];
    expect(first.all).toBeGreaterThan(0.3);
    expect(second.all).toBeLessThan(0.3);
  });
  test.each<[string, (gap: Screen["gap"]) => void, number]>([
    [
      "стрелки делают громче",
      (g) => ["up", "right", "right", "right"].forEach((a) => g.press(a, a === "up", false)),
      0.16,
    ],
    ["стрелку нажали один раз", (g) => g.press("right", true, false), 0.16],
    ["вправо, потом влево", (g) => ["right", "left"].forEach((a) => g.press(a, true, false)), 0.16],
    ["«дальше» прервало Аркадия, а не песню", (g) => g.press("next", true, true), 0.16],
    ["стрелку нажали дважды: она листает", (g) => ["right", "right"].forEach((a) => g.press(a, true, false)), 2.16],
    ["«назад»", (g) => g.press("prev", true, false), 2.16],
  ])("%s, а через две секунды песня сменилась", async (_, press, all) => {
    const x = await singing();
    press(x.gap);
    x.pass(2);
    x.next(true).load().pass(0.16);
    x.go().pass(5);
    told(x, all, 0.16, { kept: true });
  });
  test("второе нажатие стрелки опоздало: сервер считает его первым", async () => {
    const x = await singing();
    x.gap.press("right", true, false);
    x.pass(2.8);
    x.gap.press("right", true, false);
    x.pass(1);
    x.next(true).load().pass(0.16);
    x.go().pass(5);
    told(x, 0.16, 0.16, { kept: true });
  });
  test("клип опоздал, пока Аркадий объявлял песню: ожидание то же, но под голос отмечено отдельно", async () => {
    const x = await singing();
    x.end().next().load();
    x.talk = "song";
    x.pass(4);
    x.talk = "";
    x.pass(2);
    x.go().pass(5);
    told(x, 6, 6, { talk: near(4) });
  });
  test("нажали давно, и ничего не вышло: к этой паузе нажатие не относится", async () => {
    const x = await singing();
    x.gap.press("next", true, false);
    x.pass(10);
    x.end().next().load().pass(0.4);
    x.go().pass(5);
    told(x, 0.4, 0.4);
  });
  test("Аркадий договаривает после песни: вся пауза с ним, а ждали мы только клип", async () => {
    const x = await singing();
    x.talk = "answer";
    x.end().pass(6);
    x.talk = "";
    x.pass(0.24);
    x.next().load().pass(1);
    x.go().pass(5);
    told(x, 7.24, 1.24);
  });
  test("каждая смена отдельно, по одной в отчёте и по порядку", async () => {
    const x = await singing();
    const { gap } = x;
    x.gap = { ...gap, news: () => ({}) }; // связи нет, отчёты не уходят
    for (const s of [1, 2]) {
      x.end().next().load().pass(s);
      x.go().pass(5);
    }
    const all = () => gap.news().gap?.all;
    expect(all()).toBeCloseTo(1, 0);
    gap.sent();
    expect(all()).toBeCloseTo(2, 0);
    gap.sent();
    expect(gap.news()).toEqual({});
  });
});

describe("худшее из счёта не пропадает", () => {
  test("клип так и не пошёл, песню пропустили", async () => {
    const x = await singing();
    x.end().next().load().pass(9);
    x.next().load().pass(1);
    x.go().pass(5);
    expect(x.said).toEqual([
      { all: near(9), wait: near(9), kept: false, lost: true },
      { all: near(1), wait: near(1), kept: false },
    ]);
  });
  test("быстро листали: незагруженное за полсекунды это не беда", async () => {
    const x = await singing();
    for (let i = 0; i < 4; i++) x.next().load().pass(0.48);
    x.go().pass(5);
    expect(x.said).toHaveLength(1);
    expect(x.said[0]).not.toHaveProperty("lost");
  });
  test("не дождались и ушли в меню", async () => {
    const x = await singing();
    x.end().next().load().pass(7);
    x.place = "left";
    x.pass(3);
    told(x, 7, 7, { lost: true });
  });
  test("паузу поставили, пока клип грузился: он не потерян, а время паузы в счёт не идёт", async () => {
    const x = await singing();
    x.end().next().load().pass(2);
    x.place = "hold";
    x.pass(20);
    x.place = "clip";
    x.pass(1);
    x.go().pass(5);
    told(x, 3, 3);
  });
  test("на паузе клип отмотали вперёд, но идти он ещё не начал", async () => {
    const x = await singing();
    x.end().next().load().pass(2);
    x.place = "hold";
    x.pass(3);
    x.player.currentTime = 60;
    x.place = "clip";
    x.pass(2);
    expect(x.said).toEqual([]);
    x.go().pass(5);
    told(x, 4, 4);
  });
  test("за время паузы песню сменили: прошлую не дождались", async () => {
    const x = await singing();
    x.end().next().load().pass(4);
    x.place = "hold";
    x.pass(5);
    x.next().load();
    x.place = "clip";
    x.pass(1);
    x.go().pass(5);
    expect(x.said).toEqual([
      { all: near(4), wait: near(4), kept: false, lost: true },
      { all: near(1), wait: near(1), kept: false },
    ]);
  });
});

describe("чего не считаем", () => {
  test("первый клип отдельно, и ждём его только с того мига, как он в плеере", async () => {
    const x = await screen();
    x.place = "off";
    x.pass(20);
    x.place = "show";
    x.pass(16);
    x.place = "clip";
    x.set = false;
    x.pass(2);
    x.load().pass(3);
    x.go().pass(5);
    told(x, 3, 3, { first: true });
  });
  test("пауза с пульта посреди песни и после неё", async () => {
    const x = await singing();
    x.goes = false;
    x.place = "hold";
    x.pass(25);
    x.place = "clip";
    x.pass(1);
    x.go().pass(5);
    expect(x.said).toEqual([]);
    // А следующая смена снова в счёте
    x.end().next().load().pass(2);
    x.go().pass(5);
    told(x, 2, 2);
  });
  test("посреди ожидания пришла полночь: зритель никуда не уходил, и клип не потерян", async () => {
    const x = await singing();
    x.end().next().load().pass(5);
    x.place = "away";
    x.pass(60);
    x.place = "clip";
    x.pass(1);
    x.go().pass(5);
    expect(x.said).toEqual([]);
  });
  test("после игры песня уже другая: мерить не от чего", async () => {
    const x = await singing();
    x.place = "left";
    x.pass(5);
    x.next().load();
    x.place = "clip";
    x.pass(4);
    x.go().pass(5);
    expect(x.said).toEqual([]);
  });
  test("вкладку спрятали или устройство спало", async () => {
    const x = await singing();
    x.end().next().load().pass(1);
    doc.hidden = true;
    x.pass(4);
    doc.hidden = false;
    x.pass(1);
    x.go().pass(5);
    x.end().next().load().pass(1);
    now += 3_600_000;
    x.pass(1);
    x.go().pass(5);
    expect(x.said).toEqual([]);
  });
  test("клип встал посреди песни или его перемотали: это не смена", async () => {
    const x = await singing();
    x.goes = false;
    x.pass(6);
    x.player.currentTime = 100;
    x.go().pass(5);
    expect(x.said).toEqual([]);
  });
});

describe("посреди паузы сменилась страница", () => {
  test("новая досчитывает с того же места", async () => {
    const x = await singing();
    x.end().pass(0.4);
    x.next();
    x.gap.pass();
    x.gap = await open(true);
    now += 1000; // подключалась
    x.pass(0.5);
    x.load().pass(1);
    x.go().pass(5);
    told(x, 2.9, 2.9, { swap: true });
  });
  test("прежняя о паузах не знала: эту пропускаем, со следующей считаем", async () => {
    const x = await singing();
    delete home.gap;
    x.gap = await open(true);
    x.end().next().load().pass(3);
    x.go().pass(5);
    expect(x.said).toEqual([]);
    x.end().next().load().pass(2);
    x.go().pass(5);
    told(x, 2, 2);
  });
});
