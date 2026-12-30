/** Сервер перезапустился посреди игры: пульт не пугает, нажатие не теряется. Запуск: bun run test blink */
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { PORT } from "./port.ts";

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
  // Сроки пульт считает по своим часам, их и двигаем. Обрыв, сервер и сокет настоящие
  await page.clock.install();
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
  // Пока вопрос ждёт связи, гость открыл рекламу. Её счётчик не должен вытеснить вопрос.
  const question = "Сколько до Нового года?";
  let asked = false;
  page.on("websocket", (ws) =>
    ws.on("framesent", ({ payload }) => {
      if (JSON.parse(String(payload)).ask === question) asked = true;
    }),
  );
  await page.locator(".dock [data-t=home]").click();
  await page.locator("#home [data-open=host]").last().click();
  await page.locator("#text").fill(question);
  await page.locator("#text").press("Enter");
  await page.locator(".dock [data-t=more]").click();
  await page.locator("#ad").click();
  await page.locator("dialog.advert .no").click();
  await page.locator(".dock [data-t=screen]").click();
  server = await start();
  await page.clock.fastForward(2500); // один раз: пора пробовать снова, но до заслонки ещё далеко
  await page.waitForFunction(() => !document.body.classList.contains("blink"), undefined, { timeout: 9000 });
  await page.waitForTimeout(500);
  check(`нажатие дошло: громкость была ${before}, стала ${await vol()}`, Number(await vol()) === before + 5);
  check("после обрыва ушёл вопрос Аркадию, хотя следом открыли рекламу", asked);
  check("после возвращения всё на месте", !(await curtain()));

  server.kill();
  await server.exited;
  await page.waitForFunction(() => document.body.classList.contains("blink"), undefined, { timeout: 9000 });
  await page.clock.fastForward(6000);
  check("заслонка не торопится", !(await curtain()));
  await page.clock.fastForward(1300);
  await page.locator("#off").waitFor({ state: "visible", timeout: 9000 });
  check("связи нет долго: говорим прямо", (await page.locator("#off").innerText()).includes("Нет связи"));
  server = await start();
  // После сдвига даём подключиться: два подряд пульт примет за молчащую связь и бросит её сам
  for (const end = Date.now() + 14_000; (await curtain()) && Date.now() < end;) {
    await page.clock.fastForward(8000);
    await page
      .locator("#off")
      .waitFor({ state: "hidden", timeout: 2000 })
      .catch(() => {});
  }
  check("связь вернулась: заслонка ушла сама", !(await curtain()));
} catch (e) {
  check(e instanceof Error ? e.message : String(e), false);
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
