import { expect, test } from "vite-plus/test";

import { spoken } from "../server/spoken.ts";

test("подсказки произношения меняют только целые названия", () => {
  expect(spoken("Это 50 Cent, «In da Club»!")).toBe("Это Фифти Сент, «In da Club»!");
  expect(spoken("Bill Haley & His Comets")).toBe("Bill Haley and His Comets");
  expect(spoken("Usher feat. Lil Jon & Ludacris")).toBe("Usher, Lil Jon и Ludacris");
  expect(spoken("Чайф — Аргентина — Ямайка 5:0, точно!")).toBe("Чайф — Аргентина — Ямайка, пять ноль, точно!");
  expect(spoken("CENTRAL, MIKADO, 150 Cent")).toBe("CENTRAL, MIKADO, 150 Cent");
  expect(spoken("Обычная реплика без подсказок.")).toBe("Обычная реплика без подсказок.");
});
