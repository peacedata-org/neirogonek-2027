/** Телевизор закрыли: пульт говорит об этом прямо, а на перезагрузку, выкладку и «На ТВ» не ругается.
 *  Запуск: bun test/away.e2e.ts [папка для снимков], порт AWAY_PORT (2165) и следующий, клипы из HOME_DATA */
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type BrowserContext, type Page } from "playwright-core";

const PORT = Number(process.env.AWAY_PORT ?? 2165);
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
async function open(url: string, width = 390, height = 844, from?: BrowserContext) {
  const context = from ?? (await browser.newContext({ viewport: { width, height } }));
  await context.addInitScript(() => localStorage.setItem("taught", "1"));
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  await page.goto(url);
  return page;
}
async function evening(base: string) {
  const tv = await open(`${base}/tv?new`, 960, 540);
  await tv.locator("#hello .codes:not(:empty)").waitFor();
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  const phone = await open(`${base}/remote#${room}`);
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
const status = (page: Page) => page.locator("#now small").innerText();

async function closed(base: string) {
  const { tv, phone, room } = await evening(base);
  await phone.waitForFunction(() => document.querySelector("#now small")!.textContent === "Сейчас играет", null, {
    timeout: 25_000,
  });
  const shelf = tv.context();
  await tv.close();
  await phone.waitForTimeout(6000);
  check("первые секунды молчим: вдруг телевизор вернётся", !(await phone.locator("#away").isVisible()));
  const second = await open(`${base}/remote#${room}`);
  await second.locator("#away").waitFor();
  check("пульт открыли при закрытом телевизоре: говорим сразу", true);
  await phone.locator("#away").waitFor({ timeout: 14_000 });
  check(`вместо «Сейчас играет»: ${await status(phone)}`, (await status(phone)) === "Телевизор не подключён");
  const text = await phone.locator("#away").innerText();
  check("подсказка: адрес, код и пароль", text.includes("/tv") && /\d{3} \d{3} и пароль \d{4}/.test(text));
  const at = () => phone.locator("#bar").inputValue();
  const was = await at();
  await phone.waitForTimeout(1500);
  check("песня без телевизора не бежит", (await at()) === was);
  await phone.screenshot({ path: `${shots}/away.png` });
  await phone.locator("#screen [data-go=tv]").click();
  await phone.locator("#away").waitFor({ state: "hidden" });
  check("«На ТВ»: смотрят обычный канал, не тревожим", (await status(phone)) === "Эфир ждёт");
  await phone.locator("#screen [data-go=clip]").click();
  await phone.locator("#away").waitFor();
  await open(`${base}/tv`, 0, 0, shelf);
  await phone.locator("#away").waitFor({ state: "hidden" });
  await second.locator("#away").waitFor({ state: "hidden" });
  check(`эфир вернулся в тот же вечер: ${await status(phone)}`, (await status(phone)) !== "Телевизор не подключён");
}
async function blinks() {
  const { base, restart, stop } = await studio(PORT + 1);
  try {
    const { tv, phone } = await evening(base);
    await guard(phone);
    await tv.reload();
    await phone.waitForTimeout(3000);
    await restart(); // так выглядит выкладка
    await phone.waitForTimeout(20_000);
    check("перезагрузка телевизора и выкладка: ни разу не мигнули", (await alarms(phone)) === 0);
    check("связь после выкладки есть", !(await phone.locator("#off").isVisible()));
  } finally {
    stop();
  }
}
/** Экран свой: на /m он в рамке, на лендинге рядом */
async function mine(base: string) {
  const page = await open(`${base}/m`);
  await page.locator("#begin:enabled").click();
  await guard(page);
  const land = await open(`${base}/`, 1280, 800);
  await land.locator("iframe").first().waitFor({ state: "attached" });
  await land.waitForTimeout(3000);
  const remotes = land.frames().filter((f) => f.url().includes("/remote"));
  await page.waitForTimeout(18_000);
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
