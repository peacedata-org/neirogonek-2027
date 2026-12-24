/** Факты о песнях и память о том, что в какой комнате уже рассказано. База простая: один файл SQLite. */
import { ROOT } from "./root.ts";
import { Database } from "bun:sqlite";
import { existsSync, readFileSync } from "node:fs";

const FILE = `${ROOT}/facts.json`;
const FACTS = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, "utf8")) as Record<string, string[]>) : {};
const KEEP = 90; // дней

export class Trivia {
  private db: Database;

  constructor(
    path: string,
    private facts = FACTS,
  ) {
    this.db = new Database(path, { create: true });
    this.db.exec(`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 2000;
      CREATE TABLE IF NOT EXISTS told (room TEXT, song TEXT, fact TEXT, at INTEGER, PRIMARY KEY (room, song, fact)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS told_at ON told (at);`);
    this.sweep();
    // Сервер работает месяцами без перезапуска, а срок обещан на странице /privacy
    setInterval(() => this.sweep(), 24 * 3600_000).unref();
  }
  sweep(now = Date.now()) {
    this.db.query("DELETE FROM told WHERE at < ?").run(now - KEEP * 24 * 3600_000);
  }

  /** Факт, которого в этой комнате ещё не слышали. Рассказаны все: самый давний. */
  pick(room: string, song: string, random = Math.random): string | null {
    const all = this.facts[song] ?? [];
    const told = this.db
      .query<{ fact: string }, [string, string]>("SELECT fact FROM told WHERE room = ? AND song = ? ORDER BY at")
      .all(room, song)
      .map((x) => x.fact);
    const fresh = all.filter((x) => !told.includes(x));
    return fresh[Math.floor(random() * fresh.length)] ?? told.find((x) => all.includes(x)) ?? null;
  }

  /** Текст, если в этой комнате он ещё не звучал */
  fresh(room: string, song: string, text: string | null) {
    const q = this.db.query("SELECT 1 FROM told WHERE room = ? AND song = ? AND fact = ?");
    return text && !q.get(room, song, text) ? text : null;
  }

  told(room: string, song: string, fact: string) {
    this.db.query("INSERT OR REPLACE INTO told VALUES (?, ?, ?, ?)").run(room, song, fact, Date.now());
  }
}
