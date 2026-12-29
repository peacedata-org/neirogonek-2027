/** Телевизор закрыли: пульт говорит об этом прямо, а на перезагрузку, выкладку и «На ТВ» не ругается.
 *  Запуск: bun run test away */
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import type { FromServer } from "../shared.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const shots = process.argv[2] ?? "/tmp/shots-away";
mkdirSync(shots, { recursive: true });
let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
/** Сервер со своей папкой. Второй нужен, чтобы перезапуск не мешал остальным проверкам */
async function studio(port: number) {
  const data = mkdtempSync(`${tmpdir()}/away-`);
  for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
  for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
  const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(port), VOICE_URL: "http://127.0.0.1:9" };
  const base = `http://127.0.0.1:${port}`;
  const run = async () => {
    const p = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
    for (let i = 0; i < 200 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(50);
    return p;
  };
  let server = await run();
  return {
    base,
    async restart() {
      server.kill();
      await server.exited;
      await Bun.sleep(1500);
      server = await run();
    },
    stop() {
      server.kill();
      rmSync(data, { recursive: true });
    },
  };
}
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
/** Столько мс пульт ждёт пропавший телевизор: AWAY в web/remote.ts. Правило держится на одном setTimeout */
const AWAY = 15_000;
/** Во столько его укорачиваем там, где тревогу ждём */
const SHORT = 4000;
/** asked: сколько раз страница просила такой срок, live: какие таймеры ещё ждут */
type Long = { asked: number; live: Set<unknown> };
/** short: сколько вместо AWAY ждать на самом деле. Остальные таймеры не трогаем */
async function open(url: string, width = 390, height = 844, from?: BrowserContext, short = AWAY) {
  const context = from ?? (await browser.newContext({ viewport: { width, height } }));
  await context.addInitScript(() => localStorage.setItem("taught", "1"));
  await context.addInitScript(
    ([away, short]) => {
      const [set, clear] = [window.setTimeout.bind(window), window.clearTimeout.bind(window)];
      const long = { asked: 0, live: new Set<unknown>() };
      const later = (work: () => void, ms?: number, ...rest: unknown[]) => {
        if (ms !== away) return set(work, ms, ...rest);
        long.asked++;
        const id = set(() => {
          long.live.delete(id);
          work();
        }, short);
        long.live.add(id);
        return id;
      };
      const drop = (id?: number) => {
        long.live.delete(id);
        clear(id);
      };
      Object.assign(window, { long, setTimeout: later, clearTimeout: drop });
    },
    [AWAY, short] as const,
  );
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  await page.goto(url);
  return page;
}
/** Ждёт, пока сбудется. Нет: false */
async function soon(what: () => Promise<boolean> | boolean, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50))
    if (await Promise.resolve(what()).catch(() => false)) return true;
  return false;
}
const long = (page: Page) =>
  page.evaluate(() => {
    const { asked, live } = (window as unknown as { long: Long }).long;
    return { asked, live: live.size };
  });
async function evening(base: string, short?: number) {
  const tv = await open(`${base}/tv?new`, 960, 540);
  await tv.locator("#hello .codes:not(:empty)").waitFor();
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  const phone = await open(`${base}/remote#${room}`, undefined, undefined, undefined, short);
  await phone.locator("#start").click();
  await phone.waitForTimeout(500);
  return { tv, phone, room };
}
/** Мелькнула ли тревога хоть раз: смотрим внутри страницы, а не по снимкам */
const guard = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { alarms: number };
    w.alarms = 0;
    setInterval(() => {
      const e = document.querySelector<HTMLElement>("#away");
      if (e?.checkVisibility()) w.alarms++;
    }, 100);
  });
const alarms = (page: Page) => page.evaluate(() => (window as unknown as { alarms: number }).alarms);

async function closed(base: string) {
  const { tv, phone, room } = await evening(base, SHORT);
  await phone.locator('#screen [data-go="clip"][aria-pressed="true"]').waitFor({ timeout: 25_000 });
  const song = await phone.locator("#now b").innerText();
  const shelf = tv.context();
  const { asked } = await long(phone);
  await tv.close();
  await phone.waitForTimeout(1500);
  check("первые секунды молчим: вдруг телевизор вернётся", !(await phone.locator("#away").isVisible()));
  const second = await open(`${base}/remote#${room}`);
  await second.locator("#away").waitFor();
  check("пульт открыли при закрытом телевизоре: говорим сразу", true);
  await phone.locator("#away").waitFor({ timeout: 14_000 });
  check("а открытый раньше ждёт телевизор ровно 15 секунд", (await long(phone)).asked === asked + 1);
  check(
    "отдельное предупреждение об экране",
    (await phone.locator("#away b").innerText()) === "Телевизор не подключён",
  );
  const text = await phone.locator("#away").innerText();
  check("подсказка: адрес, код и пароль", text.includes("/tv") && /\d{3} \d{3} и пароль \d{4}/.test(text));
  const at = () => phone.locator("#bar").inputValue();
  const was = await at();
  await phone.waitForTimeout(1500);
  check("песня без телевизора не бежит", (await at()) === was);
  await phone.screenshot({ path: `${shots}/away.png` });
  await phone.locator("#screen [data-go=tv]").click();
  await phone.locator("#away").waitFor({ state: "hidden" });
  check("«На ТВ»: песня ждёт", await phone.locator("#now.waits").isVisible());
  await phone.locator("#screen [data-go=clip]").click();
  await phone.locator("#away").waitFor();
  await open(`${base}/tv`, 0, 0, shelf);
  await phone.locator("#away").waitFor({ state: "hidden" });
  await second.locator("#away").waitFor({ state: "hidden" });
  check("эфир вернулся в тот же вечер", !!song && (await phone.locator("#now b").innerText()) === song);
}
async function blinks() {
  const { base, restart, stop } = await studio(PORT + 1);
  try {
    const { tv, phone, room } = await evening(base);
    await guard(phone);
    await tv.reload();
    // В разметке студия стоит как до начала вечера: сняли это, значит сервер ответил и экран снова в эфире
    await tv.locator("#tv:not(.idle)").waitFor({ state: "attached" });
    await phone.waitForTimeout(300);
    const cut = Date.now();
    await restart(); // так выглядит выкладка
    let tvs = 0;
    const own = new WebSocket(`${base.replace("http", "ws")}/live?room=${room}&me=0123456789abcdef`);
    own.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as FromServer;
      if (m.type === "state") tvs = m.tvs;
    };
    const back = await soon(() => tvs > 0, 20_000);
    check("после выкладки экран возвращается раньше, чем пульт поднял бы тревогу", back && Date.now() - cut < AWAY);
    const linked = () => phone.evaluate(() => !document.body.classList.contains("blink"));
    await soon(linked, 20_000);
    // Телевизор на месте, и таймер снят: тревоге взяться больше неоткуда
    check("пульт это увидел и ждать перестал", await soon(async () => (await linked()) && !(await long(phone)).live));
    await phone.waitForTimeout(1500);
    own.close();
    check("перезагрузка телевизора и выкладка: ни разу не мигнули", (await alarms(phone)) === 0);
    check("связь после выкладки есть", !(await phone.locator("#off").isVisible()));
  } finally {
    stop();
  }
}
/** Экран свой: на /m он в рамке, на лендинге рядом */
async function mine(base: string) {
  const page = await open(`${base}/m`, undefined, undefined, undefined, SHORT);
  await page.locator("#begin:enabled").click();
  await guard(page);
  const land = await open(`${base}/`, 1280, 800, undefined, SHORT);
  await land.locator("iframe").first().waitFor({ state: "attached" });
  await land.waitForTimeout(3000);
  const remotes = land.frames().filter((f) => f.url().includes("/remote"));
  // Здесь пульт отсчёт и не заводит, пока экран рядом. Завёл бы по ошибке: укороченный успеет сработать
  await page.waitForTimeout(5000);
  const seen = await Promise.all(remotes.map((f) => f.locator("#away").isVisible()));
  check("/m: тревоги нет", (await alarms(page)) === 0);
  check(`лендинг: пультов ${remotes.length}, тревоги нет`, remotes.length > 0 && !seen.includes(true));
}
const main = await studio(PORT);
try {
  await Promise.all([closed(main.base), blinks(), mine(main.base)]);
} catch (e) {
  check(e instanceof Error ? e.message : String(e), false);
} finally {
  await browser.close();
  main.stop();
}
process.exit(failed ? 1 : 0);
