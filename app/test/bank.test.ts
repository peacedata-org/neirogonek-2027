import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vite-plus/test";
import { makeQuiz, sceneId, speech } from "../server/game.ts";
import { BROKEN, MOVIES, OFFICIAL, REBUS, REVIEWS } from "../server/questions.ts";
import { Show } from "../server/show.ts";
import type { GameName, Song, Tile } from "../shared.ts";

const film = MOVIES[0]![0];
const quiz = makeQuiz([], new Map(), (name) => (name === film ? "1" : null));

/** Слова ответа, по которым его узнают: без коротких и без окончаний */
const roots = (text: string) => (text.toLowerCase().match(/[а-яё]{4,}/g) ?? []).map((w) => w.slice(0, 5));

describe("банк вопросов", () => {
  it("фильмов 160, во всех остальных рубриках не меньше 101, повторов нет", () => {
    expect(MOVIES.length).toBe(160);
    for (const list of [REVIEWS, OFFICIAL, BROKEN, REBUS]) expect(list.length).toBeGreaterThanOrEqual(101);
    for (const list of [MOVIES, REVIEWS, OFFICIAL, BROKEN, REBUS]) {
      expect(new Set(list.map(([answer]) => answer)).size).toBe(list.length);
      expect(new Set(list.map(([, text]) => text)).size).toBe(list.length);
    }
  });

  it("загадка не проговаривается", () => {
    const told = [...MOVIES, ...REVIEWS, ...OFFICIAL].filter(([answer, text]) => {
      const heard = new Set(roots(text));
      return roots(answer).some((w) => heard.has(w));
    });
    expect(told.map(([answer]) => answer)).toEqual([]);
  });
});

describe("комната помнит вопросы", () => {
  const song = { id: "1", artist: "А", title: "Б", year: null, group: null, must: false };
  const songs: Song[] = [{ ...song, clip: "нет", shift: 0, words: false, gain: 1 }];
  const tiles = (["movies", "reviews"] as const).map((game): Tile => ({
    name: game,
    about: "",
    icon: "",
    line: "",
    game,
  }));
  const show = () => new Show(songs, tiles, {}, Math.random, quiz);
  const play = (s: Show, name: GameName) => {
    s.do({ a: "menu" });
    s.s.sel = tiles.findIndex((t) => t.game === name);
    s.do({ a: "ok" });
    const ids = s.s.game!.list.map((q) => q.id);
    // Доиграли до итогов: в следующий раз будут новые вопросы
    s.s.game!.phase = "end";
    s.do({ a: "stop" });
    return ids;
  };

  it.each([
    ["movies", 160],
    ["reviews", 101],
  ] as const)("%s: пока новые есть, повторов нет", (name, size) => {
    const s = show();
    const rounds = Math.floor(size / 8);
    const seen = Array.from({ length: rounds }, () => play(s, name)).flat();
    expect(new Set(seen).size).toBe(rounds * 8);
  });

  it("новые кончились: возвращаются самые давние, любые 12 раундов подряд без повторов", () => {
    const s = show();
    const rounds = Array.from({ length: 40 }, () => play(s, "reviews"));
    for (let i = 0; i + 12 <= rounds.length; i++) {
      expect(new Set(rounds.slice(i, i + 12).flat()).size).toBe(96);
    }
  });

  it("другие игры память не вытесняют", () => {
    const s = show();
    const first = play(s, "movies");
    for (let i = 0; i < 40; i++) play(s, "reviews");
    const next = Array.from({ length: 19 }, () => play(s, "movies")).flat();
    expect(next.filter((id) => first.includes(id))).toEqual([]);
  });
});

describe("отрывок из фильма", () => {
  const all = Array.from({ length: 20 }).reduce<ReturnType<typeof quiz>>(
    (seen) => [
      ...seen,
      ...quiz(
        "movies",
        seen.map((q) => q.id),
        Math.random,
      ),
    ],
    [],
  );

  it("есть только там, где лежит файл, а до ответа о нём не сказано", () => {
    expect(all.filter((q) => q.open).map((q) => q.answer)).toEqual([film]);
    const q = all.find((x) => x.answer === film)!;
    expect([q.open!.clip, q.ask]).toEqual([sceneId(film), undefined]);
  });

  it("ответ Аркадий всё равно называет", () => {
    const list = [all.find((x) => x.answer === film)!];
    expect(speech({ name: "movies", list, i: 0, phase: "answer", score: [0, 0] })).toContain(film.replace(/!$/, ""));
  });

  it("tools/kino/cut.py называет файл так же", () => {
    const code = "import sys; sys.dont_write_bytecode = True; import cut; print(cut.name(sys.argv[1]))";
    const env = { ...process.env, PYTHONPATH: `${import.meta.dirname}/../../tools/kino` };
    expect(execFileSync("python3", ["-c", code, film], { env, encoding: "utf8" }).trim()).toBe(sceneId(film));
  });
});
