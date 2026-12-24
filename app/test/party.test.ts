import { describe, expect, it } from "vite-plus/test";
import { AWARDS, CHEERS } from "../server/parts/awards.ts";
import { DONE, MISSED, MISSIONS } from "../server/parts/missions.ts";
import { Party, type PartyView } from "../server/parts/party.ts";
import { Show } from "../server/show.ts";
import { readable } from "../server/voice.ts";
import type { Slide, Song } from "../shared.ts";
import { TILES } from "../tiles.ts";

const A = "phone-a";
const B = "phone-b";
const ctx = { random: Math.random, write: async () => null };
const fill = (...names: string[]) => {
  const p = new Party(ctx, null);
  for (const name of names) p.receive({ do: "add", name }, A);
  return p;
};
const idOf = (p: Party, name: string) => p.view(A).guests.find((g) => g.name === name)!.id;
const leaks = (view: PartyView) => MISSIONS.filter((m) => JSON.stringify(view).includes(m.text)).length;

describe("тексты", () => {
  it("хватает разных миссий, номинаций и реплик", () => {
    expect(new Set(MISSIONS.map((m) => m.text)).size).toBeGreaterThanOrEqual(40);
    expect(new Set(AWARDS.map((a) => a.title)).size).toBeGreaterThanOrEqual(30);
    for (const list of [CHEERS, DONE, MISSED]) expect(new Set(list).size).toBe(list.length);
    for (const m of MISSIONS) expect(m.text.length).toBeLessThanOrEqual(110);
  });
});

describe("гости", () => {
  it("чистит имена, не берёт пустые и повторы, держит предел", () => {
    const p = fill("  Ёжик   Лесной ", "ежик лесной", "", "<b>", "!!!");
    expect(p.view(A).guests.map((g) => g.name)).toEqual(["Ёжик Лесной", "b"]);
    for (let i = 0; i < 40; i++) p.receive({ do: "add", name: `Гость ${i}` }, A);
    expect(p.view(A).guests.length).toBe(24);
    expect(p.view(A).full).toBe(true);
    expect(new Set(p.view(A).guests.map((g) => g.award)).size).toBe(24);
  });
  it("переживает мусор с пульта", () => {
    const p = fill("Вега");
    const id = idOf(p, "Вега");
    for (const x of [null, 1, "x", {}, { do: "add", name: 5 }, { do: "take" }, { do: "constructor", id }])
      expect(p.receive(x, A)).toBe(false);
    expect(p.receive({ do: "award", id, award: "нет такой" }, A)).toBe(false);
  });
});

describe("тайные миссии", () => {
  it("чужую миссию другой телефон не видит и не трогает", () => {
    const p = fill("Вега", "Орион");
    const id = idOf(p, "Вега");
    expect(p.receive({ do: "take", id }, A)).toBe(true);
    expect(leaks(p.view(A))).toBe(1);
    expect(leaks(p.view(B))).toBe(0);
    expect(p.view(B).mine).toEqual([]);
    expect(p.view(B).guests.find((g) => g.id === id)!.agent).toBe("busy");
    for (const act of ["take", "swap", "show", "hide"]) expect(p.receive({ do: act, id }, B)).toBe(false);
    expect(p.receive({ do: "done", id, on: true }, B)).toBe(false);
  });
  it("спрятанная миссия не уходит даже на свой телефон, пока не попросят", () => {
    const p = fill("Вега");
    const id = idOf(p, "Вега");
    p.receive({ do: "take", id }, A);
    p.receive({ do: "hide", id }, A);
    expect(leaks(p.view(A))).toBe(0);
    p.receive({ do: "show", id }, A);
    expect(leaks(p.view(A))).toBe(1);
  });
  it("меняется один раз и всегда на другую, у всех разные", () => {
    const names = Array.from({ length: 24 }, (_, i) => `Гость ${i}`);
    const p = fill(...names);
    for (const n of names) p.receive({ do: "take", id: idOf(p, n) }, A);
    const texts = () => p.view(A).mine.map((m) => m.text);
    const old = p.view(A).mine[0]!;
    expect(p.receive({ do: "swap", id: old.id }, A)).toBe(true);
    expect(texts()[0]).not.toBe(old.text);
    expect(p.receive({ do: "swap", id: old.id }, A)).toBe(false);
    expect(new Set(texts()).size).toBe(24);
  });
  it("разоблачает каждого и помнит всё после перезапуска", () => {
    const p = fill("Вега", "Орион", "Лира");
    for (const n of ["Вега", "Орион"]) p.receive({ do: "take", id: idOf(p, n) }, A);
    p.receive({ do: "done", id: idOf(p, "Орион"), on: true }, A);
    const again = new Party(ctx, JSON.parse(JSON.stringify(p.save())));
    expect(again.view(A)).toEqual(p.view(A));
    const slides = again.fresh("missions");
    expect(slides).toEqual(p.fresh("missions"));
    expect(slides[0]!.title).toBe("В деле 2 агента");
    expect(slides.map((s) => s.title)).toEqual(expect.arrayContaining(["Вега", "Орион", "Выполнено 1 из 2"]));
    expect(slides.some((s) => s.title === "Лира")).toBe(false);
    expect(slides.find((s) => s.title === "Вега")!.note).toBe("Миссия не выполнена");
  });
  it("после новой раздачи и ухода гостя заданий не остаётся", () => {
    const p = fill("Вега", "Орион");
    for (const n of ["Вега", "Орион"]) p.receive({ do: "take", id: idOf(p, n) }, A);
    p.receive({ do: "drop", id: idOf(p, "Вега") }, B);
    expect(p.fresh("missions")[0]!.title).toBe("В деле 1 агент");
    expect(p.receive({ do: "reset" }, B)).toBe(true);
    expect(p.view(A).mine).toEqual([]);
    expect(p.fresh("missions")).toHaveLength(1);
  });
});

describe("премия", () => {
  it("каждому ровно одна награда, при обмене тоже", () => {
    const p = fill("Вега", "Орион", "Лира");
    const [x, y] = p.view(A).guests;
    p.receive({ do: "award", id: x!.id, award: y!.award }, B);
    const after = p.view(A).guests;
    expect(after[0]!.award).toBe(y!.award);
    expect(after[1]!.award).toBe(x!.award);
    p.receive({ do: "shuffle" }, A);
    expect(new Set(p.view(A).guests.map((g) => g.award)).size).toBe(3);
    const titles = p.fresh("awards").map((s) => s.title);
    for (const n of ["Вега", "Орион", "Лира"]) expect(titles.filter((t) => t === n)).toHaveLength(1);
    expect(p.fresh("awards").at(-1)).toMatchObject({ kind: "live", title: "Соня" });
  });
  it("своя номинация звучит со сцены, а выбор из списка её убирает", () => {
    const p = fill("Вега", "Орион");
    const id = idOf(p, "Вега");
    expect(p.receive({ do: "own", id, title: " «Королева <b>  шубы» " }, A)).toBe(true);
    expect(p.receive({ do: "own", id, title: " !!! " }, A)).toBe(false);
    expect(p.receive({ do: "own", id, title: 5 }, A)).toBe(false);
    p.receive({ do: "shuffle" }, A);
    const again = new Party(ctx, JSON.parse(JSON.stringify(p.save())));
    expect(again.fresh("awards").some((s) => s.title === "«Королева b шубы»")).toBe(true);
    const mine = p.view(A).guests.find((g) => g.id === id)!;
    expect(p.receive({ do: "award", id, award: mine.award }, A)).toBe(true);
    expect(p.view(A).guests.find((g) => g.id === id)!.own).toBeUndefined();
    p.receive({ do: "own", id, title: "ы".repeat(90) }, A);
    expect(p.view(A).guests.find((g) => g.id === id)!.own).toHaveLength(40);
  });
  it("без гостей просит добавить имена", () => {
    expect(new Party(ctx, null).fresh("awards")).toMatchObject([{ stay: 0, text: expect.stringContaining("Гости") }]);
  });
});

it("реплики помещаются в голос, речь не спорит с экраном", () => {
  const names = Array.from({ length: 24 }, (_, i) => `Гость ${i}`);
  const p = fill(...names);
  for (const n of names) p.receive({ do: "take", id: idOf(p, n) }, A);
  for (const s of [...p.fresh("missions"), ...p.fresh("awards"), ...new Party(ctx, null).fresh("missions")]) {
    expect(s.say!.length).toBeLessThanOrEqual(400);
    if (s.kind !== "live") expect(readable(s.say!).endsWith(s.text!)).toBe(true);
  }
});

describe("передача на ходу", () => {
  const song = (id: string): Song => ({
    id,
    artist: id,
    title: id,
    year: null,
    group: null,
    must: false,
    clip: id,
    shift: 0,
    words: false,
    gain: 1,
  });
  const open = (slides: Slide[], sel: number) => {
    const show = new Show([song("a"), song("b")], TILES, { on: true, mode: "menu", sel });
    show.do({ a: "ok" });
    show.ready(slides);
    return show;
  };
  const awards = TILES.findIndex((t) => t.story === "awards");
  const missions = TILES.findIndex((t) => t.story === "missions");

  it("гость, добавленный посреди вручения, получает награду", () => {
    const p = fill("Вега");
    const show = open(p.fresh("awards"), awards);
    for (let i = 0; i < 2; i++) show.do({ a: "ok" });
    p.receive({ do: "add", name: "Орион" }, A);
    show.renew(p.fresh("awards"));
    expect(show.slide!.title).toBe("Вега");
    expect(show.s.story!.slides!.some((s) => s.title === "Орион")).toBe(true);
  });
  it("старая реплика не остаётся на новом кадре", () => {
    const p = fill("Вега");
    const show = open(p.fresh("missions"), missions);
    show.say(show.slide!.say!);
    p.receive({ do: "take", id: idOf(p, "Вега") }, A);
    show.renew(p.fresh("missions"));
    expect(show.s.say).toBe(null);
    show.say(show.slide!.say!);
    p.receive({ do: "add", name: "Орион" }, A);
    show.renew(p.fresh("missions"));
    expect(show.s.say).toBe(show.slide!.say);
  });
  it("отметка «выполнено» успевает на экран, показанное не перетасовывается", () => {
    const p = fill("Вега");
    const id = idOf(p, "Вега");
    p.receive({ do: "take", id }, A);
    const show = open(p.fresh("missions"), missions);
    show.do({ a: "ok" });
    p.receive({ do: "done", id, on: true }, A);
    show.renew(p.fresh("missions"));
    show.do({ a: "ok" });
    expect(show.slide!.note).toContain("Миссия выполнена");
    p.receive({ do: "reset" }, A);
    show.renew(p.fresh("missions"));
    expect(show.slide!.title).toBe("Вега");
    show.do({ a: "menu" });
    show.renew(p.fresh("missions"));
    expect(show.s.story).toBe(null);
  });
});
