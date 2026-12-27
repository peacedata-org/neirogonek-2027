import { describe, expect, it } from "vite-plus/test";
import { framePools } from "../server/frames.ts";
import { makeQuiz, speech, type Saved } from "../server/game.ts";
import { Show } from "../server/show.ts";
import { RULES } from "../server/rules.ts";
import type { Song } from "../shared.ts";
import { menuPage, TILES } from "../tiles.ts";
const song: Song = {
  id: "test",
  title: "",
  artist: "",
  year: null,
  group: null,
  must: true,
  clip: "a",
  words: false,
  shift: 0,
  gain: 1,
};
const make = () => new Show([song], TILES, { on: true, mode: "menu" }, () => 0.5, makeQuiz([], new Map()));
describe("Игры за столом", () => {
  it("Аркадий представляет изображение и читает варианты без номеров", () => {
    for (const q of Object.values(framePools).flat()) {
      const g: Saved = { name: "frame", list: [q], i: 0, phase: "ask", score: [0, 0] };
      const ask = speech(g)!;
      expect(q.source).toBeTruthy();
      expect(ask.startsWith(q.source + ". ")).toBe(true);
      for (const line of q.text.split("\n").slice(1)) {
        expect(ask).toContain(line.slice(3));
        expect(ask).not.toContain(" " + line);
      }
      expect(speech(g, 0, "answer")!.startsWith(q.answer.slice(3))).toBe(true);
      if (q.id === "frame:27") expect(ask).toContain("Картина Питера Брейгеля Старшего «Охотники на снегу».");
    }
  });
  it("В каждой десятке по три фильма и мультфильма, все разгадки доступны", () => {
    const quiz = makeQuiz([], new Map());
    const used: string[] = [];
    const images = new Set<string>();
    const questions = new Set<string>();
    for (let round = 0; round < 24; round++) {
      const list = quiz("frame", used, Math.random);
      expect(list).toHaveLength(10);
      for (const pool of Object.values(framePools)) {
        const picked = list.filter((q) => pool.includes(q));
        expect(picked).toHaveLength(pool === framePools.other ? 4 : 3);
        const unseen = pool.filter((q) => !used.includes(q.id));
        expect(picked.filter((q) => unseen.includes(q))).toHaveLength(Math.min(unseen.length, picked.length));
      }
      for (const q of list) {
        const [title, ...options] = q.text.split("\n");
        expect(title).toMatch(/\?$/);
        expect(options).toHaveLength(3);
        expect(new Set(options.map((option) => option.slice(3))).size).toBe(3);
        expect(options).toContain(q.answer);
        expect(q.note).toBeTruthy();
        expect(q.picture).toMatch(/^frame\d+\.webp$/);
        expect(q.reveal).toBe(q.picture!.replace("frame", "scene"));
        images.add(q.picture!);
        images.add(q.reveal!);
        questions.add(title!);
        used.push(q.id);
      }
    }
    expect(framePools.movies).toHaveLength(41);
    expect(framePools.cartoons).toHaveLength(36);
    expect(framePools.other).toHaveLength(75);
    const total = Object.values(framePools).flat().length;
    expect(new Set(used).size).toBe(total);
    expect(questions.size).toBe(total);
    expect(images.size).toBe(total * 2);
  });

  it("После перезапуска снятый кадр заменяется без потери счёта и повторов", () => {
    const s = make();
    s.do({ a: "tile", x: TILES.findIndex((t) => t.game === "frame") });
    const g = s.s.game!;
    g.i = g.list.findIndex((q) => framePools.cartoons.includes(q));
    g.phase = "answer";
    g.score = [2, 1];
    g.list[g.i] = { ...g.list[g.i]!, id: "frame:166", picture: "frame187.webp" };
    const restored = new Show([song], TILES, s.s, () => 0.5, makeQuiz([], new Map()));
    const game = restored.s.game!;
    expect(game.score).toEqual([2, 1]);
    expect(game.phase).toBe("ask");
    expect(framePools.cartoons).toContain(game.list[game.i]);
    expect(restored.s.used).toContain(game.list[game.i]!.id);
    expect(new Set(game.list.map((q) => q.id)).size).toBe(10);
  });

  it("Гарри Поттер: восемь партий без повторов, в каждом формате все темы", () => {
    const quiz = makeQuiz([], new Map());
    const used: string[] = [];
    const questions = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const list = quiz("potter", used, Math.random);
      expect(list).toHaveLength(20);
      for (let n = 0; n < 4; n++) {
        const round = list.slice(n * 5, n * 5 + 5);
        expect(new Set(round.map((q) => q.topic))).toEqual(new Set(["Книги", "Кино", "Сериал HBO", "Съёмки"]));
        expect(round.filter((q) => q.picture)).toHaveLength(n === 1 ? 5 : 0);
        expect(round.filter((q) => !q.picture && !q.text.includes("\n"))).toHaveLength(n === 2 ? 5 : 0);
        expect(round.filter((q) => q.text.startsWith("Верю или не верю?"))).toHaveLength(n === 3 ? 5 : 0);
        expect(round.filter((q) => q.text.includes("\n1. "))).toHaveLength(n === 0 ? 5 : 0);
        for (const q of round) {
          expect(q.kind).toContain("Раунд " + (n + 1));
          expect(q.note).toBeTruthy();
          expect(q.answer).toBeTruthy();
          if (q.text.includes("\n1. ")) expect(q.text.split("\n").slice(1)).toContain(q.answer);
          used.push(q.id);
          questions.add(q.text.split("\n1. ")[0]!);
        }
      }
    }
    expect(new Set(used).size).toBe(160);
    expect(questions.size).toBe(160);
  });

  for (const name of ["percent", "world", "fib"] as const) {
    it(name + " — 100 заданий за 10 партий без повторов", () => {
      const quiz = makeQuiz([], new Map());
      const used: string[] = [];
      const prompts = new Set<string>();
      const images = new Set<string>();
      for (let i = 0; i < 10; i++) {
        const party = quiz(name, used, Math.random);
        expect(party).toHaveLength(10);
        for (const q of party) {
          used.push(q.id);
          prompts.add(q.text.split("\n1.")[0]!);
          if (q.picture) images.add(q.picture);
          expect(q.answer && q.note).toBeTruthy();
          if (name === "world" && !q.text.startsWith("Верю")) expect(q.text.split("\n").slice(1)).toContain(q.answer);
          if (name === "fib") expect(q.text.split("\n")).toHaveLength(3);
          if (name === "percent") {
            expect(q.text).not.toMatch(/США|20\d\d|Pew/);
            expect(q.answer).toMatch(/^(100|[1-9]?\d)%$/);
            expect(q.note).toMatch(/^Опрос в США, Pew Research Center, 20\d\d$/);
          }
        }
      }
      expect(new Set(used).size).toBe(100);
      expect(prompts.size).toBe(100);
      expect(images.size).toBe(name === "world" ? 100 : 0);
      expect(quiz(name, used, Math.random).map((q) => q.id)).toEqual(used.slice(0, 10));
    });
  }
  for (const [k, t] of TILES.entries()) {
    if (k < 9) continue;
    it(t.name, () => {
      const s = make();
      const act = (a: string) => expect(s.do({ a })).toBe(true);
      expect(s.do({ a: "tile", x: k })).toBe(true);
      const view = () => s.view().game!;
      const game = s.s.game!;
      expect(RULES[game.name].title).toBe(t.name);
      expect(view().phase).toBe("rules");
      expect(!!view().casual).toBe(menuPage(k) === 2);
      expect(game.list.length).toBeGreaterThanOrEqual(4);
      expect(new Set(game.list.map((q) => q.id)).size).toBe(game.list.length);
      const expected = [0, 0];
      act("ok");
      for (const [i, q] of game.list.entries()) {
        expect(view().step).toBe(i);
        if (t.game === "faces") {
          expect(view().phase).toBe("pose");
          expect(s.script).toBeTruthy();
          expect(q.pose).toBe(q.answer.slice(3));
          expect(JSON.stringify(view())).not.toContain(q.pose!);
          expect(s.script).not.toContain(q.pose!);
          act("open");
          expect(view().text.split("\n")).toHaveLength(3);
          expect(view().text.split("\n")).toContain(q.answer);
        }
        expect(view().phase).toBe("ask");
        expect(view().answer).toBeNull();
        expect(view().note).toBeNull();
        if (t.game === "frame") {
          expect(view().picture).toBe(q.picture);
          const [question, ...options] = view().text.split("\n");
          expect(question).toMatch(/\?$/);
          expect(options).toHaveLength(3);
          expect(options).toContain(q.answer);
          expect(JSON.stringify(view())).not.toContain(q.reveal!);
        }
        if (t.game === "percent") {
          expect(q.text).not.toMatch(/США|20\d\d|Pew/);
          expect(q.note).toMatch(/^Опрос в США, Pew Research Center, 20\d\d$/);
        }
        if (t.game === "who") {
          expect(view().cue).toBeUndefined();
          expect(s.script).toBe(q.text);
          for (const cue of ["3", "2", "1", "Показывайте!"]) {
            expect(s.do({ a: "open" })).toBe(false);
            expect(s.autoAdvance()).toBe(true);
            expect(view().cue).toBe(cue);
            expect(view().answer).toBeNull();
          }
          expect(s.autoAdvance()).toBe(true);
          expect(view().text).toBe(q.lead);
          expect(s.script).toContain(view().text);
          expect(s.script).toContain(q.answer);
          expect(view().cue).toBeUndefined();
        } else act("open");
        if (q.answer) {
          expect(view().answer).toBe(q.answer);
          if (view().casual) {
            expect(s.do({ a: "score", x: 1 })).toBe(false);
          } else {
            if (t.game === "frame") expect(view().picture).toBe(q.reveal);
            // Чётный вопрос угадали обе: стрелкой вверх или кнопкой «Все»
            const both = i % 2;
            expected[0]!++;
            expected[1]! += both;
            if (!both) act("left");
            else if (i % 4 === 1) act("up");
            else expect(s.do({ a: "score", x: 2 })).toBe(true);
            expect(view().score).toEqual(expected);
            expect(view().phase).toBe("react");
            if (both) expect(view().note).toContain("обеим командам");
          }
          act("open");
        }
      }
      expect(view().phase).toBe("end");
      expect(view().score).toEqual(expected);
      act("ok");
      expect(s.s.mode).toBe("clip");
    });
  }
  it("стрелки идут по сетке без пропуска между группами игр", () => {
    const s = make();
    s.s.sel = TILES.findIndex((t) => t.game === "potter");
    for (const [a, game] of [
      ["right", "minority"],
      ["down", "faces"],
      ["left", "fingers"],
      ["up", "potter"],
      ["up", "world"],
    ] as const) {
      expect(s.do({ a })).toBe(true);
      expect(TILES[s.s.sel]?.game).toBe(game);
    }
  });
  it("обе команды правы: в правилах очко обеим, а не ничья", () => {
    for (const name of ["frame", "world", "percent", "fib"] as const) {
      expect(RULES[name].say).toContain("очко обеим");
      expect(RULES[name].say + RULES[name].text).not.toMatch(/ничь/i);
    }
  });
  it("про опросы в США сказано ещё в правилах", () => {
    expect(RULES.percent.say).toContain("США");
    expect(RULES.percent.text).toContain("США");
  });
  it("десять историй на две руки, после пятой досрочного финала нет", () => {
    const s = make();
    s.do({ a: "tile", x: TILES.findIndex((t) => t.game === "fingers") });
    for (let i = 0; i < 10; i++) {
      s.do({ a: "ok" });
      expect(s.view().game).toMatchObject({ step: i, phase: "ask", total: 10 });
      expect(s.do({ a: "up" })).toBe(false);
    }
    s.do({ a: "open" });
    expect(s.view().game?.text).toBe("Человек, который умеет жить");
  });
  it("Кто из нас: десять партий без повторов вопросов, подводок и званий", () => {
    const quiz = makeQuiz([], new Map());
    const used: string[] = [];
    const cards = Array.from({ length: 10 }, () => {
      const round = quiz("who", used, Math.random);
      expect(round).toHaveLength(8);
      used.push(...round.map((q) => q.id));
      return round;
    }).flat();
    for (const key of ["text", "lead", "answer"] as const) {
      expect(new Set(cards.map((q) => q[key])).size).toBe(80);
    }
  });
});
