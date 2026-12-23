import { describe, expect, it } from "vite-plus/test";
import { ART } from "../server/art.ts";
import { BROKEN, MOVIES, OFFICIAL, REBUS, REVIEWS } from "../server/questions.ts";
import { REACTIONS } from "../server/reactions.ts";

const keys = (kind: string, list: [string, ...string[]][]) => list.map(([name]) => `${kind}:${name}`);
const expected = [
  ...keys("Песня языком чиновника", OFFICIAL),
  ...keys("Переводчик сломался", BROKEN),
  ...keys("Ребус", REBUS),
  ...keys("Угадайте покупку", REVIEWS),
  ...keys("Угадайте фильм", MOVIES),
  ...ART.map(({ file }) => `art:${file}`),
];
const lines = Object.entries(REACTIONS).flatMap(([key, { none, hit }]) => [
  [`${key}, none`, none],
  [`${key}, hit`, hit],
]) as [string, string][];

describe("реплики после ответа", () => {
  it("есть для каждого вопроса, лишних нет", () => {
    expect(Object.keys(REACTIONS).toSorted()).toEqual(expected.toSorted());
  });

  it("реплики не повторяются", () => {
    expect(new Set(lines.map(([, text]) => text)).size).toBe(expected.length * 2);
  });

  it.each(lines)("%s: годится для голоса", (_, text) => {
    expect(text.length).toBeGreaterThanOrEqual(40);
    expect(text.length).toBeLessThanOrEqual(170);
    const spoken = text.replace(/<(sigh|chuckle|short pause)>/g, "");
    // Другие метки, цифры, скобки, латиница и смайлики вслух не читаются
    expect(spoken).toMatch(/^[А-Яа-яЁё\s.,:!?«»-]+$/);
  });
});
