/** Урок «Как это работает»: на телевизоре с Аркадием, на телефоне роликами, «Попробовать» показывает кнопку.
 *  Запуск: bun run test guide */
import { chromium } from "playwright-core";
import { base, shots } from "./site.ts";

let failed = 0;
const check = (what: string, ok: boolean) => {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
};
const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"];
const browser = await chromium.launch({ channel: "chrome", args });
const errors: string[] = [];
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
try {
  const tv = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const phone = await browser.newPage({ viewport: { width: 390, height: 780 } });
  for (const p of [tv, phone]) {
    p.setDefaultTimeout(8000);
    p.on("pageerror", (e) => errors.push(e.message));
  }
  await tv.goto(`${base}/tv?new`);
  await tv.locator("#tiles .tile").first().waitFor({ state: "attached" });
  check("на стартовом экране предлагают урок", await tv.locator("#first").isVisible());
  await phone.goto(`${base}/remote#${await tv.evaluate(() => localStorage.getItem("room"))}`);
  await tv.locator("#hello.ready").waitFor();
  await wait(400);
  await tv.screenshot({ path: `${shots}/guide-hello.png` });

  await phone.locator("#lesson button:last-child").click(); // туториал проверяет tour.e2e.ts
  // Телефон: ролики и текст
  await phone.locator(".dock [data-t=more]").click();
  await phone.locator("#teach").click();
  await wait(900);
  await phone.screenshot({ path: `${shots}/guide-phone.png` });
  const videos = phone.locator("#learn video");
  check("на телефоне восемь роликов", (await videos.count()) === 8);
  check(
    "первый ролик идёт сам",
    await videos.first().evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0),
  );
  check("нижние пока не грузятся", await videos.last().evaluate((v: HTMLVideoElement) => v.readyState === 0));

  // Телевизор: урок до начала эфира
  await tv.keyboard.press("ArrowUp");
  const at = () =>
    tv.evaluate(() => {
      const v = document.querySelector<HTMLVideoElement>("#v")!;
      const h = document.querySelector("#story h1")!.textContent;
      return { src: v.src.split("/").pop(), t: v.currentTime, paused: v.paused, muted: v.muted, h };
    });
  await tv.locator("#story.toon").waitFor({ timeout: 20_000 });
  await wait(6500);
  const one = await at();
  check(`урок идёт роликом (${one.src}, ${one.t.toFixed(1)} с)`, one.src === "toon.start" && !one.paused && one.muted);
  await tv.screenshot({ path: `${shots}/guide-tv.png` });
  await phone.screenshot({ path: `${shots}/guide-follow.png` });
  check("телефон показывает тот же урок", await phone.locator("#toon video").isVisible());
  await phone.locator("#open").click();
  await wait(1500);
  const two = await at();
  check(`«Дальше» на телефоне листает (${two.h})`, two.src === "toon.music" && two.h !== one.h);
  await tv.screenshot({ path: `${shots}/guide-tv2.png` });
  await tv.keyboard.press("ArrowLeft");
  await wait(900);
  check("стрелка на телевизоре возвращает", (await at()).src === "toon.start");
  check("при первом запуске пульт предлагает музыку", (await phone.locator("#stop").innerText()).includes("к музыке"));
  await phone.locator("#stop").click();
  await wait(2500);
  const song = await at();
  check(
    `после урока сразу музыка (${JSON.stringify(song)})`,
    !song.src!.startsWith("toon.") && !song.paused && !song.muted && song.t > 0.3,
  );

  // Меню: урок стоит под плитками
  await tv.keyboard.press("Escape");
  await wait(400);
  await tv.keyboard.press("ArrowUp");
  await wait(500);
  check("урок есть в меню", await tv.locator("#learn.on").isVisible());
  await tv.screenshot({ path: `${shots}/guide-menu.png` });
  await tv.locator("#learn").click();
  await tv.locator("#story.toon").waitFor();
  await phone.getByRole("button", { name: "Вернуться в меню", exact: true }).click();
  await tv.locator("#learn.on").waitFor();
  check("с пульта вернулись в меню на ту же кнопку", (await tv.locator("#tv").getAttribute("data-m")) === "menu");
  // Весь экран: третья кнопка, работает туда и обратно
  const full = () => tv.evaluate(() => [!!document.fullscreenElement, document.querySelector("#wide")!.textContent]);
  if ((await full())[0]) await tv.evaluate(() => document.exitFullscreen());
  await tv.keyboard.press("ArrowRight");
  await tv.keyboard.press("ArrowRight");
  await wait(300);
  await tv.keyboard.press("Enter");
  await wait(700);
  const inside = await full();
  check(`на весь экран (${inside[1]})`, inside[0] === true && String(inside[1]).startsWith("Выйти"));
  await tv.screenshot({ path: `${shots}/guide-wide.png` });
  await tv.keyboard.press("Enter");
  await wait(700);
  check("и обратно", (await full())[0] === false);
  await tv.keyboard.press("Escape");

  // «Попробовать»: рука ведёт по кнопкам
  await phone.locator(".dock [data-t=more]").click();
  await phone.locator("#teach").click();
  await phone.locator("#learn article button").nth(4).click();
  await wait(700);
  check("карточка ведёт на нужную вкладку", (await phone.locator("#lesson").innerText()).includes("Как позвать Соню"));
  await phone.screenshot({ path: `${shots}/guide-try.png` });
  await phone.locator(".dock .aim").click();
  await wait(700);
  check("рука на «Мы едим»", (await phone.locator(".aim").getAttribute("data-go")) === "rest");
  await phone.screenshot({ path: `${shots}/guide-try2.png` });
  await phone.locator(".aim").click();
  await wait(1200);
  check("кошка в эфире", (await tv.locator("#tv").getAttribute("data-m")) === "rest");
  await phone.locator(".aim").click();
  await wait(2200);
  check("урок пройден, карточка ушла", await phone.locator("#lesson").isHidden());
} catch (e) {
  check(e instanceof Error ? e.message.split("\n")[0]! : "сбой", false);
}
check(`ошибок нет ${errors.join("; ")}`, !errors.length);
await browser.close();
process.exit(failed ? 1 : 0);
