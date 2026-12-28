/** Где лежат счётчики и журнал: таблицы pulse_* в data/show.db. Старое сворачивается, у базы есть предел. */
import { Database } from "bun:sqlite";
import type { Entry, Shelf } from "./journal.ts";
import type { Link, LinkShelf } from "./tags.ts";
import { DAY, HOUR, KEEP, type Mark, type Row, SPAN, type Span, type Store } from "./pulse.ts";

/** Комната живёт трое суток, дольше помнить её незачем */
const MARKS = 4 * DAY;
const LOGS = { days: 30, rows: 1000 };
/** Выше первого удаляем старое, выше второго база не пишет совсем */
const SIZE = { soft: 40e6, hard: 64e6 };

export class Shelves implements Store, Shelf, LinkShelf {
  private db: Database;
  private swept = 0;

  constructor(
    path: string,
    private size = SIZE,
    private clock: () => number = Date.now,
  ) {
    this.db = new Database(path, { create: true });
    this.db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 1000;
      CREATE TABLE IF NOT EXISTS pulse_cells (span INTEGER, at INTEGER, name TEXT, sum REAL, n INTEGER, max REAL,
        PRIMARY KEY (span, at, name)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS pulse_marks (id TEXT PRIMARY KEY, at INTEGER, seen INTEGER, kind TEXT, steps TEXT, minutes INTEGER) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS pulse_log (key TEXT PRIMARY KEY, level TEXT, source TEXT, text TEXT, place TEXT, n INTEGER,
        first INTEGER, last INTEGER, version TEXT) WITHOUT ROWID;
      -- Метка вечера лежит отдельно: прежние таблицы не меняются, и прежний код с этой базой тоже работает
      CREATE TABLE IF NOT EXISTS pulse_tags (id TEXT PRIMARY KEY, tag TEXT) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS pulse_starts (id TEXT PRIMARY KEY, firstSong TEXT, firstAt INTEGER, firstN INTEGER) WITHOUT ROWID;
      -- Прожила полдня 25 декабря, пока просмотры считали по вечерам
      DROP TABLE IF EXISTS pulse_today;
      CREATE TABLE IF NOT EXISTS pulse_links (tag TEXT PRIMARY KEY, name TEXT, at INTEGER) WITHOUT ROWID;`);
    const { page_size: page } = this.db.query<{ page_size: number }, []>("PRAGMA page_size").get()!;
    this.db.exec(`PRAGMA max_page_count = ${Math.ceil(this.size.hard / page)}`);
  }

  /** Сколько места занято внутри файла, без пустых страниц */
  bytes() {
    const one = (name: string) =>
      Object.values(this.db.query<Record<string, number>, []>(`PRAGMA ${name}`).get() ?? {})[0] ?? 0;
    return (one("page_count") - one("freelist_count")) * one("page_size");
  }

  add(rows: Row[], marks: Mark[]) {
    this.db.transaction(() => {
      const cell = this.db.query(`INSERT INTO pulse_cells VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET
        sum = sum + excluded.sum, n = n + excluded.n, max = max(max, excluded.max)`);
      for (const r of rows) cell.run(r.span, r.at, r.name, r.sum, r.n, r.max);
      const mark = this.db.query("INSERT OR REPLACE INTO pulse_marks VALUES (?, ?, ?, ?, ?, ?)");
      const tag = this.db.query("INSERT OR REPLACE INTO pulse_tags VALUES (?, ?)");
      const start = this.db.query("INSERT OR REPLACE INTO pulse_starts VALUES (?, ?, ?, ?)");
      for (const m of marks) {
        mark.run(m.id, m.at, m.seen, m.kind, m.steps, m.minutes);
        if (m.tag) tag.run(m.id, m.tag);
        if (m.firstSong) start.run(m.id, m.firstSong, m.firstAt!, m.firstN!);
      }
    })();
    if (this.clock() - this.swept > HOUR) this.sweep();
  }

  sweep() {
    const now = (this.swept = this.clock());
    const old = this.db.query("DELETE FROM pulse_cells WHERE span = ? AND at < ?");
    for (const span of [SPAN.minute, SPAN.hour, SPAN.day]) old.run(span, now - KEEP[span]);
    this.db.query("DELETE FROM pulse_marks WHERE seen < ?").run(now - MARKS);
    this.db.exec("DELETE FROM pulse_tags WHERE id NOT IN (SELECT id FROM pulse_marks)");
    this.db.exec("DELETE FROM pulse_starts WHERE id NOT IN (SELECT id FROM pulse_marks)");
    this.db.query("DELETE FROM pulse_log WHERE last < ?").run(now - LOGS.days * DAY);
    this.db
      .query("DELETE FROM pulse_log WHERE key NOT IN (SELECT key FROM pulse_log ORDER BY last DESC LIMIT ?)")
      .run(LOGS.rows);
    // Места всё равно мало: сначала минуты, потом старая половина часов, потом старая половина дней
    for (const span of [SPAN.minute, SPAN.hour, SPAN.day]) {
      if (this.bytes() < this.size.soft) return;
      const edge = this.db
        .query<{ at: number | null }, [number]>("SELECT (min(at) + max(at)) / 2 AS at FROM pulse_cells WHERE span = ?")
        .get(span)?.at;
      if (edge) old.run(span, edge);
    }
  }

  mark(id: string) {
    return this.db
      .query<Mark, [string]>(
        `SELECT m.*, t.tag, s.firstSong, s.firstAt, s.firstN FROM pulse_marks m
         LEFT JOIN pulse_tags t ON t.id = m.id LEFT JOIN pulse_starts s ON s.id = m.id WHERE m.id = ?`,
      )
      .get(id);
  }
  read(span: Span, from: number, prefix: string | string[] = "", to = Number.MAX_SAFE_INTEGER) {
    const starts = [prefix].flat();
    const names = starts.map(() => "name >= ? AND name < ?").join(" OR ");
    return this.db
      .query<Row, [number, number, number, ...string[]]>(
        `SELECT * FROM pulse_cells WHERE span = ? AND at >= ? AND at < ? AND (${names}) ORDER BY at`,
      )
      .all(span, from, to, ...starts.flatMap((x) => [x, `${x}\u{10ffff}`]));
  }
  first(prefix = "", span: Span = SPAN.day, from = 0) {
    return (
      this.db
        .query<{ at: number }, [number, number, string, string]>(
          "SELECT at FROM pulse_cells WHERE span = ? AND at >= ? AND name >= ? AND name < ? ORDER BY at LIMIT 1",
        )
        .get(span, from, prefix, `${prefix}\u{10ffff}`)?.at ?? null
    );
  }

  put(list: Entry[]) {
    const one = this.db.query(`INSERT INTO pulse_log VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET
      n = n + excluded.n, last = excluded.last, text = excluded.text, place = excluded.place, version = excluded.version`);
    this.db.transaction(() => {
      for (const x of list) one.run(x.key, x.level, x.source, x.text, x.place, x.n, x.first, x.last, x.version);
    })();
  }
  list() {
    return this.db.query<Entry, [number]>("SELECT * FROM pulse_log ORDER BY last DESC LIMIT ?").all(LOGS.rows);
  }
  links() {
    return this.db.query<Link, []>("SELECT * FROM pulse_links").all();
  }
  keepLink({ tag, name, at }: Link) {
    this.db.query("INSERT OR REPLACE INTO pulse_links VALUES (?, ?, ?)").run(tag, name, at);
  }
  dropLink(tag: string) {
    this.db.query("DELETE FROM pulse_links WHERE tag = ?").run(tag);
  }
  close() {
    this.db.close();
  }
}
