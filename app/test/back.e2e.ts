/** «Назад» на телевизоре, где это «прошлая страница», а не клавиша. Запуск: bun test/back.e2e.ts, порт BACK_PORT (2099) */
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";

const PORT = Number(process.env.BACK_PORT ?? 2099);
const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/back-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
await Bun.sleep(1200);
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const mode = () => page.evaluate(() => `${location.pathname} ${document.getElementById("tv")?.dataset.m ?? ""}`);
  const back = async () => {
    await page.evaluate(() => history.back());
    await page.waitForTimeout(500);
    return mode();
  };
  await page.goto(`http://localhost:${PORT}/privacy`);
  await page.goto(`http://localhost:${PORT}/tv?new`);
  await page.waitForTimeout(700);
  check("до начала вечера «Назад» уводит со страницы", (await back()).startsWith("/privacy"));
  await page.goto(`http://localhost:${PORT}/tv?new`);
  await page.waitForTimeout(700);
  await page.keyboard.press("Enter");
  // Аркадий здоровается: клип ещё в углу
  await page.waitForFunction(() => document.getElementById("tv")!.dataset.m === "clip", null, { timeout: 30_000 });
  const seen = [await mode(), await back(), await back(), await back(), await back()];
  const want = ["clip", "menu", "clip", "menu", "clip"].map((x) => `/tv ${x}`);
  check("во время эфира открывает и закрывает меню", String(seen) === String(want), seen);
  await page.reload();
  await page.waitForTimeout(1500);
  await page.keyboard.press("Enter"); // первое нажатие только возвращает звук
  check("и после перезагрузки страницы", (await back()) === "/tv menu", await mode());
  // Доска с кодом поверх эфира: открыли и забыли
  const pad = () => page.evaluate(() => document.getElementById("pad")!.classList.contains("on"));
  await page.clock.install();
  await page.keyboard.press("q");
  await page.clock.runFor(500);
  await page.waitForTimeout(300);
  await page.keyboard.press("ArrowDown");
  const opened = await pad();
  await page.clock.runFor(61_000);
  check("забытая доска с кодом прячется сама", opened && !(await pad()), opened);
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
