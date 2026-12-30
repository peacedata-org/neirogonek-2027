/** Телевизор, где работает только одно видео. Второе он запускает, но декодер после этого какое-то время никому не отдаёт,
 *  и песня после отрывка не открывается: PIPELINE_ERROR_INITIALIZATION_FAILED. Так выглядел Samsung в журнале 30 декабря 2026.
 *  Декодер здесь поддельный, видео настоящие. Песня должна вернуться та же, без записи в журнал.
 *  OLD=1: только показать, что было, для опыта на прежнем коде */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { type Browser, chromium } from "playwright-core";
import { selectTile } from "./menu.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/lone-`);
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT) };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 80 && !(await fetch(base).catch(() => null)); i++) await Bun.sleep(100);

let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}

type Lab = { seconds: number; refused: number; told: string[] };
/** Одно видео на весь телевизор. Появилось второе: пока оно живо и ещё HOLD после него новые клипы не открываются */
function fake() {
  const HOLD = 1500;
  const lab: Lab = ((window as unknown as { lab: Lab }).lab = { seconds: 0, refused: 0, told: [] });
  navigator.sendBeacon = (_, text) => lab.told.push(String(text)) > 0;
  const media = HTMLMediaElement.prototype;
  const { load } = media;
  const { removeAttribute } = Element.prototype;
  const src = Object.getOwnPropertyDescriptor(media, "src")!;
  const error = Object.getOwnPropertyDescriptor(media, "error")!;
  /** Клипы, которым декодер не достался: адрес страница видит, а самого клипа в плеере нет */
  const starved = new WeakMap<HTMLMediaElement, string>();
  let second: HTMLMediaElement | null = null;
  let free = 0;
  const busy = () => !!second || Date.now() < free;
  const main = (e: HTMLMediaElement) => e.id === "v";
  function refuse(e: HTMLMediaElement, url: string) {
    lab.refused++;
    removeAttribute.call(e, "src");
    load.call(e);
    starved.set(e, url);
    setTimeout(() => starved.get(e) === url && e.dispatchEvent(new Event("error")), 50);
  }
  Object.defineProperty(media, "src", {
    configurable: true,
    get(this: HTMLMediaElement) {
      return starved.get(this) ?? src.get!.call(this);
    },
    set(this: HTMLMediaElement, url: string) {
      starved.delete(this);
      if (this instanceof HTMLVideoElement && !main(this)) {
        second = this;
        lab.seconds++;
      } else if (main(this) && busy()) return refuse(this, new URL(url, location.href).href);
      src.set!.call(this, url);
    },
  });
  Object.defineProperty(media, "error", {
    configurable: true,
    get(this: HTMLMediaElement) {
      if (!starved.has(this)) return error.get!.call(this);
      return { code: 4, message: "PIPELINE_ERROR_INITIALIZATION_FAILED" };
    },
  });
  media.removeAttribute = function (this: HTMLMediaElement, name: string) {
    if (name === "src") starved.delete(this);
    removeAttribute.call(this, name);
  };
  media.load = function (this: HTMLMediaElement) {
    const url = starved.get(this);
    if (url) {
      starved.delete(this);
      if (busy()) return refuse(this, url);
      return src.set!.call(this, url);
    }
    if (this === second && !this.hasAttribute("src")) {
      second = null;
      free = Date.now() + HOLD;
    }
    load.call(this);
  };
}

const SAMSUNG =
  "Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/5.0 Chrome/94.0.4606.31 TV Safari/537.36";
const OTHER =
  "Mozilla/5.0 (Linux; Android 9; BRAVIA 4K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36";

async function evening(browser: Browser, name: string, userAgent: string) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, userAgent })).newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(fake);
  const soon = (state: (x: string) => unknown, x = "", timeout = 10_000) =>
    page.waitForFunction(state, x, { timeout }).then(
      () => true,
      () => false,
    );
  const need = async (what: string, ready: Promise<boolean>) => {
    if (await ready) return;
    if (shots) await page.screenshot({ path: `${shots}/lone-${name}.png` });
    throw new Error(`${name}, не дождались: ${what}`);
  };
  const lab = () => page.evaluate(() => (window as unknown as { lab: Lab }).lab);
  const song = () => page.evaluate(() => document.querySelector<HTMLVideoElement>("#v")!.src);
  /** Песня идёт: без ошибки и с места сдвинулась */
  const goes = (url: string) => {
    const v = document.querySelector<HTMLVideoElement>("#v")!;
    const clip = (x: string) => /\/clip\/([\w-]{11})/.exec(x)?.[1];
    return clip(v.src) === clip(url) && !v.error && !v.paused && v.readyState > 2 && v.currentTime > 1;
  };
  const phase = (x: string) => soon((x) => document.querySelector("#game")!.classList.contains(x), x, 15_000);
  await page.goto(`${base}/tv?new`);
  await page.locator("#hello.on .codes:not(:empty)").waitFor();
  await page.keyboard.press("Enter");
  await page.locator("#tv:not(.idle)").waitFor({ timeout: 10_000 });
  await page.locator("#ident.on").waitFor({ state: "hidden", timeout: 10_000 });
  await need(
    "песня эфира",
    soon(
      () => {
        const v = document.querySelector<HTMLVideoElement>("#v")!;
        return v.src.includes("/clip/") && !v.src.includes("opener") && !v.paused && v.currentTime > 4;
      },
      "",
      20_000,
    ),
  );
  const first = await song();
  const place = () => page.evaluate(() => document.querySelector<HTMLVideoElement>("#v")!.currentTime);
  let was = await place();
  await page.keyboard.press("Escape");
  await need(
    "меню",
    soon(() => document.querySelector<HTMLElement>("#tv")!.dataset.m === "menu"),
  );
  await selectTile(page, "battle");
  await page.keyboard.press("Enter");
  await need("правила", phase("rules"));
  await page.keyboard.press("Enter");
  await need("заставка", phase("title"));
  /** Открывает вопрос, потом ответ с отрывком, потом следующий вопрос: песня возвращается */
  const round = async (what: string) => {
    if (await page.evaluate(() => document.querySelector("#game")!.classList.contains("title")))
      await page.keyboard.press("Enter");
    await need(`${what}: вопрос`, phase("ask"));
    await page.keyboard.press("Enter");
    await need(`${what}: ответ`, phase("answer"));
    const piece = () => {
      const v = document.querySelector<HTMLVideoElement>("#v")!;
      return !v.error && !v.paused && v.readyState > 2 && !v.seeking;
    };
    await need(`${what}: отрывок`, soon(piece));
    // Второму видео, если оно будет, хватает секунды, чтобы появиться
    await soon(() => document.querySelector("#back video"), "", 1500);
    const second = await page.evaluate(() => !!document.querySelector("#back video"));
    const holder = await page.evaluate(() => document.querySelector("#back")!.classList.contains("dull"));
    await page.keyboard.press("ArrowLeft");
    await need(`${what}: реплика`, phase("react"));
    await page.keyboard.press("Enter");
    const back = await soon(goes, first);
    if (!back) console.log(name, what, "песня была", first.slice(-40), "стала", (await song()).slice(-40));
    const at = await place();
    const further = at >= was; // начнись она заново, место было бы меньше
    if (!further) console.log(name, what, "место было", was, "стало", at);
    was = at;
    return { second, holder, back: back && further };
  };
  const one = await round("первый отрывок");
  const two = await round("второй отрывок");
  const { seconds, refused, told } = await lab();
  const fails = told.filter((x) => x.includes('"fail"'));
  await page.context().close();
  return { one, two, seconds, refused, fails, errors };
}

const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
try {
  const [samsung, other] = await Promise.all([evening(browser, "samsung", SAMSUNG), evening(browser, "other", OTHER)]);
  if (process.env.OLD) console.log(JSON.stringify({ samsung, other }, null, 1));
  check("Samsung: второго видео нет, на мониторе заставка", !samsung.seconds && samsung.one.holder);
  check(
    "Samsung: после отрывков идёт та же песня с того же места",
    samsung.one.back && samsung.two.back && !samsung.refused,
  );
  check("другой телевизор: второе видео сначала пробуем", other.one.second);
  check("декодер не достался, песня подождала его и пошла с того же места", other.refused > 0 && other.one.back);
  check("больше второго видео не заводим", !other.two.second && other.seconds === 1 && other.two.back);
  for (const [name, x] of Object.entries({ samsung, other })) {
    check(`${name}: в журнал ничего не ушло ${x.fails.join("; ")}`, !x.fails.length);
    check(`${name}: ошибок на странице нет ${x.errors.join("; ")}`, !x.errors.length);
  }
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
