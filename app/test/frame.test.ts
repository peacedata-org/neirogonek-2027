import { describe, expect, it } from "vite-plus/test";
import { frame, framePools, previousFrames } from "../server/frames.ts";
import { makeQuiz, speech, viewGame, type Saved } from "../server/game.ts";
describe("Что за кадром?", () => {
  it("Аркадий представляет изображение и читает варианты без номеров", () => {
    for (const q of frame) {
      const g: Saved = { name: "frame", list: [q], i: 0, phase: "ask", score: [0, 0] };
      const ask = speech(g)!;
      expect(q.source).toBeTruthy();
      expect(ask.startsWith(q.source + ". ")).toBe(true);
      for (const line of q.text.split("\n").slice(1)) {
        expect(ask).toContain(line.slice(3));
        expect(ask).not.toContain(" " + line);
      }
      const answer = speech(g, 0, "answer")!;
      expect(answer.startsWith(q.answer.slice(3))).toBe(true);
      expect(ask + answer).not.toMatch(/\d/);
      expect(viewGame(g)).toMatchObject({ source: q.source, picture: q.picture, answer: null, note: null });
      expect(JSON.stringify(viewGame(g))).not.toContain(q.reveal!);
      g.phase = "answer";
      expect(viewGame(g)).toMatchObject({ picture: q.reveal, answer: q.answer, note: q.note });
    }
  });
  it("У каждого кадра свой вопрос, три варианта и две картинки", () => {
    expect(new Set(frame.map((q) => q.id)).size).toBe(20);
    const images = new Set<string>();
    const questions = new Set<string>();
    for (const q of frame) {
      const [title, ...options] = q.text.split("\n");
      expect(title).toMatch(/\?$/);
      expect(options.map((option) => option.slice(0, 3))).toEqual(["1. ", "2. ", "3. "]);
      expect(new Set(options.map((option) => option.slice(3))).size).toBe(3);
      expect(options).toContain(q.answer);
      expect(q.note).toBeTruthy();
      expect(q.picture).toMatch(/^frame\d+\.webp$/);
      expect(q.reveal).toBe(q.picture!.replace("frame", "scene"));
      images.add(q.picture!);
      images.add(q.reveal!);
      questions.add(title!);
    }
    expect(questions.size).toBe(frame.length);
    expect(images.size).toBe(frame.length * 2);
  });

  it("Что за кадром: две разные десятки, в каждой семь сцен из кино и мультфильмов и одно Простоквашино", () => {
    const quiz = makeQuiz([], new Map());
    const used: string[] = [];
    expect(framePools).toHaveLength(10);
    for (let round = 0; round < 2; round++) {
      const list = quiz("frame", used, Math.random);
      expect(list).toHaveLength(10);
      const picked = frame.filter((q) => list.includes(q));
      for (const pair of framePools) {
        expect(pair).toHaveLength(2);
        expect(pair.filter((q) => picked.includes(q))).toHaveLength(1);
      }
      expect(picked.filter((q) => q.genre === "movies" || q.genre === "cartoons")).toHaveLength(7);
      expect(picked.filter((q) => q.genre === "other")).toHaveLength(3);
      expect(picked.filter((q) => q.source?.includes("Простоквашино"))).toHaveLength(1);
      used.push(...list.map((q) => q.id));
    }
    expect(new Set(used).size).toBe(20);
    const third = quiz("frame", used, Math.random);
    expect(new Set(third.map((q) => q.id))).toEqual(new Set(used.slice(0, 10)));
  });

  it("В новом вечере после исчерпания банка не повторяется целая партия", () => {
    const quiz = makeQuiz([], new Map());
    const first = quiz("frame", [], Math.random).map((q) => q.id);
    const second = quiz("frame", first, Math.random).map((q) => q.id);
    const history = previousFrames([...first, "frame:129", "own:1", ...second]);
    const next = quiz("frame", history, Math.random).map((q) => q.id);
    expect(next.filter((id) => first.includes(id))).toHaveLength(5);
    expect(next.filter((id) => second.includes(id))).toHaveLength(5);
    expect(next.some((id) => second.slice(-5).includes(id))).toBe(false);
    const after = quiz("frame", [...history, ...next], Math.random);
    expect(after.every((q) => !next.includes(q.id))).toBe(true);
  });
});
