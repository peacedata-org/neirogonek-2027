import { expect, it } from "vite-plus/test";
import { makeQuiz, reaction, type Saved, speech } from "../server/game.ts";
import { phrases } from "../server/phrases.ts";

const songs = Array.from({ length: 12 }, (_, i) => ({
  id: `s${i}`,
  artist: `Певец ${i}`,
  title: `Песня ${i}`,
  year: null,
  group: null,
  must: false,
  clip: `clip${i}`,
  shift: 0,
  words: true,
  gain: 1,
}));

it("всё, что Аркадий говорит в играх, озвучено заранее", () => {
  const quiz = makeQuiz(songs, new Map());
  const ready = new Set(phrases(quiz));
  const missing: string[] = [];
  for (let round = 0; round < 30; round++)
    for (const name of ["battle", "reviews", "movies", "art", "frame", "potter", "percent", "world", "fib"] as const) {
      const g: Saved = { name, list: quiz(name, [], Math.random), i: 0, phase: "ask", score: [0, 0] };
      for (g.i = 0; g.i < g.list.length; g.i++) {
        const said = [
          ...(["title", "ask", "answer"] as const).map((phase) => speech(g, g.i, phase)),
          ...([-1, 0, 1, 2] as const).map((team) => reaction(g, team)),
        ];
        missing.push(...said.filter((x): x is string => !!x && !ready.has(x)));
      }
    }
  expect(missing).toEqual([]);
});
