/** Метки страниц и рубильник. Запуск: bun run test */
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { markOf, stamp } from "../mark.ts";
import { HEADS_OFF, makeFresh, OFF, SWAP_OFF } from "../server/fresh.ts";
import { swapPath } from "../shared.ts";

const dir = mkdtempSync(`${tmpdir()}/fresh-`);
afterAll(() => rmSync(dir, { recursive: true }));
const page = (x: string) => `<html><head><title>${x}</title></head><body></body></html>`;

test("метка зависит только от самой страницы", () => {
  const a = stamp(page("a"));
  expect(markOf(a)).toMatch(/^\w{12}$/);
  expect(stamp(a)).toBe(a);
  expect(markOf(stamp(page("b")))).not.toBe(markOf(a));
  expect(markOf(page("a"))).toBe("");
});

test("сервер называет метки своей сборки, а с рубильником молчит", () => {
  const [dist, data] = [`${dir}/dist`, `${dir}/data`];
  for (const x of [dist, data]) mkdirSync(x);
  for (const x of ["index", "p"]) writeFileSync(`${dist}/${x}.html`, stamp(page(x)));
  const on = makeFresh(dist, data).pages();
  expect(on.swap).toBe(true);
  writeFileSync(`${data}/${SWAP_OFF}`, "");
  expect(makeFresh(dist, data).pages()).toEqual({ ...on, swap: false });
  expect(on).toMatchObject({ tv: markOf(stamp(page("index"))), remote: markOf(stamp(page("p"))) });
  writeFileSync(`${data}/${OFF}`, "");
  expect(makeFresh(dist, data).pages()).toMatchObject({ tv: "", remote: "", heads: true });
  writeFileSync(`${data}/${HEADS_OFF}`, "");
  expect(makeFresh(dist, data).pages()).toMatchObject({ tv: "", heads: false });
});

test("сборки нет или она старая: обновлять не на что", () => {
  expect(makeFresh(`${dir}/нет`, dir).pages()).toMatchObject({ tv: "", remote: "" });
});

test("страницу для рамки сервер отдаёт только свою и только пока менять велено", () => {
  const [dist, data] = [`${dir}/dist2`, `${dir}/data2`];
  for (const x of [dist, data]) mkdirSync(x);
  writeFileSync(`${dist}/index.html`, stamp(page("index")));
  const it = () => makeFresh(dist, data);
  const mine = swapPath(it().pages().tv);
  expect(mine).toMatch(/^\/swap\/1\/\w{12}$/);
  expect(it().gives(mine)).toBe(true);
  for (const x of [swapPath("abcdef123456"), swapPath(""), `${mine}/`, "/swap/1", "/tv"])
    expect(it().gives(x)).toBe(false);
  for (const off of [SWAP_OFF, OFF]) {
    writeFileSync(`${data}/${off}`, "");
    expect(it().gives(mine)).toBe(false);
    rmSync(`${data}/${off}`);
  }
  // Сборки нет: пустая метка не подходит ни к чему
  expect(makeFresh(`${dir}/нет`, data).gives(swapPath(""))).toBe(false);
});
