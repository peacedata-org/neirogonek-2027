/** Справка и подсказки Аркадия в настоящем браузере. Модель подменная: отвечает по записке и запоминает, что ей прислали.
 *  Запуск: bun run test help */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { type BrowserContextOptions, chromium, type Page } from "playwright-core";
import { TOPICS } from "../help.ts";
import { paths } from "../web/paths.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const shots = process.argv[2] ?? "/tmp/shots/help";
mkdirSync(shots, { recursive: true });
let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}

type Sent = { messages: { role: string; content: string }[] };
const asked: Sent[] = [];
/** null: модель сломалась */
let reply: object | null = { say: "Готово.", remember: [] };
const model = Bun.serve({
  port: PORT + 1,
  async fetch(req) {
    asked.push((await req.json()) as Sent);
    if (!reply) return new Response("", { status: 500 });
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
  },
});
const data = mkdtempSync(`${tmpdir()}/help-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));
await Bun.write(`${data}/.env`, `LLM_BASE_URL=http://127.0.0.1:${PORT + 1}\nLLM_API_KEY=stub\nLLM_MODEL=stub\n`);
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 100 && !(await fetch(base).catch(() => null)); i++) await Bun.sleep(100);

const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const pages: Page[] = [];
async function open(width: number, height: number, more: BrowserContextOptions = {}) {
  // Каждому гостю свой адрес, иначе десять браузеров вместе упираются в предел запросов
  const extraHTTPHeaders = { "x-forwarded-for": `198.51.100.${pages.length + 1}` };
  const context = await browser.newContext({ viewport: { width, height }, extraHTTPHeaders, ...more });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("taught", "1");
    } catch {}
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  pages.push(page);
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  return page;
}
const inView = (page: Page, id: string) =>
  page.waitForFunction(
    (x) => {
      const { top } = document.getElementById(x)!.getBoundingClientRect();
      return top > -5 && top < innerHeight * 0.5;
    },
    id,
    { timeout: 4000 },
  );
/** Ждём, пока станет так. false: не дождались, и проверка рядом скажет, чего нет */
async function until(test: () => boolean | Promise<boolean>, limit = 6000) {
  for (const end = Date.now() + limit; Date.now() < end; await Bun.sleep(30)) if (await test()) return true;
  return test();
}
const flat = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

/** Одна ширина экрана: ничего не вылезает, поиск и ссылки работают, показы доходят до конца */
async function size(name: string, width: number, height: number, more: BrowserContextOptions, deep: boolean) {
  const page = await open(width, height, more);
  let asks = 0;
  page.on("request", (r) => void (r.url().startsWith("http") && asks++));
  await page.goto(`${base}/help`);
  await page.screenshot({ path: `${shots}/${name}-top.png` });
  await page.fill("#q", "нету звука");
  const first = page.locator("#found a").first();
  check(`${name}: поиск находит звук`, (await first.getAttribute("href")) === "#zvuk");
  await page.screenshot({ path: `${shots}/${name}-search.png` });
  await first.click();
  await inView(page, "zvuk");
  await page.goto(`${base}/help#sleduyushchaya`);
  // Перезагрузка возвращает туда, где стояла прокрутка: сначала доезжаем
  await inView(page, "sleduyushchaya");
  await page.reload();
  await inView(page, "sleduyushchaya");
  check(`${name}: якорь открывает свой вопрос`, true);
  await page.locator("#sleduyushchaya .show.ready").waitFor();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/${name}-scene.png` });
  check(`${name}: вбок не едет`, (await flat(page)) <= 0);
  if (!deep) return page.context().close();

  for (const box of await page.locator(".show").all()) {
    await box.scrollIntoViewIfNeeded();
    await box.and(page.locator(".ready")).waitFor();
    const scene = await box.getAttribute("data-scene");
    // Идём руками гостя: нажимаем ровно то, на что показывает рука. Нажимать нечего: «дальше»
    let steps = 0;
    const next = box.locator(".bar button").last();
    const lost: number[] = [];
    while (await next.isEnabled()) {
      steps++;
      const aim = box.locator(".pult .aim");
      if (await aim.count()) {
        const seen = await aim.evaluate((e) => {
          const r = e.getBoundingClientRect();
          const p = (e.getRootNode() as ShadowRoot).host.getBoundingClientRect();
          return r.width > 5 && r.bottom > p.top + 4 && r.top < p.bottom - 4;
        });
        if (!seen) lost.push(steps);
        await aim.evaluate((e: HTMLElement) => e.click());
      } else lost.push(steps);
      const now = Number.parseInt((await box.locator(".cap b").textContent())!);
      if (now !== steps + 1) {
        lost.push(steps);
        await next.click();
      }
      if (steps > 9) break;
    }
    check(
      `${name}: показ «${scene}», шагов ${steps + 1}${lost.length ? `, сбился на ${lost.join()}` : ""}`,
      !lost.length,
    );
  }
  const run = page.locator("#pauza .run");
  await run.scrollIntoViewIfNeeded();
  await run.click();
  await page.waitForFunction(() => document.querySelector("#pauza .cap b")!.textContent!.startsWith("2"), null, {
    timeout: 6000,
  });
  check(`${name}: «Показать» идёт само`, true);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.locator("#zvuk .copy").click();
  await page.waitForTimeout(200);
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  check(`${name}: ссылка скопирована`, copied === `${base}/help#zvuk`);
  const dead = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')]
      .filter((a) => !document.getElementById(a.hash.slice(1)))
      .map((a) => a.hash),
  );
  check(`${name}: все внутренние ссылки ведут на место ${dead.join()}`, !dead.length);
  check(`${name}: вся страница со всеми показами, запросов ${asks}`, asks < 150);
  await page.context().close();
}

/** Пульт телевизора: стрелки ходят по странице, ОК открывает */
async function telly() {
  const page = await open(960, 467, { userAgent: "Mozilla/5.0 (Linux; Android 9; MiTV) Chrome/79.0 SmartTV" });
  await page.goto(`${base}/help`);
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
  check("телевизор: стрелка выбирает", (await page.locator(".here").count()) === 1);
  await page.screenshot({ path: `${shots}/tv-arrows.png` });
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(90);
  }
  check("телевизор: стрелкой вниз страница листается", (await page.evaluate(() => scrollY)) > 900);
  await page.screenshot({ path: `${shots}/tv-down.png` });
  await page.context().close();
}

async function noScript() {
  const page = await open(1024, 800, { javaScriptEnabled: false });
  await page.goto(`${base}/help`);
  check("без скрипта текст на месте", (await page.locator("article").count()) === TOPICS.length);
  await page.context().close();
}

async function arkady() {
  const tv = await open(960, 540);
  await tv.goto(`${base}/tv?new`);
  await tv.locator("#hello .codes").filter({ hasText: "Код" }).waitFor({ state: "attached" });
  const link = `${base}/remote#${await tv.evaluate(() => localStorage.getItem("room"))}`;
  const [phone, other] = [await open(390, 844), await open(390, 844)];
  for (const p of [phone, other]) {
    await p.goto(link);
    await p.locator("#home header [data-open=host]").click();
  }
  /** topic: какая карточка придёт под ответ. Без него карточки быть не должно */
  const ask = async (text: string, topic = "") => {
    await phone.locator(".dock [data-t=home]").click();
    await phone.locator("#home header [data-open=host]").click();
    await phone.fill("#text", text);
    await phone.locator("#ask button").first().click();
    // Карточка приходит, пока Аркадий ещё думает. Прошлая спряталась, как только спросили
    const came = async () =>
      (await card.isVisible()) && (await card.locator("a").getAttribute("href")) === `/help#${topic}`;
    if (topic && !(await until(came))) check(`на «${text}» пришла карточка ${topic}`, false);
    await phone.waitForFunction(() => !document.querySelector("#reply")!.textContent!.startsWith("Аркадий думает"));
    if (!topic) await phone.waitForTimeout(450);
  };
  const card = phone.locator("#aid");
  const last = () => asked.at(-1)!.messages;

  reply = { say: "Кнопка «Поехали», а дальше сияю я. Я прислал подробности на телефон.", remember: [], help: "pauza" };
  await ask("как поставить на паузу", "pauza");
  check("до начала эфира он отвечает на телефоне", (await phone.locator("#reply").innerText()).includes("сияю"));
  check("и знает, что эфир не начат", (await card.innerText()).includes("Эфир ещё не начат"));
  check("модель тоже знает", last()[0]!.content.includes("Эфир ещё не начат"));

  await phone.locator(".dock [data-t=screen]").click();
  await phone.locator(".pad .ok").click();
  // Звука не ждём: на этом телевизоре ничего не нажимали, и клип идёт немым
  const airs = () =>
    tv.evaluate(() => {
      const v = document.querySelector<HTMLVideoElement>("#v")!;
      return document.getElementById("tv")!.dataset.m === "clip" && !v.paused && v.currentTime > 0;
    });
  if (!(await until(airs, 20_000))) check("на телевизоре пошёл клип", false);
  reply = { say: "Музыка, правая стрелка. Я прислал на телефон.", remember: [], help: "sleduyushchaya" };
  await ask("где поменять песню", "sleduyushchaya");
  check("под ответом появилась карточка", (await card.locator("b").innerText()) === "Как переключить песню?");
  check("ссылка ведёт на нужный вопрос", (await card.locator("a").getAttribute("href")) === "/help#sleduyushchaya");
  await other.waitForTimeout(450);
  check("другому телефону карточку не шлём", await other.locator("#aid").isHidden());
  const sys = last()[0]!.content;
  const pages = sys.match(/^\[[\w-]+\] /gm) ?? [];
  check(`в запрос ушли только подходящие темы: ${pages.length}`, pages.length > 0 && pages.length <= 3);
  check("и что сейчас в эфире", sys.includes("Идёт клип"));
  await phone.screenshot({ path: `${shots}/phone-aid.png` });
  await card.locator("button").click();
  const calls = await until(() => phone.locator(".dock [data-t=screen].aim").isVisible());
  check("«Показать кнопку» зовёт на вкладку", calls);
  await phone.locator(".dock [data-t=screen]").click();
  const marks = await until(() => phone.locator(".pad [data-a=right].aim").isVisible());
  check("и обводит настоящую кнопку", marks);
  await phone.screenshot({ path: `${shots}/phone-button.png` });
  await phone.locator("#lesson button:last-child").click();

  reply = { say: "Не знаю.", remember: [], help: "../../etc" };
  await ask("нет звука", "zvuk");
  check("выдуманный номер темы заменён настоящим", (await card.locator("a").getAttribute("href")) === "/help#zvuk");
  reply = { say: "Я про другое.", remember: [], help: null };
  await ask("нет звука");
  check("модель сказала «не о том», карточки нет", await card.isHidden());

  reply = { say: "Анекдот: я скромный.", remember: [] };
  await ask("Расскажи короткий новогодний анекдот.");
  check("обычный разговор: справки в запросе нет", !last()[0]!.content.includes("справк"));
  check("и карточки нет", await card.isHidden());

  reply = null;
  await phone.locator(".dock [data-t=screen]").click();
  await phone.locator(".pad .ok").click();
  await ask("где поменять песню", "sleduyushchaya");
  const said = await phone.locator("#reply").innerText();
  check(`модель молчит, отвечает справка: ${said}`, said.includes("«Дальше»") && said.includes("прислал на телефон"));
  check("и видит паузу", said.startsWith("Сейчас пауза"));
  check("адрес вслух не читает", !/https?:|dorblu|#/.test(said));
  await card.locator("button").click();
  await phone.locator(".dock [data-t=screen]").click();
  const waits = async () => (await phone.locator("#lesson b").innerText()).startsWith("Стоит пауза");
  check("подсветка сначала снимает паузу", await until(waits));
  await ask("не получилось", "sleduyushchaya");
  check(
    "«не получилось» помнит прошлый вопрос",
    (await card.locator("a").getAttribute("href")) === "/help#sleduyushchaya",
  );
  await ask("Расскажи короткий новогодний анекдот.");
  check("шутку без модели справка не подменяет", await card.isHidden());
  await phone.locator(".dock [data-t=more]").click();
  check("в «Ещё» есть справка", (await phone.locator("#handbook").getAttribute("href")) === "/help");
  await phone.screenshot({ path: `${shots}/phone-more.png` });
  // Настоящую страницу донатов не открываем: в data может лежать живая ссылка. Куда ведёт /tips, проверяет served.spec
  await phone.context().route("**/tips", (r) => r.fulfill({ contentType: "text/html", body: "донаты" }));
  const tips = phone.locator("#tips");
  await tips.scrollIntoViewIfNeeded();
  await phone.screenshot({ path: `${shots}/phone-tips.png` });
  const row = (e: HTMLElement) => ({
    width: e.offsetWidth,
    tall: e.offsetHeight >= 48,
    fits: e.scrollWidth <= e.offsetWidth,
  });
  const [mine, like] = [await tips.evaluate(row), await phone.locator("#handbook").evaluate(row)];
  check("строка доната как соседние", mine.tall && mine.fits && mine.width === like.width);
  const drawn = (e: HTMLImageElement) => e.complete && e.naturalWidth > 0;
  check("мандарины на строке доната видны", await tips.locator("img").evaluate(drawn));
  const tops = await phone.evaluate(() =>
    ["#share", "#basics", "#eve-remote:not([hidden])", "#tips", "#evening", ".deal", "#ad", ".jokes"]
      .map((x) => document.querySelector(`#more ${x}`)?.getBoundingClientRect().top)
      .filter((x) => x !== undefined),
  );
  check(
    "«Ещё» блоками: друзья, главное, полночь, остальное, внизу реклама и шутки",
    tops.length >= 7 && tops.every((x, i) => !i || x > tops[i - 1]!),
  );
  check(
    "реклама первой под «Может пригодиться»",
    (await phone.locator("#ad").evaluate((e) => e.previousElementSibling?.textContent)) === "Может пригодиться",
  );
  const joke = phone.locator(".joke").first();
  await joke.click();
  check("шуточный товар отвечает", (await joke.locator("small").innerText()) === "Забрали. Держитесь");
  await phone.locator(".jokes").scrollIntoViewIfNeeded();
  await phone.screenshot({ path: `${shots}/phone-jokes.png` });
  const [paying] = await Promise.all([phone.waitForEvent("popup"), tips.click()]);
  await paying.waitForLoadState();
  check("донат открывается отдельно", new URL(paying.url()).pathname === "/tips");
  check("пульт при этом остаётся", (await tips.isVisible()) && phone.url().includes("/remote"));
  await paying.close();
  for (const p of [tv, phone, other]) await p.context().close();
}

/** «Поделиться» на пульте. В Chrome на Linux своего окна нет, поэтому navigator.share подменяем */
async function share() {
  const url = "https://neirogonek.dorblustudio.ru/podarok";
  const tv = await open(960, 540);
  await tv.goto(`${base}/tv?new`);
  await tv.locator("#hello .codes").filter({ hasText: "Код" }).waitFor({ state: "attached" });
  const room = (await tv.evaluate(() => localStorage.getItem("room")))!;
  const phone = await open(390, 844);
  await phone.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const fails: string[] = [];
  phone.on("request", (r) => {
    if (r.url().endsWith("/beat") && r.postData()?.includes(`"fail"`)) fails.push(r.postData()!);
  });
  await phone.goto(`${base}/remote#${room}`);
  await phone.locator(".dock [data-t=more]").click();
  const button = phone.locator("#share");
  const first = await phone.evaluate(() => document.querySelector("#more button, #more a, #more summary")?.id);
  check("«Поделиться» первая в «Ещё»", first === "share" && (await button.isVisible()));
  const note = button.locator("small");
  const about = (await note.textContent())!;
  const address = phone.locator("#share-url");
  // Не boundingBox: нажатая кнопка чуть сжимается
  const height = () => button.evaluate((e: HTMLElement) => e.offsetHeight);
  const tall = await height();

  type Stub = Window & { got: ShareData[] };
  /** ok: окно отработало; none: метода нет; иначе имя ошибки, с которой он отказывает */
  const stub = (how: string) =>
    phone.evaluate((how) => {
      const w = window as unknown as Stub;
      w.got = [];
      const value = async (data: ShareData) => {
        w.got.push(data);
        if (how !== "ok") throw new DOMException("", how);
      };
      Object.defineProperty(navigator, "share", { configurable: true, value: how === "none" ? undefined : value });
    }, how);
  const shared = () => phone.waitForFunction(() => (window as unknown as Stub).got.length > 0);
  const clipboard = () => phone.evaluate(() => navigator.clipboard.readText());
  const fill = () => phone.evaluate(() => navigator.clipboard.writeText("было"));
  const says = (text: string) =>
    phone.waitForFunction((x) => document.querySelector("#share small")!.textContent === x, text, { timeout: 5000 });
  // Второе касание в течение секунды кнопка не слушает
  let tapped = 0;
  const tap = async () => {
    await phone.waitForTimeout(Math.max(0, 1100 - (Date.now() - tapped)));
    await button.click();
    tapped = Date.now();
  };

  await stub("ok");
  await tap();
  await shared();
  await phone.waitForTimeout(300);
  const got = await phone.evaluate(() => (window as unknown as Stub).got[0]!);
  check(`зовёт на сайт: ${got.url}`, got.url === url);
  check("кода комнаты в приглашении нет", !!room && !`${got.text} ${got.url}`.includes(room));
  check("после окна подпись прежняя", (await note.textContent()) === about);

  await stub("AbortError");
  await fill();
  await tap();
  await shared();
  // Ждём того, чего быть не должно: копирования и письма в журнал
  await phone.waitForTimeout(300);
  check("передумал: подпись прежняя", (await note.textContent()) === about);
  check("передумал: буфер не тронут", (await clipboard()) === "было");
  check("передумал: адрес не показан", await address.isHidden());
  check(`передумал: в журнал тихо ${fails.join()}`, !fails.length);

  for (const [how, name] of [
    ["NotAllowedError", "окно не открылось"],
    ["none", "окна нет"],
  ] as const) {
    await stub(how);
    await fill();
    await tap();
    await says("Ссылка скопирована");
    const now = await height();
    check(`${name}: кнопка не выросла, ${tall} → ${now}`, now === tall);
    check(`${name}: ссылка в буфере`, (await clipboard()) === url);
    check(`${name}: адрес не показан`, await address.isHidden());
    await says(about);
    check(`${name}: подпись вернулась`, true);
  }

  await stub("none");
  await phone.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: () => Promise.reject(new Error("нельзя")),
    });
    Object.defineProperty(document, "execCommand", { configurable: true, value: () => false });
  });
  await tap();
  await address.waitFor();
  check("копировать нельзя: адрес на виду", (await address.locator("b").textContent()) === url);
  check("и уже выделен", (await phone.evaluate(() => getSelection()!.toString())) === url);
  check("подпись прежняя", (await note.textContent()) === about);
  await phone.screenshot({ path: `${shots}/phone-share.png` });
  for (const p of [tv, phone]) await p.context().close();
}

/** Дорога к кнопке есть у каждой темы, и нажатия по ней доводят до места. Пульт обычный и на самом телефоне */
async function ways(solo: boolean) {
  const where = solo ? "/m" : "пульт";
  const page = await open(390, 844, { isMobile: true, hasTouch: true });
  let tv: Page | null = null;
  if (solo) {
    await page.goto(`${base}/m`);
    await page.locator("#begin:enabled").click();
  } else {
    tv = await open(960, 540);
    await tv.goto(`${base}/tv?new`);
    await tv.locator("#hello .codes").filter({ hasText: "Код" }).waitFor({ state: "attached" });
    await page.goto(`${base}/remote#${await tv.evaluate(() => localStorage.getItem("room"))}`);
    await page.locator("#start").click();
  }
  await page.waitForTimeout(1200);
  const bad: string[] = [];
  const card = async (id: string, path: string) => {
    await page.evaluate((detail) => dispatchEvent(new CustomEvent("aid", { detail })), {
      type: "help",
      id,
      title: "",
      text: "",
      show: path,
    });
    await page.locator("#home header [data-open=host]").click();
    const go = page.locator("#aid button");
    const ok = await go.isVisible();
    if (ok) await go.click();
    return ok;
  };
  const show = [...new Set(TOPICS.flatMap((t) => t.show ?? []))];
  const roads = paths(solo);
  /** Что говорит карточка и куда показывает рука. Всё одним взглядом: пульт обновляет их вместе */
  const look = async () => {
    const all = await page.evaluateHandle(() => {
      const box = document.getElementById("lesson")!;
      const steps = [...box.querySelectorAll("small i")];
      const on = steps.findIndex((x) => x.classList.contains("on"));
      return {
        aim: document.querySelector<HTMLElement>(".aim"),
        how: box.hidden ? "" : box.querySelector("strong")!.textContent!,
        hint: `${steps[on]?.textContent}: ${box.querySelector("b")!.textContent}`,
        last: on >= 0 && on === steps.length - 1,
        names: !!document.querySelector("#party .add.aim"),
      };
    });
    const aim = (await all.getProperty("aim")).asElement();
    return { ...(await all.evaluate(({ how, hint, last, names }) => ({ how, hint, last, names }))), aim };
  };
  for (const key of show) {
    await page.locator(".dock [data-t=home]").click();
    // Те же дороги, что и у карточки: зовём их её кнопкой
    const t = TOPICS.find((x) => x.show === key)!;
    await page.evaluate(
      ([id, path]) =>
        dispatchEvent(new CustomEvent("aid", { detail: { type: "help", id, title: "", text: "", show: path } })),
      [t.id, key] as const,
    );
    await page.locator("#home header [data-open=host]").click();
    const go = page.locator("#aid button");
    if (!(await go.isVisible())) {
      bad.push(`${key}: дороги нет`);
      continue;
    }
    await go.click();
    // Гостей ещё нет: до своего имени дойти нельзя, рука остаётся у поля
    const there = (x: { last: boolean; names: boolean }) => (key === "missions" ? x.names : x.last);
    let done = false;
    let was = "";
    // Дорога короче, но пока на пульте меняются кнопки, рука успевает показать и на вкладку
    for (let k = 0; k < 6 && !done; k++) {
      let now = await look();
      await until(async () => {
        now = await look();
        return now.how === roads[key]!.how && now.hint !== was && !!now.aim;
      });
      if (!now.aim) break;
      if (there(now)) {
        // Рука не должна тут же уйти обратно
        await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
        now = await look();
      }
      done = there(now);
      was = now.hint;
      if (!done) await now.aim?.click();
    }
    if (!done) await page.screenshot({ path: `${shots}/way-${solo ? "m" : "p"}-${key}.png` });
    if (!done) bad.push(`${key}: ${await page.locator("#lesson b").innerText()}`);
    await page.locator("#lesson button:last-child").click();
    if (key !== "battle") continue;
    // Игра уже идёт: на другую игру рука зовёт к кнопкам этой, а потом мы её заканчиваем
    await page.locator(".dock [data-t=home]").click();
    await card("otzyvy", "guess");
    const leads = await until(() => page.locator(".dock [data-t=screen].aim").isVisible());
    check(`${where}: в игре рука ведёт к её кнопкам`, leads);
    await page.locator("#lesson button:last-child").click();
    await page.locator(".dock [data-t=screen]").click();
    await page.locator("#stop").click();
    const over = async () =>
      (await page.locator("#stop").isHidden()) && !(await page.locator("#screen.gaming").count());
    if (!(await until(over))) check(`${where}: игра закончилась`, false);
  }
  check(`${where}: «Показать кнопку» доводит до места, дорог ${show.length} ${bad.join("; ")}`, !bad.length);
  await page.context().close();
  await tv?.context().close();
}

const calm = { reducedMotion: "reduce" as const };
const dark = { colorScheme: "dark" as const };
const phone = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const jobs = [
  size("1440", 1440, 900, {}, true),
  size("360", 360, 740, phone, true),
  size("960x467", 960, 467, calm, false),
  size("1440-dark", 1440, 900, { ...dark, ...calm }, false),
  size("360-dark", 360, 740, { ...phone, ...dark }, false),
  telly(),
  noScript(),
  arkady(),
  share(),
  ways(false),
  ways(true),
];
await Promise.all(jobs.map((x) => x.catch((e: Error) => check(e.message.split("\n").slice(0, 3).join(" "), false))));
if (failed) await Promise.all(pages.map((p, i) => p.isClosed() || p.screenshot({ path: `${shots}/fail-${i}.png` })));
await browser.close();
server.kill();
void model.stop(true);
rmSync(data, { recursive: true });
process.exit(failed ? 1 : 0);
