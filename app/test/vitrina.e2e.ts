/** Витрина: кадры всех видов с самыми длинными текстами помещаются в безопасную зону TikTok, ответ не виден раньше
 *  времени, адреса без ?site=1 нет, после падения программы эфир возвращается, без звука и без музыки страница живёт.
 *  Программу изображают маленькие серверы на свободных портах: у каждой части свой, и части идут разом.
 *  Запуск: bun run test vitrina */
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright-core";
import letters from "../letters.json";
import { ART } from "../server/art.ts";
import { STORIES } from "../server/parts/news-texts.ts";
import { MOVIES, OFFICIAL, REBUS, REVIEWS } from "../server/questions.ts";
import { BADGE, type Frame, type Scene, SITE } from "../vitrina.ts";

const dist = process.env.VITRINA_DIST ?? `${import.meta.dir}/../dist`;
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });

/** Тишина нужной длины: «1.5.wav» длится полторы секунды */
function wav(seconds: number) {
  const size = Math.round(seconds * 8000);
  const head = new DataView(new ArrayBuffer(44));
  const text = (at: number, s: string) => s.split("").forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  head.setUint32(4, 36 + size, true);
  text(8, "WAVEfmt ");
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 1, true);
  head.setUint32(24, 8000, true);
  head.setUint32(28, 8000, true);
  head.setUint16(32, 1, true);
  head.setUint16(34, 8, true);
  text(36, "data");
  head.setUint32(40, size, true);
  return new Blob([head, new Uint8Array(size).fill(128)], { type: "audio/wav" });
}

/** Подставная программа: отдаёт номера по кругу, занятый компьютер может проспать кадр */
function stage(list: Scene[]) {
  const s = { list, at: 0, down: false, asked: 0, root: "", stop: () => server.stop(true) };
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const path = decodeURIComponent(new URL(req.url).pathname);
      if (path === "/next") {
        s.asked++;
        const scene = s.list[s.at % (s.list.length || 1)];
        if (s.down || !scene) return new Response("нет", { status: 503 });
        s.at++;
        return Response.json(scene);
      }
      if (path.startsWith("/voice/")) {
        const long = parseFloat(path.slice(7));
        return long ? new Response(wav(long)) : new Response(null, { status: 404 });
      }
      const file = Bun.file(path.startsWith("/art/") ? `${import.meta.dir}/../web${path}` : `${dist}${path}`);
      return (await file.exists()) ? new Response(file) : new Response(null, { status: 404 });
    },
  });
  s.root = `http://127.0.0.1:${server.port}`;
  return s;
}

let failed = 0;
const check = (what: string, bad: string[] | boolean) => {
  const lines = Array.isArray(bad) ? bad : bad ? [""] : [];
  if (lines.length) failed++;
  console.log(lines.length ? `FAIL ${what}\n${lines.slice(0, 20).join("\n")}` : `  ok ${what}`);
};
const longest = <T>(items: readonly T[], size: (x: T) => number) => [...items].sort((a, b) => size(b) - size(a))[0]!;

// ---------- Номера
/** Прежний слой к замеру уже ушёл, и после замера кадр ещё стоит. Не успели: ждём следующего круга */
const HOLD = 2;
const base = { voice: "1.wav", hold: HOLD };
const THINKING = "Думаем вместе. Аркадий не подсказывает.";
const quiz = (id: string, rubric: string, ask: Partial<Frame>, answer: string, note: string): Scene => ({
  id,
  frames: [
    { ...base, look: "title", rubric, say: "Новая загадка. Смотрим внимательно и не подсказываем соседям." },
    { ...base, look: "ask", rubric, say: "Что бы это могло быть? Ответ пишите в чат, я всё прочитаю.", ...ask },
    // Молчаливый отсчёт приходит и без самого вопроса: он остаётся на экране с прошлого кадра
    id === "short"
      ? { ...base, look: "count", rubric, voice: null }
      : { ...base, look: "count", rubric, say: THINKING, ...ask },
    { ...base, look: "answer", rubric, picture: ask.picture, title: answer, text: note, say: `${answer}. ${note}` },
  ],
});
const picture = longest(ART, (x) => x.answer.length + x.note.length);
const story = longest(STORIES, (x) => x[2].length);
const headline = longest(STORIES, (x) => x[1].length);
const movie = longest(MOVIES, (x) => x[1].length);
const film = longest(MOVIES, (x) => x[0].length + x[2].length);
const song = longest(OFFICIAL, (x) => x[1].length);
const review = longest(REVIEWS, (x) => x[1].length + x[2].length);
const rebus = longest(REBUS, (x) => x[1].length);
const letter = longest(Object.values(letters), (x) => x.length);
const limit = `${letter} ${story[2]}`.slice(0, 399).replace(/\S*$/, "");
const say = "Я Аркадий Мандаринов. Чай налит, мандарины почищены, начинаем вечер загадок и писем.";
const letterFrame = (text: string): Frame => ({ ...base, look: "card", rubric: "Письма в редакцию", text, say: text });
const all: Scene[] = [
  quiz("art", "Странная живопись", { picture: picture.file, text: picture.text }, picture.answer, picture.note),
  quiz(
    "rebus",
    "Песня из значков",
    { big: true, title: "Какая песня спряталась?", text: rebus[1] },
    rebus[0],
    "Одни картинки, а поётся.",
  ),
  quiz("short", "Песня из значков", { big: true, text: "❄️🚶" }, "Снег идёт", "И идёт, и идёт. Без выходных."),
  quiz("movie", "Кино глазами кота", { text: movie[1] }, film[0], film[2]),
  quiz(
    "song",
    "Официальное заявление",
    { title: "О какой песне речь?", text: song[1] },
    `Алла Пугачёва — ${song[0]}`,
    "Заявление принято.",
  ),
  quiz("review", "Отзывы без имени", { text: review[1] }, review[0], review[2]),
  { id: "letter", frames: [letterFrame(letter)] },
  { id: "limit", frames: [letterFrame(limit)] },
  {
    id: "news",
    frames: [
      {
        ...base,
        look: "title",
        rubric: "Главные новости Нулевого канала",
        text: "Выпуск, которого никто не ждал",
        say,
      },
      {
        ...base,
        look: "card",
        rubric: story[0],
        title: story[1],
        text: `${story[2]}\n${story[3]}`,
        say: `${story[1]}. ${story[2]}`,
      },
      { ...base, look: "card", rubric: headline[0], title: headline[1], text: limit, say: limit },
      { ...base, look: "card", rubric: "Погода", title: "Снег", text: "Идёт.", say: "Снег. Идёт." },
    ],
  },
  {
    id: "promo",
    frames: [
      {
        ...base,
        look: "promo",
        rubric: "Нейрогонёк",
        title: "Новый год с Аркадием",
        text: "Караоке, загадки и письма на вашем телевизоре. Ищите «Нейрогонёк»",
        say: "Хотите такой же вечер дома? Наберите в поиске «Нейрогонёк», я уже сижу за столом.",
      },
    ],
  },
];
/** Ответы проверяем на утечку: до кадра answer их не должно быть на странице нигде */
const answers = new Map(
  all.map((s) => [
    s.id,
    s.frames
      .find((f) => f.look === "answer")
      ?.title?.split(" — ")
      .pop(),
  ]),
);

/** Что на кадре не так. Считаем в точках кадра 1080×1920 */
function wrong() {
  const v = document.getElementById("v")!;
  const k = 1080 / v.getBoundingClientRect().width;
  const box = (e: Element) => {
    const r = e.getBoundingClientRect();
    const o = v.getBoundingClientRect();
    return { l: (r.left - o.left) * k, t: (r.top - o.top) * k, r: (r.right - o.left) * k, b: (r.bottom - o.top) * k };
  };
  const bad: string[] = [];
  const inside = (e: Element, room: { l: number; t: number; r: number; b: number }, name: string) => {
    const b = box(e);
    if (b.l < room.l - 2 || b.t < room.t - 2 || b.r > room.r + 2 || b.b > room.b + 2)
      bad.push(`${name}: ${[b.l, b.t, b.r, b.b].map(Math.round).join(" ")}`);
  };
  const safe = { l: 45, t: 225, r: 1010, b: 1305 };
  const screen = document.getElementById("screen")!;
  const slide = screen.lastElementChild!;
  const plate = document.getElementById("rubric")!.firstElementChild!;
  const seen = getComputedStyle(plate.parentElement!).opacity === "1";
  const top = seen ? box(plate).b : box(screen).t;
  for (const e of slide.querySelectorAll<HTMLElement>("h1, p, img, .in"))
    if (e.offsetWidth) inside(e, { ...box(screen), t: top }, `${e.tagName} на экране`);
  const texts = [...slide.querySelectorAll("h1, p"), ...document.querySelectorAll("#bubble p, #count p, #count small")];
  for (const e of texts) {
    if (e.scrollWidth > e.clientWidth + 1) bad.push(`шире места: ${e.textContent}`);
    const size = parseFloat(getComputedStyle(e).fontSize) * k;
    if (size < 34) bad.push(`мелко, ${size.toFixed(1)}: ${e.textContent}`);
  }
  for (const id of ["brand", "screen", "rubric"]) inside(document.getElementById(id)!, { ...safe, l: 0, r: 1080 }, id);
  for (const s of ["#brand img", "#brand p", "#screen", "#rubric b", "#bubble", "#count", ".head path:nth-of-type(2)"])
    inside(document.querySelector(s)!, safe, s);
  if (v.classList.contains("says"))
    inside(document.querySelector("#bubble p")!, box(document.querySelector("#bubble")!), "реплика");
  if (v.classList.contains("counts")) {
    const note = document.querySelector("#count.note small");
    const bar = box(document.querySelector("#count i")!);
    for (const e of [document.querySelector("#count p")!, ...(note ? [note] : [])])
      inside(e, { ...box(document.querySelector("#count")!), b: bar.t }, "отсчёт");
    if (note && box(note).t < box(document.querySelector("#count p")!).b - 2)
      bad.push("подпись на просьбе писать в чат");
  }
  const img = slide.querySelector("img");
  if (img) {
    const b = box(img);
    if (Math.abs((b.r - b.l) / (b.b - b.t) - img.naturalWidth / img.naturalHeight) > 0.02) bad.push("картина сплющена");
    if (b.r - b.l < 480) bad.push(`картина мелкая: ${Math.round(b.r - b.l)}`);
  }
  if (screen.children.length > 1) bad.push(`слоёв на экране: ${screen.children.length}`);
  return bad;
}
const until = (page: Page, frame: string, timeout = 30_000) =>
  page.waitForFunction((x) => document.getElementById("v")!.dataset.frame === x, frame, { timeout, polling: 50 });
const text = (page: Page) => page.evaluate(() => (document.body.innerText + document.title).replace(/\u00a0/g, " "));

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-proxy-server", "--autoplay-policy=no-user-gesture-required"],
});
const strict = await chromium.launch({
  channel: "chrome",
  ignoreDefaultArgs: ["--mute-audio"],
  args: ["--no-proxy-server", "--autoplay-policy=document-user-activation-required"],
});
const errors: string[] = [];
const bad: string[] = [];
const leaks: string[] = [];
const site: string[] = [];
const nameless: string[] = [];
let bubbles = 0;

/** Все виды кадров на полном размере */
async function looks(part: Scene[]) {
  const show = stage(part);
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${show.root}/vitrina.html`);
  for (const s of part)
    for (const [i, f] of s.frames.entries()) {
      const name = `${s.id}:${i}`;
      let faults: string[] = [];
      let words = "";
      let says = false;
      // Кадр сменился, пока мы его мерили: ждём следующего круга
      for (
        let same = false;
        !same;
        same = await page.evaluate((x) => document.getElementById("v")!.dataset.frame === x, name)
      ) {
        await until(page, name, 180_000);
        await page.waitForTimeout(700);
        faults = await page.evaluate(wrong);
        words = await text(page);
        says = await page.evaluate(() => document.getElementById("v")!.classList.contains("says"));
        if (shots) await page.screenshot({ path: `${shots}/${s.id}-${i}-${f.look}.png`, animations: "allow" });
      }
      bad.push(...faults.map((x) => `${name} ${f.look}: ${x}`));
      const answer = answers.get(s.id);
      if (answer && (f.look === "answer") !== words.includes(answer)) leaks.push(`${name} ${f.look}`);
      if (words.includes(SITE)) site.push(name);
      if (!words.includes(BADGE) || !(await page.isVisible("#brand img"))) nameless.push(name);
      if (f.look === "count" && !/Пишите ответ в\sчат/.test(words)) nameless.push(`${name}: не зовём в чат`);
      if (says) bubbles++;
    }
  await page.close();
  await show.stop();
}

/** Программа упала: нейтральный экран, потом эфир возвращается */
async function outage() {
  const show = stage([{ id: "last", frames: [letterFrame("Последнее письмо.")] }]);
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${show.root}/vitrina.html`);
  await until(page, "last:0");
  show.down = true;
  await until(page, "wait", 60_000);
  await page.waitForTimeout(700);
  if (shots) await page.screenshot({ path: `${shots}/wait.png` });
  check("программа упала: живая студия", await page.evaluate(wrong));
  check("технических слов нет", /error|ошибк|503|undefined|null/i.test(await text(page)));
  const before = show.asked;
  await page.waitForTimeout(3000);
  check("просит снова, но не долбит", show.asked === before || show.asked - before > 6);
  show.list = [{ id: "back", frames: [letterFrame("Мы снова в эфире.")] }];
  show.at = 0;
  show.down = false;
  await until(page, "back:0", 20_000);
  check("эфир вернулся сам", false);
  // Долгая работа: ничего не копится
  const count = () => page.evaluate(() => document.querySelectorAll("*").length);
  const [one] = [await count(), await page.waitForTimeout(6000)];
  check("узлов на странице не прибавляется", (await count()) > one + 25);
  await page.close();
  await show.stop();
}

const long: Frame = { look: "card", rubric: "Погода", text: "Снег.", say, voice: "3.wav", hold: 1 };
/** Запись длиннее кадра: дослушиваем. Записи нет: реплика всё равно субтитрами */
async function voices() {
  const show = stage([
    { id: "long", frames: [long, { ...long, voice: "нет", hold: 2 }] },
    { id: "end", frames: [letterFrame("Конец.")] },
  ]);
  const small = await browser.newPage({ viewport: { width: 540, height: 960 } });
  await small.goto(`${show.root}/vitrina.html?site=1`);
  await until(small, "long:0");
  const began = Date.now();
  await until(small, "long:1");
  check("голос длиннее кадра договаривает", Date.now() - began < 2900 || Date.now() - began > 5000);
  await small.waitForTimeout(600);
  check(
    "нет записи: есть субтитры",
    !(await small.evaluate(() => document.querySelector(".says #bubble p")?.textContent)),
  );
  check("с ?site=1 адрес есть", !(await text(small)).includes(SITE));
  await small.close();
  await show.stop();
}

/** Окно меньше и других пропорций */
async function windows() {
  const show = stage([all[0]!, all[9]!].map((s) => ({ ...s, id: `small-${s.id}` })));
  const small = await browser.newPage({ viewport: { width: 540, height: 960 } });
  await small.goto(`${show.root}/vitrina.html?site=1`);
  /** Замер годится, только если кадр за это время не сменился */
  const measured = async <T>(frame: string, look: () => Promise<T>) => {
    for (let i = 0; i < 6; i++) {
      await until(small, frame);
      const seen = await look();
      if (await small.evaluate((x) => document.getElementById("v")!.dataset.frame === x, frame)) return seen;
    }
    throw new Error(`Ошибка: кадр ${frame} шесть раз ушёл раньше, чем его измерили`);
  };
  const narrow = await measured("small-art:3", async () => {
    await small.waitForTimeout(700);
    return small.evaluate(wrong);
  });
  check("в окне 540×960 всё так же", narrow);
  const wide = await measured("small-promo:0", async () => {
    await small.setViewportSize({ width: 1600, height: 900 });
    await small.waitForTimeout(700);
    if (shots) await small.screenshot({ path: `${shots}/wide-site.png` });
    const faults = await small.evaluate(wrong);
    const middle = await small.evaluate(() => {
      const r = document.getElementById("v")!.getBoundingClientRect();
      return Math.abs(r.left + r.right - innerWidth) < 2 && Math.abs(r.height - innerHeight) < 2;
    });
    return { faults, middle };
  });
  check("в широком окне кадр по центру", wide.faults);
  check("поля по бокам поровну", !wide.middle);
  await small.close();
  await show.stop();
}

/** Браузер не даёт звук без нажатия */
async function silent() {
  const show = stage([{ id: "loud", frames: [{ ...long, voice: "20.wav", hold: 20 }] }]);
  const quiet = await strict.newPage({ viewport: { width: 540, height: 960 } });
  await quiet.goto(`${show.root}/vitrina.html`);
  await until(quiet, "loud:0");
  await quiet.waitForSelector("#sound", { state: "visible", timeout: 5000 });
  if (shots) await quiet.screenshot({ path: `${shots}/sound.png` });
  await quiet.click("#sound");
  await quiet.waitForTimeout(800);
  check("кнопка звука уходит после нажатия", await quiet.isVisible("#sound"));
  await show.stop();
}

try {
  // Кадров на страницах поровну: проверка идёт столько, сколько самая длинная из них
  const parts: Scene[][] = [[], [], [], []];
  const size = (part: Scene[]) => part.reduce((sum, s) => sum + s.frames.length, 0);
  for (const s of all.toSorted((a, b) => b.frames.length - a.frames.length))
    parts.toSorted((a, b) => size(a) - size(b))[0]!.push(s);
  await Promise.all([...parts.map(looks), outage(), voices(), windows(), silent()]);
  check("всё помещается и стоит в безопасной зоне", bad);
  check("ответ виден только на кадре answer", leaks);
  check("без ?site=1 адреса нет", site);
  check("имя канала и честная подпись видны всегда", nameless);
  check("реплики идут субтитрами", bubbles < 5);

  check("ошибок на странице нет", errors);
} finally {
  await browser.close();
  await strict.close();
}
console.log(failed ? `Не прошло: ${failed}` : "Всё хорошо");
process.exit(failed ? 1 : 0);
