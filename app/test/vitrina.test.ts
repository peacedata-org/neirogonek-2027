import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { type Frame, MUSIC, type Scene, SITE, THINK } from "../vitrina.ts";
import {
  finish,
  makePools,
  MARKED,
  type Memory,
  ORDER,
  plan,
  type Playlist,
  PROMOS,
  tracks,
} from "../server/vitrina-scenes.ts";
import { readable } from "../server/voice.ts";

const LIST = `${import.meta.dirname}/../../tools/playlist`;
const read = (name: string) => readFileSync(`${LIST}/${name}`, "utf8");
const tags = JSON.parse(read("tags.json")) as Record<string, { adult?: boolean }>;
const songs = tracks(read("index.html"), JSON.parse(read("playlist.json")) as Playlist, tags, () => true);
const mail = JSON.parse(readFileSync(`${import.meta.dirname}/../letters.json`, "utf8")) as Record<string, string>;
const pools = makePools(songs, (id) => (mail[id] ? `Письма в редакцию. ${mail[id]}` : null));
const plain = (t: string) =>
  ` ${t
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;
const voiced = (speak: string) => ({ name: "0123456789abcdef", seconds: speak.length / 14 });

/** Эфир подряд: номера и то, что запомнилось */
function air(count: number, heard: Parameters<typeof finish>[1] = voiced, from: Memory = { turn: 0, seen: [] }) {
  let memory = from;
  const scenes: Scene[] = [];
  const spoken: string[] = [];
  for (let i = 0; i < count; i++) {
    const next = plan(pools, memory, Math.random);
    memory = next.memory;
    scenes.push(finish(next.draft, heard, readable));
    spoken.push(...next.draft.frames.map((f) => f.speak ?? ""));
  }
  return { scenes, spoken, memory };
}
const words = (f: Frame) => `${f.rubric} ${f.title ?? ""} ${f.text ?? ""} ${f.say ?? ""}`;
// Столько номеров, чтобы самый большой запас, фильмы, прошёл целиком
const long = air(Math.ceil(pools.movies.length / 2) * ORDER.length);
const frames = long.scenes.flatMap((s) => s.frames);

describe("витрина", () => {
  it("запас на месте, песен и писем 18+ в нём нет", () => {
    for (const [kind, list] of Object.entries(pools)) expect(list.length, kind).toBeGreaterThan(15);
    expect(songs.some((s) => s.adult)).toBe(true);
    const used = [...pools.rebus, ...pools.official, ...pools.letter].map((x) => x.song!);
    expect(used.filter((s) => s.adult || tags[s.id]?.adult)).toEqual([]);
  });

  it("артистов, которых нужно помечать, нет ни в кадрах, ни в голосе", () => {
    const { rebus, official, letter, movies, news } = pools;
    // Отзывы не смотрим: там аквариум с рыбками
    const said = JSON.stringify([rebus, official, letter, movies, news]);
    expect(MARKED.exec(said)).toBeNull();
    expect(songs.some((s) => MARKED.test(s.artist))).toBe(true);
  });

  it("ответ не проскакивает раньше времени ни в одном вопросе", () => {
    const { rebus, official, reviews, movies } = pools;
    const answers = new Set<string>();
    for (const { frames } of long.scenes) {
      const cover = frames.filter((f) => f.look === "title");
      // Ответ сверяем с заставкой и своей загадкой. С соседней нельзя: в ней двери открываются вверх, а рядом фильм «Вверх»
      let early = [...cover];
      for (const f of frames) {
        if (f.look === "ask" || f.look === "count") early.push(f);
        if (f.look !== "answer") continue;
        answers.add(f.title!);
        for (const e of early) {
          expect(plain(words(e))).not.toContain(plain(f.title!));
          expect(e.title).toBeUndefined();
        }
        early = [...cover];
      }
    }
    expect(answers).toEqual(new Set([rebus, official, reviews, movies].flat().map((r) => r.answer)));
    // У песни ответ целиком длинный, поэтому отдельно смотрим название и исполнителя
    for (const { text, song } of [...rebus, ...official]) {
      expect(plain(text)).not.toContain(plain(song!.title));
      if (plain(song!.artist).trim()) expect(plain(text)).not.toContain(plain(song!.artist));
    }
  });

  it("вопрос идёт по договору: заставка, два раза вопрос, раздумье, ответ", () => {
    const looks = new Set<string>();
    for (const [i, { id, frames }] of long.scenes.entries()) {
      const kind = ORDER[i % ORDER.length]!;
      const row = frames.map((f) => f.look);
      row.forEach((x) => looks.add(x));
      expect(id).toBe(`${i}`);
      if (kind === "promo") expect(row).toEqual(["promo"]);
      else if (kind === "letter") expect(row).toEqual(["card", "card"]);
      else if (kind === "news") expect(row).toEqual(["title", "card"]);
      else {
        expect(row).toEqual(["title", "ask", "count", "answer", "ask", "count", "answer"]);
        for (const at of [1, 4]) {
          const [ask, count, answer] = [frames[at]!, frames[at + 1]!, frames[at + 2]!];
          expect(count).toEqual({ ...ask, look: "count", voice: null, hold: THINK, say: undefined });
          expect(answer.title).toBeTruthy();
          expect(answer.text).toBeTruthy();
          expect(ask.picture ?? answer.picture).toBeUndefined();
          expect(!!ask.big).toBe(kind === "rebus");
        }
        expect(frames[3]!.title).not.toBe(frames[6]!.title);
      }
    }
    expect([...looks].toSorted()).toEqual(["answer", "ask", "card", "count", "promo", "title"]);
  });

  it("адреса сайта, чужих правил и меток голоса на экране нет", () => {
    const shown = frames.map(words);
    const all = [...shown, ...long.spoken].join("\n");
    expect(all).not.toContain(SITE);
    expect(all).not.toMatch(/https?|www\.|dorblu|\.ru\b|undefined/i);
    expect(shown.join("\n")).not.toMatch(/<|>|\u0301/);
    const ours = frames.filter((f) => f.look === "title" || f.look === "promo").map(words);
    expect(ours.join("\n")).not.toMatch(/команд|—|–|угадал[аи]?\b/i);
    expect(PROMOS.length).toBeGreaterThanOrEqual(6);
    for (const [, text] of PROMOS) expect(text).toMatch(/[Ии]щите «Нейрогонёк»/);
  });

  it("фильмы не подряд, приглашение через четыре номера", () => {
    const gaps = (kind: string) => {
      const at = [...ORDER, ...ORDER].flatMap((k, i) => (k === kind ? [i] : []));
      return at.slice(1).map((x, i) => x - at[i]! - 1);
    };
    expect(Math.min(...gaps("movies"))).toBeGreaterThanOrEqual(2);
    expect(gaps("promo").every((n) => n === 4)).toBe(true);
    ORDER.forEach((k, i) => expect(k).not.toBe(ORDER[(i + 1) % ORDER.length]));
  });

  it("пока есть новое, не повторяемся, потом берём самое давнее; память переживает перезапуск", () => {
    const films = new Map(pools.movies.map((m) => [m.text, m.answer]));
    const shown: string[] = [];
    let memory: Memory = { turn: 0, seen: [] };
    for (let i = 0; i < 900; i++) {
      const next = air(1, voiced, JSON.parse(JSON.stringify(memory)) as Memory);
      memory = next.memory;
      shown.push(...next.scenes[0]!.frames.flatMap((f) => (f.look === "ask" && films.get(f.text!)) || []));
    }
    const total = pools.movies.length;
    expect(new Set(shown.slice(0, total)).size).toBe(total);
    expect(shown.slice(total, total * 2)).toEqual(shown.slice(0, total));
    expect(new Set(memory.seen).size).toBe(memory.seen.length);
  });

  it("одна песня не встречается в соседних номерах", () => {
    const { scenes } = air(100);
    scenes.forEach(({ frames }, i) => {
      const songsOf = (x: Scene | undefined) =>
        x?.frames.flatMap((f) => (f.look === "answer" ? [f.title!.split(" — ").at(-1)!] : [])) ?? [];
      const next = songsOf(scenes[i + 1]);
      for (const title of songsOf({ id: "", frames })) expect(next).not.toContain(title);
    });
  });

  it("кадр держится с голосом и без него, без голоса молчит", () => {
    for (const f of frames) expect(f.hold, words(f)).toBeGreaterThan(0);
    const mute = air(40, () => null).scenes.flatMap((s) => s.frames);
    for (const f of mute) {
      expect(f.voice).toBeNull();
      expect(f.say).toBeUndefined();
      expect(f.hold).toBeGreaterThanOrEqual(4);
      expect(f.text).toBeTruthy();
      if (f.look !== "count") expect(f.hold).toBeGreaterThanOrEqual(f.text!.length / 14);
    }
  });

  it("нет песен и писем: эфир всё равно идёт", () => {
    const poor = makePools([], () => null);
    let memory: Memory = { turn: 0, seen: [] };
    for (let i = 0; i < 30; i++) {
      const next = plan(poor, memory, Math.random);
      memory = next.memory;
      expect(next.draft.frames.length).toBeGreaterThan(0);
    }
  });

  it("музыка только своя", () => {
    for (const name of MUSIC) expect(name).toMatch(/^\w+\.m4a$/);
  });
});
