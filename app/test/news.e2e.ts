/** Семейные новости в настоящем браузере: телефон присылает, Аркадий ведёт выпуск. Модель и голос подставные. */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import type { View } from "../shared.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${process.env.HOME}/code/new-2027/data`;
const shots = process.argv[2] ?? "/tmp/shots-news";
mkdirSync(shots, { recursive: true });
const TEXT =
  "Мария Петровна испекла пирог с вишней, и его хватило всем. Я тоже однажды пёк. Получился отличный кирпич, на нём до сих пор держится наша студия.";
let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
const errors: string[] = [];
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });

/** Свой сервер, подставная модель, телевизор и телефон. У каждого сценария отдельные, поэтому они идут вместе. */
const closers: (() => Promise<void>)[] = [];
async function studio(port: number, broken: boolean, width: number, height: number) {
  const data = mkdtempSync(`${tmpdir()}/news-`);
  for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
  for (const f of ["loudness", "still", "keyframes"])
    await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));

  const asked: string[] = [];
  const fake = Bun.serve({
    port: port + 1,
    hostname: "127.0.0.1",
    async fetch(req) {
      if (new URL(req.url).pathname === "/speak")
        return new Response(Bun.file(`${import.meta.dir}/../web/hello/off1.mp3`));
      asked.push(await req.text());
      if (broken) return new Response(null, { status: 500 });
      const say = `1 | Пирог признали успешным | <sigh> ${TEXT} | Рецепт изучает редакция`;
      return Response.json({ choices: [{ message: { content: JSON.stringify({ say, remember: [] }) } }] });
    },
  });
  const address = `http://127.0.0.1:${port + 1}`;
  await Bun.write(`${data}/.env`, `LLM_BASE_URL=${address}\nLLM_API_KEY=test\nLLM_MODEL=test\n`);
  const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(port), VOICE_URL: address, NO_PROXY: "127.0.0.1" };
  const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80 && !(await fetch(base).catch(() => null)); i++) await Bun.sleep(100);

  closers.push(async () => {
    server.kill();
    await server.exited;
    await fake.stop(true);
    rmSync(data, { recursive: true, force: true });
  });
  const tv = await browser.newPage({ viewport: { width, height } });
  tv.on("pageerror", (e) => errors.push(e.message));
  let view: View | null = null;
  tv.on("websocket", (ws) =>
    ws.on("framereceived", (f) => {
      const m = JSON.parse(String(f.payload)) as View;
      if (m.type === "state") view = m;
    }),
  );
  const now = () => view!;
  await tv.goto(`${base}/tv?new`);
  await tv.waitForTimeout(600);
  const room = readdirSync(`${data}/rooms`)[0]!.replace(".json", "");
  const r = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await r.addInitScript(() => localStorage.setItem("taught", "1"));
  r.on("pageerror", (e) => errors.push(`пульт: ${e.message}`));
  await r.goto(`${base}/remote#${room}`);
  await r.waitForTimeout(500);
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(4600);

  const send = async (text: string) => {
    await r.locator("#news input").fill(text);
    await r.locator("#news form button").click();
    await r.waitForTimeout(150);
  };
  const rows = r.locator("#news .fact");
  /** Влезает ли кадр: ничего не налезает друг на друга и не уходит за край */
  const fits = () =>
    tv.evaluate(() => {
      const box = document.getElementById("story")!;
      const shown = [...box.children].map((e) => e.getBoundingClientRect()).filter((x) => x.height);
      const bottom = box.getBoundingClientRect().bottom;
      return (
        box.scrollWidth <= box.clientWidth &&
        shown.every((x, i) => x.bottom <= bottom && (!i || x.top >= shown[i - 1]!.bottom - 1))
      );
    });
  const open = async () => {
    if (now().mode !== "menu") await tv.keyboard.press("Escape");
    await tv.waitForTimeout(200);
    for (let i = 0; i < 9 && now().sel !== 3; i++) {
      const { sel } = now();
      await tv.keyboard.press(sel % 3 ? "ArrowLeft" : sel < 3 ? "ArrowDown" : "ArrowUp");
      await tv.waitForTimeout(80);
    }
    await tv.keyboard.press("Enter");
    for (let i = 0; i < 40 && !now().story?.slide; i++) await tv.waitForTimeout(100);
    await tv.waitForTimeout(500);
  };
  const right = async () => {
    await tv.keyboard.press("ArrowRight");
    await tv.waitForTimeout(500);
  };

  return { tv, r, now, send, rows, fits, open, right, asked };
}

async function evening() {
  const { tv, r, now, send, rows, fits, open, right, asked } = await studio(PORT, false, 1920, 1080);
  const title = tv.locator("#story h1");
  await r.locator('[data-t="more"]').click();
  await r.locator("#toGuests").click();
  await send("Лишняя новость");
  await send("Мария Петровна испекла пирог с вишней");
  check("новости видны на пульте", (await rows.count()) === 2);
  await rows.first().locator("button").click();
  await r.waitForTimeout(200);
  check("лишнюю можно убрать", (await rows.count()) === 1 && (await rows.innerText()).includes("пирог"));
  await r.locator("#news").scrollIntoViewIfNeeded();
  await r.screenshot({ path: `${shots}/phone-list.png` });

  await open();
  check("заставка выпуска", (await title.innerText()) === "Семейные новости" && now().story!.total === 8);
  check("модель получила новость", asked.length === 1 && asked[0]!.includes("пирог с вишней"));
  await tv.waitForTimeout(1500);
  check("Аркадий говорит, голос готов", !!now().voice && (await tv.locator("#tv.talk").count()) === 1);
  check("субтитры не повторяют кадр", !(await tv.locator("#sub").isVisible()));
  await tv.screenshot({ path: `${shots}/1-opening.png` });
  for (let i = 0; i < 200 && now().story?.step === 0; i++) await tv.waitForTimeout(100);
  await tv.waitForTimeout(500);
  check("дальше листает сам", now().story!.step === 1);
  check("сюжет модели на экране без меток", (await tv.locator("#story p").innerText()) === TEXT);
  check("плашка на месте", (await tv.locator("#story .note").innerText()) === "Рецепт изучает редакция");
  await tv.screenshot({ path: `${shots}/2-story.png` });
  check(
    "новость помечена на пульте",
    (await r.locator("#news .told summary").innerText()) === "Аркадий уже рассказал: 1",
  );
  await r.locator("#news .told summary").click();
  await r.screenshot({ path: `${shots}/phone-aired.png` });
  await r.locator('[data-t="screen"]').click();
  await r.screenshot({ path: `${shots}/phone-story.png` });

  await tv.keyboard.press("ArrowLeft");
  await tv.waitForTimeout(300);
  check("стрелка влево возвращает кадр", now().story!.step === 0);
  await r.locator("#open").click();
  await tv.waitForTimeout(300);
  check("«Дальше» с телефона листает", now().story!.step === 1);

  await right();
  check("готовый сюжет помещается", await fits());
  await right();
  await tv.waitForTimeout(1500);
  check("прямое включение с Соней", await tv.locator("#rest").isVisible());
  check("в нём есть субтитры", (await tv.locator("#sub").innerText()).includes("Соня"));
  await tv.screenshot({ path: `${shots}/3-sonya.png` });
  await right();
  check("Соня ушла, сюжет вернулся", !(await tv.locator("#rest").isVisible()) && (await title.isVisible()));
  await right();
  await right();
  await right();
  check("прощание", (await title.innerText()) === "Новости окончены");
  await tv.screenshot({ path: `${shots}/4-closing.png` });
  await right();
  check("после прощания меню", now().mode === "menu");
}

/** Кадр заставки сам держится секунд пятнадцать, на паузе должен стоять дольше */
async function pause() {
  const { tv, r, now, open } = await studio(PORT + 4, true, 1280, 720);
  await open();
  await tv.keyboard.press("Space");
  await tv.waitForTimeout(17_000);
  check("на паузе кадр стоит", now().paused && now().story!.step === 0);
  await tv.screenshot({ path: `${shots}/pause.png` });
  await r.locator('[data-t="screen"]').click();
  check("на паузе «Дальше» заперта", await r.locator("#open").isDisabled());
  await r.locator("#hold").click();
  await r.locator("#open").click();
  await tv.waitForTimeout(300);
  check("после паузы «Дальше» листает", now().story!.step === 1 && !now().paused);
}

async function spare() {
  const { tv, r, now, send, fits, open, right, asked } = await studio(PORT + 2, true, 1280, 720);
  // Модель сломалась, новости длинные, экран меньше
  await r.locator('[data-t="more"]').click();
  await r.locator("#toGuests").click();
  await send("Мария Петровна испекла пирог с вишней");
  await open();
  await r.locator("#news .told:not([hidden])").waitFor();
  await r.locator("#news .told summary").click();
  await tv.keyboard.press("Escape");
  await r.locator('[data-t="screen"]').click();
  await tv.keyboard.press("Enter");
  await r.locator("#stop").click();
  await r.locator('[data-t="more"]').click();
  await r.locator("#toGuests").click();
  await r.locator('#news [aria-label^="Повторить"]').click();
  await r.waitForTimeout(200);
  check("новость можно вернуть в эфир", (await r.locator("#news .list .fact").count()) === 1);
  const long =
    "Электрификация загородной беседки завершилась торжественным включением двенадцати разноцветных фонариков и одного чайника на всех соседей";
  for (let i = 1; i < 5; i++) await send(`${long} ${i}`);
  await open();
  check("второй выпуск, пять новостей", now().story!.total === 9 && now().story!.slide!.tag.endsWith("Выпуск 2"));
  check("заставка помещается", await fits());
  for (let i = 1; i < 9; i++) {
    await right();
    if (now().story!.slide!.kind !== "live") check(`кадр ${i + 1} помещается`, await fits());
    if (i === 2) await tv.screenshot({ path: `${shots}/5-long-720.png` });
    if (i === 3) await tv.screenshot({ path: `${shots}/6-sonya-720.png` });
  }
  await r.locator('[data-t="screen"]').click();
  await r.locator("#stop").click();
  await tv.waitForTimeout(300);
  check("закончить можно с телефона", now().mode === "menu");

  // Новостей не осталось: выпуск целиком из запаса, самый длинный кадр тоже влезает
  const before = asked.length;
  await open();
  check("третий выпуск без модели", asked.length === before && now().story!.total === 8);
  for (let i = 1; i < 8; i++) {
    await right();
    if (now().story!.slide!.kind !== "live") check(`запасной кадр ${i + 1} помещается`, await fits());
    if (i === 1) await tv.screenshot({ path: `${shots}/7-spare-720.png` });
  }
  // Край того, что принимаем от модели
  await tv.evaluate(() => {
    const [, h1, p, note] = document.getElementById("story")!.children as unknown as HTMLElement[];
    document.getElementById("story")!.className = "plain";
    h1!.textContent = "Чрезвычайно праздничное открытие беседки";
    p!.textContent = "Чрезвычайно приятное известие пришло сегодня. ".repeat(6).slice(0, 220);
    note!.textContent = "Подробности собирает наш корреспондент Аркадий";
    note!.classList.add("on");
  });
  check("предельный сюжет помещается", await fits());
  await tv.screenshot({ path: `${shots}/8-limit-720.png` });
}

try {
  await Promise.all([evening(), spare(), pause()]);
  check("ошибок на страницах нет", !errors.length);
  if (errors.length) console.log(errors);
} finally {
  await browser.close();
  for (const close of closers) await close();
}
process.exit(failed ? 1 : 0);
