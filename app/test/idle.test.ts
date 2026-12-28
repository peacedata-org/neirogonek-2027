/** Простой: сколько секунд клип стоял, что тревога, а что нет, с какого времени и на какой версии страницы */
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { probe, signs, type Vitals } from "../server/health.ts";
import { CALMLY, idle, stood, watched } from "../server/idle.ts";
import { MINUTE, Pulse, pulse, SPAN, type Row } from "../server/pulse.ts";
import { Stalls } from "../server/stalls.ts";
import type { Report } from "../shared.ts";

const NOON = Date.UTC(2026, 11, 28, 9); // полдень в Москве
const [OLD, NEW] = ["aaaaaaaaaaaa", "bbbbbbbbbbbb"];
/** Все числа минут с таким началом имени */
const sum = (p: Pulse, prefix: string, count = false) =>
  p.read(SPAN.minute, 0, prefix).reduce((s, r) => s + (count ? r.n : r.sum), 0);

describe("сколько секунд клип стоял", () => {
  let now = NOON;
  let base = 0;
  beforeEach(() => void (base = sum(pulse, "halt:sec:")));
  /** Комната, где идёт песня. took: сколько секунд набралось */
  function room() {
    const s = new Stalls("AbCdEfGh12345678", () => now);
    const said = (who: object, r: Omit<Report, "n"> = {}, { n = 1, talk = false } = {}) =>
      s.hear(who, { n, ...r }, n, talk);
    /** Клип стоит столько секунд: экран говорит об этом с третьей и потом раз в пять, и сразу, как пошёл */
    const stops = (who: object, seconds: number, more: { pos?: number; talk?: boolean; n?: number } = {}) => {
      const [from, { pos = 60, ...rest }] = [now, more];
      for (let t = 2; t < seconds; t += 5) {
        now = from + t * 1000;
        said(who, { pos, stuck: true }, rest);
      }
      now = from + seconds * 1000;
    };
    return { s, said, stops, took: () => Math.round((sum(pulse, "halt:sec:") - base) * 10) / 10 };
  }
  it("встал посреди песни на 23 секунды: все они и в счёте", () => {
    const { said, stops, took } = room();
    const tv = {};
    said(tv, { pos: 50 });
    stops(tv, 23);
    said(tv, { pos: 60.2 });
    expect(took()).toBe(23);
    now += 60_000;
    said(tv, { pos: 120 });
    expect(took()).toBe(23);
  });
  it("набирается по ходу, а не когда всё кончится", () => {
    const { stops, took } = room();
    stops({}, 40);
    expect(took()).toBeGreaterThan(35);
  });
  it("встал дважды за песню: складываем оба раза", () => {
    const { said, stops, took } = room();
    const tv = {};
    stops(tv, 10);
    said(tv, { pos: 61 });
    now += 20_000;
    stops(tv, 12, { pos: 80 });
    said(tv, { pos: 81 });
    expect(took()).toBe(22);
  });
  it("ждали клип между песнями: экран говорил об этом дважды, а время одно", () => {
    const { said, stops, took } = room();
    const tv = {};
    said(tv, { pos: 200 });
    stops(tv, 15, { pos: 0, n: 2 });
    said(tv, { pos: 0.1, gap: { all: 16, wait: 15, kept: false } }, { n: 2 });
    expect(took()).toBe(15);
  });
  it("ждали клип, поставили на паузу с пульта, продолжили: ожидание до паузы сложено один раз", () => {
    const { said, stops, took } = room();
    const tv = {};
    said(tv, { pos: 200 });
    stops(tv, 9, { pos: 0, n: 2 });
    said(tv, { pos: 0 }, { n: 2 }); // пауза: клипу стоять положено
    now += 60_000;
    said(tv, { pos: 0.1, gap: { all: 10, wait: 9.5, kept: false } }, { n: 2 });
    expect(took()).toBe(9.5);
    // То же, но песню пропустили, не дождавшись
    now += 200_000;
    stops(tv, 9, { pos: 0, n: 3 });
    said(tv, { pos: 0 }, { n: 3 });
    now += 60_000;
    said(tv, { pos: 0.1, gap: { all: 10, wait: 9, kept: false, lost: true } }, { n: 4 });
    expect(took()).toBe(18.5);
  });
  it("ждали две песни подряд: каждая со своим счётом", () => {
    const { said, stops, took } = room();
    const tv = {};
    for (const n of [1, 2, 3]) {
      stops(tv, 13, { pos: 0, n });
      said(tv, { pos: 0.1, gap: { all: 13, wait: 13, kept: false } }, { n });
      now += 200_000;
    }
    said(tv, { pos: 0.1, gap: { all: 1.8, wait: 1.8, kept: false } }, { n: 4 });
    expect(took()).toBe(40.8);
  });
  it("короткое ожидание экран остановкой не называл: оно из паузы, а меньше секунды не заметно", () => {
    const { said, took } = room();
    const tv = {};
    said(tv, { pos: 1, gap: { all: 2.5, wait: 1.8, kept: false } });
    now += 200_000;
    said(tv, { pos: 1, gap: { all: 1.1, wait: 0.4, kept: true } }, { n: 2 });
    expect(took()).toBe(1.8);
  });
  it("Аркадий объявляет песню, а клипа ещё нет: зритель слушает его, это не простой", () => {
    const { said, stops, took } = room();
    const tv = {};
    stops(tv, 20, { pos: 0, talk: true });
    said(tv, { pos: 0.1, gap: { all: 20, wait: 20, kept: false, talk: 20 } }, { talk: true });
    expect(took()).toBe(0);
  });
  it("договорил, а клип всё стоит: считаем с этого места", () => {
    const { said, stops, took } = room();
    const tv = {};
    stops(tv, 9, { pos: 0, talk: true });
    said(tv, { pos: 0, stuck: true }, { talk: true });
    stops(tv, 12, { pos: 0 });
    said(tv, { pos: 0.1, gap: { all: 21, wait: 21, kept: false, talk: 9 } });
    expect(took()).toBe(12);
  });
  it("клип не открылся: об этом своя тревога, в простой он не идёт", () => {
    const { said, took } = room();
    const tv = {};
    said(tv, { stuck: true });
    now += 4000;
    said(tv, { broken: true, stuck: true });
    now += 5000;
    said(tv, { stuck: true });
    said(tv, { pos: 1, gap: { all: 12, wait: 12, kept: false, lost: true } }, { n: 2 });
    expect(took()).toBe(0);
    now += 200_000;
    said(tv, { pos: 1, gap: { all: 4, wait: 4, kept: false } }, { n: 3 });
    expect(took()).toBe(4); // дальше снова как все
  });
  it("два телевизора в одном вечере стоят вместе: это одно ожидание", () => {
    const { said, took } = room();
    const [a, b] = [{}, {}];
    for (let t = 0; t < 4; t++, now += 5000) for (const x of [a, b]) said(x, { pos: 60, stuck: true });
    for (const x of [a, b]) said(x, { pos: 61 });
    expect(took()).toBe(22);
  });
  it("экран пропал, пока клип стоял: верим ему недолго", () => {
    const { s, stops, took } = room();
    const tv = {};
    stops(tv, 13);
    now += 300_000;
    s.leave(tv);
    expect(took()).toBe(20); // двенадцать до последнего слова и восемь после
  });
  it("проба на лендинге и робот не в счёт", () => {
    const { stops, took } = room();
    stops({ demo: true }, 30);
    stops({ robot: true }, 30);
    expect(took()).toBe(0);
  });
  it("первый клип на странице отдельно, опоздавший к началу песни это пауза, а не остановка", () => {
    const { said, stops } = room();
    const was = [sum(pulse, "halt:first:"), sum(pulse, "halt:stop:")];
    const got = () => [sum(pulse, "halt:first:") - was[0]!, sum(pulse, "halt:stop:") - was[1]!];
    const tv = { screen: "abcdefghijklmnop" };
    stops(tv, 12, { pos: 0 });
    said(tv, { pos: 5 });
    expect(got()).toEqual([1, 0]);
    stops(tv, 12, { pos: 0, n: 2 });
    said(tv, { pos: 5 }, { n: 2 });
    expect(got()).toEqual([1, 0]);
    // Связь оборвалась, экран вернулся уже как новый, но клип на нём шёл
    stops({ ...tv }, 23, { pos: 90, n: 3 });
    expect(got()).toEqual([1, 1]);
  });
});

/** Вечера, которые смотрят минуту за минутой. bad: сколько секунд каждую минуту стоит каждый */
function world() {
  const rows: Row[] = [];
  let now = NOON;
  const p = new Pulse(() => now);
  p.open({
    add: (more) => void rows.push(...more.map((r) => ({ ...r }))),
    mark: () => null,
    read: (span, from, prefix: string | string[] = "", to = Infinity) =>
      rows.filter(
        (r) => r.span === span && r.at >= from && r.at < to && [prefix].flat().some((x) => r.name.startsWith(x)),
      ),
    first: () => null,
  });
  const it = {
    p,
    rows,
    at: () => now,
    skip: (minutes: number) => (now += minutes * MINUTE),
    pass(minutes: number, bad: number[], mark = NEW) {
      const seen: (string | null)[] = [];
      for (let i = 0; i < minutes; i++) {
        bad.forEach((s, k) => {
          watched({ mark }, p);
          if (s) stood(`room${k}`, { mark }, s, p);
        });
        seen.push(it.look().level);
        now += MINUTE;
      }
      return seen;
    },
    look: (started = 0, version = "") => idle(p, now, started, version),
  };
  return it;
}
const FINE: Vitals = {
  ...{ rooms: 20, limit: 200, screens: 20, refused: 0, drops: 0, torn: 0, broken: 0, failed: 0, voice: 0, brain: 0 },
  ...{ idle: CALMLY, models: [], brainLimit: 0, clip: 0, robot: false, memory: 0.4, own: 0.2, disk: 0.5, cpu: 0.1 },
  ...{ lag: 3, errors: 0, crashed: false, trouble: "" },
};

describe("когда это тревога", () => {
  it("у всех понемногу, как обычно: тихо", () => {
    const x = world();
    expect(new Set(x.pass(30, [1, 0, 2, 0, 1, 1]))).toEqual(new Set([null]));
  });
  it("один вечер с плохим Wi-Fi стоит без конца: никого не будим", () => {
    for (const homes of [1, 3, 12]) {
      const x = world();
      const bad = Array.from({ length: homes }, (_, i) => (i ? 0 : 55));
      expect(new Set(x.pass(30, bad))).toEqual(new Set([null]));
    }
  });
  it("два вечера: на странице видно, но не тревога", () => {
    expect(new Set(world().pass(30, [40, 40, 0, 0]))).toEqual(new Set(["warn"]));
  });
  it("три вечера из двадцати: это их дома, а не мы", () => {
    expect(world().pass(30, [30, 30, 30, ...Array.from({ length: 17 }, () => 0)])).not.toContain("bad");
  });
  it("стоят многие: тревога в первые же минуты, и держится", () => {
    const seen = world().pass(20, [10, 12, 8, 15, 0, 9]);
    expect(seen.indexOf("bad")).toBeLessThanOrEqual(3);
    expect(new Set(seen.slice(seen.indexOf("bad")))).toEqual(new Set(["bad"]));
  });
  it("прошло: сначала «ещё не всё», потом тихо, и назад не прыгает", () => {
    const x = world();
    x.pass(20, [20, 20, 20, 20, 20]);
    const after = x.pass(20, [0, 0, 0, 0, 0]);
    const kinds = after.filter((v, i) => v !== after[i - 1]);
    expect(kinds).toEqual(["bad", "warn", null]);
    expect(after.indexOf(null)).toBeLessThanOrEqual(11);
  });
  it("дрожит у порога: между плохими минутами беда не считается прошедшей", () => {
    const x = world();
    x.pass(12, [20, 20, 20, 20]);
    const seen = Array.from({ length: 10 }, () => [...x.pass(2, [0, 0, 0, 0]), ...x.pass(2, [15, 15, 15, 15])]).flat();
    expect(seen).not.toContain(null);
  });
  it("сервер перезапустили посреди беды: он помнит её по базе", () => {
    const x = world();
    x.pass(12, [20, 20, 20, 20]);
    x.p.flush();
    const p = new Pulse(() => x.at());
    p.open({ add: () => {}, mark: () => null, read: (...a) => x.p.read(...a), first: () => null });
    expect(idle(p, x.at()).level).toBe("bad");
  });
});

describe("что написать", () => {
  it("с какой минуты и после какой выкладки", () => {
    const x = world();
    x.p.page(OLD, "1111111 2026-12-27");
    x.pass(60, [1, 0, 1, 0, 0], OLD);
    x.p.page(NEW, "2222222 2026-12-28");
    x.pass(7, [1, 0, 0, 0, 0]);
    const began = x.at();
    x.pass(5, [20, 25, 30, 0, 15]);
    const it = x.look();
    expect([it.level, it.homes, it.of, it.since]).toEqual(["bad", 4, 5, began]);
    expect(it.where).toBe("Версия страницы 2222222, началось через 7 мин после её выкладки: похоже, дело в ней");
  });
  it("страница та же, что и час назад: дело не в ней, а сервер как раз перезапускали", () => {
    const x = world();
    x.p.page(OLD, "1111111 2026-12-27");
    x.pass(150, [1, 0, 1, 0, 0], OLD);
    const started = x.at();
    x.pass(5, [20, 25, 30, 0, 15], OLD);
    expect(x.look(started, "3333333 2026-12-28").where).toBe(
      "Версия страницы 1111111, она работает с 12:00: похоже, дело не в ней. Сервер перезапустили в 14:30, версия 3333333",
    );
  });
  it("стоит и на прежней странице: выкладка ни при чём", () => {
    const x = world();
    x.p.page(OLD, "1111111 2026-12-27");
    x.pass(30, [0, 0, 0], OLD);
    x.p.page(NEW, "2222222 2026-12-28");
    for (let i = 0; i < 6; i++) {
      x.pass(1, [20, 20, 20]);
      for (const k of [7, 8]) stood(`room${k}`, { mark: OLD }, 25, x.p);
    }
    expect(x.look().where).toContain("но стоит и на прежних");
  });
  it("сравнить не с чем: на выкладку не киваем", () => {
    const x = world();
    x.p.page(NEW, "2222222 2026-12-28");
    x.pass(6, [20, 20, 20, 20]);
    expect(x.look().where).toContain("Сравнить не с чем");
  });
  it("строка на странице и в письме. Номер комнаты никуда не попал", () => {
    const x = world();
    x.p.page(NEW, "2222222 2026-12-28");
    x.pass(30, [0, 0, 0, 0, 0]);
    x.pass(6, [20, 25, 30, 0, 15]);
    const [sign, ...rest] = signs({ ...FINE, idle: x.look() });
    expect(rest).toEqual([]);
    expect([sign!.level, sign!.what]).toEqual(["bad", "Клипы подолгу стоят. Вечеров за 10 минут: 4 из 5"]);
    expect(sign!.todo).toMatch(/^Из каждых 100 минут просмотра клип стоит \d+\. Версия страницы 2222222, .*[^.]$/);
    x.p.flush();
    expect(x.rows.filter((r) => /room\d/.test(r.name))).toEqual([]);
    // Отпечаток вечера живёт только в минутах
    expect(new Set(x.rows.filter((r) => r.name.startsWith("halt:eve:")).map((r) => r.span))).toEqual(
      new Set([SPAN.minute]),
    );
  });
  it("клипы не открываются у многих: об этом уже сказано, второй тревоги нет", () => {
    const bad = { ...CALMLY, level: "bad" as const, homes: 5, of: 9, share: 0.4 };
    const list = signs({ ...FINE, rooms: 9, failed: 5, broken: 9, idle: bad });
    expect(list.map((x) => [x.level, x.what.split(".")[0]])).toEqual([
      ["bad", "Клипы не открываются у многих"],
      ["warn", "Клипы подолгу стоят"],
    ]);
  });
});

it("проба клипа: и через десять секунд, и через минуту спросят другой", () => {
  const songs = Array.from({ length: 584 }, (_, i) => ({ clip: `clip${i}`, v: i % 2 ? `v${i}` : "" }));
  for (let now = NOON; now < NOON + 60 * MINUTE; now += 7000) {
    const three = [now, now + 10_000, now + MINUTE].map((at) => probe(songs, at));
    expect(new Set(three).size).toBe(3);
  }
  expect([probe([{ clip: "a", v: "1" }], NOON), probe([{ clip: "a" }], NOON), probe([], NOON)]).toEqual([
    "/clip/a?v=1",
    "/clip/a",
    "",
  ]);
});
