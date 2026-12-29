import { expect, test } from "bun:test";
import { CHECKS, expand, GROUPS, NAMES } from "./checks.ts";
import { blend, guess, type Job, LIMIT, limit, Line, noon, PATIENCE, same } from "./queue.ts";

const job = (name: string, seats: number, seconds: number, more: Partial<Job> = {}): Job => ({
  name,
  seats,
  seconds,
  ...more,
});

/** Прогоняет очередь на поддельных часах, шаг секунда. Возвращает, когда кто начался и сколько мест было занято */
function play(jobs: Job[], seats: number) {
  const line = new Line(jobs);
  const starts: Record<string, number> = {};
  let busy: { job: Job; end: number }[] = [];
  let peak = 0;
  for (let t = 0; line.size || busy.length; t++) {
    if (t > 100_000) throw new Error("Очередь не кончается");
    busy = busy.filter((x) => x.end > t);
    for (;;) {
      const used = busy.reduce((sum, x) => sum + x.job.seats, 0);
      peak = Math.max(peak, used);
      const { go } = line.next(seats - used, t * 1000);
      if (!go) break;
      starts[go.name] = t;
      busy.push({ job: go, end: t + go.seconds });
    }
  }
  return { starts, peak };
}

test("первыми идут тяжёлые, равные по имени, повтор раньше всех", () => {
  const jobs = [job("б", 1, 40), job("а", 1, 40), job("долгая", 1, 100), job("широкая", 3, 50)];
  const names = (list: Job[]) => {
    const line = new Line(list);
    return Array.from({ length: list.length }, () => line.next(5, 0).go!.name);
  };
  expect(names(jobs)).toEqual(["широкая", "долгая", "а", "б"]);
  expect(names(jobs.toReversed())).toEqual(["широкая", "долгая", "а", "б"]);
  expect(names([...jobs, job("повтор", 2, 1, { first: true })])[0]).toBe("повтор");
});

test("мест занято не больше, чем есть, и запустились все", () => {
  const jobs = Array.from({ length: 60 }, (_, i) => job(`п${i}`, 1 + (i % 4), 5 + ((i * 37) % 90)));
  const { starts, peak } = play(jobs, 5);
  expect(peak).toBe(5);
  expect(Object.keys(starts)).toHaveLength(60);
});

test("не влезла тяжёлая: пока идёт лёгкая", () => {
  const line = new Line([job("большая", 4, 100), job("малая", 1, 10)]);
  expect(line.next(2, 0).go?.name).toBe("малая");
  expect(line.next(2, 1)).toEqual({ go: undefined });
  expect(line.next(4, 2).go?.name).toBe("большая");
});

test("большая не голодает: через минуту места копят ей", () => {
  const line = new Line([job("большая", 4, 1), job("м1", 1, 50), job("м2", 1, 40)]);
  expect(line.next(1, 0).go?.name).toBe("м1");
  expect(line.next(1, PATIENCE + 1).save?.name).toBe("большая");
  expect(line.next(3, PATIENCE + 2).save?.name).toBe("большая");
  expect(line.next(4, PATIENCE + 3).go?.name).toBe("большая");
  expect(line.next(1, PATIENCE + 4).go?.name).toBe("м2");
});

test("большая дождалась при потоке малых", () => {
  const small = Array.from({ length: 100 }, (_, i) => job(`м${i}`, 1, 20 + (i % 7)));
  // Вес у неё наименьший: в очереди она последняя
  const { starts } = play([...small, job("большая", 4, 1)], 5);
  expect(starts["большая"]).toBeLessThan(Math.max(...Object.values(starts)));
  expect(starts["большая"]).toBeLessThan(PATIENCE / 1000 + 60);
});

test("без браузера идут сбоку и мест не просят", () => {
  const line = new Line([job("сервер", 0, 10), job("экран", 1, 10)]);
  expect(line.next(5, 0).go?.name).toBe("экран");
  expect(line.next(5, 0).go).toBeUndefined();
  expect(line.sides).toBe(1);
  expect(line.side()?.name).toBe("сервер");
  expect(line.side()).toBeUndefined();
  expect(line.size).toBe(0);
});

test("чуткая ко времени ждёт конца быстрой", () => {
  const line = new Line([job("полночь", 1, 190, { calm: true }), job("экран", 1, 10)]);
  expect(line.next(5, 0, false).go?.name).toBe("экран");
  expect(line.next(5, 0, false).go).toBeUndefined();
  expect(line.next(5, 0, true).go?.name).toBe("полночь");
});

test("длительности и предел", () => {
  expect(blend(undefined, 40)).toBe(40);
  expect(blend(100, 50)).toBe(85);
  expect(guess("midnight", { midnight: 60 })).toBe(60);
  expect(guess("midnight", {})).toBeGreaterThan(guess("незнакомая", {}));
  expect([limit(), limit(5), limit(50), limit(500)]).toEqual([LIMIT, 90_000, 150_000, LIMIT]);
});

test("те же неудачи узнаём в любом порядке", () => {
  expect(same(["FAIL а", "FAIL б"], ["FAIL б", "FAIL а"])).toBe(true);
  expect(same(["FAIL а"], ["FAIL б"])).toBe(false);
  expect(same(["FAIL а"], ["FAIL а", "FAIL б"])).toBe(false);
});

test("те же неудачи узнаём, когда разошлись только числа", () => {
  const fail = (what: string, at: number, port: number) => `FAIL ${what} [${at},"http://127.0.0.1:${port}"]`;
  const [a, b] = [fail("звук", 12.3, 20010), fail("звук", 9, 25370)];
  expect(same([a], [b])).toBe(true);
  // Сортируем уже без чисел: иначе они меняли бы порядок строк
  expect(same(["FAIL 1 б", "FAIL 2 а"], ["FAIL 1 а", "FAIL 2 б"])).toBe(true);
  expect(same([a], [fail("картинка", 12.3, 20010)])).toBe(false);
});

test("таблица проверок: общее имя зовёт все части", () => {
  expect(expand("swap")).toEqual(GROUPS.swap!);
  expect(expand("swap").length).toBeGreaterThan(1);
  for (const [name, parts] of Object.entries(GROUPS)) {
    expect(NAMES).not.toContain(name);
    for (const x of parts) expect(NAMES).toContain(x);
  }
  expect(expand("qr")).toEqual(["qr"]);
  expect(expand("нет такой")).toEqual([]);
  expect(expand("constructor")).toEqual([]);
  expect(CHECKS["swap-air"]!.args!("/снимки")).toEqual(["air", "/снимки"]);
  // Адрес сервера run.ts ставит ещё раньше, половину lag ждёт третьей
  expect(CHECKS["lag-pair"]!.args!("/снимки")).toEqual(["/снимки", "pair"]);
  expect(CHECKS["party-awards"]).toMatchObject({ file: "party.e2e.ts", env: { PARTY_PART: "awards" } });
});

test("около полуночи у проверки пояс, где сейчас полдень, днём пояс свой", () => {
  // Часы теста идут по UTC: местный час и есть час UTC
  const at = (time: string) => new Date(`2026-12-30T${time}:00Z`);
  expect(new Date().getTimezoneOffset()).toBe(0);
  for (const time of ["00:30", "12:00", "23:19"]) expect(noon(at(time))).toEqual({});
  expect([noon(at("23:20")), noon(at("23:59")), noon(at("00:29"))]).toEqual([
    { TZ: "Etc/GMT+11" },
    { TZ: "Etc/GMT+11" },
    { TZ: "Etc/GMT-12" },
  ]);
  expect(noon(at("23:45"), "Europe/Moscow")).toEqual({});
  // В этом поясе и правда полдень
  for (const time of ["23:40", "00:10"]) {
    const hour = new Intl.DateTimeFormat("en-GB", { timeZone: noon(at(time)).TZ, hour: "2-digit", hourCycle: "h23" });
    expect(hour.format(at(time))).toBe("12");
  }
});
