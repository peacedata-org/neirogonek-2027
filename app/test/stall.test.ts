/** Что страница пишет в журнал, когда декодер споткнулся, и как понимает, что клип ждёт сеть */
import { afterAll, beforeAll, expect, test, vi } from "vite-plus/test";

let brief: (message: string) => string;
let empty: (video: HTMLMediaElement) => boolean;
beforeAll(async () => {
  vi.stubGlobal("document", { addEventListener() {} });
  ({ brief, empty } = await import("../web/stall.ts"));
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
