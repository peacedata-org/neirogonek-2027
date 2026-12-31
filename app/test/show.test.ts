import { readFile } from "node:fs/promises";
import { ADULT, fits, listed, MOODS, type Tags, tuning } from "../server/taste.ts";
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "bun:test";
import { parseAnswer } from "../server/brain.ts";
import { makeQuiz } from "../server/game.ts";
import { cleanLink, parseVtt } from "../server/links.ts";
import { address, Limit } from "../server/limits.ts";
import { FIRST } from "../server/first.ts";
import { potter } from "../server/potter.ts";
import { AD_AGAIN, AD_FIRST, AD_TIMES, makeOrder, Show } from "../server/show.ts";
import { readable } from "../server/voice.ts";
import type { GameName, Song } from "../shared.ts";
import { AD, isAd } from "../ad.ts";
import { LESSONS } from "../lessons.ts";
import { TILES } from "../tiles.ts";
import { tileIndex } from "./menu.ts";
import { LEGENDS } from "../web/legend.ts";

const SONGS: Song[] = Array.from({ length: 60 }, (_, i) => ({
  id: `s${i}`,
  artist: `a${i % 9}`,
  title: `t${i}`,
  year: null,
  group: i % 4 ? "ng" : "ru",
  must: i % 6 === 0,
  clip: `clip${i}`,
  shift: 0,
  words: true,
  gain: 1,
}));
function seeded(seed: number) {
  let x = seed + 1;
  return () => (x = (x * 48271) % 2147483647) / 2147483647;
}
const start = (saved = {}) => new Show(SONGS, TILES, saved, seeded(1));
const questions = () => [
  { id: "1", text: "Кто печёт пирог?", answer: "Оля" },
  { id: "2", text: "Кто наряжал ёлку?", answer: "Игорь" },
  { id: "3", text: "Кто принёс мандарины?", answer: "Рома" },
];
/** Тот же вечер после перезапуска. gone: клипы, которых больше нет */
const reopen = (s: Show, gone: string[] = [], owners = s.owners, list = SONGS) => {
  const saved = JSON.parse(JSON.stringify({ ...s.s, pos: 50, dur: 200 })) as typeof s.s;
  const songs = list.filter((x) => !gone.includes(x.id));
  return new Show(songs, TILES, saved, seeded(1), undefined, { ...owners });
};
const complete = (s: Show) => new Set(s.s.order).size === 60 && s.s.order.length === 60;

describe("порядок", () => {
  it("отложенные вручную играют позже, но по заказу сразу идут следующими", () => {
    const ids = ["Земфира — Прогулка", "Комбинация — American Boy"];
    const list = SONGS.map((s, i) => ({
      ...s,
      id: ids[i] ?? s.id,
      must: !!ids[i] || s.must,
      group: "ru",
      artist: ids[i]?.split(" — ")[0] ?? s.artist,
    }));
    for (let i = 0; i < 20; i++) {
      const order = makeOrder(list, seeded(i), 20);
      for (const id of ids) expect(order.indexOf(id)).toBeGreaterThan(45);
    }
    const show = new Show(list, TILES, {}, seeded(8));
    show.do({ a: "add", x: ids[0]! });
    expect(show.view().up[0]).toBe(ids[0]);
  });
  it("берёт все песни и разводит одного исполнителя", () => {
    for (let seed = 0; seed < 30; seed++) {
      const order = makeOrder(SONGS, seeded(seed));
      expect(order.toSorted()).toEqual(SONGS.map((s) => s.id).toSorted());
      const artists = order.map((id) => SONGS.find((s) => s.id === id)!.artist);
      expect(artists.filter((a, i) => a === artists[i + 1]).length).toBeLessThan(3);
    }
  });
});

describe("первая песня нового вечера", () => {
  const opening = FIRST.map((id, i) => ({
    ...SONGS[i]!,
    id,
    artist: id.split(" — ")[0]!,
    clip: `first${i}`,
    tags: ["язык:ru", "настр:хором"],
  }));
  // У каждого исполнителя в эфире много и других песен: вторая могла бы оказаться его же
  const more = FIRST.flatMap((id, i) =>
    Array.from({ length: 12 }, (_, k) => ({ ...opening[i]!, id: `ещё ${i} ${k}`, clip: `more${i}-${k}` })),
  );
  const songs: Song[] = [...SONGS, ...opening, ...more];
  const evening = (seed: number, list = songs, saved = {}) => new Show(list, TILES, saved, seeded(seed));

  it("всегда из списка, за много вечеров поровну встречаются все", () => {
    const met = new Map<string, number>();
    for (let seed = 0; seed < FIRST.length * 100; seed++) {
      const s = evening(seed * 7919);
      met.set(s.cur.id, (met.get(s.cur.id) ?? 0) + 1);
      expect(s.s.order.length).toBe(songs.length);
      expect(new Set(s.s.order).size).toBe(songs.length);
      expect(s.songs.get(s.s.order[1]!)!.artist).not.toBe(s.cur.artist);
    }
    expect([...met.keys()].toSorted()).toEqual(FIRST.toSorted());
    for (const n of met.values()) expect(n).toBeGreaterThan(60);
  });
  it("остальные вперёд не лезут: стоят в обычном порядке", () => {
    let ahead = 0;
    for (let seed = 0; seed < 100; seed++)
      ahead += evening(seed * 7919)
        .s.order.slice(1, 7)
        .filter((id) => FIRST.includes(id)).length;
    expect(ahead).toBeLessThan(100); // подряд их было бы 600
  });
  it("выключенную вкусом, 18+ и пропавшую из эфира пропускаем", () => {
    const only = FIRST[3]!;
    const list = songs
      .filter((x) => x.id !== FIRST[0])
      .map((x) => ({ ...x, adult: x.id === FIRST[1], tags: FIRST.slice(4).includes(x.id) ? ["язык:other"] : x.tags }));
    const met = new Set<string>();
    for (let seed = 0; seed < 60; seed++) met.add(evening(seed * 7919, list, { taste: { "язык:other": -1 } }).cur.id);
    expect([...met].toSorted()).toEqual([FIRST[2]!, only].toSorted());
  });
  it("не подходит ни одна: обычный порядок, как раньше", () => {
    const list = songs.map((x) => ({ ...x, adult: FIRST.includes(x.id) }));
    for (let seed = 0; seed < 20; seed++) expect(evening(seed, list).cur.adult).toBe(false);
  });
  it("под лампу выбираем песню со звуком, тихое начало оставляем на потом", () => {
    const list = songs.map((x) => ({ ...x, quietStart: FIRST.includes(x.id) && x.id !== FIRST[0] }));
    const s = evening(7, list);
    expect(s.cur.id).toBe(FIRST[0]!);
    expect(s.s.order).toContain(FIRST[1]!);
  });
  it("начатый вечер не меняется", () => {
    const order = [...SONGS.map((x) => x.id), ...FIRST, ...more.map((x) => x.id)];
    for (let seed = 0; seed < 10; seed++) {
      const s = evening(seed, songs, { order, i: 2, on: true, mode: "clip", phase: evening(0).s.phase });
      expect([s.cur.id, s.s.i, s.s.order]).toEqual([order[2]!, 2, order]);
    }
  });
  it("заказ и сердечко встают сразу за первой", () => {
    const s = evening(5);
    const first = s.cur.id;
    const [a, b] = [s.s.order[30]!, s.s.order[40]!];
    s.do({ a: "love", x: b });
    s.do({ a: "add", x: a });
    expect([s.cur.id, ...s.view().up.slice(0, 2)]).toEqual([first, a, b]);
  });
  it("все песни списка есть в отборе", async () => {
    const read = async (name: string) =>
      JSON.parse(await readFile(`${import.meta.dirname}/../../tools/playlist/${name}`, "utf8")) as unknown;
    const { state } = (await read("playlist.json")) as { state: { votes: Record<string, string> } };
    const tags = (await read("tags.json")) as Tags;
    for (const id of FIRST) {
      expect(["must", "yes"], id).toContain(state.votes[id]!);
      expect(tags[id]?.adult, id).toBeFalsy();
    }
  });
});

describe("первая песня после обращения", () => {
  const song = { ...SONGS[1]!, id: "Нина Бродская — Звенит январская вьюга", clip: "ng-vyuga-77" };
  const party = () => {
    const s = new Show([...SONGS, song], TILES, {}, seeded(1));
    s.do({ a: "go", x: "clip" });
    if (s.cur.id === song.id) s.do({ a: "next" });
    return s;
  };

  it("после полной записи сначала вьюга, затем заказы гостей в прежнем порядке", () => {
    const s = party();
    const [a, b] = SONGS.filter((x) => x.id !== s.cur.id).map((x) => x.id) as [string, string];
    s.do({ a: "add", x: a }, "Аня");
    s.do({ a: "add", x: b }, "Боря");
    s.giveWay();
    s.celebrate(true);
    expect([s.cur.id, s.s.q, s.ordersOf("Аня"), s.ordersOf("Боря")]).toEqual([song.id, 2, [a], [b]]);
    s.do({ a: "next" });
    expect([s.cur.id, s.view().up[0]]).toEqual([a, b]);
  });

  it("если вьюгу уже заказали, играет один раз; если играла до обращения, начинаем сначала", () => {
    const s = party();
    s.do({ a: "add", x: song.id }, "Аня");
    s.celebrate(true);
    expect([s.cur.id, s.s.q, s.ordersOf("Аня")]).toEqual([song.id, 0, []]);
    const n = s.s.n;
    s.report({ n, pos: 25, dur: 100 });
    s.celebrate(true);
    expect([s.cur.id, s.s.n, s.s.pos]).toEqual([song.id, n + 1, 0]);
  });

  it("при пропуске и без клипа остаётся обычная новогодняя песня", () => {
    for (const [s, watched] of [
      [party(), false],
      [start(), true],
    ] as const) {
      const first = SONGS.find((x) => x.group === "ng" && x.id !== s.cur.id)!;
      s.do({ a: "add", x: first.id });
      s.celebrate(watched);
      expect(s.cur.id).toBe(first.id);
    }
  });
});

describe("музыка", () => {
  it("играет заказы по очереди, даже уже сыгранные", () => {
    const s = start();
    for (let i = 0; i < 5; i++) s.do({ a: "next" });
    const cur = s.cur.id;
    const played = s.s.order[1]!;
    const later = s.s.order[40]!;
    expect(s.do({ a: "add", x: played })).toBe(true);
    expect(s.do({ a: "add", x: later })).toBe(true);
    expect(s.do({ a: "add", x: later })).toBe(false);
    expect(s.do({ a: "add", x: cur })).toBe(false);
    expect(s.cur.id).toBe(cur);
    s.do({ a: "next" });
    expect(s.cur.id).toBe(played);
    s.do({ a: "next" });
    expect(s.cur.id).toBe(later);
    expect(s.s.q).toBe(0);
    expect(complete(s)).toBe(true);
  });

  it("включает сразу, перемешивает и убирает, не теряя заказы", () => {
    const s = start();
    const first = s.cur.id;
    const [a, b, c] = [s.s.order[30]!, s.s.order[40]!, s.s.order[50]!];
    s.report({ n: 1, pos: 50, dur: 200 });
    s.do({ a: "add", x: a });
    s.do({ a: "add", x: b });
    s.do({ a: "playNow", x: c });
    expect([s.cur.id, ...s.view().up.slice(0, 2), s.s.q]).toEqual([c, a, b, 2]);
    expect(s.s.hist.map((h) => h[0])).toEqual([first]);
    s.do({ a: "playNow", x: b });
    expect([s.cur.id, s.view().up[0], s.s.q]).toEqual([b, a, 1]);
    s.do({ a: "shuffle" });
    expect([s.cur.id, s.view().up[0]]).toEqual([b, a]);
    expect(s.do({ a: "drop", x: a })).toBe(true);
    expect(s.do({ a: "drop", x: a })).toBe(false);
    expect(s.view().up[0]).not.toBe(a);
    s.do({ a: "playNow", x: first });
    expect(s.cur.id).toBe(first);
    expect(complete(s)).toBe(true);
  });

  it("отменённый заказ возвращается туда, где стоял, но не под самый нос", () => {
    const s = start();
    const [near, far] = [s.s.order[2]!, s.s.order[60]!];
    const was = [...s.s.order];
    s.do({ a: "add", x: far });
    s.do({ a: "drop", x: far });
    expect(s.s.order).toEqual(was);
    s.do({ a: "add", x: near });
    s.do({ a: "drop", x: near });
    expect([s.s.order.indexOf(near) - s.s.i, s.s.q]).toEqual([10, 0]);
    // Сыгранная раньше: в самый конец
    const first = s.cur.id;
    s.do({ a: "next" });
    s.do({ a: "add", x: first });
    expect(s.view().up[0]).toBe(first);
    s.do({ a: "drop", x: first });
    expect(s.s.order.at(-1)).toBe(first);
    expect(complete(s)).toBe(true);
  });

  describe("чей заказ", () => {
    const four = () => {
      const s = start();
      const ids = [30, 35, 40, 45].map((k) => s.s.order[k]!) as [string, string, string, string];
      for (const [k, x] of ids.entries()) s.do({ a: "add", x }, k % 2 ? "Боря" : "Аня");
      return { s, ids };
    };
    const queue = (s: Show) => s.view().up.slice(0, s.s.q);

    it("у каждого телефона только свои, чужой второй раз заказать не может", () => {
      const { s, ids } = four();
      const [a, b, c, d] = ids;
      expect([s.ordersOf("Аня"), s.ordersOf("Боря"), s.ordersOf("Вера")]).toEqual([[a, c], [b, d], []]);
      expect(s.do({ a: "add", x: a }, "Боря")).toBe(false);
      expect(s.ordersOf("Боря")).toEqual([b, d]);
      expect(JSON.stringify(s.view())).not.toMatch(/Аня|Боря|owners/);
    });
    it("сыгранный, отменённый и отложенный заказ уже ничей", () => {
      const { s, ids } = four();
      const [a, b, c, d] = ids;
      s.do({ a: "next" });
      expect([s.cur.id, s.ordersOf("Аня")]).toEqual([a, [c]]);
      s.do({ a: "drop", x: c }, "Боря"); // отменить может любой телефон
      s.do({ a: "later", x: d });
      expect([s.ordersOf("Аня"), s.ordersOf("Боря")]).toEqual([[], [b]]);
      s.do({ a: "playNow", x: b });
      expect([s.cur.id, s.ordersOf("Боря"), s.owners]).toEqual([b, [], { [b]: "Боря" }]);
      s.do({ a: "next" });
      expect(s.owners).toEqual({});
      expect(complete(s)).toBe(true);
    });
    it("клип по ссылке тоже чей-то", () => {
      const { s } = four();
      const clip = { ...SONGS[0]!, id: "link:x", clip: "x" };
      s.addSong(clip, "Вера");
      expect([queue(s).at(-1), s.ordersOf("Вера")]).toEqual(["link:x", ["link:x"]]);
    });
    it("хозяин и очередь переживают перезапуск, старые вечера открываются", () => {
      const { s, ids } = four();
      const same = reopen(s);
      expect([queue(same), same.ordersOf("Аня"), same.s.pos]).toEqual([ids, [ids[0], ids[2]], 50]);
      const before = reopen(s, [], {});
      expect([queue(before), before.ordersOf("Аня"), before.owners]).toEqual([ids, [], {}]);
      // Всё из `s` рассылается гостям: кодов там быть не должно
      expect(JSON.stringify(s.s)).not.toMatch(/Аня|Боря/);
      // Заказанный клип исчез: заказов меньше, чужая песня заказом не притворяется
      const fewer = reopen(s, [ids[1]]);
      expect([queue(fewer), fewer.ordersOf("Боря")]).toEqual([[ids[0], ids[2], ids[3]], [ids[3]]]);
    });

    it("клип, который играл, исчез: остальные заказы и хозяева на месте", () => {
      const { s, ids } = four();
      const [a, b, c, d] = ids;
      s.do({ a: "next" });
      // Пропала текущая: вступает следующий заказ, как после «Дальше»
      const one = reopen(s, [a]);
      expect([one.cur.id, one.s.pos, queue(one)]).toEqual([b, 0, [c, d]]);
      expect([one.ordersOf("Аня"), one.ordersOf("Боря")]).toEqual([[c], [d]]);
      one.do({ a: "prev" });
      expect([queue(one), one.ordersOf("Боря")]).toEqual([
        [b, c, d],
        [b, d],
      ]);
      const two = reopen(s, [a, b, d]);
      expect([two.cur.id, queue(two), two.ordersOf("Аня")]).toEqual([c, [], []]);
      const none = reopen(s, [a, b, c, d]);
      expect([queue(none), none.owners]).toEqual([[], {}]);
      expect(none.cur.id).toBe(s.s.order[5]!);
    });

    it("«Вернуть» ставит отменённый на прежнее место и прежнему хозяину", () => {
      const { s, ids } = four();
      const was = [...s.s.order];
      for (const x of ids) {
        s.do({ a: "drop", x }, "Вера");
        expect(queue(s)).toEqual(ids.filter((id) => id !== x));
        expect(s.do({ a: "recall", x }, "Вера")).toBe(true);
        expect([s.s.order, s.ordersOf("Аня"), s.ordersOf("Боря")]).toEqual([was, [ids[0], ids[2]], [ids[1], ids[3]]]);
      }
      expect(s.do({ a: "recall", x: ids[0] })).toBe(false);
      // Вернули и снова отменили: песня там же, где стояла до заказа
      s.do({ a: "drop", x: ids[3] });
      expect(s.s.order.indexOf(ids[3])).toBe(45);
    });
    it("в каком порядке ни возвращай, очередь прежняя", () => {
      for (const [first, second] of [
        [0, 1],
        [1, 0],
      ] as const)
        for (const [back, last] of [
          [0, 1],
          [1, 0],
        ] as const) {
          const { s, ids } = four();
          for (const k of [first, second]) s.do({ a: "drop", x: ids[k] });
          for (const k of [back, last]) s.do({ a: "recall", x: ids[k] });
          expect(queue(s)).toEqual(ids);
        }
    });
    it("пока отменяли, песня сменилась, заказы сыграли или пришли новые", () => {
      const { s, ids } = four();
      const [a, b, c, d] = ids;
      const e = s.s.order[50]!;
      s.do({ a: "drop", x: c });
      s.do({ a: "next" });
      s.do({ a: "add", x: e }, "Вера");
      s.do({ a: "recall", x: c });
      expect([s.cur.id, queue(s)]).toEqual([a, [b, c, d, e]]);
      s.do({ a: "drop", x: d });
      for (let i = 0; i < 3; i++) s.do({ a: "next" });
      expect([s.cur.id, s.s.q]).toEqual([e, 0]);
      s.do({ a: "recall", x: d });
      expect([queue(s), s.ordersOf("Боря")]).toEqual([[d], [d]]);
      expect(complete(s)).toBe(true);
    });
    it("заказали заново или уже сыграла: возвращать нечего", () => {
      const { s, ids } = four();
      const [a, , c] = ids;
      s.do({ a: "drop", x: a });
      s.do({ a: "add", x: a }, "Боря");
      expect([s.do({ a: "recall", x: a }), s.ordersOf("Боря").at(-1)]).toEqual([false, a]);
      s.do({ a: "drop", x: c });
      s.do({ a: "playNow", x: c });
      s.do({ a: "next" });
      expect(s.do({ a: "recall", x: c })).toBe(false);
    });
    it("смахнутый заказ возвращается хозяину", () => {
      const { s, ids } = four();
      s.do({ a: "later", x: ids[1] });
      s.do({ a: "next" });
      s.do({ a: "recall", x: ids[1] });
      expect([queue(s), s.ordersOf("Боря")]).toEqual([
        [ids[1], ids[2], ids[3]],
        [ids[1], ids[3]],
      ]);
    });
  });

  it("смахнули ещё раз или после отмены: «Вернуть» всё равно возвращает заказ хозяину", () => {
    for (const first of ["later", "drop"]) {
      const s = start();
      const [x, y] = [s.s.order[30]!, s.s.order[35]!];
      s.do({ a: "add", x }, "Аня");
      s.do({ a: "add", x: y }, "Боря");
      s.do({ a: "love", x });
      s.do({ a: first, x });
      s.do({ a: "later", x });
      expect(s.s.loved).toEqual([]);
      s.do({ a: "recall", x });
      expect([s.view().up.slice(0, s.s.q), s.ordersOf("Аня"), s.s.loved]).toEqual([[x, y], [x], [x]]);
    }
    // Отменили давно, а смахнули сейчас: это уже не заказ, возвращаем туда, где она стояла.
    // Полдень: с 5 до 6 утра этот час менял время суток, и очередь собиралась заново
    vi.useFakeTimers({ now: new Date("2026-12-28T09:00:00Z") });
    const s = start();
    const x = s.s.order[30]!;
    s.do({ a: "add", x }, "Аня");
    s.do({ a: "drop", x });
    vi.advanceTimersByTime(3600_000);
    const was = [...s.s.order];
    s.do({ a: "later", x });
    s.do({ a: "recall", x });
    expect([s.s.order, s.s.q]).toEqual([was, 0]);
  });
  it("заказов больше сорока: в очереди видны все", () => {
    const s = start();
    const ids = s.s.order.slice(1, 56);
    for (const x of ids) s.do({ a: "add", x }, "Аня");
    expect([s.s.q, s.view().up.slice(0, 55)]).toEqual([55, ids]);
  });

  describe("порядок в очереди меняют руками", () => {
    /** Аня заказала a и c, Боря b и d. Дальше сами: e, f, g */
    const evening = () => {
      const s = start();
      const ids = [30, 35, 40, 45].map((k) => s.s.order[k]!);
      for (const [k, x] of ids.entries()) s.do({ a: "add", x }, k % 2 ? "Боря" : "Аня");
      const [a, b, c, d, e, f, g] = s.view().up as [string, string, string, string, string, string, string];
      const place = (x: string, after: string, who = "Вера") => s.do({ a: "place", x, after }, who);
      const look = () => [s.view().up.slice(0, 7), s.s.q, ["Аня", "Боря", "Вера"].map(s.ordersOf)];
      return { s, now: s.cur.id, a, b, c, d, e, f, g, place, look };
    };

    it("заказ среди заказов остаётся заказом того же гостя, кто бы его ни двигал", () => {
      const { now, a, b, c, d, e, f, g, place, look } = evening();
      expect(place(d, now)).toBe(true);
      expect(look()).toEqual([[d, a, b, c, e, f, g], 4, [[a, c], [d, b], []]]);
      place(a, c);
      expect(look()).toEqual([[d, b, c, a, e, f, g], 4, [[c, a], [d, b], []]]);
    });
    it("заказ уехал в «Дальше сами»: он больше не заказ и ничей", () => {
      const { s, a, b, c, d, e, f, g, place, look } = evening();
      place(b, e);
      expect(look()).toEqual([[a, c, d, e, b, f, g], 3, [[a, c], [d], []]]);
      expect(s.do({ a: "recall", x: b })).toBe(false);
      s.do({ a: "add", x: b }, "Вера");
      expect(look()).toEqual([[a, c, d, b, e, f, g], 4, [[a, c], [d], [b]]]);
    });
    it("песня из «Дальше сами» перед заказом становится заказом того, кто её поставил", () => {
      const { s, now, a, b, c, d, e, f, g, place, look } = evening();
      place(f, a);
      expect(look()).toEqual([[a, f, b, c, d, e, g], 5, [[a, c], [b, d], [f]]]);
      place(g, now);
      expect(look()).toEqual([
        [g, a, f, b, c, d, e],
        6,
        [
          [a, c],
          [b, d],
          [g, f],
        ],
      ]);
      // Отменили: она снова сама по себе, там же, где была
      const was = [...s.s.order];
      const far = s.view().up[30]!;
      place(far, a);
      s.do({ a: "drop", x: far });
      expect(s.s.order).toEqual(was);
    });
    it("за последним заказом и дальше остаётся в «Дальше сами»", () => {
      const { a, b, c, d, e, f, g, place, look } = evening();
      const owners = [[a, c], [b, d], []];
      place(f, d);
      expect(look()).toEqual([[a, b, c, d, f, e, g], 4, owners]);
      place(f, g);
      expect(look()).toEqual([[a, b, c, d, e, g, f], 4, owners]);
      const s = start();
      const [x, y, z] = s.view().up as [string, string, string];
      s.do({ a: "place", x: z, after: s.cur.id }, "Вера");
      expect([s.view().up.slice(0, 3), s.s.q, s.owners]).toEqual([[z, x, y], 0, {}]);
    });
    it("отложенная больше не отложена", () => {
      const { s, a, e, place, look } = evening();
      s.do({ a: "later", x: e });
      expect(s.s.later).toEqual([e]);
      place(e, a);
      expect([s.s.later, look()[2]]).toEqual([[], [expect.anything(), expect.anything(), [e]]]);
      expect(s.do({ a: "recall", x: e })).toBe(false);
    });
    it("ставить не за что или нечего: ничего не меняется", () => {
      const { s, now, a, b, place } = evening();
      s.do({ a: "next" });
      const was = JSON.stringify(s.s);
      expect(place(b, now), "та, за которой ставили, уже сыграла").toBe(false);
      expect(place(a, b), "эта уже играет").toBe(false);
      expect(place(now, b), "сыгранная").toBe(false);
      expect(place(b, a), "и так здесь").toBe(false);
      expect([place(b, b), place("нет такой", b), place(b, "нет такой")]).toEqual([false, false, false]);
      for (const after of [undefined, 5, {}]) expect(s.do({ a: "place", x: b, after } as never)).toBe(false);
      expect(JSON.stringify(s.s)).toBe(was);
    });
    it("«Вернуть» ставит отменённый заказ на место по новому порядку", () => {
      const { s, now, a, b, c, d, place, look } = evening();
      place(d, a); // a d b c
      s.do({ a: "drop", x: b });
      place(c, now); // c a d
      s.do({ a: "recall", x: b });
      expect([s.view().up.slice(0, 4), look()[2]]).toEqual([
        [c, a, d, b],
        [[c, a], [d, b], []],
      ]);
    });
    it("песни кончаются и очередь пошла по кругу: двигаются и сыгранные", () => {
      const { s, place } = evening();
      while (s.s.i < 50) s.do({ a: "next" });
      const [x, y, z] = [5, 15, 25].map((k) => s.view().up[k]!) as [string, string, string];
      const up = s.view().up.filter((id) => id !== x);
      place(x, z);
      expect(s.view().up).toEqual([...up.slice(0, 25), x, ...up.slice(25)]);
      place(z, y);
      expect(s.view().up.slice(14, 17)).toEqual([y, z, up[15]!]);
      expect(complete(s)).toBe(true);
    });

    describe("поставленная рукой важнее настроения", () => {
      const mixed = SONGS.map((s, i) => ({ ...s, tags: ["язык:ru", i % 2 ? "настр:танцы" : "настр:хором"] }));
      const sad = (id: string) => mixed.find((x) => x.id === id)!.tags.includes("настр:хором");
      /** Заказали две песни «Хором» и включили «Танцы» */
      const party = (songs: Song[] = mixed) => {
        const s = new Show(songs, TILES, {}, seeded(1));
        const [a, b] = s.view().up.filter(sad).slice(5) as [string, string];
        for (const x of [a, b]) s.do({ a: "add", x }, "Аня");
        s.do({ a: "want", x: "+настр:танцы" });
        const up = () => s.view().up;
        const place = (x: string, after: string) => s.do({ a: "place", x, after }, "Аня");
        return { s, a, b, up, place, mood: () => up().filter(sad) };
      };

      it("заказ уехал в автоподбор: стоит, где поставили", () => {
        const { s, a, b, up, place, mood } = party();
        const [x, y, z] = up().slice(2) as [string, string, string];
        const all = up();
        place(a, y);
        expect([up().slice(0, 5), s.s.q, up().length]).toEqual([[b, x, y, a, z], 1, all.length]);
        // Дальше живёт как все: очередь идёт, соседей смахивают, сервер перезапускают
        s.do({ a: "next" });
        s.do({ a: "later", x });
        expect(up().slice(0, 3)).toEqual([y, a, z]);
        const again = reopen(s, [], s.owners, mixed);
        expect(again.view().up.slice(0, 3)).toEqual([y, a, z]);
        // Сыграла: больше не особенная
        for (const _ of "12") s.do({ a: "next" });
        expect([s.cur.id, mood(), s.s.held]).toEqual([a, [], []]);
      });
      it("прошлая песня вернулась в очередь: от чужой перестановки не исчезает", () => {
        const { s, b, up, place } = party();
        for (const a of ["next", "next", "prev"]) s.do({ a });
        const [first, x, y] = up() as [string, string, string];
        expect(first).toBe(b);
        place(y, first);
        expect(up().slice(0, 3)).toEqual([b, y, x]);
        place(x, s.cur.id);
        expect(up().slice(0, 3)).toEqual([x, b, y]);
        s.do({ a: "add", x: up()[10]! });
        expect(up().slice(1, 4)).toEqual([x, b, y]);
      });
      it("отпускают её смахивание, отмена, «Перемешать» и другое настроение", () => {
        for (const free of ["later", "shuffle", "mood", "drop"]) {
          const { s, a, up, place, mood } = party();
          place(a, up()[4]!);
          expect(mood(), free).toContain(a);
          if (free === "drop") s.do({ a: "add", x: a });
          if (free !== "mood") s.do({ a: free, x: a });
          else for (const x of ["0настр:танцы", "+настр:танцы"]) s.do({ a: "want", x });
          expect(mood(), free).not.toContain(a);
          if (free !== "later") continue;
          // «Вернуть» после смахивания: снова там, где стояла
          const { s: t, a: c, up: line, place: put } = party();
          put(c, line()[4]!);
          const was = line();
          for (const a of ["later", "recall"]) t.do({ a, x: c });
          expect(line()).toEqual(was);
          // А если настроение успели сменить, она всё равно видна
          const x = line()[8]!;
          t.do({ a: "later", x });
          t.do({ a: "want", x: "0настр:танцы" });
          t.do({ a: "want", x: "+настр:хором" });
          t.do({ a: "recall", x });
          expect(line()).toContain(x);
        }
      });
      it("выключили 18+: такая песня уходит сразу, даже поставленная рукой", () => {
        const bold = mixed.map((x, i) => ({ ...x, adult: i === 0 }));
        const s = new Show(bold, TILES, {}, seeded(1));
        s.do({ a: "want", x: `+${ADULT}` });
        s.do({ a: "add", x: "s0" });
        s.do({ a: "place", x: "s0", after: s.view().up[3]! });
        expect([s.view().up[3], s.s.q]).toEqual(["s0", 0]);
        s.do({ a: "want", x: `+${ADULT}` });
        expect(s.view().up).not.toContain("s0");
      });
      describe("но не запрета 18+: без разрешения играет только явный заказ", () => {
        const bold = SONGS.map((x, i) => ({ ...x, adult: i % 2 === 0 }));
        const adult = (id: string) => bold.find((x) => x.id === id)!.adult;
        const [good, bad] = [false, true].map((is) => bold.filter((x) => x.adult === is).map((x) => x.id)) as [
          string[],
          string[],
        ];
        const ban = { a: "want", x: `+${ADULT}` };
        /** Вечер, где 18+ уже разрешили */
        const free = (saved = {}) => {
          const s = new Show(bold, TILES, saved, seeded(1));
          s.do(ban);
          return s;
        };
        const auto = (s: Show) => s.view().up.slice(s.s.q);
        /** Дальше, дальше: что прозвучит само */
        const played = (s: Show) => Array.from({ length: 70 }, () => (s.do({ a: "next" }), s.cur.id));

        it("«Вернуть» такую в автоподбор нельзя, а отменённый заказ можно", () => {
          const s = free();
          const x = auto(s).find(adult)!;
          s.do({ a: "later", x });
          s.do(ban);
          const was = JSON.stringify(s.s);
          expect(s.do({ a: "recall", x })).toBe(false);
          expect(JSON.stringify(s.s)).toBe(was);
          expect(played(s).filter(adult)).toEqual([]);
          s.do({ a: "add", x }, "Аня");
          for (const a of ["drop", "recall"]) s.do({ a, x });
          expect([s.view().up[0], s.s.q, s.ordersOf("Аня")]).toEqual([x, 1, [x]]);
        });
        it("заказ вниз не утащить, среди заказов двигать можно", () => {
          const s = new Show(bold, TILES, {}, seeded(1));
          const x = bold.find((one) => one.adult)!.id;
          const [y, z] = auto(s).slice(5) as [string, string];
          for (const id of [x, y]) s.do({ a: "add", x: id }, "Аня");
          const was = JSON.stringify([s.s, s.owners]);
          expect(s.do({ a: "place", x, after: z })).toBe(false);
          expect(JSON.stringify([s.s, s.owners])).toBe(was);
          expect(s.do({ a: "place", x, after: y })).toBe(true);
          expect([s.view().up.slice(0, 2), s.s.q]).toEqual([[y, x], 2]);
        });
        it("«Назад» пропускает сыгранные 18+, а прерванный заказ оставляет заказом", () => {
          const [p, now] = good as [string, string];
          const x = bad[0]!;
          const s = new Show(bold, TILES, { order: [p, x, now, ...good.slice(2), ...bad.slice(1)], i: 2 }, seeded(1));
          s.do({ a: "prev" });
          expect([s.cur.id, auto(s)[0], s.s.q]).toEqual([p, now, 0]);
          s.do({ a: "playNow", x }, "Аня");
          s.do({ a: "prev" });
          expect([s.cur.id, s.view().up.slice(0, 2), s.s.q]).toEqual([p, [x, now], 1]);
          expect(complete(s)).toBe(true);
        });
        it("«Назад» с первой песни вечера 18+ не включает", () => {
          for (let k = 0; k < 20; k++) {
            const s = new Show(bold, TILES, {}, seeded(k));
            for (let n = 0; n < 10; n++) {
              s.do({ a: "prev" });
              expect(adult(s.cur.id)).toBe(false);
            }
            expect(complete(s)).toBe(true);
          }
        });
        it("переставленная при разрешении не переживает запрет и перезапуск", () => {
          const s = free();
          const x = auto(s).slice(5).find(adult)!;
          s.do({ a: "place", x, after: s.cur.id });
          expect(auto(s)[0]).toBe(x);
          const saved = JSON.parse(JSON.stringify({ ...s.s, taste: {} })) as typeof s.s;
          const again = new Show(bold, TILES, saved, seeded(1));
          expect(auto(again).filter(adult)).toEqual([]);
          expect(played(again).filter(adult)).toEqual([]);
        });
        it("клип исчез, а дальше только 18+: берём разрешённую", () => {
          const again = new Show(
            bold.filter((x) => x.id !== good[29]),
            TILES,
            { order: [...good, ...bad], i: 29 },
            seeded(1),
          );
          expect(adult(again.cur.id)).toBe(false);
          expect(auto(again).filter(adult)).toEqual([]);
        });
        it("под настроение нет ничего: 18+ всё равно не играет", () => {
          const tagged = bold.map((x) => ({ ...x, tags: ["язык:ru", "настр:хором"] }));
          const s = new Show(tagged, TILES, { taste: { "настр:танцы": 1 } }, seeded(1));
          expect(auto(s).length).toBeGreaterThan(0);
          expect(played(s).filter(adult)).toEqual([]);
        });
      });
      it("клипа больше нет: среди поставленных рукой его не помним", () => {
        const s = start();
        const [x, after] = [s.view().up[3]!, s.view().up[8]!];
        s.do({ a: "place", x, after });
        expect(reopen(s).s.held).toEqual([x]);
        expect(reopen(s, [x]).s.held).toEqual([]);
      });
      it("настала полночь: очередь складывается по-новому, а она на своём месте", () => {
        vi.useFakeTimers({ now: new Date("2026-12-31T20:50:00Z") }); // 23:50 в Москве
        const s = new Show(mixed, TILES, {}, seeded(1));
        const [x, after] = [s.view().up[3]!, s.view().up[20]!];
        s.do({ a: "place", x, after });
        const was = s.view().up;
        expect(was[20]).toBe(x);
        vi.setSystemTime(new Date("2026-12-31T21:10:00Z"));
        s.do({ a: "next" });
        expect(s.view().up[19]).toBe(x);
        expect(s.view().up.slice(5, 39)).not.toEqual(was.slice(6));
      });
    });

    /** Что должно получиться, посчитано отдельно и по-простому: очередь это список, заказы это его начало */
    it("случайные вечера: договор держится при любых командах", { timeout: 20_000 }, () => {
      vi.useFakeTimers({ now: new Date("2026-12-31T18:00:00Z") });
      const people = ["Аня", "Боря", "Вера"];
      const moods = [["танцы"], ["хором"], ["танцы", "хором"], ["грустное"]];
      const mixed = SONGS.map((s, i) => ({
        ...s,
        tags: ["язык:ru", ...moods[i % 4]!.map((m) => `настр:${m}`)],
        adult: i % 11 === 0,
      }));
      const deck =
        "place place place place add add drop recall later love prev prev next next playNow shuffle want restart";
      const tried: Record<string, number> = {};
      for (let round = 0; round < 80; round++) {
        const random = seeded(round * 7919 + 13);
        const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
        const songs = round % 2 ? mixed : SONGS;
        let s = new Show(songs, TILES, {}, seeded(round));
        let gone = "";
        /** Поставили рукой, и они ещё ждут своей очереди */
        const held = new Set<string>();
        const cycle = () => [...s.s.order.slice(s.s.i), ...s.s.order.slice(0, s.s.i)];
        for (let step = 0; step < 120; step++) {
          const who = pick(people);
          const a = pick(deck.split(" "));
          const was = { line: cycle(), q: s.s.q, owners: { ...s.owners }, up: s.view().up };
          const orders = was.line.slice(1, was.q + 1);
          if (a === "restart") {
            s = reopen(s, [], s.owners, songs);
            expect([s.cur.id, s.view().up, s.s.q, s.owners]).toEqual([was.line[0]!, was.up, was.q, was.owners]);
            continue;
          }
          const near = [...orders, ...was.up.slice(0, was.q + 4)];
          const x = a === "recall" && gone ? gone : pick(random() < 0.8 ? near : was.line);
          if (a === "drop" || a === "later") gone = x;
          const after = pick(random() < 0.8 ? [was.line[0]!, ...near] : was.line);
          const taste = pick([
            "+настр:танцы",
            "+настр:хором",
            "0настр:танцы",
            "-настр:танцы",
            "18",
            "18",
            "18",
            "clear",
          ]);
          const did = s.do({ a, x: a !== "want" ? x : taste === "18" ? `+${ADULT}` : taste, after }, who);
          const where = `вечер ${round}, шаг ${step}: ${a} ${x} после ${after}`;
          if (did) tried[a] = (tried[a] ?? 0) + 1;
          const { up } = s.view();
          // 18+ запрещены: сами не играют и в автоподборе не стоят
          if (s.s.taste[ADULT] !== 1) {
            const adult = (id: string) => !!s.songs.get(id)!.adult;
            expect(up.slice(s.s.q).filter(adult), where).toEqual([]);
            const asked = [was.line[0], ...orders, ...(a === "playNow" ? [x] : [])];
            if (adult(s.cur.id)) expect(asked, where).toContain(s.cur.id);
          }
          if (a === "place" && did) {
            const line = was.line.filter((id) => id !== x);
            const to = line.indexOf(after) + 1;
            line.splice(to, 0, x);
            const rest = orders.filter((id) => id !== x);
            const ordered = orders.includes(x) ? to <= rest.length + 1 : to <= rest.length;
            const owners = { ...was.owners };
            if (!ordered) delete owners[x];
            else if (!orders.includes(x)) owners[x] = who;
            expect([cycle(), s.s.q, s.owners], where).toEqual([line, rest.length + (ordered ? 1 : 0), owners]);
            // На пульте она сразу после указанной, и никто другой не пропал
            const seen = [s.cur.id, ...up];
            // Отложенной в списке не было: новая строка вытесняет сороковую, а за сороковой не видна сама
            const inside = was.up.includes(x);
            if (inside || after !== was.up[39]) expect(seen[seen.indexOf(after) + 1], where).toBe(x);
            const stay = inside ? was.up : was.up.slice(0, 39);
            expect(
              stay.filter((id) => !up.includes(id)),
              where,
            ).toEqual([]);
          } else if (a === "place" || !did)
            expect([cycle(), s.s.q, s.owners], where).toEqual([was.line, was.q, was.owners]);
          // Поставленная рукой видна, пока не сыграет, её не уберут, не перемешают очередь или не сменят настроение
          if (did && (a === "want" || a === "shuffle")) held.clear();
          if (did && a === "place") held.add(x);
          if (did && (a === "later" || a === "drop")) held.delete(x);
          held.delete(s.cur.id);
          const soon = cycle().slice(1, 41);
          expect(
            [...held].filter((id) => soon.includes(id) && !up.includes(id)),
            where,
          ).toEqual([]);
          // Что бы ни нажали: песни на месте, хозяева только у заказов и у той, что играет
          expect(complete(s), where).toBe(true);
          const now = cycle().slice(0, s.s.q + 1);
          expect(up.slice(0, s.s.q), where).toEqual(now.slice(1));
          expect(
            Object.keys(s.owners).filter((id) => !now.includes(id)),
            where,
          ).toEqual([]);
          // Отменили и сразу передумали: очередь та же
          if (step % 5 === 0 && s.s.q) {
            const y = pick(cycle().slice(1, s.s.q + 1));
            const before = [cycle().slice(0, s.s.q + 1), s.ordersOf(s.owners[y] ?? "")];
            for (const a of ["drop", "recall"]) s.do({ a, x: y }, "Чужой");
            expect([cycle().slice(0, s.s.q + 1), s.ordersOf(s.owners[y] ?? "")], where).toEqual(before);
          }
        }
      }
      for (const n of Object.values(tried)) expect(n).toBeGreaterThan(50);
      expect(Object.keys(tried).length).toBe(11);
    });
  });

  describe("«Назад» заказы не сбрасывает", () => {
    /** Две песни сыграли, третья идёт, за ней заказы Ани и Бори */
    const evening = () => {
      const s = start();
      s.do({ a: "ok" });
      for (let i = 0; i < 2; i++) s.do({ a: "next" });
      const [a, b, c] = [30, 35, 40].map((k) => s.s.order[k]!) as [string, string, string];
      for (const x of [a, c]) s.do({ a: "add", x }, "Аня");
      s.do({ a: "add", x: b }, "Боря");
      const [first, second, now] = s.s.order as [string, string, string];
      return { s, first, second, now, a, b, c };
    };
    const queue = (s: Show) => s.view().up.slice(0, s.s.q);
    const owned = (s: Show) => [s.ordersOf("Аня"), s.ordersOf("Боря")];

    it("прерванная встаёт перед ними, и «Дальше» возвращает всё как было", () => {
      const { s, second, now, a, b, c } = evening();
      const was = structuredClone(s.s.order);
      s.do({ a: "prev" });
      expect([s.cur.id, queue(s), owned(s)]).toEqual([second, [now, a, c, b], [[a, c], [b]]]);
      s.do({ a: "next" });
      expect([s.cur.id, queue(s), owned(s), s.s.order]).toEqual([now, [a, c, b], [[a, c], [b]], was]);
    });
    it("заказов нет: очередь прежняя и заказом ничего не становится", () => {
      const s = start();
      for (let i = 0; i < 3; i++) s.do({ a: "next" });
      const was = [...s.s.order];
      s.do({ a: "prev" });
      expect([s.cur.id, s.s.q, s.s.order, s.owners]).toEqual([was[2]!, 0, was, {}]);
    });
    it("несколько раз подряд, и через начало списка тоже", () => {
      const { s, first, second, now, a, b, c } = evening();
      const last = s.s.order.at(-1)!;
      for (let i = 0; i < 2; i++) s.do({ a: "prev" });
      expect([s.cur.id, queue(s)]).toEqual([first, [second, now, a, c, b]]);
      s.do({ a: "prev" });
      expect([s.cur.id, queue(s), owned(s)]).toEqual([last, [first, second, now, a, c, b], [[a, c], [b]]]);
      const heard = Array.from({ length: 6 }, () => (s.do({ a: "next" }), s.cur.id));
      expect([heard, s.s.q]).toEqual([[first, second, now, a, c, b], 0]);
      expect(complete(s)).toBe(true);
    });
    it("даже если долистать назад весь каталог", () => {
      const { s, a, b, c } = evening();
      for (let i = 0; i < 130; i++) s.do({ a: "prev" });
      expect([s.s.q, complete(s)]).toEqual([59, true]);
      // Очередь занята целиком, прошлой песни нет: начинаем эту сначала
      s.report({ n: s.s.n, pos: 50, dur: 200 });
      const { n } = s.s;
      const [now, line] = [s.cur.id, queue(s)];
      s.do({ a: "prev" });
      expect([s.cur.id, queue(s), s.s.pos, s.s.n]).toEqual([now, line, 0, n + 1]);
      s.do({ a: "next" });
      expect([s.cur.id, queue(s)]).toEqual([line[0]!, line.slice(1)]);
      expect(s.s.order.filter((x) => [a, b, c].includes(x)).length).toBe(3);
    });
    it("прерванный заказ остаётся за своим хозяином, а доигравший нет", () => {
      const { s, now, a, b, c } = evening();
      s.do({ a: "next" });
      expect([s.cur.id, owned(s)]).toEqual([a, [[c], [b]]]);
      s.do({ a: "prev" });
      expect([s.cur.id, queue(s), owned(s)]).toEqual([now, [a, c, b], [[a, c], [b]]]);
      s.do({ a: "next" });
      s.do({ a: "next" });
      s.do({ a: "prev" });
      s.do({ a: "prev" });
      // a уже сменилась следующей: снова встала в очередь, но ничья
      expect([s.cur.id, queue(s), owned(s)]).toEqual([now, [a, c, b], [[c], [b]]]);
    });
    it("«Вернуть» ставит отменённый на место, и прерванную тоже можно отменить и вернуть", () => {
      const { s, now, a, b, c } = evening();
      s.do({ a: "drop", x: c });
      s.do({ a: "prev" });
      expect(queue(s)).toEqual([now, a, b]);
      s.do({ a: "recall", x: c });
      expect([queue(s), owned(s)]).toEqual([
        [now, a, c, b],
        [[a, c], [b]],
      ]);
      s.do({ a: "drop", x: now });
      expect([queue(s), s.s.order.at(-1)]).toEqual([[a, c, b], now]); // почти сыграла: в самый конец
      s.do({ a: "recall", x: now });
      expect(queue(s)).toEqual([now, a, c, b]);
      s.do({ a: "drop", x: a });
      s.do({ a: "next" });
      s.do({ a: "recall", x: a });
      expect([s.cur.id, queue(s), owned(s)]).toEqual([now, [a, c, b], [[a, c], [b]]]);
    });
    it("новый заказ после «Назад» встаёт в конец, перемешивание заказы не трогает", () => {
      const { s, now, a, b, c } = evening();
      s.do({ a: "prev" });
      const d = s.s.order[50]!;
      s.do({ a: "add", x: d }, "Боря");
      s.do({ a: "shuffle" });
      expect([queue(s), s.ordersOf("Боря")]).toEqual([
        [now, a, c, b, d],
        [b, d],
      ]);
    });
    it("переживает перезапуск", () => {
      const { s, now, a, b, c } = evening();
      s.do({ a: "next" });
      const again = reopen(s);
      again.do({ a: "prev" });
      expect([again.cur.id, queue(again), owned(again)]).toEqual([now, [a, c, b], [[a, c], [b]]]);
      const later = reopen(again);
      expect([later.cur.id, queue(later), owned(later)]).toEqual([now, [a, c, b], [[a, c], [b]]]);
      later.do({ a: "next" });
      expect([later.cur.id, queue(later)]).toEqual([a, [c, b]]);
    });
    it("игра идёт дальше, а песня из «Особого момента» прерванную и заказы не теряет", () => {
      const { s, second, now, a, b, c } = evening();
      s.s.own = questions();
      s.do({ a: "own" });
      s.do({ a: "ok" });
      const { phase } = s.s.game!;
      s.do({ a: "prev" });
      expect([s.s.mode, s.s.game!.phase]).toEqual(["game", phase]);
      expect([s.cur.id, queue(s), owned(s)]).toEqual([second, [now, a, c, b], [[a, c], [b]]]);
      s.do({ a: "next" });
      const song = s.s.order[45]!;
      s.begin([{ tag: "", title: "Да!", kind: "yes" }], song);
      s.do({ a: "ok" });
      expect([s.s.mode, s.cur.id, queue(s), owned(s)]).toEqual(["clip", song, [a, c, b], [[a, c], [b]]]);
      s.do({ a: "prev" });
      expect([s.cur.id, queue(s), owned(s)]).toEqual([now, [song, a, c, b], [[a, c], [b]]]);
    });
  });

  it("перематывает в пределах песни", () => {
    const s = start();
    expect(s.do({ a: "seek", x: 10 })).toBe(false);
    s.report({ n: 1, pos: 5, dur: 200 });
    expect(s.do({ a: "seek", x: 500 })).toBe(true);
    expect(s.s.pos).toBe(199);
    expect(s.do({ a: "seek", x: NaN })).toBe(false);
    expect(s.do({ a: "seek", x: "10" })).toBe(false);
  });

  it("не переключает дважды из-за опоздавшего сообщения", () => {
    const s = start();
    s.do({ a: "next" });
    expect(s.report({ n: 1, ended: true })).toBe(false);
    expect(s.s.i).toBe(1);
    expect(s.report({ n: 2, ended: true })).toBe(true);
    expect(s.s.i).toBe(2);
  });

  it("клип у экрана ещё не открылся: место песни не стирается", () => {
    const s = start();
    s.report({ n: 1, pos: 50, dur: 200 });
    s.report({ n: 1, pos: 0, dur: undefined, stuck: true });
    s.report({ n: 1, pos: 0, dur: 0 });
    expect([s.s.pos, s.s.dur]).toEqual([50, 200]);
  });

  it("после перезапуска продолжает с того же места", () => {
    const s = start();
    s.do({ a: "ok" });
    s.do({ a: "next" });
    s.report({ n: 2, pos: 71.26, dur: 200 });
    s.do({ a: "shift", x: 0.2 });
    const saved = JSON.parse(JSON.stringify(s.s));
    const again = start(saved);
    expect([again.cur.id, again.s.pos, again.s.mode, again.s.order]).toEqual([s.cur.id, 71.3, "clip", s.s.order]);
    expect(again.view().song).toMatchObject({ shift: 0.2, moved: 0.2 });
    const fewer = new Show(
      SONGS.filter((x) => x.id !== s.s.order[0]),
      TILES,
      saved,
    );
    expect(fewer.cur.id).toBe(s.cur.id);
  });
});

describe("сердечки и свайп", () => {
  const ahead = (s: Show) => s.view().up;
  it("любимая встаёт за заказами и прежними любимыми", () => {
    const s = start();
    const [a, , b, c, d] = ahead(s) as [string, string, string, string, string];
    s.do({ a: "add", x: d });
    expect(s.do({ a: "love", x: c })).toBe(true);
    s.do({ a: "love", x: b });
    expect(ahead(s).slice(0, 4)).toEqual([d, c, b, a]);
    s.do({ a: "love", x: c }); // погасили: место не меняется
    expect(s.s.loved).toEqual([b]);
    expect(ahead(s).slice(0, 4)).toEqual([d, c, b, a]);
    s.do({ a: "shuffle" });
    expect(ahead(s).slice(0, 2)).toEqual([d, b]);
    expect(s.do({ a: "love", x: "чужая" })).toBe(false);
  });
  it("ту, что играет, можно отметить, и она не сдвинется", () => {
    const s = start();
    const { id } = s.cur;
    const was = ahead(s);
    s.do({ a: "love", x: id });
    expect([s.cur.id, s.s.loved, ahead(s)]).toEqual([id, [id], was]);
  });
  it("свайп уносит в самый конец очереди, «Вернуть» ставит обратно", () => {
    const s = start();
    const was = ahead(s);
    const [a, b] = was as [string, string];
    s.do({ a: "add", x: b });
    s.do({ a: "love", x: b });
    expect(s.do({ a: "later", x: b })).toBe(true);
    expect([s.s.q, s.s.loved, s.s.order.at(-1)]).toEqual([0, [], b]);
    s.do({ a: "shuffle" });
    expect(s.s.order.at(-1)).toBe(b); // перемешали, а она всё равно последняя
    expect(s.do({ a: "recall", x: b })).toBe(true);
    expect([s.s.q, s.s.loved, ahead(s)[0]]).toEqual([1, [b], b]);
    expect(s.do({ a: "recall", x: b })).toBe(false);
    expect(s.do({ a: "later", x: s.cur.id })).toBe(false);
    s.do({ a: "later", x: a });
    s.do({ a: "playNow", x: a });
    expect(s.s.later).toEqual([]);
  });
});

describe("нажатие при плохой связи", () => {
  const lit = () => {
    const s = start();
    s.do({ a: "ok" });
    s.report({ n: 1, pos: 50, dur: 200 });
    return s;
  };
  it("двое нажали «Дальше» вместе: ушла одна песня", () => {
    const s = lit();
    expect([s.do({ a: "next", n: 1 }, "Анна"), s.do({ a: "next", n: 1 }, "Борис")]).toEqual([true, false]);
    expect([s.s.n, s.s.i]).toEqual([2, 1]);
    // Увидели новую: дальше можно
    expect(s.do({ a: "next", n: 2 }, "Борис")).toBe(true);
    // Страница, открытая до обновления, номера не шлёт
    expect(s.do({ a: "next" })).toBe(true);
    expect(s.s.n).toBe(4);
  });
  it("номер не тот или не число: не меняется ничего", () => {
    const s = lit();
    const was = JSON.stringify(s.s);
    const n = [0, 2, -1, 1.5, NaN, "1", null, {}, [1], true];
    for (const a of ["next", "prev", "seek", "shift", "play", "vp", "right", "menu", "ok"])
      for (const x of n) expect(s.do({ a, x: 0.2, n: x as number })).toBe(false);
    expect(JSON.stringify(s.s)).toBe(was);
  });
  it("перемотка и сдвиг слов опоздали: новую песню не трогают", () => {
    const s = lit();
    s.report({ n: 1, ended: true });
    s.report({ n: 2, pos: 3, dur: 200 });
    expect([s.do({ a: "seek", x: 100, n: 1 }), s.do({ a: "shift", x: 0.2, n: 1 })]).toEqual([false, false]);
    expect([s.s.pos, s.view().song.moved]).toEqual([3, 0]);
    expect([s.do({ a: "seek", x: 100, n: 2 }), s.do({ a: "shift", x: 0.2, n: 2 })]).toEqual([true, true]);
  });
  it("стрелка: второе нажатие с тем же номером листает, третье опоздало", () => {
    for (const a of ["right", "left"]) {
      const s = lit();
      expect([1, 2, 3].map(() => s.do({ a, n: 1 }))).toEqual([true, true, false]);
      expect(s.s.n).toBe(2);
    }
  });
  it("«ОК» с телевизора: в песне просит паузу и дважды её не переключит, в меню и играх x ничего не значит", () => {
    const s = start();
    s.do({ a: "ok", x: 0 });
    expect([s.s.on, s.s.paused]).toEqual([true, false]);
    for (const [x, paused] of [
      [0, true],
      [0, true],
      [1, false],
      [1, false],
    ] as const) {
      s.do({ a: "ok", x });
      expect(s.s.paused).toBe(paused);
    }
    s.do({ a: "ok" });
    s.do({ a: "ok" });
    expect(s.s.paused).toBe(false);
    // Экран был на песне, а кто-то уже открыл меню, настройки или игру
    s.s.own = questions();
    for (const x of [0, 1, undefined]) {
      s.do({ a: "go", x: "clip" });
      s.s.panel = 0;
      s.do({ a: "ok", x });
      expect([s.s.panel, s.s.paused]).toEqual([0, false]);
      s.do({ a: "go", x: "menu" });
      s.s.sel = TILES.findIndex((t) => t.action === "karaoke");
      s.do({ a: "ok", x });
      expect([s.s.mode, s.s.paused]).toEqual(["clip", false]);
      s.do({ a: "own" });
      const { phase } = s.s.game!;
      s.do({ a: "ok", x });
      expect([s.s.mode, s.s.game!.phase === phase, s.s.paused]).toEqual(["game", false, false]);
      s.do({ a: "stop" });
    }
  });
  it("выключатель делает, что просили, и второй раз ничего не меняет", () => {
    const s = lit();
    for (const a of ["mute", "kar", "sms", "qr", "talks"] as const)
      for (const x of [1, 0, 1]) {
        s.do({ a, x });
        expect([s.s[a], s.do({ a, x }), s.s[a]]).toEqual([!!x, false, !!x]);
      }
    expect([s.do({ a: "play", x: 0 }), s.s.paused, s.do({ a: "play", x: 0 }), s.s.paused]).toEqual([
      true,
      true,
      false,
      true,
    ]);
    expect([s.do({ a: "play", x: 1 }), s.s.paused, s.do({ a: "play", x: 1 }), s.s.paused]).toEqual([
      true,
      false,
      false,
      false,
    ]);
    // Без x переключаем, как раньше, а ерунду не слушаем
    for (const [a, key] of [
      ["play", "paused"],
      ["mute", "mute"],
      ["talks", "talks"],
    ] as const) {
      const was = s.s[key];
      for (const x of [2, -1, 0.5, "1", "", null, true]) expect(s.do({ a, x: x as number })).toBe(false);
      expect(s.s[key]).toBe(was);
      expect([s.do({ a }), s.s[key]]).toEqual([true, !was]);
    }
  });
  it("«Аркадий, тихо!» с желаемым состоянием обрывает его на полуслове", () => {
    const s = lit();
    s.report({ n: 1, ended: true }, "Дальше песня");
    expect([s.do({ a: "talks", x: 1 }), s.s.intro]).toEqual([false, true]);
    expect([s.do({ a: "talks", x: 0 }), s.s.talks, s.s.intro, s.s.say]).toEqual([true, false, false, null]);
  });
  it("Аркадий говорит поверх новой песни: двое нажали «Дальше», замолчал он один, песня та же", () => {
    vi.useFakeTimers();
    const s = lit();
    s.report({ n: 1, ended: true }, "Дальше песня");
    expect([s.do({ a: "next", n: 2 }, "Анна"), s.s.intro, s.s.n]).toEqual([true, false, 2]);
    expect([s.do({ a: "next", n: 2 }, "Борис"), s.s.n]).toEqual([false, 2]);
    // Тот же телефон жмёт снова: он уже видел тишину и хочет другую песню
    expect([s.do({ a: "next", n: 2 }, "Анна"), s.s.n]).toEqual([true, 3]);
    // И Борис, когда разобрался
    s.report({ n: 3, ended: true });
    s.report({ n: 4, ended: true }, "И снова песня");
    expect([s.s.intro, s.do({ a: "next", n: 5 }, "Анна"), s.do({ a: "next", n: 5 }, "Борис")]).toEqual([
      true,
      true,
      false,
    ]);
    vi.advanceTimersByTime(3000);
    expect([s.do({ a: "next", n: 5 }, "Борис"), s.s.n]).toEqual([true, 6]);
  });
  it("под конец песни «Дальше» под голосом листает, и тоже один раз", () => {
    const s = lit();
    s.report({ n: 1, ended: true });
    s.report({ n: 2, pos: 192, dur: 200, near: true }, "Дальше песня");
    expect([s.s.intro, s.do({ a: "next", n: 2 }, "Анна"), s.do({ a: "next", n: 2 }, "Борис")]).toEqual([
      true,
      true,
      false,
    ]);
    expect([s.s.n, s.s.intro]).toEqual([3, false]);
  });
  it("вечер из файла: номер песни тот же, а исчез клип, и он уже другой", () => {
    const s = lit();
    s.do({ a: "next", n: 1 });
    const back = reopen(s);
    expect([back.s.n, back.do({ a: "next", n: 1 }), back.do({ a: "next", n: 2 }), back.s.n]).toEqual([
      2,
      false,
      true,
      3,
    ]);
    const gone = reopen(s, [s.cur.id]);
    expect([gone.s.n, gone.do({ a: "next", n: 2 }), gone.s.n]).toEqual([3, false, 3]);
    // Экраны после перезапуска расскажут о себе сами
    expect(Object.keys(start({ still: true, late: 2 }).view())).not.toContain("still");
  });
});

describe("время песни между отчётами экрана", () => {
  const lit = () => {
    vi.useFakeTimers();
    const s = start();
    s.do({ a: "ok" });
    s.report({ n: 1, pos: 50, dur: 200 });
    return s;
  };
  const after = (s: Show, seconds: number, stands = false) => {
    s.roll(stands);
    vi.advanceTimersByTime(seconds * 1000);
    s.roll(stands);
    return s.s.pos;
  };
  it("идёт само, но молчащему экрану верим недолго и за конец песни не уходим", () => {
    const s = lit();
    expect([after(s, 4), after(s, 0.05), after(s, 0.05)]).toEqual([54, 54, 54.1]);
    expect([after(s, 60), after(s, 60)]).toEqual([62, 62]);
    s.report({ n: 1, pos: 195, dur: 198 });
    expect(after(s, 10)).toBe(198);
  });
  it("частые нажатия его не тормозят, а в файл ложатся десятые", () => {
    const s = lit();
    for (let i = 0; i < 300; i++) after(s, 0.017);
    expect(s.s.pos).toBe(55.1);
  });
  it("на паузе стоит там, где нажали, и потом идёт оттуда же", () => {
    const s = lit();
    after(s, 3);
    s.do({ a: "play", x: 0 });
    expect([s.s.pos, after(s, 300)]).toEqual([53, 53]);
    s.do({ a: "play", x: 1 });
    expect(after(s, 4)).toBe(57);
  });
  it("после перемотки ждёт экран, а отчёт с прежнего места не слушает", () => {
    const s = lit();
    after(s, 2);
    s.do({ a: "seek", x: 150 });
    expect(after(s, 2)).toBe(150);
    s.report({ n: 1, pos: 54, dur: 200 });
    expect(after(s, 1)).toBe(150);
    s.report({ n: 1, pos: 150.4, dur: 200 });
    expect(after(s, 1)).toBe(151.4);
    // Экран так и не перемотал: через пять секунд верим ему
    s.do({ a: "seek", x: 20 });
    vi.advanceTimersByTime(5000);
    s.report({ n: 1, pos: 157, dur: 200 });
    expect(after(s, 1)).toBe(158);
  });
  it("короткую перемотку старый отчёт не отменяет, а экран, который её не сделал, потом снова главный", () => {
    for (const to of [46, 53, 40, 0]) {
      const s = lit();
      s.do({ a: "seek", x: to });
      for (let i = 1; i < 5; i++) {
        vi.advanceTimersByTime(1000);
        if (to > 50 && i > 2) break; // доиграл до места перемотки сам: отличить нельзя и незачем
        s.report({ n: 1, pos: 50 + i, dur: 200 });
        expect(s.s.pos).toBe(to);
      }
      vi.advanceTimersByTime(2000);
      s.report({ n: 1, pos: 57, dur: 200 });
      expect(after(s, 1)).toBe(58);
    }
  });
  it("на паузе место после перемотки не растёт: старый отчёт её не отменяет, как бы ни опоздал", () => {
    const s = lit();
    s.do({ a: "play", x: 0 });
    s.do({ a: "seek", x: 48 });
    after(s, 2.1);
    s.report({ n: 1, pos: 50, dur: 200 });
    expect(s.s.pos).toBe(48);
    s.report({ n: 1, pos: 48, dur: 200 });
    s.do({ a: "play", x: 1 });
    expect(after(s, 1)).toBe(49);
    // Перемотали, секунду песня шла, и её остановили: отчёт отсюда честный, из прежнего места нет
    s.do({ a: "seek", x: 40 });
    after(s, 1);
    s.do({ a: "play", x: 0 });
    after(s, 2);
    s.report({ n: 1, pos: 42, dur: 200 });
    expect(s.s.pos).toBe(40);
    s.report({ n: 1, pos: 40.9, dur: 200 });
    expect(s.s.pos).toBe(40.9);
  });
  it("перемотали и сразу сменили песню: новая от перемотки не глохнет", () => {
    const s = lit();
    s.do({ a: "seek", x: 150 });
    s.do({ a: "next" });
    s.report({ n: 2, pos: 0.4, dur: 180 });
    expect([after(s, 1), s.s.dur]).toEqual([1.4, 180]);
  });
  it("новая песня ждёт экран, прослушанная попадает в историю", () => {
    const s = lit();
    s.report({ n: 1, ended: true });
    expect([after(s, 9), s.s.hist.length]).toEqual([0, 1]);
    s.report({ n: 2, pos: 1, dur: 200 });
    after(s, 4);
    s.do({ a: "next" });
    expect(s.s.hist.length).toBe(1); // пять секунд: пролистнули
    s.report({ n: 3, pos: 17, dur: 200 });
    after(s, 4);
    s.do({ a: "next" });
    expect(s.s.hist.length).toBe(2);
  });
  it("стоит, пока на экране другое или клип ждёт сеть", () => {
    const s = lit();
    s.do({ a: "go", x: "tv" });
    expect(after(s, 5)).toBe(50);
    s.do({ a: "go", x: "clip" });
    expect([after(s, 5, true), after(s, 1)]).toEqual([50, 51]);
    s.begin([{ tag: "", title: "Да!", kind: "yes" }], null);
    expect(after(s, 5)).toBe(51);
    s.do({ a: "ok" });
    expect(after(s, 1)).toBe(52);
    s.report({ n: 1, pos: 52.2, dur: 200, stuck: true });
    expect(after(s, 5)).toBe(52.2);
    s.report({ n: 1, pos: 52.3, dur: 200 });
    s.report({ n: 1, stuck: true });
    expect(after(s, 5)).toBe(52.3);
  });
  it("отрывок в загадке и урок занимают клип: потом ждём, с какого места он откроется", () => {
    const media = { clip: "c", at: 5, gain: 1, mute: false };
    const quiz = () => [{ id: "q", kind: "Вопрос от своих", text: "Что это?", answer: "Песня", open: media }];
    vi.useFakeTimers();
    const s = new Show(SONGS, TILES, {}, seeded(1), quiz as never);
    s.do({ a: "ok" });
    s.report({ n: 1, pos: 50, dur: 200 });
    s.do({ a: "tile", x: "battle" });
    for (let i = 0; i < 9 && !s.view().game!.media; i++) {
      expect(after(s, 1)).toBe(51 + i); // пока правила и вопрос, песня идёт фоном
      s.do({ a: "ok" });
    }
    expect(s.view().game!.media).toEqual(media);
    const { pos } = s.s;
    s.report({ n: 1, pos: pos + 0.3, dur: 200 }); // экран сказал, где оставил песню
    expect(after(s, 5)).toBe(pos + 0.3);
    s.do({ a: "stop" });
    expect(after(s, 3)).toBe(pos + 0.3);
    s.report({ n: 1, pos: 60, dur: 200 });
    s.do({ a: "guide" });
    expect(after(s, 5)).toBe(60);
  });
  it("Аркадий вступает у конца песни, как и раньше", () => {
    const s = lit();
    s.report({ n: 1, ended: true });
    s.report({ n: 2, pos: 188, dur: 200 });
    after(s, 4);
    expect(s.report({ n: 2, pos: 192, dur: 200, near: true }, "Дальше песня")).toBe(true);
    after(s, 9);
    expect([s.s.pos, s.s.intro, s.s.n]).toEqual([200, true, 2]);
    expect(s.report({ n: 2, ended: true })).toBe(true);
    expect([s.s.pos, s.s.intro, s.s.n]).toEqual([0, true, 3]);
  });
});

describe("перебивки", () => {
  const end = (s: Show, line: string | null = "Дальше песня") => s.report({ n: s.s.n, ended: true }, line);
  it("идут после первой песни, потом через две", () => {
    const s = start();
    s.do({ a: "ok" });
    const heard = Array.from({ length: 6 }, () => {
      end(s);
      const { intro } = s.s;
      s.do({ a: "hush" });
      return intro;
    });
    expect(heard).toEqual([true, false, true, false, true, false]);
  });

  it("Аркадий вступает под конец песни и договаривает поверх новой", () => {
    const s = start();
    s.do({ a: "ok" });
    const near = (line: string | null) => s.report({ n: s.s.n, pos: 192, dur: 200, near: true }, line);
    expect(near(null)).toBe(false); // ещё не сочинил
    expect(near("Дальше песня")).toBe(true);
    const { n } = s.s;
    expect(near("Дальше песня")).toBe(false); // второй раз не вступает
    end(s);
    expect([s.s.n, s.s.intro, s.s.say]).toEqual([n + 1, true, "Дальше песня"]);
    s.do({ a: "next" }); // песня уже идёт, пропускаем только разговор
    expect([s.s.n, s.s.intro, s.s.say]).toEqual([n + 1, false, null]);
    expect(near("Рано")).toBe(false); // теперь две песни подряд без него
    end(s);
    expect(near("Пора")).toBe(true);
    s.do({ a: "next" }); // а под конец старой «Дальше» переключает песню
    expect([s.s.n, s.s.intro]).toEqual([n + 3, false]);
  });
  it("выключаются, пропускаются и не звучат за столом", () => {
    const s = start();
    s.do({ a: "ok" });
    end(s, null); // не успел придумать: песня идёт сразу, попробует после следующей
    expect(s.s.intro).toBe(false);
    end(s);
    expect(s.s.intro).toBe(true);
    const { n } = s.s;
    s.do({ a: "next" });
    expect([s.s.n, s.s.intro, s.s.say]).toEqual([n, false, null]);
    for (let i = 0; i < 3 && !s.s.intro; i++) end(s);
    s.do({ a: "talks" }); // на полуслове
    expect([s.s.talks, s.s.intro, s.s.say]).toEqual([false, false, null]);
    for (let i = 0; i < 3; i++) end(s);
    expect(s.between).toBe(null);
    s.do({ a: "talks" });
    s.do({ a: "go", x: "rest" });
    end(s);
    expect(s.s.intro).toBe(false);
  });
  it("экран договорил: слова остаются отставшему, прошлая реплика новую не снимает, «Дальше» обрывает и его", () => {
    const s = start();
    s.do({ a: "ok" });
    end(s);
    const { n, sayn } = s.s;
    for (const x of [sayn - 1, undefined]) expect(s.do({ a: "said", x })).toBe(false);
    expect(s.s.intro).toBe(true);
    expect(s.do({ a: "said", x: sayn })).toBe(true);
    expect([s.s.intro, s.s.say, s.s.sayn]).toEqual([false, "Дальше песня", sayn]);
    expect(s.do({ a: "said", x: sayn })).toBe(false); // второй экран договорил следом
    s.do({ a: "next" });
    expect([s.s.n, s.s.say]).toEqual([n + 1, null]);
  });
  it("клип не открылся: песню сменил не гость, он договаривает", () => {
    const s = start();
    s.do({ a: "ok" });
    end(s);
    const { n } = s.s;
    s.report({ n, ended: true, broken: true });
    expect([s.s.n, s.s.intro, s.s.say]).toEqual([n + 1, true, "Дальше песня"]);
  });
  it("сервер перезапустили на полуслове: реплика жива, пока её ещё могут говорить, на паузе срок стоит", () => {
    vi.useFakeTimers();
    const s = start();
    s.seconds = () => 12;
    s.do({ a: "ok" });
    end(s);
    const { sayn } = s.s;
    const seen = (x: Show) => [x.s.intro, x.s.say, x.s.sayn];
    const alive = [true, "Дальше песня", sayn];
    vi.advanceTimersByTime(20_000);
    expect(seen(reopen(s))).toEqual(alive);
    s.roll();
    s.do({ a: "play", x: 0 });
    vi.advanceTimersByTime(3600_000);
    expect(seen(reopen(s))).toEqual(alive);
    s.roll();
    expect(s.overdue).toBe(false);
    s.do({ a: "play", x: 1 });
    vi.advanceTimersByTime(20_000);
    expect(seen(reopen(s))).toEqual([false, null, sayn]);
    s.roll();
    expect(s.overdue).toBe(true);
    vi.useRealTimers();
  });
  it("в старом файле срока нет: реплика уже не звучит", () => {
    const s = start();
    s.do({ a: "ok" });
    end(s);
    const { aloud: _, ...old } = s.s;
    const back = start(JSON.parse(JSON.stringify(old)) as object);
    expect([back.s.intro, back.s.say]).toEqual([false, null]);
    expect(back.view()).not.toHaveProperty("aloud");
  });
});

describe("игра", () => {
  const lines = (i: number) =>
    [
      `куплет номер ${i} начало`,
      `припев раз два ${i}`,
      `ответ три четыре ${i}`,
      `припев раз два ${i}`,
      `ответ три четыре ${i}`,
    ].map((text, k) => ({ start: k * 5 + 10, end: k * 5 + 14, text }));
  const words = new Map(SONGS.map((s, i) => [s.clip, lines(i)]));
  const play = (game: GameName) => {
    const s = new Show(SONGS, TILES, {}, seeded(3), makeQuiz(SONGS, words));
    s.do({ a: "ok" });
    s.do({ a: "menu" });
    s.s.sel = tileIndex(game);
    s.do({ a: "ok" });
    return s;
  };
  const ready = (s: Show) => s.do({ a: "ok" });

  it("сначала правила, повторяет нехотя, вопросы только после готовности", () => {
    const s = play("battle");
    const said = [s.script!];
    expect([s.view().game!.phase, s.view().game!.media, s.view().game!.picture]).toEqual(["rules", null, null]);
    expect(said[0]).toContain("Аркадий Мандаринов");
    const shown = JSON.stringify(s.view().game);
    for (const q of s.s.game!.list) expect(shown).not.toContain(q.text);
    for (let k = 0; k < 4; k++) {
      s.do({ a: "left" });
      said.push(s.script!);
      expect(said[k + 1]).not.toBe(said[k]);
    }
    expect(s.do({ a: "score", x: 0 })).toBe(false);
    ready(s);
    expect([s.s.game!.phase, s.s.game!.i, s.s.game!.score]).toEqual(["title", 0, [0, 0]]);
    expect(JSON.stringify(s.view().game)).not.toContain(s.s.game!.list[0]!.text);
    s.do({ a: "ok" });
    expect(s.s.game!.phase).toBe("ask");
    s.do({ a: "stop" });
    expect(s.s.mode).toBe("menu");
  });

  it("объявляет каждый вопрос битвы и говорит об исходе", () => {
    const s = play("battle");
    ready(s);
    const titles: string[] = [];
    for (let i = 0; i < s.s.game!.list.length; i++) {
      const q = s.s.game!.list[i]!;
      if (s.s.game!.phase === "title") {
        titles.push(q.kind);
        expect(s.script).toContain(q.kind);
        s.do({ a: "ok" });
      }
      expect(s.script!.length).toBeGreaterThan(10);
      expect(s.script).not.toContain(q.answer);
      s.do({ a: "open" });
      s.do({ a: "score", x: i % 2 ? 1 : -1 });
      expect(s.s.game!.phase).toBe("react");
      expect(s.script!.includes("Шуба")).toBe(i % 2 === 1);
      expect(s.view().game!.answer).toBe(q.answer);
      expect(s.do({ a: "score", x: 0 })).toBe(false); // второе нажатие очка не добавит
      s.do({ a: "ok" });
    }
    expect(s.s.game!.phase).toBe("end");
    // Каждая рубрика идёт подряд и открывается заставкой один раз
    expect(titles).toEqual([...new Set(s.s.game!.list.map((q) => q.kind))]);
  });

  it("угадали все: очко обеим командам", () => {
    const s = play("reviews");
    ready(s);
    s.do({ a: "open" });
    s.do({ a: "score", x: 2 });
    expect([s.s.game!.phase, s.s.game!.score]).toEqual(["react", [1, 1]]);
    expect(s.view().game!.note).toContain("обеим командам");
    expect(s.do({ a: "score", x: 2 })).toBe(false);
  });
  it("прячет ответ, считает очки и доходит до итога", () => {
    const s = play("reviews");
    ready(s);
    const total = s.s.game!.list.length;
    expect(total).toBe(8);
    expect(s.do({ a: "score", x: 0 })).toBe(false); // сначала ответ
    for (let i = 0; i < total; i++) {
      const { answer } = s.s.game!.list[i]!;
      expect(s.view().game!.answer).toBe(null);
      expect(JSON.stringify(s.view().game)).not.toContain(answer);
      s.do({ a: "open" });
      expect(s.view().game!.answer).toBe(answer);
      s.do({ a: "score", x: i < 5 ? 0 : -1 });
      s.do({ a: "ok" });
    }
    expect([s.s.game!.phase, s.s.game!.score]).toEqual(["end", [5, 0]]);
    expect(s.script).toContain("Оливье");
    s.do({ a: "ok" });
    expect([s.s.mode, s.s.game]).toEqual(["clip", null]);
  });

  it("берёт припев, не повторяет вопросы и помнит недоигранное", () => {
    const s = play("battle");
    const next = s.s.game!.list.find((q) => q.kind === "Продолжи песню")!;
    expect([next.text.slice(0, 6), next.answer.slice(0, 5)]).toEqual(["Припев", "ответ"]);
    const first = s.s.game!.list.map((q) => q.id);
    ready(s);
    if (s.s.game!.phase === "title") s.do({ a: "ok" });
    s.do({ a: "open" });
    s.do({ a: "menu" });
    s.do({ a: "ok" });
    expect(s.s.game!.phase).toBe("answer");
    s.do({ a: "stop" });
    s.do({ a: "ok" });
    expect(s.s.game!.list.some((q) => first.includes(q.id))).toBe(false);
  });
});

describe("свои песни и вопросы", () => {
  it("берёт ссылки только с наших площадок и приводит к одному виду", () => {
    const yt = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    for (const x of [
      "https://youtu.be/dQw4w9WgXcQ?si=1",
      "m.youtube.com/watch?v=dQw4w9WgXcQ&t=5",
      "youtube.com/shorts/dQw4w9WgXcQ",
    ])
      expect(cleanLink(x)).toBe(yt);
    expect(cleanLink("https://vk.com/feed?z=video-12_34%2Fabc")).toBe("https://vkvideo.ru/video-12_34");
    const rutube = "https://rutube.ru/video/9a7881df5ce273173b49fdeedbf16e1f/";
    expect(cleanLink(`${rutube}?r=a`)).toBe(rutube);
    for (const x of [
      "",
      "http://127.0.0.1:2031",
      "file:///etc/passwd",
      "https://youtube.com.evil.ru/watch?v=dQw4w9WgXcQ",
      "https://evil@youtube.com/",
      "--exec x",
      "https://youtube.com/playlist?list=1",
    ])
      expect(cleanLink(x)).toBe(null);
  });

  it("читает субтитры площадки", () => {
    const vtt =
      "WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.000 align:start\n♪ <c>Раз</c>\nдва ♪\n\n01:02.000 --> 01:03.000\n[музыка]\n";
    expect(parseVtt(vtt)).toEqual([{ start: 1.5, end: 3, text: "Раз два" }]);
  });

  it("клип гостя встаёт в очередь и переживает перезапуск, свои вопросы играются", () => {
    const s = start();
    s.do({ a: "ok" });
    s.addSong({ ...SONGS[0]!, id: "link:x", title: "Наша", clip: "x" });
    expect(s.view().up[0]).toBe("link:x");
    const again = start(JSON.parse(JSON.stringify(s.s)));
    expect(again.view().up[0]).toBe("link:x");
    expect(s.do({ a: "own" })).toBe(false);
    s.s.own = questions();
    s.do({ a: "own" });
    s.do({ a: "ok" }); // правила
    expect([s.s.mode, s.view().game!.text, s.view().game!.answer]).toEqual(["game", "Кто печёт пирог?", null]);
    expect(JSON.stringify(s.view())).not.toContain("Оля");
  });
});

describe("защита", () => {
  it("пускает всплеск, потом капает, соседей не трогает", () => {
    let now = 0;
    const l = new Limit(3, 1, () => now);
    expect([1, 2, 3, 4].map(() => l.ok("a"))).toEqual([true, true, true, false]);
    expect(l.ok("b")).toBe(true);
    now = 1000;
    expect([l.ok("a"), l.ok("a")]).toEqual([true, false]);
  });

  it("не верит чужому заголовку с адресом", () => {
    expect(address("8.8.8.8", "1.1.1.1")).toBe("8.8.8.8");
    expect(address("100.128.0.1", "1.1.1.1")).toBe("100.128.0.1");
    for (const proxy of ["127.0.0.1", "::ffff:100.101.2.3", "192.168.1.5"])
      expect(address(proxy, "6.6.6.6, 1.1.1.1")).toBe("1.1.1.1");
  });
  it("подсеть IPv6 это один гость, как её ни запиши", () => {
    for (const ip of ["2001:db8:1:2:3:4:5:6", "2001:0DB8:0001:ff::1", "2001:db8:1::"])
      expect(address(ip, null)).toBe("2001:db8:1");
    for (const ip of ["2001:db8::1", "2001:db8::2", "2001:db8:0:5::7"]) expect(address(ip, null)).toBe("2001:db8:0");
    expect(address("::ffff:8.8.8.8", null)).toBe("::ffff:8.8.8.8");
  });
});

describe("пульт во время клипа", () => {
  const playing = () => {
    const s = start();
    s.do({ a: "ok" });
    s.do({ a: "right" }); // подсказка
    s.do({ a: "right" });
    s.report({ n: s.s.n, pos: 60, dur: 200 });
    return s;
  };
  it("листает только вторым нажатием, а влево сперва возвращает к началу", () => {
    const s = playing();
    const { n } = s.s;
    s.do({ a: "right" });
    expect([s.s.n, s.s.pos, s.s.again!.a]).toEqual([n, 60, "right"]);
    s.do({ a: "left" });
    expect([s.s.n, s.s.pos, s.s.again!.a]).toEqual([n, 0, "left"]);
    const { id } = s.cur;
    s.do({ a: "left" });
    expect([s.s.n, s.s.again]).toEqual([n + 1, null]);
    s.do({ a: "right" });
    s.do({ a: "right" });
    expect(s.cur.id).toBe(id);
  });
  it("второе нажатие через долгую паузу считается первым", () => {
    const s = playing();
    const { n } = s.s;
    vi.useFakeTimers();
    s.do({ a: "right" });
    vi.advanceTimersByTime(3000);
    s.do({ a: "right" });
    vi.useRealTimers();
    expect(s.s.n).toBe(n);
  });
  it("ОК ставит на паузу, вниз дважды открывает меню, а за столом возвращает клип", () => {
    const s = playing();
    s.do({ a: "ok" });
    expect(s.s.paused).toBe(true);
    s.do({ a: "ok" });
    s.do({ a: "down" });
    expect([s.s.paused, s.s.mode]).toEqual([false, "clip"]);
    s.do({ a: "down" });
    expect(s.s.mode).toBe("menu");
    s.do({ a: "go", x: "rest" });
    s.do({ a: "down" });
    s.do({ a: "down" });
    expect(s.s.mode).toBe("clip");
  });
  it("вверх открывает настройки плеера, вниз с последней строки закрывает", () => {
    const s = playing();
    const { vol, kar } = s.s;
    s.do({ a: "up" });
    s.do({ a: "ok" });
    expect(s.s.kar).toBe(!kar);
    s.do({ a: "down" });
    s.do({ a: "down" });
    s.do({ a: "right" });
    expect([s.s.vol, s.s.panel]).toEqual([vol + 5, 2]);
    s.do({ a: "down" });
    s.do({ a: "right" });
    expect([s.s.eve, s.s.country]).toEqual(["show", "by"]);
    s.do({ a: "left" });
    expect([s.s.eve, s.s.country]).toEqual(["show", "ru"]);
    s.do({ a: "left" });
    expect(s.s.eve).toBe("bells");
    s.do({ a: "left" });
    expect(s.s.eve).toBe("tv");
    s.do({ a: "down" });
    expect(s.s.panel).toBe(null);
    s.do({ a: "up" });
    s.do({ a: "back" });
    expect([s.s.panel, s.s.mode]).toEqual([null, "clip"]);
  });
});

describe("урок", () => {
  it("открывается до начала эфира, листается и отдаёт эфир музыке", () => {
    const s = start();
    s.do({ a: "guide" });
    expect([s.s.on, s.s.mode, s.s.story?.name]).toEqual([true, "story", "guide"]);
    s.ready([
      { kind: "toon", toon: "start", tag: "", title: "Раз" },
      { kind: "toon", toon: "music", tag: "", title: "Два" },
    ]);
    s.do({ a: "right" });
    expect(s.slide?.toon).toBe("music");
    s.do({ a: "ok" });
    expect([s.s.mode, s.s.story]).toEqual(["clip", null]);
  });
  it("после последнего кадра урока из меню возвращает выбор и сохраняет выход из меню", () => {
    const s = start();
    s.do({ a: "go", x: "rest" });
    s.do({ a: "menu" });
    s.do({ a: "up" });
    s.do({ a: "ok" });
    s.ready([{ kind: "toon", toon: "start", tag: "", title: "Урок" }]);
    s.do({ a: "ok" });
    expect([s.s.mode, s.s.sel, s.s.story]).toEqual(["menu", TILES.length, null]);
    s.do({ a: "back" });
    expect(s.s.mode).toBe("rest");
  });
  it("для недосмотренного урока учитывает, откуда его продолжили", () => {
    const s = start();
    s.do({ a: "guide" });
    s.do({ a: "back" });
    s.do({ a: "guide" });
    s.do({ a: "stop" });
    expect(s.s.mode).toBe("menu");
    s.do({ a: "guide" });
    s.do({ a: "back" });
    s.do({ a: "back" });
    expect(s.s.mode).toBe("clip");
    s.do({ a: "guide" });
    s.do({ a: "stop" });
    expect(s.s.mode).toBe("clip");
  });
  it("каждому уроку есть ролик и подсказка на пульте", async () => {
    for (const { toon } of LESSONS) {
      expect(LEGENDS[toon]).toBeDefined();
      expect(existsSync(`web/guide/${toon}.mp4`)).toBe(true);
    }
  });
});

describe("меню", () => {
  it("после перестановки плиток открытый стол заказов остаётся столом заказов", () => {
    const s = start({ mode: "studio", sel: 1, card: 1 });
    expect(s.s.card).toBe(tileIndex("orders"));
    s.do({ a: "back" });
    expect(s.s.sel).toBe(tileIndex("orders"));
  });
  it("неполный ряд не мешает подняться к миссиям и вернуться к уроку", () => {
    const s = start({ mode: "menu", on: true, sel: TILES.length });
    s.do({ a: "up" });
    expect(s.s.sel).toBe(TILES.length + 3);
    s.do({ a: "up" });
    expect(s.s.sel).toBe(tileIndex("missions"));
    expect(s.do({ a: "right" })).toBe(true);
    expect(s.s.sel).toBe(tileIndex("awards"));
    expect(s.do({ a: "right" })).toBe(false);
    s.do({ a: "left" });
    s.do({ a: "down" });
    expect(s.s.sel).toBe(TILES.length + 3);
    s.do({ a: "down" });
    expect(s.s.sel).toBe(TILES.length);
  });
  it("телефон запускает плитку сразу, даже до начала эфира", () => {
    const s = start();
    s.do({ a: "tile", x: "awards" });
    expect([s.s.on, s.s.mode, s.s.story?.name]).toEqual([true, "story", "awards"]);
    expect(s.do({ a: "tile", x: 99 })).toBe(false);
    expect(s.do({ a: "tile" })).toBe(false);
  });
  it("ходит по плиткам и возвращается туда, откуда пришли", () => {
    const s = start();
    s.do({ a: "ok" });
    s.do({ a: "go", x: "rest" });
    s.do({ a: "menu" });
    expect(s.s.mode).toBe("menu");
    // Вверх с верхнего ряда: «Как это работает», «Показать QR-код», «На весь экран»
    s.do({ a: "up" });
    expect(s.s.sel).toBe(TILES.length);
    expect(s.do({ a: "left" })).toBe(false);
    s.do({ a: "right" });
    expect(s.s.sel).toBe(TILES.length + 1);
    s.do({ a: "ok" });
    expect(s.s.qr).toBe(true);
    s.do({ a: "back" });
    expect([s.s.qr, s.s.mode]).toEqual([false, "menu"]);
    s.do({ a: "up" });
    s.do({ a: "ok" });
    expect([s.s.mode, s.s.card]).toEqual(["studio", TILES.length]);
    expect(s.do({ a: "ok" })).toBe(false);
    s.do({ a: "back" });
    s.do({ a: "up" });
    expect(s.s.sel).toBe(tileIndex("awards"));
    s.do({ a: "down" });
    s.do({ a: "down" });
    s.do({ a: "right" });
    expect(s.s.sel).toBe(TILES.length + 2);
    expect(s.do({ a: "right" })).toBe(false);
    s.do({ a: "ok" });
    expect(s.s.wide).toBe(1);
    s.do({ a: "left" });
    s.do({ a: "down" });
    expect(s.s.sel).toBe(tileIndex("potter"));
    s.do({ a: "right" });
    expect(s.s.sel).toBe(tileIndex("battle"));
    for (const a of ["down", "left", "left"]) s.do({ a });
    expect(s.s.sel).toBe(tileIndex("orders"));
    s.do({ a: "ok" });
    expect([s.s.mode, s.s.card]).toEqual(["studio", tileIndex("orders")]);
    s.do({ a: "back" });
    expect(s.s.mode).toBe("menu");
    expect(s.do({ a: "go", x: "nope" })).toBe(false);
    expect(s.do({ a: "zzz" })).toBe(false);
  });
});

describe("ответ Аркадия", () => {
  it("вздохи на экран не попадают", () => {
    expect(readable("<sigh> Я готовился. <short pause> Вчера <chuckle>.")).toBe("Я готовился. Вчера.");
  });

  it("достаёт реплику и факты, а мусор вслух не читает", () => {
    expect(parseAnswer('```json\n{"say":"Добрый *вечер*!","remember":["Оля любит танцы", 5, ""]}\n```')).toEqual({
      say: "Добрый вечер!",
      remember: ["Оля любит танцы"],
    });
    expect(parseAnswer("Просто реплика")).toEqual({ say: "Просто реплика", remember: [] });
    expect(parseAnswer('{"say": "обрыв}').say).toBe("");
  });
});

describe("полки и час", () => {
  const kinds = [["ретро"], ["хором"], ["танцы"], ["рок"], ["новогоднее"], ["под разговор"], ["рок", "хором"], ["рэп"]];
  const songs = Array.from({ length: 480 }, (_, i) => ({
    ...SONGS[0]!,
    id: `p${i}`,
    artist: `a${i % 90}`,
    group: "ru",
    must: false,
    clip: `p${i}`,
    tags: ["язык:ru", ...kinds[i % 8]!.map((m) => `настр:${m}`)],
  }));
  const at = (iso: string) => vi.useFakeTimers({ now: new Date(iso) });
  const make = (saved = {}) => new Show(songs, TILES, { on: true, mode: "clip", ...saved }, seeded(4));
  const moods = (s: Show, n: number) =>
    s
      .view()
      .up.slice(0, n)
      .map((id) => s.songs.get(id)!.tags!.slice(1).join());
  const count = (list: string[], ...names: string[]) => list.filter((t) => names.some((m) => t.includes(m))).length;
  afterEach(() => vi.useRealTimers());

  it("за столом семейные песни, а рок и рэп без спроса молчат", () => {
    at("2026-12-31T17:00:00Z"); // 20:00 в Москве
    const s = make();
    expect(count([s.cur.tags!.join()], "рэп")).toBe(0);
    const up = moods(s, 40);
    expect(up).toHaveLength(40);
    expect(up.filter((t) => t === "настр:рок" || t === "настр:рэп")).toEqual([]);
    expect(count(up, "новогоднее")).toBeGreaterThanOrEqual(7);
    expect(up.filter((t) => /новогоднее|ретро|^настр:хором/.test(t)).length).toBeGreaterThanOrEqual(28);
  });
  it("после полуночи танцы, но ближайшие песни остаются на местах", () => {
    at("2026-12-31T20:55:00Z"); // 23:55
    const s = make();
    const before = s.view().up;
    vi.setSystemTime(new Date("2026-12-31T21:05:00Z"));
    s.do({ a: "next" });
    expect(s.view().up.slice(0, 5)).toEqual(before.slice(1, 6));
    const night = moods(s, 25).slice(5);
    expect(count(night, "танцы")).toBeGreaterThanOrEqual(10);
    expect(count(night, "новогоднее")).toBeGreaterThanOrEqual(1);
    const same = s.view().up;
    s.do({ a: "next" });
    expect(s.view().up.slice(0, 30)).toEqual(same.slice(1, 31));
    expect(make({ ...s.s }).view().up).toEqual(s.view().up);
  });
  it("попросили рок: играет весь, и карточка честно считает песни", () => {
    at("2026-12-31T17:00:00Z");
    const s = make();
    expect(s.tuning.fit).toBe(360);
    expect(s.tuning.pills.find((p) => p.key === "настр:рок")!.count).toBe(120);
    s.do({ a: "want", x: "+настр:рок" });
    expect(s.tuning.fit).toBe(120);
    expect(moods(s, 40).every((t) => t.includes("рок"))).toBe(true);
    expect(moods(s, 40)).toContain("настр:рок");
  });
});

describe("настройка плейлиста", () => {
  const tagged = SONGS.map((s, i) => ({
    ...s,
    tags: [i % 3 ? "язык:ru" : "язык:other", ...(i % 2 ? ["настр:рок", "настр:хором"] : ["настр:танцы"])],
  }));
  const make = (saved = {}) => new Show(tagged, TILES, { on: true, mode: "clip", ...saved }, seeded(2));
  const ru = (s: Show) => !!s.cur.tags?.includes("язык:ru");

  it("ненужное не играет, даже когда подходящие пошли по второму кругу", () => {
    const s = make();
    s.do({ a: "want", x: "-язык:other" });
    s.do({ a: "want", x: "-настр:танцы" });
    const fit = s.tuning.fit;
    const heard = new Set<string>();
    for (let i = 0; i < 70; i++) {
      s.do({ a: "next" });
      expect(ru(s) && s.cur.tags!.includes("настр:рок")).toBe(true);
      expect(s.view().next.length).toBeGreaterThan(0);
      if (i < fit - 1) heard.add(s.cur.id);
    }
    expect(heard.size).toBeGreaterThanOrEqual(fit - 1);
    expect(complete(s)).toBe(true);
  });
  it("песня для списка: только настроения и метка 18+", () => {
    const { id, artist, title } = SONGS[0]!;
    const song = { ...SONGS[0]!, tags: ["язык:ru", "настр:рок", "настр:танцы"] };
    expect(listed({ ...song, adult: false })).toEqual({ id, artist, title, moods: ["настр:рок", "настр:танцы"] });
    expect(listed({ ...SONGS[0]!, adult: true })).toEqual({ id, artist, title, moods: [], adult: true });
    expect(new Show([song], TILES).tuning.pills.map((p) => p.key)).toEqual(expect.arrayContaining(listed(song).moods));
  });
  it("настроения складываются, язык и «без рока» сужают", () => {
    const s = make();
    const fit = () => s.tuning.fit;
    s.do({ a: "want", x: "+настр:рок" });
    expect(fit()).toBe(30);
    s.do({ a: "want", x: "+настр:танцы" });
    expect(fit()).toBe(60);
    s.do({ a: "want", x: "+язык:ru" });
    expect(fit()).toBe(40);
    s.do({ a: "want", x: "-настр:рок" });
    expect(fit()).toBe(20);
    s.do({ a: "next" });
    expect(ru(s) && s.cur.tags!.includes("настр:танцы")).toBe(true);
  });
  it("у каждой песни есть настроение, и все они известны", async () => {
    const tags = JSON.parse(await readFile(`${import.meta.dirname}/../../tools/playlist/tags.json`, "utf8")) as Tags;
    for (const [id, { moods }] of Object.entries(tags)) {
      expect(moods?.length, id).toBeGreaterThan(0);
      for (const m of moods!) expect(MOODS, id).toContain(m);
    }
  });
  it("заказ важнее настройки, а сброс возвращает всё", () => {
    const s = make();
    s.do({ a: "want", x: "-язык:other" });
    const other = tagged.find((x) => x.tags[0] === "язык:other" && x.id !== s.cur.id)!;
    s.do({ a: "add", x: other.id });
    s.do({ a: "next" });
    expect(s.cur.id).toBe(other.id);
    s.do({ a: "next" });
    expect(ru(s)).toBe(true);
    s.do({ a: "want", x: "clear" });
    expect(s.tuning.fit).toBe(60);
    expect(s.do({ a: "want", x: "+настр:Нет такого" })).toBe(false);
  });
  it("очередь на пульте просто едет вверх: длинная и без перемешивания", () => {
    const songs = SONGS.map((x, i) => ({ ...x, adult: i % 5 === 0 }));
    // Старый вечер: 18+ стоят вперемешку с остальными, как до починки
    const old = { order: songs.map((x) => x.id), i: 1 };
    for (const saved of [{}, old]) {
      const s = new Show(songs, TILES, saved, seeded(2));
      for (let i = 0; i < 12; i++) {
        const { up } = s.view();
        expect(up.length).toBeGreaterThan(20);
        s.do({ a: "next" });
        expect(s.cur.id).toBe(up[0]!);
        expect(s.view().up.slice(0, 10)).toEqual(up.slice(1, 11));
      }
    }
  });

  it("песни 18+ молчат, пока их не включат, а заказать можно всегда", () => {
    const songs = tagged.map((s, i) => ({ ...s, adult: i % 4 === 0 }));
    const s = new Show(songs, TILES, { on: true, mode: "clip" }, seeded(3));
    expect(s.tuning.adult).toEqual({ count: 15, on: false });
    expect(s.tuning.fit).toBe(45);
    for (let i = 0; i < 100; i++) {
      expect(s.cur.adult).toBe(false);
      s.do({ a: "next" });
    }
    const loud = songs.find((x) => x.adult)!;
    s.do({ a: "add", x: loud.id });
    s.do({ a: "next" });
    expect(s.cur.id).toBe(loud.id);
    s.do({ a: "want", x: "+возраст:18" });
    expect(s.tuning.fit).toBe(60);
    expect(s.cur.id).toBe(loud.id);
    s.do({ a: "want", x: "+возраст:18" }); // выключили посреди песни
    expect(s.cur.adult).toBe(false);
    expect(complete(s)).toBe(true);
  });
  it("если выкинуть всё, музыка всё равно играет", () => {
    const s = make();
    for (const x of ["-язык:ru", "-язык:other"]) s.do({ a: "want", x });
    expect(s.tuning.fit).toBe(0);
    s.do({ a: "next" });
    expect(s.view().next.length).toBeGreaterThan(0);
  });
});

describe("новый вечер", () => {
  /** Вечер, в котором всё уже не как вначале */
  const lived = () => {
    const s = start();
    s.do({ a: "ok" });
    s.report({ n: 1, pos: 50, dur: 200 });
    s.do({ a: "seek", x: 60 });
    s.do({ a: "next" });
    s.report({ n: 2, pos: 50, dur: 200 });
    s.do({ a: "want", x: `+${ADULT}` });
    s.do({ a: "add", x: s.view().up[20]! }, "телефон");
    s.do({ a: "love", x: s.view().up[25]! });
    s.do({ a: "later", x: s.view().up[5]! });
    s.do({ a: "place", x: s.view().up[10]!, after: s.view().up[3]! });
    s.addSong({ ...SONGS[0]!, id: "link:x", title: "Наша", clip: "x" }, "телефон");
    s.s.own = questions();
    s.do({ a: "own" });
    s.do({ a: "guide" });
    for (const c of [
      { a: "talks", x: 0 },
      { a: "vol", x: 35 },
      { a: "mute", x: 1 },
      { a: "kar", x: 0 },
      { a: "sms", x: 0 },
      { a: "shift", x: 0.2 },
      { a: "wide" },
      { a: "eve", x: "bells" },
      { a: "zone", x: 300 },
    ])
      expect(s.do(c), c.a).toBe(true);
    s.say("Привет");
    Object.assign(s.s, { eveOff: 123, used: ["frame:199", "own:1", potter[0]!.id] });
    return s;
  };

  it("всё про компанию стёрто, всё про дом осталось", () => {
    const s = lived();
    for (const x of [s.s.hist, s.s.loved, s.s.later, s.s.held, s.s.own, s.s.mine]) expect(x.length).toBeGreaterThan(0);
    expect([s.s.on, s.s.talks, !!s.s.game, !!s.s.story, s.s.q > 0]).toEqual([true, false, true, true, true]);
    expect(Object.keys(s.owners).length).toBeGreaterThan(0);
    const was = JSON.stringify(s.s);
    const next = s.afresh();
    const { vol, mute, kar, sms, shift, wide, eve, eveOff, zoneFix, n, seek, sayn } = s.s;
    expect([seek, sayn > 0]).toEqual([1, true]);
    expect(next.s).toEqual({
      ...start({ zoneFix: 300 }).s,
      ...{ vol, mute, kar, sms, shift, wide, eve, eveOff, zoneFix, seek, sayn },
      n: n + 100,
      used: ["frame:199", potter[0]!.id],
      order: expect.any(Array) as string[],
    });
    expect([next.zone, next.owners, next.songs.has("link:x"), complete(next)]).toEqual([300, {}, false, true]);
    expect(next.s.shift).not.toBe(s.s.shift);
    expect(JSON.stringify(s.s)).toBe(was);
  });

  it("разрешение на 18+ в новый вечер не переходит", () => {
    const bold = SONGS.map((x, i) => ({ ...x, adult: i % 2 === 0 }));
    const s = new Show(bold, TILES, {}, seeded(1));
    s.do({ a: "want", x: `+${ADULT}` });
    const next = s.afresh();
    expect([next.tuning.adult.on, next.cur.adult]).toEqual([false, false]);
    expect(next.view().up.filter((id) => next.songs.get(id)!.adult)).toEqual([]);
  });

  it("прошлый вечер возвращается с того же места, громкость нынешняя", () => {
    const s = lived();
    s.do({ a: "go", x: "clip" });
    s.report({ n: s.s.n, pos: 50, dur: 200 });
    const kept = () => {
      const { q, hist, loved, own, pos } = s.s;
      return structuredClone({ q, hist, loved, own, pos, song: s.cur.id, up: s.view().up, owners: s.owners });
    };
    const before = kept();
    const old = s.s.n;
    const next = s.afresh();
    next.do({ a: "ok" });
    next.do({ a: "next" });
    next.do({ a: "vol", x: 80 });
    s.revive(next);
    expect(kept()).toEqual(before);
    expect(s.s.vol).toBe(80);
    expect(s.s.n).toBeGreaterThan(Math.max(old, next.s.n));
    // Экран ещё открывает клип
    s.report({ n: s.s.n, pos: 0, dur: 200 });
    expect(s.s.pos).toBe(50);
    s.report({ n: s.s.n, pos: 50.2, dur: 200 });
    expect(s.s.pos).toBe(50.2);
  });

  it("нажатие о прежнем вечере не проходит ни в новом, ни в возвращённом", () => {
    const s = start();
    s.do({ a: "ok" });
    const old = s.s.n;
    const next = s.afresh();
    next.do({ a: "ok" });
    expect(next.do({ a: "next", n: old })).toBe(false);
    const fresh = next.s.n;
    s.revive(next);
    expect([s.do({ a: "next", n: old }), s.do({ a: "next", n: fresh })]).toEqual([false, false]);
    expect(s.do({ a: "next", n: s.s.n })).toBe(true);
  });
});

describe("скрытые песни", () => {
  const IDS = ["Земфира — Прогулка", "Земфира — Ромашки", "Imany — Don't Be So Shy"];
  /** Последние в списке: там они стоят и в эфире, прямо перед первой */
  const list = SONGS.map((x, i) =>
    i < 57 ? x : { ...x, id: IDS[i - 57]!, hidden: true, tags: ["настр:рок", "настр:хором"] },
  );
  const hidden = (s: Show) => (id: string) => !!s.songs.get(id)!.hidden;
  const make = (seed = 1, saved = {}) => new Show(list, TILES, { on: true, mode: "clip", ...saved }, seeded(seed));

  it("под настроение не подходят и в счётчиках их нет", () => {
    const song = list[57]!;
    expect([fits(song, {}), fits(song, { "настр:рок": 1 })]).toEqual([false, false]);
    expect(fits({ ...song, hidden: false }, { "настр:рок": 1 })).toBe(true);
    const { fit, total, pills } = tuning(list, {});
    expect([fit, total, pills]).toEqual([57, 57, []]);
    expect(listed(song).hidden).toBe(true);
    expect("hidden" in listed(list[0]!)).toBe(false);
  });
  it("новый вечер и перемешивание сами их не ставят, даже когда ничего не подходит", () => {
    for (let seed = 0; seed < 20; seed++) {
      const s = make(seed);
      expect(s.cur.hidden).toBeFalsy();
      s.do({ a: "shuffle" });
      for (let i = 0; i < 70; i++) {
        expect(s.view().up.filter(hidden(s))).toEqual([]);
        s.do({ a: "next" });
        expect(s.cur.hidden).toBeFalsy();
      }
    }
    const tagged = list.map((x) => (x.hidden ? x : { ...x, tags: ["язык:ru"] }));
    const s = new Show(tagged, TILES, { on: true, mode: "clip" }, seeded(1));
    s.do({ a: "want", x: "-язык:ru" });
    for (let i = 0; i < 70; i++) {
      s.do({ a: "next" });
      expect(s.cur.hidden).toBeFalsy();
    }
  });
  it("«Назад» в самом начале не достаёт, а ту, что звучала, вернёт", () => {
    const order = list.map((x) => x.id);
    const s = make(1, { order, i: 0 });
    expect(s.s.order.slice(-3).every(hidden(s))).toBe(true);
    s.do({ a: "prev" });
    expect(s.cur.hidden).toBeFalsy();
    const heard = make(1, { order, i: 0, hist: [[IDS[2]!, "20:00"]] });
    heard.do({ a: "prev" });
    expect(heard.cur.id).toBe(IDS[2]!);
  });
  it("по заказу играет и потом не возвращается", () => {
    const s = make();
    s.do({ a: "add", x: IDS[0]! });
    expect(s.view().up[0]).toBe(IDS[0]!);
    s.do({ a: "next" });
    expect(s.cur.id).toBe(IDS[0]!);
    for (let i = 0; i < 130; i++) {
      s.do({ a: "next" });
      expect(s.cur.hidden).toBeFalsy();
      expect(s.view().up.filter(hidden(s))).toEqual([]);
    }
  });
  it("с сердечком встаёт сразу за заказами, без него уходит", () => {
    const s = make();
    s.do({ a: "add", x: "s5" });
    s.do({ a: "love", x: IDS[0]! });
    expect(s.view().up.slice(0, 2)).toEqual(["s5", IDS[0]!]);
    s.do({ a: "shuffle" });
    expect(s.view().up.slice(0, 2)).toEqual(["s5", IDS[0]!]);
    s.do({ a: "love", x: IDS[0]! });
    expect(s.view().up.filter(hidden(s))).toEqual([]);
    s.do({ a: "love", x: IDS[1]! });
    s.do({ a: "next" });
    s.do({ a: "next" });
    expect(s.cur.id).toBe(IDS[1]!);
    // Сердечек помним двести: лишнее вытесняет самое старое, и скрытая уходит
    const full = make();
    full.do({ a: "love", x: IDS[0]! });
    full.s.loved = [IDS[0]!, ...Array.from({ length: 199 }, (_, i) => `x${i}`)];
    expect(full.view().up.filter(hidden(full))).toEqual([IDS[0]!]);
    full.do({ a: "love", x: "s7" });
    expect(full.view().up.filter(hidden(full))).toEqual([]);
  });
  it("заказ прервали «Назад»: остаётся заказом, новая очередь его не уберёт", () => {
    const s = make();
    s.do({ a: "add", x: IDS[0]! });
    s.do({ a: "next" });
    s.do({ a: "prev" });
    expect([s.s.q, s.view().up[0]]).toEqual([1, IDS[0]!]);
    // «Перемешать» и смена настроения складывают очередь одинаково
    s.do({ a: "shuffle" });
    expect(s.view().up[0]).toBe(IDS[0]!);
    // И с сердечком тоже
    s.do({ a: "love", x: IDS[0]! });
    s.do({ a: "next" });
    s.do({ a: "prev" });
    expect([s.s.q, s.view().up[0]]).toEqual([1, IDS[0]!]);
  });
  it("в сохранённом вечере стояла впереди без заказа: уходит", () => {
    const ids = list.map((x) => x.id);
    const order = [ids[0]!, IDS[0]!, ...ids.slice(1).filter((x) => x !== IDS[0])];
    const s = make(1, { order, i: 0 });
    expect(s.view().up.filter(hidden(s))).toEqual([]);
    // Клип, что играл, пропал: на его место не встаёт и скрытая
    const gone = make(1, { order: ["нет такой", ...order.slice(1)], i: 0 });
    expect(gone.cur.hidden).toBeFalsy();
    // А заказ и поставленная рукой остаются
    for (const saved of [{ q: 1 }, { held: [IDS[0]!] }])
      expect(make(1, { order, i: 0, ...saved }).view().up[0]).toBe(IDS[0]!);
  });
  it("помечены ровно эти три, и все они есть в отборе", async () => {
    const read = async (name: string) =>
      JSON.parse(await readFile(`${import.meta.dirname}/../../tools/playlist/${name}`, "utf8")) as unknown;
    const tags = (await read("tags.json")) as Tags;
    const { state } = (await read("playlist.json")) as { state: { votes: Record<string, string> } };
    expect(
      Object.keys(tags)
        .filter((id) => tags[id]!.hidden)
        .toSorted(),
    ).toEqual(IDS.toSorted());
    for (const id of IDS) expect(["must", "yes"], id).toContain(state.votes[id]!);
  });
});

describe("реклама", () => {
  const DAY = Date.UTC(2026, 11, 20, 12);
  afterEach(() => void vi.useRealTimers());
  const on = (saved = {}, now = DAY) => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const s = new Show(SONGS, TILES, { on: true, mode: "clip", ...saved }, seeded(1));
    s.ad = { ...SONGS[0]!, ...AD, words: false };
    return s;
  };
  const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
  const end = (s: Show) => {
    s.report({ n: s.s.n, pos: 199, dur: 200 });
    s.report({ n: s.s.n, ended: true });
  };
  /** Прошёл час, и вступила песня, за которой выйдет реклама */
  const due = (saved = {}) => {
    const s = on(saved);
    end(s);
    later(AD_FIRST);
    end(s);
    return s;
  };

  it("отсчёт начинается с включения эфира, а не с конца первой песни", () => {
    const s = on({ on: false });
    later(AD_FIRST);
    s.do({ a: "ok" });
    later(AD_FIRST - 1);
    end(s);
    expect(isAd(s.view().next[0])).toBe(false);
    later(1);
    end(s);
    expect(isAd(s.view().next[0])).toBe(true);
  });
  it("за вечер выходит дважды: через час и ещё через час", () => {
    const s = on();
    const at: number[] = [];
    for (let min = 0; min < 8 * 60; min += 4) {
      later(4 * 60_000);
      end(s);
      if (isAd(s.cur)) {
        at.push(Date.now());
        end(s);
        expect(isAd(s.cur)).toBe(false);
      }
    }
    expect(at.length).toBe(AD_TIMES);
    expect(at[0]! - DAY).toBeGreaterThanOrEqual(AD_FIRST);
    expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(AD_AGAIN);
    expect(complete(s)).toBe(true);
    expect(s.s.hist.some(([id]) => id === AD.id)).toBe(false);
  });
  it("экран узнаёт о ней заранее, а очередь и заказы остаются как были", () => {
    const s = due();
    const [a, b] = s.view().up;
    s.do({ a: "add", x: s.view().up[5]! });
    const ordered = s.view().up[0]!;
    expect(s.view().next.map((x) => x.id)).toEqual([AD.id, ordered, a!, b!]);
    expect(s.view().up).not.toContain(AD.id);
    end(s);
    expect(s.view().song.id).toBe(AD.id);
    expect(s.view().q).toBe(1);
    expect(s.view().next[0]!.id).toBe(ordered);
    end(s);
    expect(s.cur.id).toBe(ordered);
    expect(s.s.q).toBe(0);
  });
  it("во время ролика можно сменить настройку 18+ и поставить песню первой", () => {
    const s = due();
    end(s);
    expect(s.do({ a: "want", x: `+${ADULT}` })).toBe(true);
    expect(isAd(s.cur)).toBe(true);
    const pick = s.view().up[3]!;
    expect(s.do({ a: "place", x: pick, after: s.view().song.id })).toBe(true);
    end(s);
    expect(s.cur.id).toBe(pick);
    expect(complete(s)).toBe(true);
  });
  it("«Дальше» с песни её не включает, а с неё самой ведёт к следующей", () => {
    const s = due();
    const [a, b] = s.view().up;
    s.do({ a: "next" });
    expect(s.cur.id).toBe(a!);
    end(s);
    expect(isAd(s.cur)).toBe(true);
    s.do({ a: "next" });
    expect(s.cur.id).toBe(b!);
    expect(s.s.ad).toMatchObject({ shown: 1, now: null });
  });
  it("«Назад» с неё начинает прежнюю песню, заказ вступает сразу", () => {
    const s = due();
    const was = s.cur.id;
    end(s);
    s.do({ a: "prev" });
    expect(s.cur.id).toBe(was);
    const adult = due({ taste: { [ADULT]: 1 } });
    const last = adult.cur;
    last.adult = true;
    try {
      end(adult);
      adult.do({ a: "want", x: `+${ADULT}` });
      expect(isAd(adult.cur)).toBe(true);
      adult.do({ a: "prev" });
      expect(adult.cur.id).not.toBe(last.id);
      expect(isAd(adult.cur)).toBe(false);
    } finally {
      delete last.adult;
    }
    const other = due();
    end(other);
    const pick = other.view().up[7]!;
    other.do({ a: "playNow", x: pick });
    expect(other.cur.id).toBe(pick);
    expect(complete(other)).toBe(true);
  });
  it("в игре и передаче её нет: не выходит, а начатая сразу уступает песне", () => {
    const game = { name: "own", list: questions().map((q) => ({ ...q, kind: "" })), i: 0, phase: "ask", score: [0, 0] };
    for (const mode of ["game", "story"] as const) {
      const start = (s: Show) => {
        if (mode === "story") return s.do({ a: "guide" });
        s.s.game = game as never;
        return s.do({ a: "go", x: "game" });
      };
      const s = due();
      expect(start(s)).toBe(true);
      expect(s.view().next[0]!.id).not.toBe(AD.id);
      end(s);
      expect(isAd(s.cur)).toBe(false);

      const late = due();
      const next = late.view().up[0]!;
      end(late);
      expect(isAd(late.cur)).toBe(true);
      late.report({ n: late.s.n, pos: 21, dur: 22 });
      const heard = late.s.hist.length;
      expect(start(late)).toBe(true);
      expect(late.cur.id).toBe(next);
      expect(late.s.mode).toBe(mode);
      expect(late.s.hist.length).toBe(heard);
      expect(late.s.ad).toMatchObject({ shown: 0, now: "soon" });
      // Доиграли, вернулись к клипам: после первой же песни ролик выходит заново
      late.do({ a: "go", x: "clip" });
      end(late);
      expect(isAd(late.cur)).toBe(true);
    }
  });
  it("подводки нет: готовая реплика не звучит ни перед рекламой, ни на стыках", () => {
    const s = due({ talks: true });
    const line = "А сейчас будет реклама!";
    s.report({ n: s.s.n, pos: 195, dur: 200, near: true }, line);
    expect(s.s.say).toBeNull();
    s.report({ n: s.s.n, ended: true }, line);
    expect(isAd(s.cur)).toBe(true);
    expect(s.s.say).toBeNull();
    s.report({ n: s.s.n, pos: 18, dur: 22, near: true }, line);
    s.report({ n: s.s.n, ended: true }, line);
    expect(isAd(s.cur)).toBe(false);
    expect(s.s.say).toBeNull();
  });
  it("в меню, у полуночи и без файла её нет, Аркадий рядом с ней молчит", () => {
    const s = due();
    expect(s.between).toBeNull();
    s.do({ a: "menu" });
    expect(s.view().next[0]!.id).not.toBe(AD.id);
    end(s);
    expect(isAd(s.cur)).toBe(false);

    const night = on({ ad: { from: 0, shown: 0, now: "soon" } }, Date.UTC(2026, 11, 31, 20, 50));
    end(night);
    expect(isAd(night.cur)).toBe(false);

    const none = due();
    none.ad = null;
    end(none);
    expect(isAd(none.cur)).toBe(false);
    expect(none.between).not.toBeNull();
  });
  it("после перезапуска идёт дальше, в новом вечере счёт свой", () => {
    const s = due();
    end(s);
    const back = reopen(s);
    back.ad = s.ad;
    expect(isAd(back.cur)).toBe(true);
    const anew = s.afresh();
    expect(anew.ad).toBe(s.ad);
    expect(anew.s.ad).toEqual({ from: null, shown: 0, now: null });
  });
});
