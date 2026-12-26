/** Связи двух песен по годам. Считает сервер, а не модель: она такое охотно выдумывает */
import { existsSync, readFileSync } from "node:fs";
import type { Song } from "../shared.ts";
import { ROOT } from "./root.ts";

type Years = Record<string, { born?: number; since?: number }>;
const FILE = `${ROOT}/artists.json`;
const YEARS = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, "utf8")) as Years) : {};

export function ties(prev: Song, next: Song, years: Years = YEARS): string[] {
  const out: string[] = [];
  const [a, b] = [prev.year, next.year];
  if (a && b) {
    const gap = Math.abs(a - b);
    if (!gap) out.push(`обе песни одного года, ${a}`);
    else if (gap >= 25) out.push(`между песнями ${gap} лет: прошлая ${a} года, следующая ${b}`);
  }
  for (const [song, other, which] of [
    [prev, next, "прошлая"],
    [next, prev, "следующая"],
  ] as const) {
    const { born, since } = years[other.artist] ?? {};
    const y = song.year;
    if (!y) continue;
    const when = `когда вышла ${which} (${y} год),`;
    if (born && y < born) out.push(`${when} ${other.artist} ещё не родился: это случится в ${born}`);
    else if (born === y) out.push(`${when} в том же году родился ${other.artist}`);
    else if (born && y - born <= 17) out.push(`${when} исполнителю ${other.artist} в тот год исполнилось ${y - born}`);
    if (since && y < since && since - y >= 5)
      out.push(`${when} группы ${other.artist} ещё не было, она появилась в ${since}`);
    else if (since === y) out.push(`${when} в том же году собралась группа ${other.artist}`);
  }
  return out;
}
