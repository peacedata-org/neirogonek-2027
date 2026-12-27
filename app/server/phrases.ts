/** Реплики, которые у всех комнат одинаковые. Их озвучивает заранее record.ts, и для них домашний компьютер не нужен. */
import { LESSONS } from "../lessons.ts";
import type { GameName, Song } from "../shared.ts";
import { TILES } from "../tiles.ts";
import { COUNTDOWN, type Question, type Quiz, reaction, type Saved, speech, verdict } from "./game.ts";
import { finals } from "./table.ts";
import { GRUMBLES } from "./gate.ts";
import { entrance, HELLOS, TIRED } from "./hello.ts";
import { mail } from "./letters.ts";
import { EVE_LINES } from "./parts/midnight-plan.ts";
import { HOST, JOY } from "./parts/moment-slides.ts";

const GAMES: GameName[] = TILES.flatMap((t) => (t.game ? [t.game] : []));

/** Играем, пока вопросы не кончатся. Место в игре важно: от него зависят запасные реплики. */
function everyQuestion(quiz: Quiz, name: GameName) {
  const used = new Set<string>();
  const found = new Map<string, { q: Question; i: number; first: boolean }>();
  for (let idle = 0; idle < 3;) {
    const before = found.size;
    const list = quiz(name, [...used], Math.random);
    list.forEach((q, i) => {
      used.add(q.id);
      const first = list[i - 1]?.kind !== q.kind;
      // Без своих реплик вопрос звучит по-разному на соседних местах, запоминаем оба
      const positions =
        name === "percent" ? [0, 1] : q.react || name !== "battle" ? [i] : [i - (i % 2), i - (i % 2) + 1];
      for (const at of positions) found.set(q.react ? q.id : `${q.id} ${at}`, { q, i: at, first });
    });
    idle = found.size === before ? idle + 1 : 0;
  }
  return [...found.values()];
}

/** songs: любая из них может открыть вечер, и после опенинга Аркадий назовёт её вслух */
export function phrases(quiz: Quiz, songs: Song[] = []): string[] {
  const out: (string | null | undefined)[] = [
    HOST,
    JOY,
    ...EVE_LINES,
    ...COUNTDOWN,
    ...HELLOS,
    ...TIRED,
    ...songs.map(entrance),
    ...mail(),
    ...Object.values(GRUMBLES).flat(),
  ];
  out.push(...TILES.map((t) => t.line), ...LESSONS.map((l) => l.say));
  for (const name of [...GAMES, "own" as const])
    for (const again of [0, 1, 2, 3])
      out.push(
        speech({
          name,
          list: [{ id: "", kind: "", text: "", answer: "" }],
          i: 0,
          phase: "rules",
          score: [0, 0],
          again,
        }),
      );
  for (const name of GAMES)
    for (const { q, i, first } of everyQuestion(quiz, name)) {
      const list: Question[] = [];
      list[i] = q;
      const g: Saved = { name, list, i, phase: "ask", score: [0, 0] };
      out.push(speech(g, i, "title"), speech(g, i, "answer"));
      if (name === "faces") out.push(speech(g, i, "pose"));
      out.push(speech(g, i, "ask"));
      if (!first && i) {
        list[i - 1] = q;
        out.push(speech(g, i, "ask"));
      }
      if (finals[g.name]) {
        out.push(speech(g, i, "end"));
        continue;
      }
      for (const team of [-1, 0, 1, 2] as const) out.push(reaction(g, team));
    }
  for (let a = 0; a <= 10; a++)
    for (let b = 0; b <= 10; b++) out.push(verdict({ name: "battle", list: [], i: 0, phase: "end", score: [a, b] }));
  return [...new Set(out.filter((x): x is string => !!x))];
}
