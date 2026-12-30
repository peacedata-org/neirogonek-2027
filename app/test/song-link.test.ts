import { expect, test } from "bun:test";
import { wrap } from "../server/gift.ts";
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
  expect(out).toContain('content="https://neirogonek.dorblustudio.ru/card/abcdefghijk?2"');
  expect(out).toContain('<meta name="mark" content="m">');
  expect(out).not.toContain("старое");
});

test("у главной, эфира, пульта и справки в мессенджере та же открытка", async () => {
  for (const name of ["hello", "index", "p", "help"]) {
    const html = await Bun.file(`${import.meta.dir}/../web/${name}.html`).text();
    expect(html).toContain('"og:image" content="https://neirogonek.dorblustudio.ru/gift.jpg?2"');
    expect(html).not.toContain("og.jpg");
  }
});

test("«Поделиться»: лендинг прежний, а в мессенджере открытка", async () => {
  const html = await Bun.file(`${import.meta.dir}/../web/hello.html`).text();
  const out = wrap(html);
  const tags = (x: string, name: string) =>
    [...x.matchAll(new RegExp(`"${name}" content="([^"]*)"`, "g"))].map((m) => m[1]);
  expect(tags(out, "og:image")).toEqual(["https://neirogonek.dorblustudio.ru/gift.jpg?2"]);
  expect(tags(out, "og:url")).toEqual(["https://neirogonek.dorblustudio.ru/podarok"]);
  expect(tags(out, "og:title")).toEqual(["Вам подарок: новогодний вечер"]);
  expect(tags(out, "description")).toEqual(tags(html, "description"));
  // Для поиска это всё та же главная
  expect(out).toContain('<link rel="canonical" href="https://neirogonek.dorblustudio.ru/">');
  expect(out.slice(out.indexOf("<body"))).toBe(html.slice(html.indexOf("<body")));
  const card = Bun.file(`${import.meta.dir}/../web/hello/gift.jpg`);
  expect(card.size).toBeLessThan(300_000); // тяжёлую картинку мессенджер может и не показать
});

test("ссылка ведёт на эфир для этого устройства, метки рекламы остаются", () => {
  expect(songUrl("phone", "abcdefghijk")).toBe("/m?s=abcdefghijk");
  expect(songUrl("pc", "abcdefghijk", "?utm_source=vk&s=zz")).toBe("/pc?s=abcdefghijk&utm_source=vk");
});
