import { describe, expect, it } from "vite-plus/test";
import { ADS, ECHOES, frame, MIX, previousFrames } from "../server/frames.ts";
import { makeQuiz, opening, reaction, sceneId, speech, viewGame, type Saved } from "../server/game.ts";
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
    expect(new Set(frame.map((q) => q.id)).size).toBe(frame.length);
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

  const quiz = makeQuiz([], new Map());
  const deal = (used: string[]) => {
    const ids = new Set(quiz("frame", used, Math.random).map((q) => q.id));
    return frame.filter((q) => ids.has(q.id));
  };
  const ids = (list: { id: string }[]) => list.map((q) => q.id);

  it("В десятке поровну из каждого жанра, рекламная пауза посередине, про один фильм дважды не спрашиваем", () => {
    expect(MIX.reduce((sum, [, n]) => sum + n, 0)).toBe(10);
    for (let round = 0; round < 200; round++) {
      const used = ids(frame).filter(() => Math.random() < round / 200);
      const list = quiz("frame", used, Math.random);
      expect(new Set(ids(list)).size).toBe(10);
      expect(list.map((q) => q.kind === ADS)).toEqual(list.map((_, i) => i === 4 || i === 5));
      expect(list.map((_, i) => opening({ list }, i) === "title")).toEqual(list.map((_, i) => i === 4));
      const picked = frame.filter((q) => ids(list).includes(q.id));
      for (const [genre, n] of MIX) expect(picked.filter((q) => q.genre === genre)).toHaveLength(n);
      for (const x of ["Простоквашино", "Один дома", "Гарри Поттер", "Старые песни", "Ералаш"])
        expect(picked.filter((q) => q.source?.includes(x)).length).toBeLessThan(2);
    }
  });

  it("Переклички идут по порядку: сначала маленький Кевин, потом взрослый. Хотя бы одна есть в каждой первой игре", () => {
    for (let round = 0; round < 1000; round++) {
      const list = ids(quiz("frame", [], Math.random));
      const pairs = ECHOES.map((pair) => pair.map((q) => list.indexOf(q.id))).filter((pair) => !pair.includes(-1));
      expect(pairs.length).toBeGreaterThan(0);
      for (const [first, second] of pairs) expect(first).toBeLessThan(second!);
    }
  });

  it("Пока у жанра есть новые вопросы, старые не повторяются, а потом прошлая игра целиком не вернётся", () => {
    const used: string[] = [];
    let last: string[] = [];
    for (let round = 0; round < 40; round++) {
      const picked = deal(used);
      for (const [genre, n] of MIX) {
        const pool = frame.filter((q) => q.genre === genre);
        const fresh = pool.filter((q) => !used.includes(q.id));
        const old = picked.filter((q) => q.genre === genre && used.includes(q.id));
        // Последние новые могут быть про один и тот же фильм: тогда один старый вопрос допустим
        expect(old.length).toBeLessThanOrEqual(Math.max(0, n - fresh.length) + (fresh.length < n + 3 ? 1 : 0));
      }
      if (last.length) expect(ids(picked).filter((id) => last.includes(id)).length).toBeLessThan(4);
      last = ids(picked);
      used.push(...last);
    }
  });

  it("В новый вечер на том же телевизоре переходят только номера кадров", () => {
    const first = ids(deal([]));
    expect(previousFrames([...first, "frame:129", "own:1", "Ребус:7"])).toEqual(first);
    expect(ids(deal(previousFrames(first))).filter((id) => first.includes(id))).toEqual([]);
  });

  it("Реклама с роликом идёт первой, без ролика только потом, и ни одна не повторяется", () => {
    const ready = ["реклама 05", "реклама 26", "реклама 36", "реклама 76"];
    const some = makeQuiz([], new Map(), (film) => (ready.includes(film) ? "1" : null));
    for (let round = 0; round < 100; round++) {
      const used: string[] = [];
      const clips: number[] = [];
      for (let game = 0; game < 9; game++) {
        const list = some("frame", used, Math.random);
        const ads = list.filter((q) => q.kind === ADS);
        expect(ads.filter((q) => used.includes(q.id))).toEqual([]);
        clips.push(ads.filter((q) => q.open).length);
        used.push(...ids(list));
      }
      expect(clips).toEqual([2, 2, 0, 0, 0, 0, 0, 0, 0]);
    }
  });

  it("После рекламы играет сам ролик: Аркадий молчит, шутит уже после него. Ролика нет: говорит сразу", () => {
    const ads = frame.filter((q) => q.kind === ADS);
    expect(new Set(ads.map((q) => q.film)).size).toBe(ads.length);
    const full = makeQuiz([], new Map(), () => "7");
    const list = full("frame", [], Math.random);
    list.forEach((q, i) => {
      const g: Saved = { name: "frame", list, i, phase: "ask", score: [0, 0] };
      expect(viewGame(g).media).toBeNull();
      g.phase = "answer";
      const { media, picture } = viewGame(g);
      expect(picture).toBe(q.reveal);
      if (q.kind !== ADS) {
        expect(media).toBeNull();
        expect(reaction(g, 0)).toBe("Очко команде «Оливье»!");
        return;
      }
      expect(media).toEqual({ clip: sceneId(q.film!), at: 0, gain: 1, mute: false, v: "7" });
      expect(speech(g)).toBeNull();
      expect(reaction(g, -1)).toBe(`Счёт остаётся прежним. ${q.note}`);
      expect(speech(g, i, "title")).toMatch(/[Рр]еклам|ролик/);
      // Очко дали посреди ролика: он уходит, чтобы не звучать вместе с Аркадием
      g.phase = "react";
      expect(viewGame(g)).toMatchObject({ media: null, picture: q.reveal });
      g.phase = "title";
      expect(viewGame(g)).toMatchObject({ kind: ADS, picture: null, answer: null, media: null });
      expect(JSON.stringify(viewGame(g))).not.toContain(q.source!);
    });
  });
});
