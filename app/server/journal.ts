/** Журнал: одинаковые записи сворачиваются в одну со счётчиком. Чужого в нём нет: ссылки, ключи и тексты вырезаем. */
import { createHash } from "node:crypto";
import { pulse } from "./pulse.ts";

export type Level = "error" | "warn" | "info";
export type Entry = {
  key: string;
  level: Level;
  /** Откуда: сервер, голос, клипы, телевизор */
  source: string;
  text: string;
  /** Файл и строка, браузер */
  place: string;
  n: number;
  first: number;
  last: number;
  version: string;
};
export type Shelf = { put(list: Entry[]): void; list(): Entry[] };

/** Пометка к ошибке со страницы. С ней и без неё это разные записи: беда за VPN часто не наша */
export const FAR = "датацентр или VPN";
const FRESH = 300; // новых разных записей между двумя сохранениями
/** Убирает всё, что могло прийти от гостя: ссылки, адреса, номера, ключи. guest: ошибка из браузера, там и русские слова чужие */
export function clean(text: string, guest = false) {
  let x = text
    .replace(/\b(?:https?|wss?|blob|data|file):\S+/gi, "[ссылка]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[почта]")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "[адрес]")
    .replace(/(?<![\w:])(?=[\da-f:]*::|(?:[\da-f]{1,4}:){7})[\da-f:]{3,39}(?![\w:])/gi, "[адрес]") // IPv6
    .replace(/(\[\w+(?::\w+)?\]) [^\s:]+:/g, "$1") // yt-dlp пишет номер ролика после названия площадки
    .replace(/\/(?:[\w.@-]+\/)*[\w.@-]+/g, (path) => path.split("/").pop()!)
    .replace(/\b(?=\w*\d)(?=\w*[a-z])[\w-]{11,}/gi, "[номер]")
    .replace(/[\w-]{24,}/g, (x) => (/^[A-Z_]+$/.test(x) ? x : "[номер]")) // DEMUXER_ERROR_COULD_NOT_OPEN это не ключ
    .replace(/\d{4,}/g, "#");
  if (guest) x = x.replace(/(["'`«])[^"'`»]*(["'`»])/g, "$1…$2").replace(/[а-яё][а-яё\s,.!?-]*/gi, "…");
  return x.replace(/\s+/g, " ").trim().slice(0, 300);
}

export class Journal {
  private fresh = new Map<string, Entry>();
  private shelf: Shelf | null = null;
  version = "";
  /** Растёт с каждой записью: по нему видно, что журнал пора показать заново */
  turn = 0;

  constructor(private clock: () => number = Date.now) {}
  open(shelf: Shelf, version: string) {
    this.shelf = shelf;
    this.version = version;
  }

  /** own: слова самого сервера, встают впереди и не вырезаются. same: что считать одной записью вместо текста */
  note(level: Level, source: string, what: unknown, place = "", guest = false, own = "", same = "") {
    this.turn++;
    try {
      const said = clean(what instanceof Error ? `${what.name}: ${what.message}` : String(what), guest) || "без текста";
      const text = own ? `${own}: ${said}` : said;
      const at = this.clock();
      const where = place.slice(0, 120);
      const key = createHash("sha256")
        .update(
          [
            level,
            source,
            same || text.replace(/\d+/g, "#"),
            where.replace(/, .*/, ""),
            ...(where.endsWith(FAR) ? [FAR] : []),
          ].join("\n"),
        )
        .digest("hex")
        .slice(0, 16);
      pulse.count(`log:${level}`);
      const old = this.fresh.get(key);
      if (old) Object.assign(old, { n: old.n + 1, last: at, text, place: where, version: this.version });
      else if (this.fresh.size < FRESH)
        this.fresh.set(key, {
          key,
          level,
          source,
          text,
          place: where,
          n: 1,
          first: at,
          last: at,
          version: this.version,
        });
    } catch {
      // журнал не важнее эфира
    }
  }
  flush = () => {
    if (!this.shelf || !this.fresh.size) return;
    try {
      this.shelf.put([...this.fresh.values()]);
      this.fresh.clear();
    } catch (e) {
      console.log("Журнал не пишется:", e instanceof Error ? e.message : e);
    }
  };
  list({ q = "", level = "" } = {}) {
    this.flush();
    let all = [...this.fresh.values()];
    try {
      if (!all.length) all = this.shelf?.list() ?? [];
    } catch {
      // покажем хотя бы то, что в памяти
    }
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return all
      .filter((x) => !level || x.level === level)
      .filter((x) => {
        const line = `${x.source} ${x.text} ${x.place} ${x.version}`.toLowerCase();
        return words.every((w) => line.includes(w));
      })
      .sort((a, b) => b.last - a.last)
      .slice(0, 200);
  }
}
export const journal = new Journal();

/** Первая строка стека из нашего кода: файл и строка */
export const placeOf = (e: unknown) =>
  (e instanceof Error && /([\w.-]+\.(?:ts|js):\d+)/.exec(e.stack?.split("\n").slice(1).join("\n") ?? "")?.[1]) || "";
