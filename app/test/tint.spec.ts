import { expect, test } from "bun:test";
import { tint } from "../server/tint.ts";

const matrix = (...x: [number, number, string?, string?]) =>
  /matrix_coefficients=(\d)$/.exec(
    tint({ width: x[0], height: x[1], color_primaries: x[2], color_space: x[3] })[1] ?? "",
  )?.[1];

test("пометка о цвете: ставим там, где телевизор теряет кадры, матрицу не меняем", () => {
  expect(matrix(640, 480, "unknown", "bt709")).toBe("1");
  expect(matrix(640, 480)).toBe("6");
  expect(matrix(720, 480, "unknown", "unknown")).toBe("6");
  expect(matrix(640, 480, "smpte170m", "smpte170m")).toBe("6");
  expect(matrix(854, 480, "bt470bg", "bt709")).toBe("1");
  expect(matrix(854, 480, "smpte170m", "smpte170m")).toBe("6");
});
test("пометка о цвете: здоровый файл не трогаем", () => {
  expect(tint({ width: 640, height: 480, color_primaries: "bt709", color_space: "smpte170m" })).toEqual([]);
  expect(tint({ width: 854, height: 480 })).toEqual([]);
  expect(tint({ width: 854, height: 480, color_primaries: "unknown", color_space: "bt709" })).toEqual([]);
});
