import { expect, test } from "vite-plus/test";
import { dress, songUrl } from "../server/song-link.ts";
import { Show } from "../server/show.ts";
import type { Song } from "../shared.ts";
import { TILES } from "../tiles.ts";

const SONGS: Song[] = Array.from({ length: 30 }, (_, i) => ({
  id: `a${i} — t${i}`,
  artist: `a${i}`,
  title: `t${i}`,
  year: null,
  group: "ru",
  must: false,
  clip: `clip${i}`,
  shift: 0,
  words: true,
  gain: 1,
}));
const evening = () => new Show(SONGS, TILES, {}, () => 0.5);

test("вечер начинается с песни из ссылки, без приветствия", () => {
  const s = evening();
  const x = SONGS.find((a) => a.id !== s.cur.id)!.clip;
  expect(s.do({ a: "song", x })).toBe(true);
  expect(s.cur.clip).toBe(x);
  expect(s.s).toMatchObject({ on: true, mode: "clip", say: null, intro: false, paused: false, q: 0 });
  expect(new Set(s.s.order).size).toBe(SONGS.length);
});

test("первая песня вечера и есть та самая", () => {
  const s = evening();
  const { clip } = s.cur;
  expect(s.do({ a: "song", x: clip })).toBe(true);
  expect(s.cur.clip).toBe(clip);
  expect(s.s.on).toBe(true);
});

test("в начатом вечере песня вступает сразу, заказы остаются, пауза снята", () => {
  const s = evening();
  s.do({ a: "ok" });
  const [one, two] = SONGS.filter((a) => a.id !== s.cur.id);
  s.do({ a: "add", x: one!.id }, "me");
  s.do({ a: "play", x: 0 });
  s.do({ a: "song", x: two!.clip });
  expect(s.cur.id).toBe(two!.id);
  expect(s.s.paused).toBe(false);
  expect(s.ordersOf("me")).toEqual([one!.id]);
});

test("песню убрали: вечер начинается как обычно, а идущий не трогаем", () => {
  const s = evening();
  expect(s.do({ a: "song", x: "нет такой" })).toBe(true);
  expect(s.s.on).toBe(true);
  expect(s.do({ a: "song", x: "нет такой" })).toBe(false);
});

test("в страницу вписана песня, чужая разметка из названия не проходит", () => {
  const html = `<title>Эфир</title><meta property="og:title" content="старое"><meta name="twitter:card" content="x"><meta name="mark" content="m">`;
  const out = dress(html, { clip: "abcdefghijk", artist: 'А "Б"', title: "<b>$&" }, true);
  expect(out).toContain('<meta property="og:title" content="А &quot;Б&quot; — &lt;b&gt;$&amp;">');
  expect(out).toContain('content="https://neirogonek.dorblustudio.ru/card/abcdefghijk"');
  expect(out).toContain('<meta name="mark" content="m">');
  expect(out).not.toContain("старое");
});

test("ссылка ведёт на эфир для этого устройства, метки рекламы остаются", () => {
  expect(songUrl("phone", "abcdefghijk")).toBe("/m?s=abcdefghijk");
  expect(songUrl("pc", "abcdefghijk", "?utm_source=vk&s=zz")).toBe("/pc?s=abcdefghijk&utm_source=vk");
});
