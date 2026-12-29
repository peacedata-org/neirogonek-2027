import { describe, expect, it } from "vite-plus/test";
import { makeQuiz, speech, viewGame, type Saved } from "../server/game.ts";
import { potter } from "../server/potter.ts";

describe("Гарри Поттер", () => {
  it("13 партий без повторов, в каждом раунде четыре темы и один вопрос о съёмках", () => {
    const quiz = makeQuiz([], new Map());
    const used: string[] = [];
    for (let i = 0; i < 13; i++) {
      const game = quiz("potter", used, Math.random);
      expect(game).toHaveLength(20);
      for (let j = 0; j < 4; j++) {
        const round = game.slice(j * 5, j * 5 + 5);
        expect(round.every((q) => q.kind.startsWith(`Раунд ${j + 1} ·`))).toBe(true);
        expect(new Set(round.map((q) => q.topic))).toEqual(new Set(["Книги", "Кино", "Сериал HBO", "Съёмки"]));
        expect(round.filter((q) => q.topic === "Съёмки")).toHaveLength(1);
      }
      used.push(...game.map((q) => q.id));
    }
    expect(new Set(used).size).toBe(260);
    expect(new Set(potter.map((q) => q.text)).size).toBe(260);
    expect(new Set(potter.map((q) => q.picture).filter(Boolean)).size).toBe(65);
    for (const topic of ["Книги", "Кино", "Сериал HBO", "Съёмки"])
      for (let round = 1; round <= 4; round++)
        for (let i = 0; i < 10; i++) expect(used).toContain(`potter:${topic}:${round}:${i}`);
  });
  it("до раскрытия передаём только вопрос, тему, варианты и картинку", () => {
    for (const q of potter) {
      const game: Saved = { name: "potter", list: [q], i: 0, phase: "ask", score: [0, 0] };
      const ask = viewGame(game);
      expect(ask).toMatchObject({ topic: q.topic, answer: null, note: null });
      expect(speech(game)?.startsWith(q.topic + ". ")).toBe(true);
      expect(!!ask.picture).toBe(q.kind.startsWith("Раунд 2"));
      if (q.kind.startsWith("Раунд 1")) {
        const choices = q.text.split("\n").slice(1);
        expect(choices).toHaveLength(3);
        expect(choices).toContain(q.answer);
        expect(speech(game)).not.toMatch(/ [123]\. /);
      }
      if (q.kind.startsWith("Раунд 4")) expect(["Верю!", "Не верю!"]).toContain(q.answer);
      game.phase = "answer";
      if (q.picture === "potter229.webp") {
        expect(viewGame(game).note).toContain("Kolin Toney, CC BY-SA 2.0");
        expect(speech(game)).toContain("«Узник Азкабана»");
        expect(speech(game)).not.toContain("Kolin Toney");
      }
      expect(viewGame(game)).toMatchObject({
        answer: q.answer,
        note: q.note,
        picture: ask.picture,
      });
    }
  });
});
