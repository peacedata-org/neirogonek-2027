/** Песни, которые почти все переключают, сами уходят ближе к концу очереди. Решаем раз в день по последней неделе:
 *  отодвинутая звучит редко, старые пропуски выпадают из счёта, и у неё снова есть шанс */
import { DAY, dayOf } from "../day.ts";
import type { Song } from "../shared.ts";
import { type Pulse, type Row, SPAN } from "./pulse.ts";
import { festive } from "./taste.ts";

/** Сегодня и шесть суток до него, как «7 дней» на странице хозяина */
const WEEK = 7;
/** Показов меньше: столько пропусков набегает случайно, гости и любимые песни переключают через одну */
const ENOUGH = 10;
const SHARE = 0.8;

/** Кого пропускают. Смены в туториале не в счёт, как и на странице хозяина */
export function dull(rows: Row[]): Set<string> {
  const songs = new Map<string, { played: number; skipped: number }>();
  for (const { name, sum } of rows) {
    const at = name.indexOf(":");
    const id = name.slice(at + 1);
    const s = songs.get(id) ?? { played: 0, skipped: 0 };
    songs.set(id, s);
    if (name.startsWith("song:")) s.played += sum;
    if (name.startsWith("lessonSkip:")) s.played -= sum;
    if (name.startsWith("skip:")) s.skipped += sum;
  }
  return new Set([...songs].filter(([, s]) => s.played >= ENOUGH && s.skipped / s.played >= SHARE).map(([id]) => id));
}

/** Помечает песни, порядок по пометке складывает makeOrder. Новогодние не трогаем: ради них и собрались */
export function sift(songs: Song[], pulse: Pick<Pulse, "read">, now = Date.now()) {
  const found = dull(pulse.read(SPAN.day, dayOf(now) - (WEEK - 1) * DAY, ["song:", "skip:", "lessonSkip:"]));
  for (const s of songs) s.dull = found.has(s.id) && !festive(s);
}
