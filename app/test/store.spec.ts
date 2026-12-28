/** База счётчиков. Нужен Bun, поэтому запуск: bun test test/store.spec.ts */
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { answer, tape } from "../server/guests.ts";
import type { Entry } from "../server/journal.ts";
import { DAY, dayOf, HOUR, Pulse, SPAN } from "../server/pulse.ts";
import { Shelves } from "../server/store.ts";
import { Tags } from "../server/tags.ts";
import { Trivia } from "../server/trivia.ts";

const folder = () => mkdtempSync(`${tmpdir()}/store-`);
const log = (key: string, last: number): Entry => ({
  key,
  level: "warn",
  source: "Голос",
  text: "нет",
  place: "",
  n: 1,
  first: last,
  last,
  version: "1",
});

test("числа складываются, переживают перезапуск и живут рядом с фактами о песнях", () => {
  const dir = folder();
  try {
    const at = 1000 * DAY;
    for (let i = 0; i < 2; i++) {
      new Trivia(`${dir}/show.db`, {}).told("дом", "песня", `факт ${i}`);
      const s = new Shelves(`${dir}/show.db`, undefined, () => at);
      const p = new Pulse(() => at);
      p.open(s);
      p.count("ask", 2);
      p.gauge("rooms", 5 + i);
      p.step("комната", "open", "tv");
      p.flush();
      s.put([log("a", at + i)]);
      s.close();
    }
    const s = new Shelves(`${dir}/show.db`, undefined, () => at);
    expect(s.read(SPAN.day, 0, "ask")[0]).toMatchObject({ sum: 4, n: 2 });
    expect(s.read(SPAN.hour, 0, "rooms")[0]).toMatchObject({ sum: 11, max: 6 });
    expect(s.read(SPAN.day, 0, "way:open:tv")[0]).toMatchObject({ sum: 1 });
    // Несколько начал имени за один проход, вместе с тем, что ещё не в базе
    const p = new Pulse(() => at);
    p.open(s);
    p.gauge("rooms", 9);
    const some = p.read(SPAN.day, 0, ["ask", "rooms", "такого нет"]);
    expect(some.map((r) => [r.name, r.sum, r.n, r.max]).sort()).toEqual([
      ["ask", 4, 2, 2],
      ["rooms", 20, 3, 9],
    ]);
    expect(s.list()).toMatchObject([{ n: 2, first: at, last: at + 1 }]);
    expect([s.first("way:"), s.first("такого нет")]).toEqual([dayOf(at), null]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("старое уходит, размер ограничен, полная база не роняет счёт", () => {
  const dir = folder();
  try {
    let now = 1000 * DAY;
    const s = new Shelves(`${dir}/show.db`, { soft: 400_000, hard: 700_000 }, () => now);
    const p = new Pulse(() => now);
    p.open(s);
    s.put(Array.from({ length: 1200 }, (_, i) => log(`k${i}`, now - i)));
    for (let hour = 0; hour < 24 * 12; hour++) {
      for (let k = 0; k < 60; k++) p.count(`имя-${k}`);
      p.flush();
      now += HOUR;
    }
    s.sweep();
    expect(s.list().length).toBe(1000);
    expect(s.bytes()).toBeLessThan(700_000);
    expect(statSync(`${dir}/show.db`).size).toBeLessThanOrEqual(704_512);
    expect(s.read(SPAN.minute, 0).every((r) => r.at >= now - 3 * DAY)).toBe(true);
    expect(p.read(SPAN.day, now - DAY, "имя-1").length).toBeGreaterThan(0);

    const tiny = new Shelves(`${dir}/tiny.db`, { soft: 1e9, hard: 60_000 }, () => now);
    const q = new Pulse(() => now);
    q.open(tiny);
    for (let k = 0; k < 4000; k++) q.tally(`длинное имя номер ${k}`);
    q.flush();
    expect(q.trouble).not.toBe("");
    q.count("ask");
    expect(q.read(SPAN.day, 0, "ask")).toHaveLength(1);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("база переросла предел и выбросила старое раньше срока: столбики «Гостей» всё равно складываются в число", () => {
  // Одни сутки, трое и десять. Предел в один байт: под нож идут минуты, часы и сутки
  for (const [hours, soft] of [6, 13, 30, 76, 240].flatMap((h) => [1, 60_000].map((x) => [h, x] as const))) {
    const dir = folder();
    try {
      let now = Date.parse("2026-12-28T10:20:00+03:00") - hours * HOUR;
      const s = new Shelves(`${dir}/show.db`, { soft: 1e9, hard: 1e9 }, () => now);
      const p = new Pulse(() => now);
      p.open(s);
      for (let i = 0; i < hours * 4; i++, now += HOUR / 4) {
        p.gauge("rooms", 1);
        p.count("who:guest:pc", 1 + (i % 7));
      }
      p.flush();
      s.close();
      const cut = new Shelves(`${dir}/show.db`, { soft, hard: 1e9 }, () => now);
      cut.sweep();
      const q = new Pulse(() => now);
      q.open(cut);
      const sum = (x: { guests: (number | null)[] }) => x.guests.reduce<number>((a, b) => a + (b ?? 0), 0);
      const steps = [HOUR / 4, HOUR, 4 * HOUR, DAY];
      for (const query of ["span=day", "span=2026-12-27", "span=week", "last=2", "last=6", "last=20", "last=100"])
        for (const step of steps) {
          const d = answer(new URLSearchParams(`${query}&step=${step}`), q, now)!;
          const name = `${hours} ч, предел ${soft}, ${query}, деление ${step / HOUR} ч`;
          if (d.starts.length) expect(sum(d), name).toBe(d.people.guests);
          else expect(query, name).toBe("span=2026-12-27");
        }
      for (const step of steps) {
        const d = tape(new URLSearchParams({ step: String(step) }), q, now)!;
        expect([d.step, sum(d)]).toEqual([step, d.people.guests]);
      }
      cut.close();
    } finally {
      rmSync(dir, { recursive: true });
    }
  }
});

test("срок с двух сторон, первые сутки находит и в базе, и в памяти", () => {
  const dir = folder();
  try {
    let now = Date.UTC(2026, 11, 23, 11); // 14:00 по Москве
    const s = new Shelves(`${dir}/show.db`, undefined, () => now);
    const p = new Pulse(() => now);
    p.open(s);
    expect(p.first()).toBe(null);
    p.count("ask");
    expect([p.first(), s.first()]).toEqual([dayOf(now), null]);
    p.flush();
    const first = dayOf(now);
    for (let i = 1; i < 4; i++) {
      now += DAY;
      p.count("ask", 10 ** i);
      if (i < 3) p.flush();
    }
    expect([p.first(), s.first()]).toEqual([first, first]);
    const got = (from: number, to?: number) => p.read(SPAN.day, from, "ask", to).map((r) => r.sum);
    expect(got(first, first + DAY)).toEqual([1]);
    expect(got(first + DAY, first + 3 * DAY)).toEqual([10, 100]);
    // Последние сутки ещё в памяти
    expect(got(first + 3 * DAY, first + 4 * DAY)).toEqual([1000]);
    expect(got(first)).toEqual([1, 10, 100, 1000]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("старая база принимает метки, запуск повторяем, прежний код с ней тоже работает", () => {
  const dir = folder();
  try {
    const file = `${dir}/show.db`;
    const at = 1000 * DAY;
    // Так базу создавала прежняя версия
    const old = new Database(file, { create: true });
    old.exec(
      "CREATE TABLE pulse_marks (id TEXT PRIMARY KEY, at INTEGER, seen INTEGER, kind TEXT, steps TEXT, minutes INTEGER) WITHOUT ROWID",
    );
    const before = "INSERT OR REPLACE INTO pulse_marks VALUES (?, ?, ?, ?, ?, ?)";
    old.query(before).run("a", at, at, "tv", "open", 0);
    old.close();
    for (let i = 0; i < 3; i++) {
      const s = new Shelves(file, undefined, () => at);
      const p = new Pulse(() => at);
      p.open(s);
      const t = new Tags(p, () => at);
      t.open(s);
      if (!i) t.save({ page: "tv", source: "vk", medium: "social", campaign: "" }, " Пост ");
      p.step("комната", "open", "pc");
      p.tagged("комната", t.admit("tv|vk|social|"), at);
      if (!i) p.started("комната", "песня", 1);
      if (i) p.step("комната", "on");
      if (i === 1) p.songLeft("комната", "песня", 1, 15);
      for (let j = 0; j < 3; j++) p.listened("комната");
      p.flush();
      expect(s.read(SPAN.day, 0, "first:песня")[0]?.sum).toBe(1);
      expect(s.read(SPAN.day, 0, "firstEarly:песня")[0]?.sum ?? 0).toBe(i ? 1 : 0);
      expect(s.read(SPAN.day, 0, "stayed:песня")[0]?.sum ?? 0).toBe(i ? 1 : 0);
      expect(t.report(0).own).toMatchObject([{ tag: "tv|vk|social|", name: "Пост", sum: [0, 1, i ? 1 : 0, 0] }]);
      expect(s.mark("a")).toMatchObject({ steps: "open" });
      s.close();
    }
    const back = new Database(file);
    back.query(before).run("b", at, at, "tv", "open", 0);
    back.close();
  } finally {
    rmSync(dir, { recursive: true });
  }
});
