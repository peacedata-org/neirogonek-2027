/** Кнопка «На весь экран» на пульте: свернуть можно сразу, развернуть браузер даёт после одного нажатия на телевизоре.
 *  Запуск: bun run build && bun test/wide.e2e.ts [папка для снимков], порт WIDE_PORT (2185), клипы из HOME_DATA */
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";

const PORT = Number(process.env.WIDE_PORT ?? 2185);
const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const shots = process.argv[2] ?? "/tmp/shots-wide";
mkdirSync(shots, { recursive: true });
const data = mkdtempSync(`${tmpdir()}/wide-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 100 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(100);

let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
async function open(path: string, width: number, height: number, before?: () => void) {
  const context = await browser.newContext({ viewport: { width, height } });
  await context.addInitScript(() => localStorage.setItem("taught", "1"));
  if (before) await context.addInitScript(before);
  const page = await context.newPage();
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  await page.goto(base + path);
  return page;
}
const roomOf = (page: Page) => page.evaluate(() => localStorage.getItem("room"));
/** Обычное чтение через Playwright браузер считает нажатием на странице и разрешает полный экран */
async function peek(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return async (expression: string) =>
    (await cdp.send("Runtime.evaluate", { expression, userGesture: false })).result.value as unknown;
}
const PAUSED = "document.querySelector('video').paused";
const FULL = "!!document.fullscreenElement";
const HUD = "document.querySelector('#hud.on')?.textContent ?? ''";

async function evening(path: string) {
  const tv = await open(path, 1280, 720);
  const phone = await open(`/remote#${await roomOf(tv)}`, 390, 844);
  const size = phone.locator("#size");
  const see = await peek(tv);
  await phone.locator(".dock [data-t=screen]").click();
  await size.waitFor({ timeout: 5000 });
  await phone.locator(".ok").click();
  await tv.waitForTimeout(6000);
  check(`${path}: клип идёт`, (await see(PAUSED)) === false);
  check(`${path}: сначала предлагает развернуть`, (await size.innerText()) === "Весь экран");
  // Без нажатия на самом телевизоре браузер разрешения не даёт
  await size.click();
  await tv.waitForTimeout(800);
  check(`${path}: телевизор просит одно нажатие`, String(await see(HUD)).includes("нажмите"));
  await tv.screenshot({ path: `${shots}/ask${path.replace("/", "-")}.png` });
  check(`${path}: сам он не развернулся`, (await see(FULL)) === false);
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(800);
  check(`${path}: нажали, экран развернулся`, (await see(FULL)) === true);
  check(`${path}: паузу это нажатие не ставит`, (await see(PAUSED)) === false);
  check(`${path}: на телефоне теперь «Свернуть»`, (await size.innerText()) === "Свернуть");
  await size.scrollIntoViewIfNeeded();
  await phone.screenshot({ path: `${shots}/phone${path.replace("/", "-")}.png` });
  await tv.waitForTimeout(6000); // разрешение от нажатия истекло
  await size.click();
  await tv.waitForTimeout(800);
  check(`${path}: с телефона свернулся сразу`, (await see(FULL)) === false);
  check(`${path}: и снова предлагает развернуть`, (await size.innerText()) === "Весь экран");
  await tv.context().close();
  await phone.context().close();
}
async function bro() {
  const tv = await open("/tv?new", 1280, 720, () => Object.assign(window, { TVBro: {} }));
  const phone = await open(`/remote#${await roomOf(tv)}`, 390, 844);
  await phone.locator(".dock [data-t=screen]").click();
  await phone.waitForTimeout(1500);
  check("TV Bro на весь экран не умеет: кнопки нет", await phone.locator("#size").isHidden());
  await tv.context().close();
  await phone.context().close();
}
try {
  await Promise.all([evening("/tv"), evening("/pc"), bro()]);
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true, force: true });
}
console.log(failed ? `Не прошло: ${failed}` : "Всё хорошо");
process.exit(failed ? 1 : 0);
