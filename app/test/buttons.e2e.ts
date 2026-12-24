/** Два телефона и телевизор: кнопки игры сами приходят к тому, кто её начал, а занятых не дёргают.
 *  Запуск: bun test/buttons.e2e.ts [папка для снимков], порт BUTTONS_PORT (2170), клипы из HOME_DATA */
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { agree } from "./sure.ts";

const PORT = Number(process.env.BUTTONS_PORT ?? 2170);
const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const shots = process.argv[2] ?? "/tmp/shots-buttons";
mkdirSync(shots, { recursive: true });
const data = mkdtempSync(`${tmpdir()}/buttons-`);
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
const watch = (page: Page) => {
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  void agree(page);
};
async function phone(path: string, taught = true) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  if (taught) await context.addInitScript(() => localStorage.setItem("taught", "1"));
  const page = await context.newPage();
  watch(page);
  await page.goto(base + path);
  return page;
}
const tab = (page: Page, name: string) => page.locator(`.dock [data-t=${name}]`).click();
const open = (page: Page, name: string) => page.locator(`#${name}`).isVisible();
const tile = (page: Page, name: string) => page.locator("#home button", { hasText: name }).first().click();
const called = (page: Page) => page.locator("#call").isVisible();
try {
  const tv = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  watch(tv);
  await tv.goto(`${base}/tv?new`);
  await tv.waitForTimeout(1000);
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  const host = await phone(`/remote#${room}`);
  await host.locator("#start").click();
  const guest = await phone(`/remote#${room}`);
  await guest.locator("#screen").waitFor();

  await tab(guest, "music");
  await guest.locator("#lists [data-l=all]").click();
  await guest.locator("#find").fill("аб");
  await tab(host, "home");
  await tile(host, "Музыкальная битва");
  await host.waitForTimeout(500);
  check("начал игру с «Игр»: кнопки перед глазами", await host.locator("#open").isVisible());
  check(
    "второй ищет песню: вкладка и поле на месте",
    (await open(guest, "music")) && (await guest.evaluate(() => document.activeElement?.id)) === "find",
  );
  check("но его зовут к кнопкам", await called(guest));
  await guest.screenshot({ path: `${shots}/called.png` });
  await guest.locator("#call").click();
  check("нажал на полоску: кнопки игры", await guest.locator("#open").isVisible());
  check("полоска ушла", !(await called(guest)));

  // Новая игра поверх идущей
  await tab(host, "home");
  await tab(guest, "home");
  await tile(host, "Пять звёзд");
  await host.waitForTimeout(500);
  check("новая игра поверх идущей: кнопки перед глазами", await host.locator("#open").isVisible());
  check("второй выбирал на «Играх»: тоже видит кнопки", await guest.locator("#open").isVisible());

  // Свои вопросы из «Гостей»
  await tab(guest, "home");
  await guest.locator("#home [data-open=host]").first().click();
  await guest.locator("#text").fill("Аркадий, а");
  await tab(host, "guests");
  const [text, answer] = [host.locator("#own input").first(), host.locator("#own input").last()];
  await text.fill("Кто проспал бой курантов?");
  await answer.fill("Дядя Витя");
  await answer.press("Enter");
  await host.locator("#ownGo").click();
  await host.waitForTimeout(500);
  check("«Начать игру» в «Гостях»: кнопки перед глазами", await host.locator("#open").isVisible());
  check("второй говорит с Аркадием: не дёргаем", (await open(guest, "host")) && (await called(guest)));
  await host.locator("#stop").click();
  await guest.waitForTimeout(400);
  check("игру закончили: полоска ушла", !(await called(guest)));

  // Игру начали с пульта телевизора, а новый гость проходит туториал
  await host.locator("#screen [data-go=clip]").click();
  const novice = await phone(`/remote#${room}`, false);
  await novice.locator("#lesson").waitFor();
  await tab(novice, "home");
  await tab(host, "music");
  await tv.keyboard.press("Escape");
  await tv.waitForTimeout(400);
  await tv.keyboard.press("Enter");
  await host.waitForTimeout(600);
  check("игру начал телевизор: телефон на «Музыке» зовут", (await open(host, "music")) && (await called(host)));
  check("в туториале вкладку не меняем", (await open(novice, "home")) && !(await called(novice)));

  // Весь вечер на одном телефоне
  const solo = await phone("/m");
  await solo.locator("#begin:enabled").click();
  await solo.waitForTimeout(1500);
  await tab(solo, "guests");
  const evening = await solo.evaluate(() => localStorage.getItem("solo"));
  const second = await phone(`/remote#${evening}`);
  await second.locator("#screen").waitFor();
  await tab(second, "home");
  await tile(second, "Кино наоборот");
  await solo.waitForTimeout(600);
  check("/m: игру начал второй телефон, хозяина зовём", (await open(solo, "guests")) && (await called(solo)));
  await solo.screenshot({ path: `${shots}/called-solo.png` });
  await tab(solo, "home");
  await tile(solo, "Пять звёзд");
  await solo.waitForTimeout(600);
  check("/m: сам сменил игру: правила и кнопки", await solo.locator("#read h2").isVisible());
} catch (e) {
  check(e instanceof Error ? e.message : String(e), false);
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
