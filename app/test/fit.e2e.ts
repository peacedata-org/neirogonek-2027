/** Вопрос, клип, ответ и шутка не наезжают друг на друга и не режутся ни в одной загадке и ни в одной реплике об исходе.
 *  Есть data/ с песнями: проверяем и вопросы, которые собираются из них.
 *  Запуск: bun run test fit. Не поместилось: среди снимков первые плохие кадры.
 *  Листы со всеми кадрами, посмотреть глазами: SHEETS=1 bun run test fit */
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { makeQuiz, type Question, reaction, type Saved, viewGame } from "../server/game.ts";
import { library } from "../server/library.ts";
import { BROKEN, OFFICIAL, REBUS } from "../server/questions.ts";
import type { GameName, Song } from "../shared.ts";
import { potterQuestion } from "../web/air/potter.ts";
import { intro } from "../web/intro.ts";
import { PORT } from "./port.ts";

/** Сколько страниц снимают листы разом */
const PAGES = 4;
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const real = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const full = existsSync(`${real}/clips`) && existsSync(`${real}/karaoke`);

/** Песен нет: хватит названий, на которые ссылаются рубрики */
const bare = [...new Set([...OFFICIAL, ...BROKEN, ...REBUS].map(([title]) => title))].map((title): Song => ({
  id: title,
  artist: "Исполнитель с длинным именем",
  title,
  year: null,
  group: null,
  must: false,
  clip: "нет",
  shift: 0,
  words: false,
  gain: 1,
}));
// Список песен сервер собирает и здесь, а по дороге пишет в свою папку. В живую data проверка писать не должна
const data = mkdtempSync(`${tmpdir()}/fit-`);
for (const f of ["clips", "karaoke"])
  if (full) symlinkSync(`${real}/${f}`, `${data}/${f}`);
  else mkdirSync(`${data}/${f}`);
if (full)
  for (const f of ["loudness", "still", "keyframes"])
    await Bun.write(`${data}/${f}.json`, Bun.file(`${real}/${f}.json`));
const quiz = full ? (await library(data)).quiz : makeQuiz(bare, new Map(), () => "1");

type Card = { game: ReturnType<typeof viewGame>; name: string; intro?: string };
const cards: Card[] = [];
const frame = (name: GameName, q: Question, phase: Saved["phase"], react?: string) => {
  const g: Saved = { name, list: [q], i: 0, phase, score: [1, 1], react };
  cards.push({ game: viewGame(g), name: `${phase}: ${q.kind}, ${q.answer}` });
};
for (const name of ["battle", "reviews", "movies", "potter"] as const) {
  const seen = new Map<string, Question>();
  for (let idle = 0; idle < 3;) {
    const before = seen.size;
    for (const q of quiz(name, [...seen.keys()], Math.random)) seen.set(q.id, q);
    idle = seen.size === before ? idle + 1 : 0;
  }
  for (const q of [...seen.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    frame(name, q, "ask");
    // Отрывок может появиться у любого фильма позже
    if (name === "movies") {
      frame(name, { ...q, open: undefined }, "answer");
      frame(name, { ...q, open: { clip: "нет", at: 0, gain: 1, mute: false } }, "answer");
    } else frame(name, q, "answer");
    for (const team of [-1, 2] as const) {
      const line = reaction({ name, list: [q], i: 0, phase: "answer", score: [0, 0] }, team);
      frame(name, name === "movies" ? { ...q, open: { clip: "нет", at: 0, gain: 1, mute: false } } : q, "react", line);
      if (name === "movies") frame(name, { ...q, open: undefined }, "react", line);
    }
  }
}
// Свои вопросы гостей: самые длинные, какие можно вписать
const own = { id: "", kind: "Вопрос от своих", text: "Кто из нас однажды ".repeat(12).slice(0, 220) };
frame("own", { ...own, answer: "Дядя Валера ".repeat(8) }, "ask");
frame("own", { ...own, answer: "Дядя Валера ".repeat(8) }, "answer");

// Правила всех игр, в первый раз и на бис: ворчит Аркадий по-разному
for (const name of ["battle", "reviews", "movies", "art", "frame", "potter", "own"] as const)
  for (const again of [0, 1, 2, 3]) {
    const list = [{ id: "", kind: "", text: "", answer: "" }];
    const game = viewGame({ name, list, i: 0, phase: "rules", score: [0, 0], again });
    cards.push({ game, name: `rules ${again}: ${game.kind}`, intro: intro(game) });
  }

const base = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
for (let i = 0; i < 100 && !(await fetch(base).catch(() => null)); i++) await Bun.sleep(100);
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });

/** Ставит кадр игры на страницу так же, как drawGame в web/tv.ts, и возвращает, что в нём не так */
async function put({ game: g, intro }: Card, drawPotter: typeof potterQuestion) {
  const $ = (id: string) => document.getElementById(id)!;
  const tv = $("tv");
  tv.classList.remove("idle", "art", "empty");
  tv.dataset.m = "game";
  $("board").classList.remove("on");
  $("hello").classList.remove("on");
  tv.classList.toggle("film", !!g.media);
  const long = g.name === "own" && g.text.length > 90;
  const dense = (g.answer || "").length > 90 || (g.note || "").length > 215;
  const wordy = !g.big && g.text.length > 100;
  const icons = !!g.big && !/[a-zа-яё]/i.test(g.text);
  const box = $("game");
  box.className = `${g.phase}${g.big ? " big" : ""}${icons ? " icons" : ""}${long ? " long" : ""}${wordy ? " wordy" : ""}${dense ? " dense" : ""}${g.again ? " again" : ""}`;
  box.classList.toggle("club", g.name === "frame" && g.phase === "rules");
  tv.classList.toggle("wizard", g.name === "potter");
  box.classList.toggle("potter", !!g.topic);
  tv.classList.toggle("art", !!g.picture);
  if (g.picture) ($("pic") as HTMLImageElement).src = "/art/" + g.picture;
  $("topic").textContent = g.topic ?? "";
  box.querySelector("header b")!.textContent = g.kind;
  box.querySelector("header span")!.textContent = "Оливье 1 : 1 Шуба";
  $("intro").innerHTML = intro ?? "";
  const [text, point] = intro ? g.text.split("\n") : [g.text];
  if (g.topic) drawPotter($("ask"), text!);
  else $("ask").textContent = text!;
  $("ans").textContent = point ?? g.answer ?? "";
  $("note").textContent = g.note ?? "";
  const foot = box.querySelector("footer")!;
  foot.textContent = { ask: "Вопрос 3 из 8. На телефоне: «Показать ответ»", react: "На телефоне: «Дальше»" }[
    g.phase as "ask"
  ];
  if (g.phase === "answer") foot.textContent = "Какая команда угадала? Отметьте на телефоне";
  if (intro) foot.textContent = "На телефоне: «Мы готовы» или «Повторить правила»";
  const video = $("clip");
  video.style.background = "#3b4658";
  // Оформление кадра (data-shot) выбирает MutationObserver. Дожидаемся его перед замерами.
  await Promise.resolve();
  const seen = [
    box.querySelector("header")!,
    $("topic"),
    g.picture ? $("pic") : null,
    $("ask"),
    $("intro"),
    g.media ? video : null,
    $("ans"),
    $("note"),
    foot,
  ].filter(
    (e): e is HTMLElement =>
      !!e && (e as HTMLElement).offsetHeight > 0 && (e === video || e.id === "pic" || !!e.textContent),
  );
  const boxes = seen.map((e) => e.getBoundingClientRect());
  const room = box.getBoundingClientRect();
  const bad: string[] = [];
  boxes.forEach((b, i) => {
    if (i && b.top < boxes[i - 1]!.bottom - 1) bad.push(`#${seen[i]!.id || "низ"} на #${seen[i - 1]!.id || "шапке"}`);
    if (b.left < room.left || b.right > room.right || b.bottom > room.bottom) bad.push(`#${seen[i]!.id} за краем`);
  });
  if (g.topic && !g.picture) {
    const ask = $("ask").getBoundingClientRect();
    if (g.text.includes("\n1. ")) {
      const rows = [...$("ask").querySelectorAll("span")].map((e) => e.getBoundingClientRect());
      if (rows.length !== 3 || rows.some((row, i) => i > 0 && row.top < rows[i - 1]!.bottom))
        bad.push("варианты должны стоять друг под другом");
    } else if (Math.abs(ask.top + ask.bottom - room.top - room.bottom) > 2) {
      bad.push("вопрос без вариантов сместился из центра");
    }
  }
  if (intro) {
    const dishes = $("intro").querySelectorAll("p svg");
    if (dishes.length !== 2 || [...dishes].some((e) => !e.getBoundingClientRect().height))
      bad.push("не видно обеих команд");
  }
  for (const e of seen) if (e !== video && e.scrollWidth > e.clientWidth + 1) bad.push(`#${e.id} шире места`);
  return bad;
}

let failed = 0;
try {
  const tv = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await tv.goto(`${base}/tv?new`);
  await tv.waitForTimeout(800);
  const all = (await tv.evaluate(`(async () => {
    const put = ${put.toString()};
    const drawPotter = ${potterQuestion.toString()};
    const result = [];
    for (const card of ${JSON.stringify(cards)}) result.push(await put(card, drawPotter));
    return result;
  })()`)) as string[][];
  const bad = all.flatMap((x, i) => (x.length ? [`${cards[i]!.name}: ${x.join(", ")}`] : []));
  failed = bad.length;
  console.log(failed ? `FAIL не помещается ${failed}:\n${bad.slice(0, 40).join("\n")}` : `  ok ${cards.length} кадров`);
  if (shots && failed) {
    // Поломка уже в журнале. Не вышло её снять, журнал всё равно цел
    const broken = cards.filter((_, i) => all[i]!.length).slice(0, 40);
    try {
      for (const [i, c] of broken.entries()) {
        await tv.evaluate(`(${put.toString()})(${JSON.stringify(c)})`);
        await tv.screenshot({ path: `${shots}/bad-${`${i + 1}`.padStart(2, "0")}.jpg`, type: "jpeg", quality: 82 });
      }
    } catch (e) {
      console.log("  Плохие кадры не снялись:", e instanceof Error ? e.message : e);
    }
  }
  if (shots && process.env.SHEETS) {
    // По девять кадров на лист. Вопросов из песен сотни, а вид у них один: снимаем часть
    const show = cards.filter((c, i) => !/Немой клип|Продолжи/.test(c.name) || i % 40 < 4);
    const draw = async (from: number) => {
      const page = from ? await browser.newPage({ viewport: { width: 1280, height: 720 } }) : tv;
      if (from) await page.goto(`${base}/tv?new`).then(() => page.waitForTimeout(800));
      const sheet = await browser.newPage({ viewport: { width: 1920, height: 1104 } });
      for (let at = from * 9; at < show.length; at += 9 * PAGES) await one(page, sheet, at);
    };
    const one = async (page: Page, sheet: Page, at: number) => {
      const tiles: string[] = [];
      for (const c of show.slice(at, at + 9)) {
        await page.evaluate(`(${put.toString()})(${JSON.stringify(c)}, ${potterQuestion.toString()})`);
        const jpg = await page.screenshot({ type: "jpeg", quality: 80 });
        tiles.push(`<img src="data:image/jpeg;base64,${jpg.toString("base64")}">`);
      }
      await sheet.setContent(
        `<style>body{margin:0;display:grid;grid-template-columns:repeat(3,636px);gap:6px;background:#fff}img{width:636px;display:block}</style>${tiles.join("")}`,
      );
      const n = `${at / 9 + 1}`.padStart(3, "0");
      await sheet.screenshot({ path: `${shots}/${n}.jpg`, type: "jpeg", quality: 82 });
    };
    await Promise.all(Array.from({ length: PAGES }, (_, i) => draw(i)));
    console.log(`  листов: ${Math.ceil(show.length / 9)}, кадров: ${show.length}`);
  }
} finally {
  await browser.close();
  server.kill();
  await server.exited;
  rmSync(data, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
