/** Запись к полуночи: её кладут в data/midnight уже во время эфира, поэтому перечитываем сами, без перезапуска. */
import { existsSync, readFileSync, statSync } from "node:fs";
import type { Country, Rec } from "./parts/midnight-plan.ts";

const number = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x > 0;
/** Кривое описание хуже, чем никакого: с ним куранты пробьют не вовремя */
export function readRec(text: string): Rec | null {
  try {
    const r = JSON.parse(text) as Rec;
    const sane = /^[\w-]{11}$/.test(r.id) && [r.year, r.size, r.mark, r.end, r.gain].every(number);
    return sane && r.mark < r.end && r.end <= 1800 && r.gain <= 1 ? r : null;
  } catch {
    return null;
  }
}

export class Midnight {
  private seen = new Map<string, { at: number; rec: Rec | null }>();

  constructor(private data: string) {}

  private read(name: string): Rec | null {
    const file = `${this.data}/midnight/${name}.json`;
    const at = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
    if (!at) return null;
    let old = this.seen.get(name);
    if (old?.at !== at) this.seen.set(name, (old = { at, rec: readRec(readFileSync(file, "utf8")) }));
    const { rec } = old;
    return rec && existsSync(`${this.data}/clips/${rec.id}.mp4`) ? rec : null;
  }
  /** Настоящая запись этого года */
  real(year: number, country: Country = "ru") {
    const rec = this.read(country === "ru" ? "current" : "current-" + country);
    return rec && !rec.test && rec.year === year ? rec : null;
  }
  /** Для репетиции годится и заглушка */
  any(country: Country = "ru") {
    const suffix = country === "ru" ? "" : "-" + country;
    return this.read("current" + suffix) ?? this.read("test" + suffix);
  }
}
