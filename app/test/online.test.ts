import { describe, expect, it } from "vite-plus/test";
import { online } from "../server/online.ts";
import { lives } from "../day.ts";
import { DAY, dayOf, HOUR, KEEP, MINUTE, Pulse, SPAN } from "../server/pulse.ts";

const NOON = Date.UTC(2026, 11, 31, 9); // полдень в Москве
const FIVE = 5 * MINUTE;

/** Счётчик со своими часами: раз в десять секунд часовой снимает показания, как в sentry.ts */
function studio() {
  const clock = { now: NOON };
  const p = new Pulse(() => clock.now);
  const old = (evenings: number, demos: number) => {
    p.gauge("rooms", evenings + demos);
    p.gauge("evenings", evenings);
  };
  const look = (hello: number, air: number, pult: number) => {
    old(air, hello);
    p.gauge("now:all", hello + air + pult);
    p.gauge("now:hello", hello);
    p.gauge("now:air", air);
    p.gauge("now:pult", pult);
  };
  return { clock, p, old, look, ask: (step: number, since = 0) => online(p, step, since, clock.now) };
}

describe("график «Сколько людей»", () => {
  it("чужое деление не отдаёт, без чисел пусто", () => {
    const { ask } = studio();
    for (const step of [0, 1, -MINUTE, NaN, 2 * MINUTE, 7 * DAY]) expect(ask(step)).toBeNull();
    for (const step of [MINUTE, FIVE, 3 * FIVE, HOUR, DAY]) expect(ask(step)).toEqual([]);
  });

  it("минуты складываются в пять и пятнадцать: людей берём наибольшее, пришедших складываем", () => {
    const { clock, p, look, ask } = studio();
    for (let i = 0; i < 20; i++) {
      clock.now = NOON + i * MINUTE;
      look(i, 2, 1);
      p.count("who:guest:phone");
      if (i % 5 === 0) p.count("guest:pc"); // счёт сменился: складываем оба
      p.count("who:saw"); // это не гость, а его место
    }
    expect(ask(MINUTE)).toHaveLength(20);
    expect(ask(FIVE)).toEqual([0, 1, 2, 3].map((k) => [NOON + k * FIVE, k * 5 + 7, k * 5 + 4, 2, 1, 6]));
    expect(ask(3 * FIVE)).toEqual([
      [NOON, 17, 14, 2, 1, 18],
      [NOON + 3 * FIVE, 22, 19, 2, 1, 6],
    ]);
    expect(ask(HOUR)).toEqual([[NOON, 22, 19, 2, 1, 24]]);
  });

  it("хвост начинается с начала деления: последнее приходит целиком, а не с середины", () => {
    const { clock, p, look, ask } = studio();
    for (let i = 0; i < 10; i++) {
      clock.now = NOON + i * MINUTE;
      look(10 - i, 0, 0);
      p.count("who:guest:pc");
    }
    expect(ask(FIVE, NOON + 7 * MINUTE)).toEqual([[NOON + FIVE, 5, 5, 0, 0, 5]]);
    expect(ask(FIVE, NOON + FIVE)).toEqual(ask(FIVE)!.slice(1));
  });

  it("сервер не работал: деления нет, а не ноль", () => {
    const { clock, look, ask } = studio();
    look(1, 0, 0);
    clock.now += 3 * MINUTE;
    look(0, 0, 0);
    expect(ask(MINUTE)).toEqual([
      [NOON, 1, 1, 0, 0, 0],
      [NOON + 3 * MINUTE, 0, 0, 0, 0, 0],
    ]);
  });

  it("сутки начинаются в шесть утра", () => {
    const { clock, p, look, ask } = studio();
    const six = dayOf(NOON) + DAY;
    clock.now = six - MINUTE;
    look(3, 4, 5);
    p.count("who:guest:tv", 9);
    clock.now = six;
    look(1, 0, 0);
    p.count("who:guest:tv", 2);
    expect(ask(DAY)).toEqual([
      [six - DAY, 12, 3, 4, 5, 9],
      [six, 1, 1, 0, 0, 2],
    ]);
  });

  it("до счёта людей берём комнаты: всего и вечера, о лендинге и пультах ничего не придумываем", () => {
    const { clock, p, old, look, ask } = studio();
    old(30, 10);
    p.count("land:pc", 7);
    clock.now += 30 * MINUTE;
    look(2, 3, 1); // выкладка посреди часа: дневной пик не пропал
    expect(ask(MINUTE)).toEqual([
      [NOON, 40, null, 30, null, 7],
      [NOON + 30 * MINUTE, 6, 2, 3, 1, 0],
    ]);
    for (const [step, at] of [
      [HOUR, NOON],
      [DAY, dayOf(NOON)],
    ] as const)
      expect(ask(step)).toEqual([[at, 40, 2, 30, 1, 7]]);
    // Дальше комната, где все только что ушли, человеком не становится
    clock.now = NOON + HOUR;
    look(0, 1, 0);
    p.gauge("rooms", 5);
    p.gauge("now:all", 1);
    expect(ask(HOUR, NOON + HOUR)).toEqual([[NOON + HOUR, 1, 0, 1, 0, 0]]);
  });

  it("страница забывает точки тогда же, когда сервер", () => {
    expect([MINUTE, FIVE, 3 * FIVE].map(lives)).toEqual(Array(3).fill(KEEP[SPAN.minute]));
    expect([lives(HOUR), lives(DAY)]).toEqual([KEEP[SPAN.hour], KEEP[SPAN.day]]);
  });

  it("минуты старше двух суток не нужны, даже если база их ещё помнит", () => {
    const { clock, look, ask } = studio();
    look(1, 0, 0);
    clock.now += 3 * DAY;
    look(2, 0, 0);
    expect(ask(FIVE)).toEqual([[clock.now, 2, 2, 0, 0, 0]]);
    expect(ask(HOUR)).toHaveLength(2);
  });
});
