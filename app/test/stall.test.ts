/** Что страница пишет в журнал, когда декодер споткнулся */
import { afterAll, beforeAll, expect, test, vi } from "vite-plus/test";

let brief: (message: string) => string;
beforeAll(async () => {
  vi.stubGlobal("document", { addEventListener() {} });
  ({ brief } = await import("../web/stall.ts"));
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
