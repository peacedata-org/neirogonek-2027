import { describe, expect, it } from "vite-plus/test";
import { type Air, Moment, type MomentView } from "../server/parts/moment.ts";
import { ASK, clean, HOST, JOY, SIZE, slidesOf } from "../server/parts/moment-slides.ts";
import { Show } from "../server/show.ts";
import type { Song } from "../shared.ts";
import { TILES } from "../tiles.ts";

const A = "phone-a";
const B = "phone-b";
const SONGS: Song[] = Array.from({ length: 12 }, (_, i) => ({
  id: `s${i}`,
  artist: `a${i}`,
  title: `t${i}`,
  year: null,
  group: null,
  must: false,
  clip: `clip${i}`,
  shift: 0,
  words: false,
  gain: 1,
}));
const DRAFT = { to: "Вега", from: "Орион", words: "Ты мой дом", ask: "", song: null };
const BLANK: MomentView = { draft: null, kept: false, note: null, live: null };

function setup(saved: { show?: object; moment?: unknown } = {}, tv = true) {
  const show = new Show(SONGS, TILES, saved.show ?? { on: true, mode: "clip" });
  const warmed: string[] = [];
  const air: Air = {
    ready: () => (show.moment ? "busy" : !tv ? "away" : !show.s.on ? "off" : show.s.mode === "tv" ? "quiet" : "ok"),
    begin: (slides, song) => show.begin(slides, song),
    now: () => show.moment,
    act: (c) => show.do(c),
    warm: (lines) => warmed.push(...lines),
  };
  const part = new Moment(air, saved.moment ?? null);
  const start = (draft: object = DRAFT, who = A) => part.receive({ do: "start", draft }, who);
  const next = (who = A) => part.receive({ do: "next", step: show.moment?.step }, who);
  const stop = (who = A) => part.receive({ do: "stop", step: show.moment?.step }, who);
  /** До кадра с вопросом */
  const toAsk = () => {
    while (show.moment && show.moment.next !== "yes") next();
  };
  return { show, part, warmed, start, next, stop, toAsk };
}
const again = (x: unknown) => JSON.parse(JSON.stringify(x)) as never;

describe("тайна", () => {
  it("чужой телефон не видит ни слов, ни того, что заготовка есть", () => {
    const { part, show } = setup();
    expect(part.receive({ do: "save", draft: { ...DRAFT, song: "s3" } }, A)).toBe(true);
    expect(part.view(A).draft).toEqual({ ...DRAFT, song: "s3" });
    expect(part.view(B)).toEqual(BLANK);
    part.receive({ do: "show" }, B);
    part.receive({ do: "hide" }, B);
    part.receive({ do: "wipe" }, B);
    expect(part.view(B)).toEqual(BLANK);
    expect(part.view(A).draft).not.toBeNull();
    expect(JSON.stringify(show.view())).not.toMatch(/Вега|Орион|moment/);
  });
  it("спрятанное не уходит даже автору, пока не попросит, и не затирается", () => {
    const { part } = setup();
    part.receive({ do: "save", draft: DRAFT }, A);
    part.receive({ do: "hide" }, A);
    expect(part.view(A)).toEqual({ ...BLANK, kept: true });
    expect(part.receive({ do: "save", draft: { ...DRAFT, to: "Лира" } }, A)).toBe(false);
    part.receive({ do: "show" }, A);
    expect(part.view(A).draft).toEqual(DRAFT);
  });
  it("у каждого телефона своя заготовка, ошибка видна только своему", () => {
    const { part, start } = setup({ show: { on: true, mode: "tv" } });
    part.receive({ do: "save", draft: DRAFT }, A);
    part.receive({ do: "save", draft: { ...DRAFT, to: "Лира" } }, B);
    start();
    expect(part.view(A).note).toMatch(/обычное ТВ/);
    expect(part.view(B).note).toBeNull();
    expect(part.view(B).draft!.to).toBe("Лира");
  });
  it("переживает мусор", () => {
    const { part, show } = setup();
    for (const x of [null, 1, "x", {}, { do: "start" }, { do: "next" }, { do: "save", draft: 5 }]) part.receive(x, A);
    expect(show.moment).toBeNull();
    expect(part.view(B)).toEqual(BLANK);
  });
});

describe("старт", () => {
  it("в тишине, без телевизора, до эфира и без имён откладывается", () => {
    for (const [show, tv, draft] of [
      [{ on: true, mode: "tv" }, true, DRAFT],
      [{ on: true, mode: "clip" }, false, DRAFT],
      [{ on: false }, true, DRAFT],
      [{ on: true, mode: "clip" }, true, { ...DRAFT, to: " " }],
    ] as const) {
      const t = setup({ show }, tv);
      t.part.receive({ do: "save", draft: DRAFT }, A);
      t.start(draft);
      expect(t.show.moment).toBeNull();
      expect(t.part.view(A).note).toBeTruthy();
      expect(t.part.view(A).draft).toEqual(DRAFT);
    }
  });
  it("прячет заготовку и заранее просит голос", () => {
    const { part, show, start, warmed } = setup();
    part.receive({ do: "save", draft: DRAFT }, A);
    start();
    expect(part.view(A)).toMatchObject({ draft: null, kept: true, live: { step: 0, slide: { kind: "dark" } } });
    expect(part.view(B)).toEqual(BLANK);
    expect(warmed).toContain(HOST);
    // Следующие кадры раньше времени не видит никто
    expect(JSON.stringify(show.view())).not.toMatch(/Вега|Ты мой дом|поженимся/);
    start({ ...DRAFT, to: "Лира" }, B);
    expect(part.view(B).note).toMatch(/занят/);
  });
});

describe("пока идёт", () => {
  it("чужие команды не проходят, у автора пауза и громкость", () => {
    const { part, start, next, stop, show } = setup();
    start();
    for (const a of ["ok", "back", "menu", "next", "play", "go", "stop", "vm", "playNow"])
      expect(part.guard({ a }, B, false, true)).toBeNull();
    expect(next(B)).toBe(false);
    expect(stop(B)).toBe(false);
    expect(show.moment!.step).toBe(0);
    expect(part.guard({ a: "play" }, A, false, true)).toEqual({ a: "play" });
    expect(part.guard({ a: "vm" }, A, false, true)).toEqual({ a: "vm" });
    // Чего хотели, доходит: опоздавшее второе нажатие паузу не снимет
    for (const x of [0, 1]) expect(part.guard({ a: "play", x }, A, false, true)).toEqual({ a: "play", x });
    expect(part.guard({ a: "mute", x: 1 }, A, false, true)).toEqual({ a: "mute", x: 1 });
    expect(part.guard({ a: "next" }, A, false, true)).toBeNull();
  });
  it("пульт телевизора ведёт, только если телефон автора пропал", () => {
    const { part, start } = setup();
    start();
    const tv = (a: string, online: boolean) => part.guard({ a }, "tv", true, online);
    expect(tv("ok", true)).toBeNull();
    expect(tv("back", true)).toBeNull();
    expect(tv("ok", false)).toEqual({ a: "ok" });
    expect(tv("back", false)).toEqual({ a: "stop" });
    expect(tv("menu", false)).toBeNull();
    // Чужой телефон запасным не становится
    expect(part.guard({ a: "ok" }, B, false, false)).toBeNull();
  });
  it("двойное нажатие не пролистывает кадр", () => {
    const { part, start, show } = setup();
    start();
    part.receive({ do: "next", step: 0 }, A);
    expect(part.receive({ do: "next", step: 0 }, A)).toBe(false);
    expect(show.moment!.step).toBe(1);
  });
  it("перезапуск сервера возвращает тот же кадр и того же ведущего", () => {
    const { part, start, next, show } = setup();
    part.receive({ do: "save", draft: DRAFT }, A);
    start();
    next();
    next();
    const t = setup({ show: again(show.s), moment: again(part.save()) });
    expect(t.show.moment).toMatchObject({ step: 2, slide: { kind: "name", title: "Вега" } });
    expect(t.part.view(A).live).toEqual(t.show.moment);
    expect(t.part.view(B).live).toBeNull();
    expect(t.next()).toBe(true);
    expect(t.show.slide).toMatchObject({ kind: "words", text: "Ты мой дом" });
    t.part.receive({ do: "show" }, A);
    expect(t.part.view(A).draft).toEqual(DRAFT);
  });
});

describe("исходы", () => {
  const PLACE = { on: true, mode: "clip" };
  it("«Да» без своей песни: та же программа с того же места", () => {
    const { show, start, toAsk, next } = setup({ show: PLACE });
    show.report({ n: 1, pos: 73, dur: 200 });
    const { n } = show.s;
    start();
    toAsk();
    expect(show.slide).toMatchObject({ kind: "ask", title: ASK });
    next();
    expect(show.slide).toMatchObject({ kind: "yes", title: "Вега", note: "Орион", say: JOY });
    next();
    expect(show.s).toMatchObject({ mode: "clip", n, pos: 73, story: null, say: null });
  });
  it("«Да» со своей песней включает её, даже если она уже играла", () => {
    for (const other of [true, false]) {
      const { show, start, toAsk, next } = setup({ show: PLACE });
      show.report({ n: 1, pos: 73, dur: 200 });
      const { n } = show.s;
      const song = other ? show.s.order[9]! : show.cur.id;
      start({ ...DRAFT, song });
      toAsk();
      next();
      show.do({ a: "ok" }); // кадр сменился сам
      expect(show.cur.id).toBe(song);
      expect(show.s).toMatchObject({ mode: "clip", pos: 0, n: n + 1 });
    }
  });
  it("«Вернуться к музыке» с любого кадра: молча, та же песня с того же места", () => {
    for (let steps = 0; steps < 5; steps++) {
      const { show, start, next, stop } = setup({ show: PLACE });
      show.report({ n: 1, pos: 73, dur: 200 });
      const { n } = show.s;
      const { id } = show.cur;
      start({ ...DRAFT, song: show.s.order[9] });
      for (let i = 0; i < steps; i++) next();
      stop();
      expect(show.cur.id).toBe(id);
      expect(show.s).toMatchObject({ mode: "clip", n, pos: 73, story: null, say: null, paused: false });
      expect(show.between).toBeNull(); // и после песни Аркадий не комментирует
    }
  });
  it("прерванная передача и игра никуда не деваются", () => {
    const story = { name: "news", title: "Новости", slides: [{ tag: "", title: "Раз" }], i: 0 };
    const yes = setup({ show: { on: true, mode: "story", story } });
    yes.start();
    yes.toAsk();
    yes.next();
    yes.next();
    expect(yes.show.s).toMatchObject({ mode: "story", story });
    const no = setup({ show: { on: true, mode: "story", story } });
    no.start();
    no.stop();
    expect(no.show.s).toMatchObject({ mode: "clip", story });
  });
});

describe("тексты", () => {
  it("обрезает лишнее и держит строки", () => {
    const d = clean({
      to: `  ${"Ш".repeat(40)} `,
      from: "О\u0000рион\n",
      words: `${"а\n".repeat(20)}${"б".repeat(900)}`,
    });
    expect(Array.from(d.to).length).toBe(SIZE.name);
    expect(d.from).toBe("О рион");
    expect(d.words.length).toBeLessThanOrEqual(SIZE.words);
    expect(d.words.split("\n").length).toBe(SIZE.lines);
  });
  it("без своих слов такого кадра нет, ждём человека, реплики влезают в предел", () => {
    const kinds = (words: string) => slidesOf({ ...DRAFT, words }).map((s) => s.kind);
    expect(kinds("")).toEqual(["dark", "host", "name", "ask", "yes"]);
    expect(kinds("да")).toContain("words");
    for (const s of slidesOf(DRAFT)) if (["name", "words", "ask"].includes(s.kind!)) expect(s.stay).toBe(0);
    for (const x of [HOST, JOY]) expect(x.length).toBeLessThanOrEqual(400);
  });
});
