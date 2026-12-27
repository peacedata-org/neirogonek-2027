/** Связи двух песен по годам. Считает сервер, а не модель: она такое охотно выдумывает */
import { existsSync, readFileSync } from "node:fs";
import type { Song } from "../shared.ts";
import { ROOT } from "./root.ts";

type Years = Record<string, { born?: number; since?: number }>;
const FILE = `${ROOT}/artists.json`;
const YEARS = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, "utf8")) as Years) : {};

const inYears = (n: number) => {
  const [d, h] = [n % 10, n % 100];
  if (h > 10 && h < 20) return `${n} лет`;
  return `${n} ${d === 1 ? "год" : d > 1 && d < 5 ? "года" : "лет"}`;
};

export function ties(prev: Song, next: Song, years: Years = YEARS): string[] {
  const out: string[] = [];
  const [a, b] = [prev.year, next.year];
  if (a && b) {
    const gap = Math.abs(a - b);
    if (!gap) out.push(`обе песни одного года, ${a}`);
    else if (gap >= 25) out.push(`между песнями ${inYears(gap)}: прошлая ${a} года, следующая ${b}`);
  }
  for (const [song, other, which] of [
    [prev, next, "прошлая"],
    [next, prev, "следующая"],
  ] as const) {
    const { born, since } = years[other.artist] ?? {};
    const y = song.year;
    if (!y) continue;
    const when = `когда вышла ${which} (${y} год),`;
    // Без «родился» и «родилась»: пола в данных нет, а модель верит этой строке на слово
    if (born && y < born) out.push(`${when} исполнителя ${other.artist} ещё не было на свете: год рождения ${born}`);
    else if (born === y) out.push(`${when} это и год рождения исполнителя ${other.artist}`);
    else if (born && y - born <= 17) out.push(`${when} исполнителю ${other.artist} в тот год исполнилось ${y - born}`);
    if (since && y < since && since - y >= 5)
      out.push(`${when} группы ${other.artist} ещё не было, она появилась в ${since}`);
    else if (since === y) out.push(`${when} в том же году собралась группа ${other.artist}`);
  }
  return out;
}
