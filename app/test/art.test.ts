import { readFileSync, readdirSync, statSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { potter } from "../server/potter.ts";
import { frame } from "../server/frames.ts";
import { ART } from "../server/art.ts";
import { makeQuiz, type Saved, speech, viewGame } from "../server/game.ts";

const DIR = `${import.meta.dirname}/../web/art`;
const quiz = makeQuiz([], new Map());
// «Сказка» в вопросе это жанр, а не подсказка
const words = (t: string): string[] => (t.toLowerCase().match(/[а-яё]{4,}/g) ?? []).filter((w) => w !== "сказка");

describe("странные картины", () => {
  it("картин не меньше 101, файлы на месте и лёгкие", () => {
    expect(ART.length).toBeGreaterThanOrEqual(101);
    const extra = frame.flatMap((q) => [q.picture!, q.reveal!]);
    for (const q of potter) if (q.picture) extra.push(q.picture);
    expect(readdirSync(DIR).toSorted()).toEqual([...ART.map((p) => p.file), ...extra].toSorted());
    for (const file of extra) {
      expect(file).toMatch(/^(frame|scene|potter)\d+\.webp$/);
      expect(statSync(`${DIR}/${file}`).size).toBeLessThan(150_000);
    }
    for (const { file } of ART) {
      expect(file).toMatch(/^p\d{2,3}\.webp$/);
      expect(statSync(`${DIR}/${file}`).size).toBeLessThan(150_000);
      const b = readFileSync(`${DIR}/${file}`);
      expect(b.toString("latin1", 8, 16)).toBe("WEBPVP8X");
      expect([b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1]).toEqual([1280, 720]);
    }
  });

  it("ответы разные, вопрос ответа не подсказывает, речь не длиннее 400 знаков", () => {
    expect(new Set(ART.map((p) => p.answer)).size).toBe(ART.length);
    for (const p of ART) {
      expect(words(p.text).filter((w) => words(p.answer).includes(w))).toEqual([]);
      expect(`${p.answer}. ${p.note}`.length).toBeLessThan(400);
      expect(p.note.length).toBeGreaterThan(10);
    }
  });

  it("двенадцать игр подряд без повторов", () => {
    const used: string[] = [];
    for (let i = 0; i < 12; i++) {
      const list = quiz("art", used, Math.random);
      expect(list.length).toBe(8);
      used.push(...list.map((q) => q.id));
    }
    expect(new Set(used).size).toBe(96);
  });

  it("до раскрытия ответа нет, следующая картина названа заранее", () => {
    const g: Saved = { name: "art", list: quiz("art", [], Math.random), i: 0, phase: "ask", score: [0, 0] };
    for (; g.i < 8; g.i++) {
      const q = g.list[g.i]!;
      g.phase = "ask";
      const v = viewGame(g);
      expect([v.answer, v.note, v.picture, v.soon]).toEqual([null, null, q.picture, g.list[g.i + 1]?.picture ?? null]);
      expect(JSON.stringify(v)).not.toContain(q.answer);
      expect(speech(g)).toBe(q.text);
      g.phase = "answer";
      expect(viewGame(g).answer).toBe(q.answer);
      expect(speech(g)).toContain(q.note);
    }
    g.i = 7;
    g.phase = "end";
    expect(viewGame(g)).toMatchObject({ picture: null, soon: null });
  });
});
