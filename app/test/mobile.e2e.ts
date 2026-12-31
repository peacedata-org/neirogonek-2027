/** Весь вечер на одном телефоне: звук по нажатию, чтение под кадром, блокировка, второй телефон, телевизор, iPhone.
 *  Запуск: bun run test mobile, или одна часть: bun run test mobile-seam. Без части идут обе подряд.
 *  phone: всё, кроме стыка. seam: переход песни с дорожки обратно на клип, там считаем миллисекунды. */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type BrowserContextOptions, type Page, type Route } from "playwright-core";
import { HEAD } from "../web/heads.ts";
import { firefox, found } from "./firefox.ts";
import { mute, old } from "./old.ts";
import { agree } from "./sure.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const [first = "", second] = process.argv.slice(2);
// Первой может стоять сразу папка для снимков: тогда идут обе части
const part = first.includes("/") ? "" : first;
if (part && part !== "phone" && part !== "seam") throw new Error(`Нет такой части: ${part}. Есть phone и seam`);
const shots = (part ? second : first) || "/tmp/shots";
mkdirSync(shots, { recursive: true });
const data = mkdtempSync(`${tmpdir()}/mobile-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 100 && !(await fetch(base).catch(() => null)); i++) await Bun.sleep(100);

let failed = 0;
function check(what: string, ok: boolean, more = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : more);
}
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Ждёт, пока good не согласится, и отдаёт увиденное. Не дождались: ошибка с последним, что видели */
async function until<T>(what: string, get: () => Promise<T>, good: (x: T) => boolean, ms = 8000) {
  for (const end = Date.now() + ms; ; await wait(100)) {
    const x = await get();
    if (good(x)) return x;
    if (Date.now() > end) throw new Error(`не дождались: ${what}. ${JSON.stringify(x)}`);
  }
}
// Как на настоящем телефоне: до нажатия звука нет
const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=document-user-activation-required"];
const browser = await chromium.launch({ channel: "chrome", args });

/** Телефон. Видимость страницы и запрет гасить экран подменяем: в безголовом браузере их нет */
async function phone(width: number, height: number, more: BrowserContextOptions = {}) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, ...more });
  await context.addInitScript(() => {
    if (top !== window) return;
    const w = window as unknown as { gone: boolean; locks: number };
    Object.assign(w, { gone: false, locks: 0 });
    Object.defineProperty(document, "hidden", { get: () => w.gone });
    const request = () => {
      w.locks++;
      const lock = new EventTarget();
      return Promise.resolve(Object.assign(lock, { release: () => Promise.resolve(void w.locks--) }));
    };
    Object.defineProperty(navigator, "wakeLock", { value: { request } });
  });
  // Плеера без картинки на странице не видно: запоминаем всё, что запускали. deny: телефон не даёт начать звук
  await context.addInitScript(() => {
    const w = window as unknown as { sounds: Set<HTMLMediaElement>; deny?: boolean };
    w.sounds = new Set();
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      w.sounds.add(this);
      if (w.deny && this.src.includes("/tune/")) return Promise.reject(new DOMException("Нельзя", "NotAllowedError"));
      return play.call(this);
    };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  await agree(page);
  return page;
}
const away = (page: Page, gone: boolean) =>
  page.evaluate((x) => {
    (window as unknown as { gone: boolean }).gone = x;
    document.dispatchEvent(new Event("visibilitychange"));
  }, gone);
const locks = (page: Page) => page.evaluate(() => (window as unknown as { locks: number }).locks);
async function begin(page: Page) {
  await page.goto(`${base}/m`);
  await page.locator("#begin:enabled").waitFor();
  await page.tap("#begin");
}
/** Кадр эфира внутри страницы */
const air = (page: Page) => page.frames().find((f) => f.url().includes("/tv"))!;
const look = (page: Page) =>
  air(page).evaluate(() => {
    const v = document.querySelector("video")!;
    return { t: v.currentTime, paused: v.paused, muted: v.muted, mode: document.getElementById("tv")!.dataset.m };
  });
/** Песня без картинки, под погасшим экраном */
const radio = (page: Page, to?: number) =>
  air(page).evaluate((at) => {
    const all = [...(window as unknown as { sounds: Set<HTMLMediaElement> }).sounds];
    const a = all.find((x) => x.src.includes("/tune/"));
    if (a && at !== undefined) a.currentTime = a.duration + at;
    return {
      src: a?.src ?? "",
      t: a?.currentTime ?? 0,
      paused: a?.paused ?? true,
      muted: a?.muted,
      vol: a?.volume ?? 0,
    };
  }, to);
const deny = (page: Page, on: boolean) =>
  air(page).evaluate((x) => void ((window as unknown as { deny: boolean }).deny = x), on);
const room = (page: Page) => page.evaluate(() => localStorage.getItem("solo")!);
const evening = async (page: Page) =>
  (await Bun.file(`${data}/rooms/${await room(page)}.json`).json()) as {
    paused: boolean;
    mode: string;
    pos: number;
    dur: number;
    game: { phase: string; score: number[] } | null;
  };
/** Команда эфиру с ещё одного пульта */
async function tell(page: Page, a: string, x?: number) {
  const ws = new WebSocket(`${base.replace("http", "ws")}/live?room=${await room(page)}`);
  await new Promise<void>((ok, no) => {
    ws.onopen = () => ok();
    ws.onerror = () => no(new Error(`пульт не подключился, команда ${a}`));
  });
  ws.send(JSON.stringify({ do: { a, x } }));
  ws.close();
}
/** Аркадий начал здороваться, и сразу песня: без голоса он долго читает про себя. Весь путь до песни проходит iphone() */
async function sing(page: Page) {
  await air(page).locator("#cap.on").waitFor({ timeout: 25_000 });
  await tell(page, "hush");
  const plays = (x: Awaited<ReturnType<typeof look>>) => x.mode === "clip" && !x.paused && x.t > 0.5;
  await until("клип пошёл после приветствия", () => look(page), plays, 25_000);
}
/** Перематывает песню и ждёт, пока клип пойдёт оттуда */
async function wind(page: Page, to: number) {
  // Длину песни сервер узнаёт от экрана, а без неё не перематывает
  const file = () => evening(page).catch(() => null);
  await until("сервер знает длину песни", file, (x) => !!x?.dur);
  await tell(page, "seek", to);
  await until(
    `клип идёт с ${to} с`,
    () => look(page),
    (x) => !x.paused && x.t > to,
    10_000,
  );
}
/** Телевизор входит в вечер по коду и паролю с телефона */
async function callTv(page: Page, readOnly = false) {
  const [code, pin] = await page.evaluate(() => ["code", "pin"].map((x) => document.getElementById(x)!.textContent!));
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  if (readOnly)
    await tv.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("Нет места", "QuotaExceededError");
      };
    });
  await tv.goto(`${base}/tv?new`);
  await tv.locator("#hello .codes:not(:empty)").waitFor();
  for (const d of code!.replace(/\D/g, "") + pin) await tv.keyboard.press(d);
  await tv.locator("#tv:not(.idle)").waitFor();
  return tv;
}

/** Начало вечера, блокировка экрана */
async function evening1() {
  const page = await phone(360, 640);
  // Начала следующих песен телефон берёт заранее, их проверяет heads
  const clips = new Set<string>();
  const whole = /\/clip\/(opener|[\w-]{11})/;
  page.on("request", (r) => whole.test(r.url()) && r.headers().range !== HEAD && clips.add(r.url()));
  await page.goto(`${base}/m`);
  await page.locator("#begin:enabled").waitFor();
  await page.screenshot({ path: `${shots}/mobile-start.png` });
  check("телефон: до нажатия тихо, экран может гаснуть", (await look(page)).paused && !(await locks(page)));
  await page.tap("#begin");
  await air(page).locator("#cap.on").waitFor();
  const cap = await air(page)
    .locator("#cap")
    .evaluate((e) => ({ size: parseFloat(getComputedStyle(e).fontSize), top: e.getBoundingClientRect().top }));
  check(`телефон: подпись читается (${cap.size.toFixed(1)} точек)`, cap.size >= 14.5 && cap.top > 0);
  check("телефон: после заставки приветствие не закрыто кнопкой «Продолжить»", await page.locator("#veil").isHidden());
  await page.screenshot({ path: `${shots}/mobile-hello.png` });
  await sing(page);
  // Подальше от начала, но до половины: песня с нуля заметна, а запасу качаться ещё рано. Решает он раз в секунду
  await wind(page, 20);
  await wait(1500);
  const a = await look(page);
  check("телефон: клип идёт со звуком", !a.paused && !a.muted && a.t > 0);
  check("телефон: экран не гаснет", (await locks(page)) === 1);
  check("телефон: заранее следующий клип целиком не качаем", clips.size === 1);
  check("телефон: адрес прежний", new URL(page.url()).pathname === "/m");
  await away(page, true);
  await wait(1500);
  const b = await look(page);
  const r = await radio(page);
  check("блокировка: песня идёт одним звуком", b.paused && !r.paused && !r.muted && r.vol > 0.05);
  check(`блокировка: с того же места (${b.t.toFixed(1)} и ${r.t.toFixed(1)})`, r.t >= b.t && r.t < b.t + 3);
  check("блокировка: эфир не на паузе, экран может гаснуть", !(await evening(page)).paused && !(await locks(page)));
  const before = clips.size;
  await radio(page, -1.5); // песня кончается под погасшим экраном
  // Не с первой секунды: и запасу было когда ошибиться, и клип, начавшийся с нуля, будет видно
  const later = (x: Awaited<ReturnType<typeof radio>>) => x.src !== r.src && !x.paused && x.t > 3;
  const next = await until("следующая песня под погасшим экраном", () => radio(page), later, 15_000);
  check("блокировка: следующая песня включилась сама", next.src !== r.src && !next.paused && next.t > 0);
  check("блокировка: клипы целиком не качаем", clips.size === before);
  await away(page, false);
  await tell(page, "hush"); // перебивку после песни до конца не слушаем
  // Клип трогается раньше, чем звук переходит на него с дорожки: ждём и то и другое
  await until(
    "звук перешёл с дорожки на клип",
    async () => ({ clip: await look(page), tune: await radio(page) }),
    ({ clip, tune }) => clip.mode === "clip" && !clip.paused && tune.paused,
    25_000,
  );
  await wait(1500);
  const c = await look(page);
  const hush = await radio(page);
  check("вернулись: клип с того же места", !c.paused && hush.paused && c.t >= next.t && (await locks(page)) === 1);
  check("вернулись: клип той же песни", clips.size === before + 1);
}

/** Звук не дали, окошко, своя пауза, вкладку закрыли и открыли заново */
async function evening2() {
  const page = await phone(360, 640);
  await begin(page);
  await sing(page);
  await wind(page, 40); // от начала песни далеко: в конце видно, что продолжили, а не начали заново
  await deny(page, true);
  await away(page, true);
  await wait(900);
  check("звук не дали: эфир ждёт", (await look(page)).paused && (await evening(page)).paused);
  await deny(page, false);
  await away(page, false);
  await wait(1500);
  check("звук не дали: вернулись, эфир идёт", !(await look(page)).paused && !(await evening(page)).paused);
  // Окошко: телефон ушёл в другую программу, а клип идёт. В безголовом Chrome окошко есть
  await page.locator("#tap").tap();
  await page.locator("#small").tap();
  await wait(700);
  const boxed = () => air(page).evaluate(() => !!document.pictureInPictureElement);
  if (await boxed()) {
    await away(page, true);
    await wait(900);
    check("окошко: ушли со страницы, клип идёт", !(await look(page)).paused);
    await air(page).evaluate(() => document.exitPictureInPicture());
    await wait(900);
    check("окошко закрыли: эфир ждёт", (await look(page)).paused);
    await away(page, false);
    await wait(900);
    check("окошко: вернулись, эфир идёт", !(await look(page)).paused && !(await boxed()));
  } else console.log("  ?? окошко в этом браузере не открылось:", await page.locator("#toast").textContent());
  await page.locator("#screen .acts [data-a=play]").tap();
  await wait(400);
  await away(page, true);
  await away(page, false);
  await wait(700);
  check("свою паузу блокировка не снимает", (await look(page)).paused);
  await page.locator("#screen .acts [data-a=play]").tap();
  // Место в файле уже от экрана, а не от перемотки, и недалеко от клипа
  const { clip } = await until(
    "место песни в файле вечера",
    async () => ({ clip: await look(page), file: await evening(page) }),
    ({ clip, file }) => !clip.paused && !file.paused && file.pos > 41 && Math.abs(file.pos - clip.t) < 3,
    12_000,
  );
  const was = clip.t;
  // Вкладку закрыли и открыли заново: звук снова ждёт нажатия
  const again = await page.context().newPage();
  await page.close();
  await again.goto(`${base}/m`);
  // Любой запрос Playwright браузер принимает за нажатие, поэтому сначала просто ждём, пока эфир попробует и не сможет
  await wait(3000);
  check("открыли заново: просим нажать", await again.locator("#begin", { hasText: "Продолжить" }).isVisible());
  await again.screenshot({ path: `${shots}/mobile-again.png` });
  await again.tap("#begin");
  await wait(1500);
  const d = await look(again);
  check(`открыли заново: продолжили с ${d.t.toFixed(0)} с`, !d.paused && !d.muted && Math.abs(d.t - was) < 9);
  check("открыли заново: заслонка ушла", await again.locator("#veil").isHidden());
}

/** Читаем под кадром, клавиатура, ширина, лёжа */
async function games() {
  const page = await phone(360, 640, { colorScheme: "dark" });
  await begin(page);
  await wait(1500);
  await page.tap(".dock [data-t=home]");
  await page.tap('#plays [data-air="battle"]');
  await page.locator("#read h2").waitFor();
  check("игра: правила под кадром", (await page.locator("#read").innerText()).includes("Слева от телефона"));
  const seen = async (at: string) => {
    const x = (await page.locator(at).boundingBox())!;
    return x.y > 200 && x.y + x.height <= 640 - 60;
  };
  check("игра: «Мы готовы» видно без прокрутки", await seen("#open"));
  check("игра: в правилах на телевизоре студии заставка", await air(page).locator("#wall.on svg").isVisible());
  await page.tap("#open");
  await wait(700);
  if ((await page.locator("#open").innerText()) === "Дальше") await page.tap("#open");
  await wait(700);
  const size = await page.locator("#read h2").evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  check(`игра: вопрос крупно (${size})`, size >= 20 && (await page.locator("#read h2").innerText()).length > 3);
  // Немой клип и картинка занимают весь кадр, тогда табло под ними
  const score = await air(page).evaluate(() => {
    const names = [...document.querySelectorAll("#wall small")].map((e) => e.textContent).join();
    const numbers = [...document.querySelectorAll("#wall strong")].map((e) => e.textContent).join(":");
    return `${names} ${numbers}`;
  });
  check(`игра: в кадре табло (${score})`, score === "Оливье,Шуба 0:0");
  const over = await page.locator("#stop").evaluate((e) => Number(getComputedStyle(e).zIndex) > 2);
  check("игра: подложка главной кнопки не срезает соседнюю", over);
  await page.tap("#open");
  await wait(600);
  check("короткое касание не раскрывает ответ", (await evening(page)).game?.phase === "ask");
  await page.click("#open", { delay: 650 });
  await wait(700);
  check("игра: ответ и кнопки очков на экране", (await seen("#read strong")) && (await seen("#who")));
  await page.screenshot({ path: `${shots}/mobile-answer.png` });
  for (const [w, h] of [
    [320, 568],
    [430, 932],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const tab of ["home", "music", "more", "guests", "screen"]) {
      await page.tap(tab === "guests" ? "#toGuests" : `.dock [data-t=${tab}]`);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (wide > 0) check(`ширина ${w}: ${tab} едет вбок на ${wide}`, false);
    }
  }
  await page.setViewportSize({ width: 740, height: 360 });
  await wait(500);
  const frame = (await page.locator("#air iframe").boundingBox())!;
  check("лёжа: эфир на весь экран", frame.width === 740 && frame.height === 360);
  check("лёжа: кнопки игры под рукой", await page.locator("#who").isVisible());
  await page.screenshot({ path: `${shots}/mobile-land-game.png` });
  await page.setViewportSize({ width: 360, height: 640 });
  await page.tap("#stop");
  await wait(900);
  check("бросили игру: меню телевизора не показываем", (await evening(page)).mode === "clip");
  check("вместо него вкладка «Игры»", await page.locator("#home").isVisible());
  // За один кадр могут получить очки обе команды
  await page.tap('[data-air="frame"]');
  await page.locator("#read h2").waitFor();
  await page.tap("#open");
  await wait(700);
  await page.click("#open", { delay: 650 });
  await wait(700);
  check("«Что за кадром?»: кнопка «Все» на экране", await seen('#who [data-x="2"]'));
  await page.screenshot({ path: `${shots}/mobile-both.png` });
  await page.click('#who [data-x="2"]', { delay: 650 });
  await wait(700);
  const { game } = await evening(page);
  check(
    "«Все»: очко обеим командам",
    game?.phase === "react" && game.score.join() === "1,1",
    JSON.stringify(game?.score),
  );
  await page.tap("#stop");
  await wait(900);
  // Тёмная тема: подпись под логотипом чата читается
  const [ink, back] = await page.locator("#smsOn").evaluate((e) => {
    const light = (c: string) =>
      c
        .match(/\d+/g)!
        .slice(0, 3)
        .reduce((sum, x) => sum + Number(x), 0) / 3;
    return [light(getComputedStyle(e).color), light(getComputedStyle(e).backgroundColor)];
  });
  check(`«Вкл» у СМС-чата видно (${ink} на ${back})`, ink! - back! > 120);
  await page.setViewportSize({ width: 740, height: 360 });
  await wait(300);
  check("лёжа: клип без кнопок", !(await page.locator(".acts").isVisible()));
  await page.tap("#tap");
  await wait(400);
  check("лёжа: касание достаёт плеер", await page.locator(".acts [data-a=next]").isVisible());
  await page.screenshot({ path: `${shots}/mobile-land.png` });
  await page.setViewportSize({ width: 360, height: 640 });
  await page.tap(".dock [data-t=more]");
  await page.tap("#toGuests");
  await page.locator("#own input").first().tap();
  // Клавиатура ужимает страницу
  await page.setViewportSize({ width: 360, height: 340 });
  await page
    .locator("#own input")
    .first()
    .evaluate((e) => e.scrollIntoView({ block: "center" }));
  await wait(300);
  const hit = await page
    .locator("#own input")
    .first()
    .evaluate((e) => {
      const { left, top, width, height } = e.getBoundingClientRect();
      return document.elementFromPoint(left + width / 2, top + height / 2) === e;
    });
  check("клавиатура: поле ничем не закрыто", hit);
  await page.screenshot({ path: `${shots}/mobile-typing.png` });
  // Робот соцсети шлёт focusin не полю, а самой странице
  const strange = await page.evaluate(() => {
    const said: string[] = [];
    const hear = (e: ErrorEvent) => void said.push(e.message);
    addEventListener("error", hear);
    for (const x of [document, window]) x.dispatchEvent(new Event("focusin", { bubbles: true }));
    removeEventListener("error", hear);
    return said;
  });
  check("focusin без поля ошибки не даёт", !strange.length, strange.join("; "));
  const still = await page.evaluate(() => document.body.classList.contains("typing"));
  check("и человеку, который печатает, вкладки не возвращает", still);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.locator("#own input").first().blur();
  await page.tap(".dock [data-t=music]");
  await wait(300);
  const at = (x: string) => page.locator(x).evaluate((e) => Math.round(e.getBoundingClientRect().top));
  const under = await page.locator("#air").evaluate((e) => Math.round(e.getBoundingClientRect().bottom));
  check(
    "«Музыка» начинается с поля сразу под кадром",
    Math.abs((await at("#find")) - under - 10) < 4 && !(await page.locator("#trip").isVisible()),
  );
  await page.screenshot({ path: `${shots}/mobile-music.png` });
  await page.tap("#find");
  await page.setViewportSize({ width: 360, height: 340 });
  await wait(300);
  check("поиск: поле у верхнего края, кадр не мешает", (await at("#find")) < 16);
  check("поиск: эфир играет дальше", !(await look(page)).paused);
  await page.screenshot({ path: `${shots}/mobile-find.png` });
  await page.tap("#out");
  await page.setViewportSize({ width: 360, height: 640 });
  await wait(300);
  check("вышли: кадр на месте", (await at("#air")) === 0);
}

/** Второй телефон и телевизор */
async function guests() {
  const page = await phone(390, 780);
  await begin(page);
  await wait(6000);
  await page.locator("#screen [data-a=qr]").tap();
  await wait(300);
  check("код для второго телефона на странице", await page.locator("#invite .qr svg").isVisible());
  await page.screenshot({ path: `${shots}/mobile-invite.png` });
  const second = await phone(390, 780);
  await second.goto(`${base}/remote#${await room(page)}`);
  await second.locator("#lesson button:last-child").tap();
  await second.locator("#hold").tap();
  await wait(500);
  check("второй телефон ставит паузу", (await look(page)).paused);
  await second.locator("#hold").tap();
  const tv = await callTv(page);
  await page.locator("#joined").waitFor();
  check("телефон заметил телевизор", true);
  await wait(1500);
  await page.screenshot({ path: `${shots}/mobile-joined.png` });
  await away(page, true);
  await wait(900);
  const quiet = await look(page);
  const big = await tv.evaluate(() => document.querySelector("video")!.paused);
  check("телефон убрали, телевизор играет дальше", quiet.paused && !big && !(await evening(page)).paused);
  // Каждое новое состояние эфира раньше снова запускало клип на убранном телефоне
  await second.locator("#hold").tap();
  await wait(500);
  await second.locator("#hold").tap();
  await wait(1200);
  check("убранный телефон молчит и дальше", (await look(page)).paused && (await radio(page)).paused);
  await away(page, false);
  await page.locator("#joined button").first().tap();
  await page.waitForURL("**/remote");
  await page.locator("#screen .pad .ok").waitFor();
  check("телефон стал обычным пультом", (await page.locator("#air").count()) === 0);
}

/** Экран погашен, а в эфире не просто песни */
async function dark() {
  const page = await phone(390, 780);
  await begin(page);
  await sing(page);
  await wait(1500);
  const second = await phone(390, 780);
  await second.addInitScript(() => localStorage.setItem("taught", "1"));
  await second.goto(`${base}/remote#${await room(page)}`);
  await second.locator("#hold").waitFor();
  const song = () => second.locator("#now strong, #now b").first().textContent();
  const was = await song();
  // Звуковая дорожка не дошла: песня ни при чём
  await page.route("**/tune/**", (x) => x.fulfill({ status: 503 }));
  await away(page, true);
  await wait(4500);
  check("дорожка не дошла: песню не листаем, эфир ждёт", (await song()) === was && (await evening(page)).paused);
  await page.unroute("**/tune/**");
  await away(page, false);
  await wait(1500);
  check("дорожка не дошла: вернулись, клип идёт", !(await look(page)).paused && !(await evening(page)).paused);
  await away(page, true);
  await wait(1200);
  check("в следующий раз звук есть", !(await radio(page)).paused);
  await second.locator("#screen [data-go=tv]").tap();
  await until(
    "«Тишина» остановила звук",
    () => radio(page),
    (x) => x.paused,
  );
  // Не сразу: погасший экран раз в полсекунды пробует включить песню снова
  await wait(1200);
  check("«Тишина» с погасшим экраном: звук стоит", (await radio(page)).paused);
  await second.locator("#screen [data-go=clip]").tap();
  await wait(1500);
  check("«Тишина» кончилась: звук вернулся", !(await radio(page)).paused);
  // Репетиция полуночи: паузы у неё нет, а после неё снова песни
  await second.locator(".dock [data-t=more]").tap();
  await second.locator("#eve-remote [data-k=try] button").last().tap();
  await second.locator("#eve-remote [data-k=off]").waitFor({ timeout: 30_000 });
  await wait(1200);
  check("полночь: песня замолчала, эфир не на паузе", (await radio(page)).paused && !(await evening(page)).paused);
  await second.locator("#eve-remote [data-k=off]").tap();
  await until(
    "песня после полуночи",
    () => radio(page),
    (x) => !x.paused,
  );
  await wait(500);
  check("после полуночи снова песня", !(await radio(page)).paused && (await look(page)).paused);
}

/** Возврат к экрану: песня переходит с дорожки обратно на клип, и на стыке не должно быть ни тишины, ни двух звуков разом.
 *  Клип из сети идёт с задержкой, как на телефоне. pinned: iPhone, громкость странице не даётся */
async function seam(pinned = false) {
  const name = pinned ? "стык, iPhone" : "стык";
  const page = await phone(390, 780);
  if (pinned)
    await page.context().addInitScript(() => {
      Object.defineProperty(HTMLMediaElement.prototype, "volume", { configurable: true, get: () => 1, set() {} });
    });
  // Настоящий выключатель звука: на iPhone поверх него ложится подмена из solo.ts
  await page.context().addInitScript(() => {
    const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "muted")!;
    Object.assign(window, { silent: (e: HTMLMediaElement) => real.get!.call(e) as boolean });
  });
  await begin(page);
  await sing(page);
  await wait(1500);
  const ws = new WebSocket(`${base.replace("http", "ws")}/live?room=${await room(page)}`);
  await new Promise((ok) => (ws.onopen = ok));
  const act = (a: string, x?: number) => ws.send(JSON.stringify({ do: { a, x } }));
  // Раз в 20 мс: чем сейчас звучит песня и что говорит карточка плеера
  await air(page).evaluate(() => {
    const w = window as unknown as {
      sounds: Set<HTMLMediaElement>;
      silent: (e: HTMLMediaElement) => boolean;
      seam: { none: number; both: number; card: number };
    };
    w.seam = { none: 0, both: 0, card: 0 };
    let last = performance.now();
    setInterval(() => {
      const spent = performance.now() - last;
      last += spent;
      const songs = [document.querySelector("video")!, ...[...w.sounds].filter((x) => x.src.includes("/tune/"))];
      const n = new Set(
        songs.filter((x) => !x.paused && !x.seeking && x.readyState > 2 && !w.silent(x) && x.volume > 0.01),
      );
      if (!n.size) w.seam.none += spent;
      if (n.size > 1) w.seam.both += spent;
      if (navigator.mediaSession.playbackState !== "playing") w.seam.card += spent;
    }, 20);
  });
  type Seam = { none: number; both: number; card: number };
  const count = () =>
    air(page).evaluate(() => {
      const w = window as unknown as { seam: Seam };
      const was = w.seam;
      w.seam = { none: 0, both: 0, card: 0 };
      return was;
    });
  let hold = 700;
  let broken = false;
  await page.route("**/clip/**", async (x) => {
    if (broken) return x.abort().catch(() => {});
    await wait(hold);
    await x.continue().catch(() => {});
  });
  /** Клип играет сам: дорожка молчит, звук и скорость у клипа обычные */
  const whole = async () => {
    const [r, v] = [
      await radio(page),
      await air(page).evaluate(() => {
        const e = document.querySelector("video")!;
        const { silent } = window as unknown as { silent: (e: HTMLMediaElement) => boolean };
        return {
          sings: !e.paused && !e.seeking && e.readyState > 2 && !silent(e) && e.volume > 0.05 && e.playbackRate === 1,
          src: e.src,
          t: e.currentTime,
        };
      }),
    ];
    return {
      ok: v.sings && r.paused && (v.src.startsWith("blob:") || r.src.endsWith(v.src.split("/clip/")[1]!)),
      v,
      r,
    };
  };
  const settled = async (ms = 9000) => {
    for (const end = Date.now() + ms; Date.now() < end && !(await whole()).ok;) await wait(100);
    return whole();
  };
  /** Дорожка. silent: настоящий выключатель, на iPhone громкости верить нельзя */
  const tune = () =>
    air(page).evaluate(() => {
      const w = window as unknown as { sounds: Set<HTMLMediaElement>; silent: (e: HTMLMediaElement) => boolean };
      const a = [...w.sounds].find((x) => x.src.includes("/tune/"));
      return {
        src: a?.src ?? "",
        t: a?.currentTime ?? 0,
        paused: a?.paused ?? true,
        vol: a?.volume ?? 0,
        silent: !a || w.silent(a),
      };
    });
  type Tune = Awaited<ReturnType<typeof tune>>;
  const sings = (x: Tune) => !x.paused && !x.silent && x.vol > 0.05;
  /** Экран гаснет, и под ним сменяется песня: на обратном пути клип надо открывать заново */
  const sleep = async () => {
    await away(page, true);
    const was = await until(`${name}: экран погас, песня на дорожке`, tune, (x) => sings(x) && x.t > 0);
    act("next");
    // С запасом: возвращаемся к песне, которая уже идёт
    const next = (x: Tune) => sings(x) && x.src !== was.src && x.t > 0.8;
    await until(`${name}: следующая песня на дорожке`, tune, next);
  };

  await sleep();
  await count();
  await away(page, false);
  let x = await settled();
  let s = await count();
  check(`${name}: вернулись, звучит клип той же песни`, x.ok, JSON.stringify(x));
  check(`${name}: тишины нет (${Math.round(s.none)} мс)`, s.none < 250);
  check(`${name}: двух звуков разом нет (${Math.round(s.both)} мс)`, s.both < 100);
  check(`${name}: карточка всё это время «играет»`, s.card < 100, String(s.card));
  if (pinned) return ws.close();

  // Экран снова погас посреди возврата
  await sleep();
  await count();
  await away(page, false);
  await wait(300);
  await away(page, true);
  await wait(1500);
  s = await count();
  check(
    "стык: экран опять погас, дорожка не замолкала",
    s.none < 250 && !(await radio(page)).paused,
    JSON.stringify(s),
  );
  check("стык: экран опять погас, клип стоит", (await look(page)).paused);

  // Пауза посреди возврата
  await away(page, false);
  await wait(300);
  act("play", 0);
  await wait(1500);
  check("стык: пауза посреди возврата, всё молчит", (await radio(page)).paused && (await look(page)).paused);
  act("play", 1);
  x = await settled();
  check("стык: сняли паузу, звучит клип", x.ok, JSON.stringify(x));

  // Перемотка и «вперёд» посреди возврата
  await sleep();
  await away(page, false);
  await wait(300);
  act("seek", 60);
  x = await settled();
  check("стык: перемотали посреди возврата, клип на новом месте", x.ok && x.v.t > 58, JSON.stringify(x));
  await sleep();
  await away(page, false);
  await wait(300);
  const before = (await radio(page)).src;
  act("next");
  await wait(1500);
  const v = await air(page).evaluate(() => document.querySelector("video")!.src);
  check("стык: «вперёд» посреди возврата, в клипе новая песня", !before.endsWith(v.split("/clip/")[1] ?? "-"), v);
  await air(page).waitForFunction(() => document.querySelector("video")!.currentTime > 1);
  check(
    "стык: «вперёд» посреди возврата, звучит только клип",
    (await radio(page)).paused && !(await look(page)).paused,
  );

  // «Без звука»: клип молчит и после возврата
  await sleep();
  act("mute", 1);
  await wait(400);
  await count();
  await away(page, false);
  await wait(3000);
  const mute = await air(page).evaluate(() => document.querySelector("video")!.volume);
  check("стык: «Без звука» остаётся без звука", !mute && !(await look(page)).paused && (await count()).both === 0);
  act("mute", 0);
  await until("стык: звук включили, клип снова слышно", whole, (x) => x.ok);

  // Громкость ноль: клип не звучит даже еле слышно
  await sleep();
  act("vol", 0);
  await wait(400);
  await away(page, false);
  const loud = await air(page).evaluate(async () => {
    const e = document.querySelector("video")!;
    let most = 0;
    for (let i = 0; i < 150; i++) {
      if (!e.paused) most = Math.max(most, e.volume);
      await new Promise((ok) => setTimeout(ok, 20));
    }
    return most;
  });
  check("стык: громкость ноль, клип молчит совсем", loud === 0 && !(await look(page)).paused, String(loud));
  act("vol", 60);
  await until("стык: громкость вернули, клип снова слышно", whole, (x) => x.ok);

  // «Вперёд» в фоне и сразу обратно: песня ещё затихает, прошлый клип открывать незачем
  await sleep();
  const past = (await radio(page)).src.split("/tune/")[1]!.slice(0, 11);
  act("next");
  await wait(250);
  await away(page, false);
  const fine = () => x.v.sings && x.r.paused && !x.v.src.includes(past);
  for (const end = Date.now() + 9000; ;) {
    x = await whole(); // новая песня пошла сразу клипом: дорожка осталась на прошлой и молчит
    if (fine() || Date.now() > end) break;
    await wait(100);
  }
  check("стык: «вперёд» и сразу к экрану, звучит новая песня", fine(), JSON.stringify(x));

  // Клип не загрузился: дальше как всегда, пробуем снова сами
  await sleep();
  broken = true;
  await away(page, false);
  await wait(1500);
  check("стык: клип не открылся, дорожка одна не осталась", (await radio(page)).paused);
  broken = false;
  hold = 0;
  await air(page).waitForFunction(
    () => {
      const e = document.querySelector("video")!;
      return !e.paused && e.currentTime > 0.5 && e.volume > 0.05;
    },
    null,
    { timeout: 15_000 },
  );
  check("стык: связь вернулась, клип пошёл сам", (await radio(page)).paused);
  ws.close();
}

/** Телевизор показал код, а вечер уже идёт на телефоне */
async function scan() {
  const page = await phone(390, 780);
  await begin(page);
  await wait(5500);
  const mine = await room(page);
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto(`${base}/tv?new`);
  await tv.locator("#hello .codes:not(:empty)").waitFor();
  const fresh = await tv.evaluate(() => localStorage.getItem("room"));
  await away(page, true); // камера ушла в другую вкладку
  const tab = await page.context().newPage();
  await tab.addInitScript(() => localStorage.setItem("taught", "1"));
  await tab.goto(`${base}/remote#${fresh}`);
  await tab.locator("#again").tap();
  await tv.waitForFunction((x) => localStorage.getItem("room") === x, mine);
  await tv.waitForFunction(() => !document.querySelector("video")!.paused, null, { timeout: 12_000 });
  check("навели телефон на телевизор: вечер переехал и сразу играет", true);
}

/** iPhone: громкость странице не даётся, на весь экран нельзя */
async function iphone() {
  const page = await phone(375, 667);
  await page.context().addInitScript(() => {
    Object.defineProperty(HTMLMediaElement.prototype, "volume", { configurable: true, get: () => 1, set() {} });
    Object.defineProperty(Element.prototype, "requestFullscreen", { value: undefined });
  });
  await begin(page);
  check("iPhone: ползунка громкости нет", await page.locator("#vol").isHidden());
  await air(page).locator("#tv.talk").waitFor();
  const quiet = () =>
    air(page).evaluate(() => (window as unknown as { screenApi: { silent: () => boolean } }).screenApi.silent());
  await wait(700);
  check("iPhone: под голос музыка молчит", await quiet());
  await air(page).locator("#tv[data-m=clip]").waitFor({ timeout: 25_000 });
  await wait(1500);
  const x = await look(page);
  check("iPhone: потом песня со звуком", !x.paused && !(await quiet()));
  await page.locator("[data-a=mute]").tap();
  await wait(700);
  check("iPhone: «Без звука» работает", await quiet());
  await page.locator("[data-a=mute]").tap();
  await wait(2500);
  check("iPhone: звук вернулся", !(await quiet()));
  await page.locator("#screen [data-go=tv]").tap();
  await wait(3500);
  check("iPhone: «Тишина» останавливает клип", (await look(page)).paused);
  await page.tap("#tap");
  await page.tap("#wide");
  check("iPhone: подсказка повернуть", (await page.locator("#toast").innerText()).includes("боком"));
}

/** Старый телефон: ни новых методов, ни новых стилей (test/old.ts). Всё нужное на экране, и до него можно дотянуться */
async function aged() {
  const page = await phone(375, 667);
  await old(page.context());
  await page.goto(`${base}/m`);
  await page.locator("#begin:enabled").waitFor();
  /** Кнопка целиком в окне и ничем не накрыта */
  const free = (at: string) =>
    page.locator(at).evaluate((e) => {
      const { left, top, right, bottom } = e.getBoundingClientRect();
      const over = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight && e.contains(over);
    });
  await page.screenshot({ path: `${shots}/mobile-old.png` });
  check("старый телефон: закрытая шторка наград не видна", await page.locator(".picker").isHidden());
  check("старый телефон: вкладки ничем не закрыты", await free(".dock [data-t=music]"));
  check("старый телефон: «Включить эфир» посреди кадра", await free("#begin"));
  await page.tap("#begin");
  await page.locator("#veil").waitFor({ state: "hidden" });
  await air(page).waitForFunction(() => document.querySelector("video")!.currentTime > 0.5, null, { timeout: 25_000 });
  check("старый телефон: эфир пошёл", !(await look(page)).paused);
  await page.tap("#tap");
  await wait(400);
  await page.screenshot({ path: `${shots}/mobile-old-tap.png` });
  check(
    "старый телефон: пауза и «На весь экран» в кадре",
    (await free("#over [data-a=play]")) && (await free("#wide")),
  );
  for (const tab of ["home", "music", "more", "screen"]) {
    await page.tap(`.dock [data-t=${tab}]`);
    await wait(300);
    // С широкой страницей растёт и innerWidth, поэтому сравниваем с самим телефоном
    const wide = (await page.evaluate(() => document.documentElement.scrollWidth)) - 375;
    check(`старый телефон: ${tab} не шире экрана`, wide <= 0, `на ${wide}`);
  }
  // Цвет выключателей держится на атрибуте
  await page.tap(".dock [data-t=home]");
  const tile = page.locator("#eve-tile");
  const face = () =>
    tile.evaluate((e) => ({
      on: e.getAttribute("aria-pressed"),
      color: getComputedStyle(e.querySelector(".sw")!).backgroundColor,
      country: document.querySelector<HTMLElement>('#home [data-country][aria-pressed="true"]')?.dataset.country,
    }));
  const was = await face();
  check(
    "старый телефон: по умолчанию включено обращение России",
    was.on === "true" && was.country === "ru",
    JSON.stringify(was),
  );
  await tile.tap();
  const off = await until("обращение выключено", face, (x) => x.on === "false");
  await tile.tap();
  const back = await until("обращение снова включено", face, (x) => x.on === "true");
  check(
    "старый телефон: «Президент и куранты» гаснет и загорается вместе с Россией",
    !off.country && off.color !== was.color && back.country === "ru" && back.color === was.color,
    JSON.stringify({ was, off, back }),
  );
  const lost = await mute(page);
  check("старый телефон: все aria дошли до атрибутов", !lost.length, lost.slice(0, 4).join("; "));
}

/** Лендинг ведёт в подходящий режим */
/** Мобильный интернет: на кнопку нажимают раньше, чем пульт дозвонился до сервера */
async function hasty() {
  const page = await phone(390, 780);
  await page.routeWebSocket(/live\?me=/, async (ws) => {
    await wait(1500);
    ws.connectToServer();
  });
  await begin(page);
  check("медленная связь: кнопка отвечает сразу", await page.locator("#begin", { hasText: "Включаю" }).isVisible());
  await page.locator("#veil").waitFor({ state: "hidden" });
  await wait(4000);
  check("медленная связь: эфир начался с первого нажатия", !(await look(page)).paused);
}
async function landing() {
  const page = await phone(360, 664);
  await page.goto(`${base}/`);
  const start = page.locator("#start");
  const at = (await start.boundingBox())!;
  check("лендинг: кнопка эфира на телевизоре и на первом экране", at.y + at.height < 540);
  await page.screenshot({ path: `${shots}/mobile-landing.png` });
  const links = await page
    .locator("a:visible")
    .evaluateAll((l) => l.map((e) => e.getAttribute("href")!).filter((x) => x.startsWith("/")));
  check(
    `лендинг: ссылки для телефона (${links.join(" ")})`,
    !links.includes("/pc") && !links.includes("/tv") && links.includes("/m#play"),
  );
  check("лендинг: справка в шапке", await page.locator('.bar a[href="/help"]').isVisible());
  await start.tap();
  await page.waitForURL("**/m");
  await page.locator("#veil").waitFor({ state: "attached" });
  await page.locator("#veil").waitFor({ state: "hidden" });
  // Сначала Аркадий здоровается, клип идёт следом
  await air(page).waitForFunction(() => document.querySelector("video")!.currentTime > 0.5, null, { timeout: 20_000 });
  const seen = await look(page);
  check("лендинг: одно нажатие, и эфир идёт со звуком", !seen.paused && !seen.muted);
  check("лендинг: в адресе не осталось просьбы включить", new URL(page.url()).hash === "");
  const big = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await big.goto(`${base}/`);
  check(
    "лендинг: на компьютере одна большая кнопка",
    (await big.locator("#start").isVisible()) && !(await big.locator("#go").isVisible()),
  );
}

/** iPhone разрешение с лендинга не переносит: вторая кнопка просит только звук */
async function denied() {
  const page = await phone(390, 780);
  await page.addInitScript(() => Object.defineProperty(AudioContext.prototype, "state", { get: () => "suspended" }));
  await page.goto(`${base}/`);
  await page.tap("#start");
  await page.waitForURL("**/m");
  const button = page.locator("#begin:enabled", { hasText: "Включить звук" });
  await button.waitFor();
  await page.screenshot({ path: `${shots}/mobile-denied.png` });
  check("звук не перенёсся: вечер ждёт", (await look(page)).paused);
  await button.tap();
  await page.locator("#veil").waitFor({ state: "hidden", timeout: 1000 });
  await air(page).waitForFunction(() => document.querySelector("video")!.currentTime > 0.5, null, { timeout: 20_000 });
  check("звук не перенёсся: второе касание включает эфир", !(await look(page)).muted);
}

/** Настоящий Firefox: звук он пускает только документу, которого коснулись, и на новую страницу разрешение не переносит */
async function fox() {
  if (!found) return console.log("  ?? Firefox не установлен");
  const browser = await firefox(PORT + 5);
  try {
    const page = await browser.page(390, 780);
    /** Эфир на странице: клип или опенинг идёт со звуком, а заслонки с кнопкой нет */
    const going = `(() => {
      const v = document.querySelector("#air iframe")?.contentDocument.querySelector("video");
      return document.getElementById("veil")?.hidden && v && !v.paused && !v.muted && v.currentTime > 0.5;
    })()`;
    const at = () => page.run<string>("location.pathname + location.hash");
    await page.go(`${base}/`);
    check(
      "Firefox: до касания звука нет",
      (await page.run("navigator.getAutoplayPolicy('mediaelement')")) !== "allowed",
    );
    // Что страница пишет в журнал хозяина. Окно переживает переход, и запись вместе с ним
    await page.run(`void ((window.old = true), (window.told = []),
      (navigator.sendBeacon = (_, text) => window.told.push(String(text)) > 0))`);
    await page.tap("#start");
    check("Firefox: одно касание, и эфир идёт со звуком", await page.until(going));
    const told = await page.run<string>("window.told.filter((x) => x.includes('\"fail\"')).join()");
    check("Firefox: при переходе с главной ошибок нет", !told, told);
    check("Firefox: адрес как после перехода", (await at()) === "/m", await at());
    check("Firefox: от главной ничего не осталось", await page.run("!document.querySelector('.hero, #snowfall')"));
    await page.shot(`${shots}/mobile-firefox.png`);
    const wide = "document.documentElement.scrollWidth <= innerWidth && !!document.querySelector('.dock').offsetHeight";
    check("Firefox: пульт под кадром на месте", await page.run(wide));
    await page.step(-1);
    check(
      "Firefox: «Назад» возвращает главную",
      await page.until("location.pathname === '/' && window.old !== true && document.querySelector('.hero')"),
    );
    // Без этого касаемся кнопки раньше, чем скрипт главной её оживил
    await page.until("document.readyState === 'complete'");
    await page.tap("#start");
    check("Firefox: вернулись в тот же вечер, снова одно касание", await page.until(going));
    // Касание пульта ставит свою ступеньку: первое «Назад» спрашивает, второе уводит на главную
    await page.tap(".dock [data-t=screen]");
    await page.step(-1);
    check(
      "Firefox: «Назад» в эфире сначала переспрашивает",
      await page.until("document.querySelector('#leave:not(:empty)')", 3000),
    );
    await page.step(-1);
    check(
      "Firefox: второе «Назад» уводит на главную",
      await page.until(
        "location.pathname === '/' && document.querySelector('.hero') && document.readyState === 'complete'",
      ),
    );
    await page.step(1);
    check(
      "Firefox: «Вперёд» открывает эфир",
      await page.until("location.pathname === '/m' && document.getElementById('begin')"),
    );
    await page.reload();
    check("Firefox: обновили страницу, это эфир", await page.until("document.querySelector('#begin:enabled')"));
  } finally {
    await browser.close();
  }
}

async function withoutStorage() {
  const page = await phone(390, 780);
  await page.addInitScript(() => {
    for (const key of ["localStorage", "sessionStorage"])
      Object.defineProperty(window, key, {
        get() {
          throw new DOMException("Нет доступа", "SecurityError");
        },
      });
  });
  await page.goto(`${base}/`);
  await page.tap("#start");
  await page.waitForURL("**/m");
  await page.locator("#air iframe").waitFor();
  await air(page).waitForFunction(() => document.querySelector("video")!.currentTime > 0.5, null, { timeout: 20_000 });
  check("без хранилища: эфир пошёл с лендинга", !(await look(page)).paused);
  const code = page.locator("#code:not(:empty)");
  const before = await code.textContent();
  await page.reload();
  check("без хранилища: после обновления тот же вечер", (await code.textContent()) === before);
  if (await page.locator("#begin").isVisible()) await page.tap("#begin");
  const tv = await callTv(page, true);
  const airUrl = air(page).url();
  await page.locator("#joined button").first().tap();
  await page.waitForURL("**/remote");
  await page.reload();
  await page.locator("#lesson button:last-child").tap();
  await page.locator("#hold").tap();
  await tv.locator("#tv.off").waitFor({ state: "attached", timeout: 8000 });
  check("без хранилища: после обновления пульт поставил телевизор на паузу", page.url() === `${base}/remote`);
  const guests = async () => {
    await page.tap(".dock [data-t=more]");
    await page.tap("#toGuests");
  };
  await guests();
  await page.tap("#got");
  await page.tap(".dock [data-t=home]");
  await guests();
  check("без хранилища: подсказку показали один раз", await page.locator("#lesson").isHidden());

  const full = await phone(390, 780);
  await full.addInitScript(() => {
    localStorage.setItem("remote", "old-room-1234567");
    Storage.prototype.setItem = () => {
      throw new DOMException("Нет места", "QuotaExceededError");
    };
  });
  const id = new URL(airUrl).hash.slice(6);
  await full.goto(`${base}/remote#${id}`);
  await full.waitForURL("**/remote");
  await full.reload();
  check(
    "нет места: после обновления у пульта комната из QR",
    (await full.locator("#code:not(:empty)").textContent()) === before,
  );
}

/** Список песен оборвался посреди ответа: телефон говорит, что связи нет, и просит ещё раз, а не ждёт студию вечно */
async function torn() {
  const page = await phone(390, 780);
  await page.addInitScript(() => {
    if (top !== window) return;
    const real = window.fetch;
    let left = 1;
    window.fetch = ((...x: Parameters<typeof fetch>) => {
      if (x[0] !== "/songs" || left-- <= 0) return real(...x);
      const body = new ReadableStream<Uint8Array>({
        start(out) {
          out.enqueue(new TextEncoder().encode('[{"id":'));
          setTimeout(() => out.error(new TypeError("Load failed")), 100);
        },
      });
      return Promise.resolve(new Response(body));
    }) as typeof fetch;
  });
  await page.goto(`${base}/m`);
  const lost = page.locator("#tuning span", { hasText: "Нет связи" });
  const said = lost.waitFor().then(() => true, () => false); // prettier-ignore
  const came = page.locator("#off").waitFor({ state: "hidden" }).then(() => true, () => false); // prettier-ignore
  check("обрыв посреди списка песен: телефон сказал о связи", await said);
  check("обрыв посреди списка песен: телефон подключился сам", await came);
}

/** Рамка с эфиром не загрузилась: телефон вставляет её заново, а не включает студию вечно */
async function lame(name: string, spoil: (x: Route) => unknown) {
  const page = await phone(390, 780);
  let asked = 0;
  await page.route("**/tv", (x) => (asked++ ? x.continue() : void spoil(x)));
  // Полной загрузки не ждём: рамка нарочно зависла
  await page.goto(`${base}/m`, { waitUntil: "domcontentloaded" });
  const veil = page.locator("#off");
  await page.locator("#tuning span", { hasText: "Экран" }).waitFor();
  const came = await veil.waitFor({ state: "hidden", timeout: 20_000 }).then(() => true, () => false); // prettier-ignore
  check(`рамка с эфиром, ${name}: загрузилась со второго раза`, came && asked === 2, `запросов ${asked}`);
}

type Parts = Record<string, () => Promise<unknown>>;
const together = (parts: Parts) =>
  Promise.all(
    Object.entries(parts).map(([name, run]) =>
      run().catch((e: Error) => check(`${name}: ${e.message.split("\n").slice(0, 3).join(" ")}`, false)),
    ),
  );
const phones: Parts = {
  evening1,
  evening2,
  games,
  guests,
  dark,
  scan,
  iphone,
  aged,
  hasty,
  landing,
  denied,
  fox,
  withoutStorage,
  torn,
  mute: () => lame("ответа нет", () => {}),
  sick: () => lame("сервер перезапускается", (x) => x.fulfill({ status: 502, body: "Bad Gateway" })),
};
if (part !== "seam") await together(phones);
// Здесь считаем миллисекунды: рядом с дюжиной страниц замер врал бы
if (part !== "phone") await together({ seam, pinned: () => seam(true) });
await browser.close();
server.kill();
await server.exited;
rmSync(data, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
