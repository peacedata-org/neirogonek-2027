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
/** Ждём, пока станет так. false: не дождались, и проверка рядом скажет, чего нет */
async function until(test: () => boolean | Promise<boolean>, limit = 6000) {
  for (const end = Date.now() + limit; Date.now() < end; await Bun.sleep(30)) if (await test()) return true;
  return test();
}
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
  const videos = phone.locator("#learn video");
  const plays = () => videos.first().evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0);
  const first = await until(plays, 15_000);
  await wait(500); // лишние успели бы начать грузиться
  await phone.screenshot({ path: `${shots}/guide-phone.png` });
  check("на телефоне восемь роликов", (await videos.count()) === 8);
  check("первый ролик идёт сам", first && (await plays()));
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
  await until(async () => {
    const { src, t, paused } = await at();
    return src === "toon.start" && !paused && t > 0.5;
  }, 20_000);
  const one = await at();
  check(`урок идёт роликом (${one.src}, ${one.t.toFixed(1)} с)`, one.src === "toon.start" && !one.paused && one.muted);
  await tv.screenshot({ path: `${shots}/guide-tv.png` });
  const same = await until(() => phone.locator("#toon video").isVisible());
  await phone.screenshot({ path: `${shots}/guide-follow.png` });
  check("телефон показывает тот же урок", same);
  await phone.locator("#open").click();
  await until(async () => {
    const { src, h } = await at();
    return src === "toon.music" && h !== one.h;
  });
  const two = await at();
  check(`«Дальше» на телефоне листает (${two.h})`, two.src === "toon.music" && two.h !== one.h);
  await tv.screenshot({ path: `${shots}/guide-tv2.png` });
  await tv.keyboard.press("ArrowLeft");
  check("стрелка на телевизоре возвращает", await until(async () => (await at()).src === "toon.start"));
  const offers = async () => (await phone.locator("#stop").innerText()).includes("к музыке");
  check("при первом запуске пульт предлагает музыку", await until(offers));
  await phone.locator("#stop").click();
  // Секунда песни: видно, что она не встала сразу после начала
  await until(async () => {
    const { src, t, paused, muted } = await at();
    return !src!.startsWith("toon.") && !paused && !muted && t > 1;
  }, 20_000);
  const song = await at();
  check(
    `после урока сразу музыка (${JSON.stringify(song)})`,
    !song.src!.startsWith("toon.") && !song.paused && !song.muted && song.t > 0.3,
  );

  // Меню: урок стоит под плитками
  const mode = async () => (await tv.locator("#tv").getAttribute("data-m"))!;
  await tv.keyboard.press("Escape");
  await until(async () => (await mode()) === "menu");
  await tv.keyboard.press("ArrowUp");
  check("урок есть в меню", await until(() => tv.locator("#learn.on").isVisible()));
  await tv.screenshot({ path: `${shots}/guide-menu.png` });
  await tv.locator("#learn").click();
  await tv.locator("#story.toon").waitFor();
  await phone.getByRole("button", { name: "Вернуться в меню", exact: true }).click();
  await tv.locator("#learn.on").waitFor();
  check("с пульта вернулись в меню на ту же кнопку", (await mode()) === "menu");
  // Весь экран: третья кнопка, работает туда и обратно
  const full = () => tv.evaluate(() => [!!document.fullscreenElement, document.querySelector("#wide")!.textContent]);
  if ((await full())[0]) await tv.evaluate(() => document.exitFullscreen());
  await tv.keyboard.press("ArrowRight");
  await tv.keyboard.press("ArrowRight");
  await tv.locator("#wide.on").waitFor();
  await tv.keyboard.press("Enter");
  // Надпись меняется вместе с отчётом серверу: без него второе нажатие не знало бы, что экран уже развёрнут
  await until(async () => {
    const [on, says] = await full();
    return on === true && String(says).startsWith("Выйти");
  });
  const inside = await full();
  check(`на весь экран (${inside[1]})`, inside[0] === true && String(inside[1]).startsWith("Выйти"));
  await tv.screenshot({ path: `${shots}/guide-wide.png` });
  await tv.keyboard.press("Enter");
  check("и обратно", await until(async () => (await full())[0] === false));
  await tv.keyboard.press("Escape");

  // «Попробовать»: рука ведёт по кнопкам
  await phone.locator(".dock [data-t=more]").click();
  await phone.locator("#teach").click();
  await phone.locator("#learn article button").nth(4).click();
  const lesson = phone.locator("#lesson");
  const leads = async () => (await lesson.innerText()).includes("Как позвать Соню");
  check("карточка ведёт на нужную вкладку", await until(leads));
  await phone.screenshot({ path: `${shots}/guide-try.png` });
  await phone.locator(".dock .aim").click();
  const hand = (go: string) => until(() => phone.locator(`.aim[data-go=${go}]`).isVisible());
  check("рука на «Мы едим»", await hand("rest"));
  await phone.screenshot({ path: `${shots}/guide-try2.png` });
  await phone.locator(".aim").click();
  check("кошка в эфире", await until(async () => (await mode()) === "rest"));
  // Телевизор переключается раньше, чем рука на телефоне перейдёт на последнюю кнопку
  if (!(await hand("clip"))) check("рука не перешла на «Клип»", false);
  await phone.locator(".aim").click();
  check("урок пройден, карточка ушла", await until(() => lesson.isHidden()));
} catch (e) {
  check(e instanceof Error ? e.message.split("\n")[0]! : "сбой", false);
}
check(`ошибок нет ${errors.join("; ")}`, !errors.length);
await browser.close();
process.exit(failed ? 1 : 0);
