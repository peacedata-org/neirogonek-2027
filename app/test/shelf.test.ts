import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { DAY } from "../day.ts";
import { shelve } from "../server/shelf.ts";

let dir = "";
const build = (name: string, files: string[]) => {
  mkdirSync(`${dir}/${name}`);
  for (const f of files) writeFileSync(`${dir}/${name}/${f}`, f);
  return `${dir}/${name}`;
};
beforeEach(() => (dir = mkdtempSync(`${tmpdir()}/shelf-`)));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("файлы прошлой выкладки живут неделю после того, как она ушла из эфира", () => {
  const [one, two, to] = [build("one", ["a-1.js", "same.css"]), build("two", ["a-2.js", "same.css"]), `${dir}/shelf`];
  const born = Date.UTC(2026, 11, 1);
  // Первая версия была в эфире десять дней и каждый день об этом напоминала
  for (let d = 0; d <= 10; d++) shelve(one, to, born + d * DAY);
  shelve(two, to, born + 10 * DAY + 1000);
  expect(readdirSync(to).sort()).toEqual(["a-1.js", "a-2.js", "same.css"]);
  expect(readFileSync(`${to}/a-1.js`, "utf8")).toBe("a-1.js");
  shelve(two, to, born + 16 * DAY);
  expect(readdirSync(to)).toContain("a-1.js");
  shelve(two, to, born + 18 * DAY);
  expect(readdirSync(to).sort()).toEqual(["a-2.js", "same.css"]);
});

test("некуда положить: сервер всё равно запускается", () => {
  writeFileSync(`${dir}/busy`, "");
  expect(() => shelve(build("one", ["a.js"]), `${dir}/busy`)).not.toThrow();
});
