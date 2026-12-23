/** Лендинг: живая проба включается, пульт управляет телевизором, чужую комнату не трогает.
 *  Запуск: bun test/hello.e2e.ts http://адрес [папка для снимков] */
import { chromium } from "playwright-core";

const [base = "http://127.0.0.1:2028", shots] = process.argv.slice(2);
let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
const args = ["--no-proxy-server", "--autoplay-policy=document-user-activation-required"];
const browser = await chromium.launch({ channel: "chrome", args });
const sizes = { большой: { width: 1440, height: 900 }, телефон: { width: 390, height: 844 } };
await Promise.all(
  Object.entries(sizes).map(async ([name, viewport]) => {
    const page = await browser.newPage({ viewport });
    page.setDefaultTimeout(9000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // Записываем каждую реплику страницы и смотрим, не оборвали ли предыдущую
    await page.addInitScript(() => {
      const w = window as unknown as { said: string[]; cut: number };
      Object.assign(w, { said: [], cut: 0 });
      const play = HTMLMediaElement.prototype.play;
      let last: HTMLMediaElement | null = null;
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        if (this instanceof HTMLAudioElement && top === window) {
          if (last && !last.ended && last.currentTime > 0) w.cut++;
          w.said.push(decodeURI(this.src).split("/").pop()!);
          last = this;
        }
        return play.call(this);
      };
    });
    await page.goto(`${base}/`);
    await page.evaluate(() => localStorage.setItem("remote", "моя-комната"));
    // Пульт оживает сам. На телефоне проверяем и большую кнопку: она сразу включает эфир
    const button = name === "телефон";
    if (button) await page.click("#start");
    await page.locator("body.live").waitFor({ timeout: 6000 });
    check(`${name}: пульт ожил без настройки`, true);
    const tv = page.frameLocator("#screen iframe");
    const remote = page.frameLocator("#phone iframe");
    const phone = page.locator("#phone");
    if (button) {
      check(`${name}: пульт спрятан внизу`, !(await phone.isVisible()));
      await page.locator("#pull").click();
      await page.waitForTimeout(500);
    }
    const loud = page.locator("#sound");
    check(`${name}: звук включён сразу`, (await loud.getAttribute("aria-pressed")) === "true");
    const tall = await page.evaluate(() => innerHeight);
    const box = (await phone.boundingBox())!;
    check(`${name}: пульт весь на экране`, box.y >= 0 && box.y + box.height <= tall + 1);
    if (!button) {
      const seen = await remote
        .locator("#screen button:visible")
        .evaluateAll((all) => all.every((e) => e.getBoundingClientRect().bottom <= innerHeight - 60));
      check(`${name}: все кнопки видны без прокрутки`, seen);
    }
    await page.waitForTimeout(700);
    if (shots) await page.screenshot({ path: `${shots}/hello-${name}-start.png` });
    if (!button) await remote.locator(".pad .ok").click();
    await page.waitForTimeout(6000);
    const video = await tv.locator("video").evaluate((v: HTMLVideoElement) => ({
      paused: v.paused,
      t: v.currentTime,
      muted: v.muted,
    }));
    check(`${name}: эфир пошёл по кнопке на пульте`, !video.paused && video.t > 0.5);
    check(`${name}: и со звуком`, !video.muted);
    const go = page.locator("#go");
    if (await go.isVisible()) {
      const says = async () => (await go.innerText()).trim();
      check(`${name}: большая кнопка теперь ставит на паузу`, (await says()) === "Эфир на паузу");
      await go.evaluate((e: HTMLElement) => e.click());
      await page.waitForTimeout(900);
      check(
        `${name}: нажали, эфир замер`,
        (await says()) === "Включить эфир" && (await tv.locator("#tv.off").count()) === 1,
      );
      await go.evaluate((e: HTMLElement) => e.click());
      await page.waitForTimeout(900);
      check(
        `${name}: ещё раз, и он идёт дальше`,
        (await says()) === "Эфир на паузу" && !(await tv.locator("#tv.off").count()),
      );
    }
    await remote.locator("#screen [data-a=menu]").click();
    await page.waitForTimeout(1200);
    check(`${name}: меню открылось`, (await tv.locator("#tv").getAttribute("data-m")) === "menu");
    if (shots) await page.screenshot({ path: `${shots}/hello-${name}-menu.png` });
    const kept = await page.evaluate(() => [localStorage.getItem("remote"), localStorage.getItem("room")].join());
    check(`${name}: свой пульт гостя не сбит`, kept === "моя-комната,");
    if (button) await page.locator("#pull").click();
    else {
      // Уехали вниз: маленький телевизор едет следом, реплика договаривается до конца
      const say = () => page.evaluate(() => (window as unknown as { said: string[] }).said);
      const stop = (n: number) =>
        page.evaluate(
          (k) => document.querySelectorAll("[data-say]")[k]!.scrollIntoView({ block: "center", behavior: "instant" }),
          n,
        );
      await stop(1);
      await page.waitForFunction(() => (window as unknown as { said: string[] }).said.length > 0, null, {
        timeout: 15_000,
      });
      check(`${name}: маленький телевизор на месте`, await page.locator(".screen.mini").isVisible());
      if (shots) await page.screenshot({ path: `${shots}/hello-mini.png` });
      for (const k of [2, 3, 4, 5]) {
        await stop(k);
        await page.waitForTimeout(400);
      }
      check(`${name}: листаем, а реплика не прервана`, (await say()).length === 1);
      await page.waitForFunction(() => (window as unknown as { said: string[] }).said.length > 1, null, {
        timeout: 20_000,
      });
      const lesson = await remote.locator("#lesson").innerText();
      check(`${name}: пульт подсказывает по разделу`, lesson.includes("Как "));
      const log = await say();
      check(`${name}: следующая о том, что на экране (${log.join(", ")})`, log.length === 2 && log[0] !== log[1]);
      const now = await page.evaluate(() => (document.querySelectorAll("[data-say]")[5] as HTMLElement).dataset.say!);
      check(`${name}: пропущенное не догоняет`, log[1]!.includes(now));
      check(`${name}: первая доиграла`, await page.evaluate(() => (window as unknown as { cut: number }).cut === 0));
      await remote.locator("#loud").click();
      await page.waitForTimeout(300);
      check(
        `${name}: звук выключается на пульте`,
        (await remote.locator("#loud").getAttribute("aria-pressed")) === "false",
      );
    }
    await page.locator("#off").click();
    check(`${name}: Аркадий не выключается`, (await page.locator("#answer").innerText()).startsWith("Не работает"));
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`${name}: вбок не едет, ошибок нет ${errors.join("; ")}`, wide <= 0 && !errors.length);
  }),
);
await browser.close();
process.exit(failed ? 1 : 0);
