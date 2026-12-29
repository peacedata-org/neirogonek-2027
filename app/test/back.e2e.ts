/** «Назад» на телевизоре, где это «прошлая страница», а не клавиша, и на телефоне, где она закрывала пульт. Запуск: bun run test back */
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import type { FromServer } from "../shared.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/back-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
for (let i = 0; i < 200 && !(await fetch(`http://127.0.0.1:${PORT}/robots.txt`).catch(() => null)); i++)
  await Bun.sleep(50);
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
  // Аркадий здоровается, и клип ещё в углу. Реплику обрываем, но не раньше, чем она началась: иначе снимать нечего
  const room = await page.evaluate(() => localStorage.getItem("room"));
  const hand = new WebSocket(`ws://127.0.0.1:${PORT}/live?room=${room}&me=0123456789abcdef`);
  let hushed = false;
  hand.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as FromServer;
    if (hushed || m.type !== "state" || !m.on || !m.say) return;
    hushed = true;
    hand.send(JSON.stringify({ do: { a: "hush" } }));
  };
  await page.keyboard.press("Enter");
  const clip = () =>
    document.getElementById("tv")!.dataset.m === "clip" && !document.getElementById("ident")!.classList.contains("on");
  await page
    .waitForFunction(clip, null, { timeout: 30_000 })
    .catch(() => check("после заставки и приветствия открылся клип", false));
  hand.close();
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

  // Телефон. Настоящую кнопку браузера отсюда не нажать: history.back() тот же шаг, но без его правил о касании
  const phone = async (path: string) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await context.addInitScript(() => localStorage.setItem("taught", "1"));
    const x = await context.newPage();
    x.setDefaultTimeout(8000);
    x.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
    await x.goto(`http://localhost:${PORT}/privacy`);
    await x.goto(`http://localhost:${PORT}${path}`);
    return x;
  };
  const press = async (x: Page) => {
    await x.evaluate(() => history.back());
    await x.waitForTimeout(300);
    return x.evaluate(() => {
      const page = ["home", "music", "screen", "guests", "more", "host", "learn", "texting"].find(
        (id) => document.getElementById(id)?.hidden === false,
      );
      return `${location.pathname} ${page ?? ""}${document.querySelector("#leave:not(:empty)") ? " ещё раз?" : ""}`;
    });
  };
  const same = (what: string, seen: string, wanted: string) => check(what, seen === wanted, seen);
  const pult = await phone(`/remote#${room}`);
  const tab = (name: string) => pult.locator(`.dock [data-t=${name}]`).tap();
  await pult.locator("#screen").waitFor();
  await tab("more");
  same("с вкладки возвращает на «Пульт»", await press(pult), "/remote screen");
  await tab("music");
  await pult.locator("#tune").tap();
  same("закрывает выбор настроения", await press(pult), "/remote music");
  check("и показывает «Музыку» целиком", await pult.locator("#tune").isVisible());
  await pult.locator("#find").tap();
  await pult.locator("#find").fill("абба");
  same("закрывает поиск", await press(pult), "/remote music");
  check(
    "и поле снова на месте, пустое",
    (await pult.locator("#tune").isVisible()) && (await pult.locator("#find").inputValue()) === "",
  );
  same("второй раз подряд, без касаний, уже на «Пульт»", await press(pult), "/remote screen");
  await tab("more");
  await pult.locator("#teach").tap();
  same("из роликов туда, откуда их открыли", await press(pult), "/remote more");
  await pult.locator("#toGuests").tap();
  const lit = pult.locator(".dock [aria-selected=true]");
  check("в «Гостях» горит «Ещё»", (await lit.getAttribute("data-t")) === "more");
  same("из «Гостей» тоже в «Ещё»", await press(pult), "/remote more");
  await pult.locator("#toGuests").tap();
  await tab("more");
  check("нажатие на «Ещё» закрывает «Гостей»", await pult.locator("#toGuests").isVisible());
  await tab("music");
  await pult.evaluate(() => {
    document.querySelector<HTMLElement>("#forget")!.hidden = false;
  });
  await pult.evaluate(() => document.querySelector<HTMLElement>("#forget")!.click());
  await pult.locator(".sure[open]").waitFor();
  same("закрывает окошко «точно?»", await press(pult), "/remote music");
  check("окошка больше нет", !(await pult.locator(".sure").count()));
  await tab("screen");
  // Срок просьбы считает страница: её часы двигаем, а история и касания настоящие
  await pult.clock.install();
  const returned = () =>
    pult
      .waitForFunction(() => history.state?.guard === true, null, { timeout: 5000 })
      .then(() => {})
      .catch(() => check("пульт вернулся на свою ступеньку в истории", false));
  same("на «Пульте» просит нажать ещё раз", await press(pult), "/remote screen ещё раз?");
  await pult.screenshot({ path: `${process.argv[2] ?? tmpdir()}/back-pult.png` });
  await pult.clock.runFor(3300);
  await returned();
  check("передумали: просьба уходит сама", !(await pult.locator("#leave:not(:empty)").count()));
  same("и снова просит, а не закрывает", await press(pult), "/remote screen ещё раз?");
  await tab("screen");
  check("нажали на пульт: просьба уходит сразу", !(await pult.locator("#leave:not(:empty)").count()));
  await press(pult);
  await pult.clock.runFor(1500);
  await pult.evaluate(() => history.forward());
  await returned();
  await press(pult);
  await pult.clock.runFor(1900);
  check("просьба держится свои три секунды", (await pult.locator("#leave:not(:empty)").count()) === 1);
  await tab("screen");
  await pult.reload();
  await pult.locator("#screen").waitFor();
  same("после обновления страницы держит без касаний", await press(pult), "/remote screen ещё раз?");
  check("второе нажатие подряд уходит", (await press(pult)).startsWith("/privacy"));

  const solo = await phone("/m");
  await solo.locator("#begin:not([disabled])").tap();
  await solo.locator("#screen").waitFor();
  await solo.locator(".dock [data-t=more]").tap();
  await solo.locator("#toGuests").tap();
  same("эфир на телефоне: из «Гостей» в «Ещё»", await press(solo), "/m more");
  same("эфир на телефоне: с вкладки на «Пульт»", await press(solo), "/m screen");
  same("и просит нажать ещё раз", await press(solo), "/m screen ещё раз?");
  await solo.screenshot({ path: `${process.argv[2] ?? tmpdir()}/back-solo.png` });
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
