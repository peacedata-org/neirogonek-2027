/** Подсказка о слабой связи: когда экран правда ждёт сеть и когда об этом пора сказать */
import { beforeEach, describe, expect, it } from "bun:test";
import { type Eve, eveNear, type Rec, plan } from "../server/parts/midnight-plan.ts";
import { HOUR, MINUTE, pulse, SPAN } from "../server/pulse.ts";
import { Stalls } from "../server/stalls.ts";
import { compare, WEAK, Weak, WORDS } from "../server/weak.ts";
import type { Report } from "../shared.ts";

const NOON = Date.UTC(2026, 11, 29, 9);
const TV = { screen: "screen-of-the-hall", kind: "tv" } as const;
type Who = { screen?: string; kind: "tv" | "pc" | "phone"; demo?: boolean; robot?: boolean };

let now = NOON;
beforeEach(() => void (now = NOON));

/** Вечер, где идёт песня. common: клипы стоят у всех */
function evening(told?: number[]) {
  const stalls = new Stalls("AbCdEfGh12345678", () => now);
  let common = false;
  const weak = new Weak(
    told,
    () => now,
    () => common,
  );
  const known = new Set<object>();
  let clip = true;
  const said = (who: Who, r: Omit<Report, "n">) => {
    stalls.tick(clip);
    stalls.hear(who, { n: 1, ...r }, 1);
    compare([stalls], common);
    return stalls.thirsty(who, WEAK.window, WEAK.enough) && weak.offer(who);
  };
  /** Клип идёт столько секунд */
  const plays = (who: Who, seconds: number) => {
    if (!known.has(who)) stalls.join(who);
    known.add(who);
    stalls.tick(clip);
    now += seconds * 1000;
    said(who, { pos: 50 });
  };
  /** Клип стоит столько секунд: экран говорит об этом с третьей и потом раз в пять, и сразу, как пошёл. more: что он
   *  добавляет на такой секунде. true: за это время появилась подсказка */
  const stands = (who: Who, seconds: number, more: (t: number) => Omit<Report, "n"> = () => ({ empty: true })) => {
    if (!known.has(who)) plays(who, 60);
    const from = now;
    let shown = false;
    for (let t = 2; t < seconds; t += 5) {
      now = from + t * 1000;
      shown = said(who, { pos: 60, stuck: true, ...more(t) }) || shown;
    }
    now = from + seconds * 1000;
    return said(who, { pos: 60.1 }) || shown;
  };
  return {
    weak,
    plays,
    stands,
    all: (on: boolean) => void (common = on),
    /** Клип на экране сменили на паузу или игру, on: вернули */
    turn: (on: boolean) => {
      stalls.tick(clip);
      stalls.tick((clip = on));
    },
  };
}

describe("экран ждёт сеть", () => {
  it("десять остановок по три секунды за две минуты: пора, девять: ещё нет", () => {
    const { stands, plays } = evening();
    const got: boolean[] = [];
    for (let i = 0; i < 10; i++) {
      got.push(stands(TV, 3));
      plays(TV, 10);
    }
    expect(got).toEqual([...Array<boolean>(9).fill(false), true]);
  });
  it("те же остановки, но изредка: терпимо", () => {
    const { stands, plays } = evening();
    for (let i = 0; i < 20; i++) {
      expect(stands(TV, 3)).toBe(false);
      plays(TV, 30);
    }
  });
  it("одна длинная остановка: говорим, пока клип ещё стоит", () => {
    const { stands, weak } = evening();
    stands(TV, 60);
    expect(weak.told).toEqual([NOON + MINUTE + 32_000]);
  });
  it("данные впереди есть, а клип не играет, или страница старая и об этом молчит: дело не в связи", () => {
    expect(evening().stands(TV, 120, () => ({}))).toBe(false);
  });
  it("данные пришли посреди остановки: считаем, только пока их не было", () => {
    const { stands, plays, weak } = evening();
    for (let i = 0; i < 4; i++) {
      stands(TV, 34, (t) => (t < 5 ? { empty: true } : {}));
      plays(TV, 5);
    }
    expect(weak.told).toEqual([]);
  });
  it("клип сломан: он ничего не ждёт", () => {
    const { stands } = evening();
    expect(stands(TV, 60, () => ({ empty: true, broken: true }))).toBe(false);
  });
  it("игра и пауза посреди вечера часов не двигают и сами не в счёт", () => {
    const { stands, turn } = evening();
    expect(stands(TV, 20)).toBe(false);
    turn(false);
    now += HOUR;
    expect(stands(TV, 100)).toBe(false);
    turn(true);
    expect(stands(TV, 11)).toBe(true);
  });
  it("связь рвалась, экран вернулся как новый: счёт тот же", () => {
    const { stands } = evening();
    expect(stands({ ...TV }, 20)).toBe(false);
    expect(stands({ ...TV }, 20)).toBe(true);
  });
  it("два экрана не складываем: у каждого своя связь", () => {
    const { stands } = evening();
    const other = { screen: "screen-in-the-room", kind: "pc" } as const;
    expect([stands(TV, 20), stands(other, 20)]).toEqual([false, false]);
  });
});

describe("когда говорить", () => {
  it("не чаще раза в полчаса и дважды за вечер, а завтра снова можно", () => {
    const { stands, plays, weak } = evening();
    expect(stands(TV, 40)).toBe(true);
    for (let i = 0; i < 5; i++) {
      plays(TV, 240);
      expect(stands(TV, 40)).toBe(false);
    }
    now = weak.told[0]! + WEAK.rest;
    expect(stands(TV, 40)).toBe(true);
    now += 2 * HOUR;
    expect(stands(TV, 40)).toBe(false);
    now = weak.told[1]! + WEAK.evening;
    expect(stands(TV, 40)).toBe(true);
  });
  it("сервер перезапустили: счёт прежний", () => {
    const first = evening();
    expect(first.stands(TV, 40)).toBe(true);
    now += 5 * MINUTE;
    expect(evening(first.weak.told).stands(TV, 40)).toBe(false);
  });
  it("среди остальных стоит половина или хотя бы два вечера, даже если у них уже сбросили счёт", () => {
    const rooms = Array.from({ length: 6 }, () => new Stalls("", () => now));
    for (const s of rooms) {
      s.tick(true);
      s.join(TV);
    }
    const wait = (s: Stalls, seconds: number) => {
      for (let t = 0; t < seconds; t += 5) {
        s.tick(true);
        s.hear(TV, { n: 1, stuck: true, empty: true }, 1);
        now += 5000;
      }
      s.tick(true);
      s.hear(TV, { n: 1, pos: 10 }, 1);
    };
    const [mine, one, two] = rooms;
    const hint = (count: number) => {
      wait(mine!, 30);
      compare(rooms.slice(0, count), false);
      return mine!.thirsty(TV, WEAK.window, WEAK.enough);
    };
    wait(one!, 10);
    expect(hint(4)).toBe(true);
    expect(hint(3)).toBe(false);
    wait(two!, 10);
    expect(hint(6)).toBe(false);
    now += WEAK.window;
    expect(hint(6)).toBe(true);
  });
  it("большая публика: три слабых дома из ста друг друга не глушат, а каждый седьмой это уже наша беда", () => {
    const rooms = Array.from({ length: 100 }, () => new Stalls("", () => now));
    for (const s of rooms) {
      s.tick(true);
      s.join(TV);
    }
    /** Столько первых вечеров стоят полминуты разом. Скольким из них скажем про интернет */
    const told = (count: number) => {
      const slow = rooms.slice(0, count);
      for (let t = 0; t <= 30; t += 5) {
        for (const s of slow) {
          s.tick(true);
          s.hear(TV, t < 30 ? { n: 1, stuck: true, empty: true } : { n: 1, pos: 10 }, 1);
        }
        if (t < 30) now += 5000;
      }
      const common = compare(rooms, false);
      return slow.filter((s) => !common.has(s) && s.thirsty(TV, WEAK.window, WEAK.enough)).length;
    };
    expect(told(3)).toBe(3);
    now += WEAK.window;
    expect(told(14)).toBe(0);
  });
  it("после одного отчёта экран молчал 32 секунды: верим только первым восьми", () => {
    const s = new Stalls("", () => now);
    s.tick(true);
    s.join(TV);
    s.hear(TV, { n: 1, stuck: true, empty: true }, 1);
    now += 32_000;
    s.tick(true);
    s.hear(TV, { n: 1, pos: 10 }, 1);
    expect(s.thirsty(TV, WEAK.window, 8.001)).toBe(false);
    expect(s.thirsty(TV, WEAK.window, 8)).toBe(true);
  });
  it("клипы стоят у многих: дело в нас, молчим. И потом старым не попрекаем", () => {
    const { stands, plays, all } = evening();
    all(true);
    expect(stands(TV, 29)).toBe(false);
    all(false);
    plays(TV, 5);
    expect(stands(TV, 3)).toBe(false);
    expect(stands(TV, 40)).toBe(true);
  });
  it("проба на лендинге и робот", () => {
    const { stands } = evening();
    expect([stands({ ...TV, demo: true }, 60), stands({ ...TV, robot: true }, 60)]).toEqual([false, false]);
  });
  it("показали: в счёте один, слова видит только этот экран и только пятнадцать секунд", () => {
    const sum = () => pulse.read(SPAN.day, 0, "halt:hint").reduce((s, r) => s + r.sum, 0);
    const was = sum();
    const { weak } = evening();
    expect([weak.words(TV), weak.over()]).toEqual([undefined, false]);
    expect(weak.offer(TV)).toBe(true);
    expect(sum() - was).toBe(1);
    expect(weak.words({ ...TV })).toBe(WORDS.tv);
    expect(weak.words({ ...TV, kind: "phone" })).toBe(WORDS.phone);
    expect(weak.words({ screen: "screen-in-the-room", kind: "tv" })).toBe(undefined);
    now += WEAK.shown - 1;
    expect([weak.words(TV), weak.over()]).toEqual([WORDS.tv, false]);
    now += 1;
    expect([weak.words(TV), weak.over(), weak.over()]).toEqual([undefined, true, false]);
  });
  it("показали, а дело оказалось в нас: убираем сразу и один раз", () => {
    const { weak } = evening();
    expect(weak.over(true)).toBe(false);
    weak.offer(TV);
    expect([weak.over(true), weak.words(TV), weak.over(true)]).toEqual([true, undefined, false]);
  });
  it("роутер к телевизору зовём только у телевизора, мобильный интернет только на телефоне, и нигде не уверяем", () => {
    const has = (x: RegExp) => Object.entries(WORDS).flatMap(([kind, text]) => (x.test(text) ? [kind] : []));
    expect(has(/телевизор/)).toEqual(["tv"]);
    expect(has(/мобильн/)).toEqual(["phone"]);
    expect(has(/похоже/i)).toEqual(["tv", "pc", "phone"]);
  });
});

describe("полночь рядом", () => {
  const T = Date.UTC(2026, 11, 31, 21);
  const rec: Rec = { id: "mn123456789", year: 2027, size: 4e7, mark: 290, end: 345, gain: 1, source: "" };
  const said = { text: "", voice: null, seconds: 8 };
  const eve = (x: Partial<Eve>): Eve => ({
    choice: "bells",
    picked: true,
    at: T,
    rec: null,
    speech: [said],
    cheer: said,
    drill: false,
    off: false,
    ...x,
  });
  it("молчим с десятой минуты до начала и пока она не кончится", () => {
    for (const e of [eve({}), eve({ choice: "show", rec })]) {
      const { from, to } = plan(e)!;
      const at = [from - 12 * MINUTE, from - 10 * MINUTE, from - MINUTE, T, to - 1, to + 1];
      expect(at.map((t) => eveNear(e, t))).toEqual([false, true, true, true, true, false]);
    }
  });
  it("выбрали обычный канал: до самой полуночи. Из полуночи вышли: она ни при чём", () => {
    const tv = eve({ choice: "tv" });
    expect([T - 18 * MINUTE, T - 16 * MINUTE, T - 1, T + 1].map((t) => eveNear(tv, t))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(eveNear(eve({ off: true }), T)).toBe(false);
  });
});
