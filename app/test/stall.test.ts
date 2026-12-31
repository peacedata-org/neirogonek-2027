/** Что страница пишет в журнал, когда декодер споткнулся, и как понимает, что клип ждёт сеть */
import { afterAll, beforeAll, expect, test, vi } from "bun:test";

let brief: (message: string) => string;
let empty: (video: HTMLMediaElement) => boolean;
let makeNudge: typeof import("../web/stall.ts").makeNudge;
let makeDetour: typeof import("../web/stall.ts").makeDetour;
beforeAll(async () => {
  vi.stubGlobal("document", { addEventListener() {} });
  ({ brief, empty, makeDetour, makeNudge } = await import("../web/stall.ts"));
});
afterAll(() => vi.unstubAllGlobals());

const said = (kind: string, at: number) =>
  `PIPELINE_ERROR_DECODE: Failed to send ${kind} packet for decoding: {timestamp=${at} duration=23219 size=363 is_key_frame=1 encrypted=0 discard_padding (us)=(0, 0)}`;
test("пакет назван коротко: секунда и размер", () => {
  expect(brief(said("audio", 31_021_859))).toBe("PIPELINE_ERROR_DECODE: audio packet at 31.02 s, size 363");
  expect(brief(said("video", 163_000_000))).toBe("PIPELINE_ERROR_DECODE: video packet at 163.00 s, size 363");
});
test("пакет до начала песни", () => {
  expect(brief(said("audio", -23_220))).toBe("PIPELINE_ERROR_DECODE: audio packet at -0.02 s, size 363");
});
test("чужие слова не трогаем", () => {
  const other = "PIPELINE_ERROR_READ: FFmpegDemuxer: data source error";
  expect(brief(other)).toBe(other);
  expect(brief("")).toBe("");
});

/** Через сколько секунд просим клип заново. fed: на каких взглядах что-то приехало, goes: на каких клип сдвинулся */
function asks(seconds: number, fed = (_: number) => false, goes = (_: number) => false, blind = false) {
  const look = makeNudge();
  const at: number[] = [];
  for (let i = 1; i <= seconds * 2; i++) if (look(!goes(i), fed(i), goes(i), blind)) at.push(i / 2);
  return at;
}
test("ответ замолчал: просим заново, и каждый раз реже", () => {
  expect(asks(19.5)).toEqual([]);
  expect(asks(200)).toEqual([20, 60, 120, 180]);
});
test("клип едет хоть по капле: не трогаем", () => {
  expect(asks(300, (i) => i % 38 === 0)).toEqual([]);
});
test("клип пошёл и замолчал снова: счёт с начала", () => {
  expect(asks(100, undefined, (i) => i === 140)).toEqual([20, 60, 90]);
});
test("заголовка ещё нет: терпим дольше, и медленный однажды успевает", () => {
  expect(asks(500, undefined, undefined, true)).toEqual([60, 180, 420]);
});
test("клип не ждёт сеть: просить нечего", () => {
  const look = makeNudge();
  for (let i = 0; i < 200; i++) expect(look(false, false, false)).toBe(false);
});

/** Через сколько секунд забираем клип в обход. waits: на каких взглядах он стоит */
function detours(seconds: number, waits = (_: number) => true) {
  const look = makeDetour();
  const at: number[] = [];
  for (let i = 1; i <= seconds * 2; i++) if (look(waits(i))) at.push(i / 2);
  return at;
}
test("клип стоит, пусть и едет по капле: берём в обход, не вышло: нескоро снова", () => {
  expect(detours(14.5)).toEqual([]);
  expect(detours(800)).toEqual([15, 135, 435, 735]);
});
test("клип то идёт, то встаёт ненадолго: в обход не берём", () => {
  // Две секунды из десяти
  expect(detours(600, (i) => i % 20 < 4)).toEqual([]);
});
test("капля двигает клип, но стоит он почти всё время: в обход всё равно берём, и не один раз", () => {
  // 31 декабря 2026: стоит 12 секунд, потом две с половиной идёт
  const at = detours(900, (i) => (i - 1) % 29 < 24);
  expect(at[0]).toBe(19);
  expect(at.length).toBeGreaterThanOrEqual(3);
  // И когда дёргается чаще, чем раз в 15 секунд
  expect(detours(60, (i) => i % 20 !== 0)).toHaveLength(1);
});

/** Клип в 200 секунд стоит на секунде at, скачаны такие отрезки */
const film = (at: number, parts: [number, number][], more: object = {}) =>
  empty({
    currentTime: at,
    duration: 200,
    seeking: false,
    error: null,
    buffered: { length: parts.length, start: (i: number) => parts[i]![0], end: (i: number) => parts[i]![1] },
    ...more,
  } as unknown as HTMLMediaElement);
test("впереди пусто: клип ждёт сеть", () => {
  expect(film(60, [[0, 60.3]])).toBe(true);
  expect(film(0, [], { duration: NaN })).toBe(true);
  // Хвост песни скачан, а до него дыра
  expect(film(60, [[0, 60.2], [150, 200]])).toBe(true); // prettier-ignore
});
test("Chrome остановился с остатком в две с половиной секунды, но большой запас исключает сеть", () => {
  expect(film(4.899, [[0, 7.424]], { readyState: 2 })).toBe(true);
  expect(film(5, [[0, 10]], { readyState: 2 })).toBe(false);
  expect(film(5, [[0, 7]], { readyState: 3 })).toBe(false);
  expect(film(5, [[0, 5.9]], { readyState: 4 })).toBe(true);
});
test("данные есть, а не играет: сеть ни при чём", () => {
  expect(film(60, [[0, 62]])).toBe(false);
  expect(film(60, [[0, 20], [59, 90]])).toBe(false); // prettier-ignore
  expect(film(0, [[0.02, 12]])).toBe(false);
  expect(film(199.4, [[100, 199.9]])).toBe(false);
});
test("после перемотки и с ошибкой пусто бывает и на хорошей связи", () => {
  expect(film(60, [[0, 20]], { seeking: true })).toBe(false);
  expect(film(0, [], { error: { code: 4 } })).toBe(false);
});
