/** Сервер перезапустился посреди игры: пульт не пугает, нажатие не теряется. Запуск: bun test/blink.e2e.ts [папка для снимков], порт BLINK_PORT (2137) */
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";

const PORT = Number(process.env.BLINK_PORT ?? 2137);
const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const shots = process.argv[2] ?? "/tmp/shots-blink";
mkdirSync(shots, { recursive: true });
const data = mkdtempSync(`${tmpdir()}/blink-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const base = `http://127.0.0.1:${PORT}`;
async function start() {
  const p = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
  for (let i = 0; i < 200 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(50);
  return p;
}
let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
let server = await start();
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
try {
  const tv = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  await tv.goto(`${base}/tv?new`);
  await tv.waitForTimeout(1000);
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => localStorage.setItem("taught", "1"));
  const page: Page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => check(`ошибка на пульте: ${e.message}`, false));
  await page.goto(`${base}/remote#${room}`);
  await page.locator("#start").click();
  await page.waitForTimeout(500);
  const curtain = () => page.locator("#off").isVisible();
  const vol = () => page.locator("#vol").inputValue();
  await page.locator(".dock [data-t=screen]").click();
  const before = Number(await vol());

  server.kill();
  await server.exited;
  await page.waitForTimeout(700);
  check("сервер пропал: заслонки нет", !(await curtain()));
  check("внизу строчка про связь", await page.evaluate(() => document.body.classList.contains("blink")));
  await page.screenshot({ path: `${shots}/blink.png` });
  await page.locator("#vol").fill(String(before + 5));
  check("нажали: заслонки по-прежнему нет", !(await curtain()));
  server = await start();
  await page.waitForFunction(() => !document.body.classList.contains("blink"), undefined, { timeout: 9000 });
  await page.waitForTimeout(500);
  check(`нажатие дошло: громкость была ${before}, стала ${await vol()}`, Number(await vol()) === before + 5);
  check("после возвращения всё на месте", !(await curtain()));

  server.kill();
  await server.exited;
  await page.locator("#off").waitFor({ state: "visible", timeout: 9000 });
  check("связи нет долго: говорим прямо", (await page.locator("#off").innerText()).includes("Нет связи"));
  server = await start();
  await page.locator("#off").waitFor({ state: "hidden", timeout: 14_000 });
  check("связь вернулась: заслонка ушла сама", true);
} catch (e) {
  check(e instanceof Error ? e.message : String(e), false);
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
