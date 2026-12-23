/** Кадры «Особого момента». Отдельно от правил: по ним же телефон показывает репетицию. */
import type { MomentKind, Slide } from "../../shared.ts";

export type Draft = {
  /** Любимый человек и автор */
  to: string;
  from: string;
  words: string;
  ask: string;
  /** «Наша песня» из каталога, null: без неё */
  song: string | null;
};
export const EMPTY: Draft = { to: "", from: "", words: "", ask: "", song: null };
export const SIZE = { name: 24, words: 300, ask: 80, lines: 6 };
export const ASK = "Давай поженимся?";

/** Единственный раз за вечер Аркадий серьёзен. Имён вслух не читает: ударение лучше доверить автору */
export const HOST =
  "Друзья, я много говорю, такая работа. Но сейчас главное скажут без меня. Немного тишины: передаю слово.";
export const JOY = "Будьте счастливы! Лучшие слова этого вечера прозвучали, и сказал их не я. Впервые этому рад.";

const letters = (text: string, max: number) => Array.from(text).slice(0, max).join("").trim();
const line = (x: unknown, max: number) =>
  typeof x === "string" ? letters(x.replace(/[\p{Cc}\s]+/gu, " ").trim(), max) : "";
/** Всё, что пришло с телефона, приводим к тому, что точно поместится на экран. */
export function clean(x: unknown): Draft {
  const d = (typeof x === "object" && x !== null ? x : {}) as Partial<Record<keyof Draft, unknown>>;
  const rows = (typeof d.words === "string" ? d.words.slice(0, 4 * SIZE.words) : "")
    .split("\n")
    .map((row) => line(row, SIZE.words))
    .filter(Boolean);
  const words = [...rows.slice(0, SIZE.lines - 1), rows.slice(SIZE.lines - 1).join(" ")].filter(Boolean).join("\n");
  return {
    to: line(d.to, SIZE.name),
    from: line(d.from, SIZE.name),
    words: letters(words, SIZE.words),
    ask: line(d.ask, SIZE.ask),
    song: typeof d.song === "string" && d.song && d.song.length <= 100 ? d.song : null,
  };
}
export const complete = (d: Draft) => !!d.to && !!d.from;

const kind = (kind: MomentKind, slide: Partial<Slide> = {}): Slide => ({ kind, tag: "", title: "", stay: 0, ...slide });

/** Дальше имени кадры сами не листаются: темп задаёт человек. */
export const slidesOf = (d: Draft): Slide[] => [
  kind("dark", { stay: 6 }),
  kind("host", { text: HOST, say: HOST, stay: 15 }),
  kind("name", { title: d.to }),
  ...(d.words ? [kind("words", { title: d.to, text: d.words })] : []),
  kind("ask", { title: d.ask || ASK }),
  kind("yes", { tag: "Поздравляем!", title: d.to, note: d.from, text: JOY, say: JOY, stay: 24 }),
];
