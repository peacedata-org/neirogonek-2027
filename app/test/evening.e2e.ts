/** Вечер не начинается заново: дома сам, по коду, по телефону, который его помнит. А новый начинают с пульта, и прошлый
 *  можно вернуть.
 *  Запуск: bun run test evening */
import { chromium, type Page } from "playwright-core";
import { base, shots } from "./site.ts";

let failed = 0;
const check = (what: string, ok: boolean) => {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
};
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const screen = async (url: string) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on("pageerror", (e) => check(e.message, false));
  await page.goto(base + url);
  await wait(1300);
  return page;
};
const room = (p: Page) => p.evaluate(() => localStorage.getItem("room"));
const phoneAt = async (id: string | null) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
  page.on("pageerror", (e) => check(e.message, false));
  await page.addInitScript(() => void (location.protocol === "http:" && localStorage.setItem("taught", "1")));
  await page.goto(`${base}/remote#${id}`);
  await wait(900);
  return page;
};
try {
  const first = await screen("/tv?new");
  const evening = await room(first);
  await first.keyboard.press("Enter");
  const phone = await phoneAt(evening);
  await phone.locator(".dock [data-t=more]").click();
  await phone.locator("#evening summary").click();
  const code = (await phone.locator("#code").innerText()).replace(/\D/g, "");
  const pin = await phone.locator("#pin").innerText();
  check("и пароль из четырёх", /^\d{4}$/.test(pin));
  check(`на пульте виден код (${code.length} цифр)`, code.length === 6);
  await phone.locator("#evening").scrollIntoViewIfNeeded();
  await phone.screenshot({ path: `${shots}/evening-code.png` });

  const other = await screen("/pc");
  check("экран занят: второму свой вечер", (await room(other)) !== evening);
  for (const d of `${code}${pin === "0000" ? "1111" : "0000"}`) await other.keyboard.press(d);
  await wait(500);
  const grumble = await other.locator("#refusal").innerText();
  check(`неверный пароль: ${grumble}`, /^(Мимо|Не тот пароль)/.test(grumble));
  await other.screenshot({ path: `${shots}/evening-miss.png` });
  for (const d of code + pin.slice(0, 2)) await other.keyboard.press(d);
  await other.screenshot({ path: `${shots}/evening-type.png` });
  await first.context().close();
  // Последние две цифры стрелками: на пульте телевизора цифр может не быть
  for (const d of pin.slice(2)) {
    const to = "1234567890".indexOf(d);
    const at = () =>
      other.evaluate(() => [...document.querySelectorAll("#keys button")].findIndex((x) => x.className === "on"));
    for (let i = 0; i < 9 && (await at()) !== to; i++) {
      const from = await at();
      const down = Math.floor(to / 6) - Math.floor(from / 6);
      await other.keyboard.press(down ? (down > 0 ? "ArrowDown" : "ArrowUp") : to > from ? "ArrowRight" : "ArrowLeft");
    }
    await other.keyboard.press("Enter");
  }
  await wait(1800);
  check(
    "по коду открылся прошлый вечер",
    (await room(other)) === evening && (await other.locator("#tv.idle").count()) === 0,
  );
  await other.context().close();
  await wait(300);

  const back = await screen("/tv");
  await wait(900);
  check("дома новый браузер сам вернулся в вечер", (await room(back)) === evening);

  const fresh = await screen("/tv?new");
  const link = `${base}/remote#${await room(fresh)}`;
  await phone.goto("about:blank");
  await phone.goto(link);
  await phone.locator("#resume").waitFor({ timeout: 4000 });
  await phone.screenshot({ path: `${shots}/evening-resume.png` });
  await phone.locator("#resume button").first().click();
  await wait(2000);
  check("телефон привёл новый экран в прошлый вечер", (await room(fresh)) === evening);
  check("и сам вернулся туда же", (await phone.evaluate(() => localStorage.getItem("remote"))) === evening);

  const lost = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
  await lost.goto(`${base}/remote`);
  await lost.locator("#off input").first().fill(code);
  await lost.locator("#off input").last().fill(pin);
  await lost.screenshot({ path: `${shots}/evening-enter.png` });
  await lost.locator("#off form button").click();
  await wait(1500);
  check("телефон без комнаты вошёл по коду", await lost.locator("#off").isHidden());

  // Новый вечер на том же месте: страница телевизора та же, иначе браузер не дал бы звук
  const tv = await screen("/tv?new");
  const id = await room(tv);
  const [mum, son] = [await phoneAt(id), await phoneAt(id)];
  await tv.keyboard.press("Enter");
  const plays = (from: number) =>
    tv.waitForFunction(
      (from) => {
        const v = document.querySelector("video")!;
        return !document.querySelector("#tv.idle, #tv.opener") && !v.paused && v.currentTime > from;
      },
      from,
      { timeout: 60_000 },
    );
  const now = () =>
    tv.evaluate(() => {
      const v = document.querySelector("video")!;
      return { at: v.currentTime, still: v.paused, same: "stay" in window };
    });
  await plays(8);
  // Форма «Особого момента» закрыта, заполняем её, не открывая
  const names = (at: Page, to: string) =>
    at.evaluate((to) => {
      for (const e of document.querySelectorAll<HTMLInputElement>("#moment [name=to], #moment [name=from]")) {
        e.value = to;
        e.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }, to);
  const nameAt = (at: Page) => at.locator("#moment [name=to]").inputValue();
  await names(son, "Оля");
  await wait(900);
  await tv.evaluate(() => void Object.assign(window, { stay: true }));
  await son.locator(".dock [data-t=more]").click();
  await son.locator("#renew").click();
  await son.locator(".sure[open] .no").click();
  check("отменили: песня идёт", !(await now()).still);
  await son.locator("#renew").scrollIntoViewIfNeeded();
  await son.screenshot({ path: `${shots}/evening-renew.png` });
  await son.locator("#renew").click();
  await son.screenshot({ path: `${shots}/evening-sure.png` });
  const before = await now();
  const song = await mum.locator("#where").textContent();
  // Мама дописывает «Особый момент», а вечер сбрасывают раньше, чем её слова сохранились
  await names(mum, "Маша");
  await son.locator(".sure[open] .yes").click();
  await tv.locator("#tv.idle").waitFor({ timeout: 4000 });
  await wait(1200);
  check("недописанный «Особый момент» в новый вечер не попал", (await nameAt(mum)) + (await nameAt(son)) === "");
  const clean = await now();
  check("песня остановилась, страница телевизора та же", clean.still && clean.same);
  check("комната та же", (await room(tv)) === id);
  check("кто нажал, видит «Поехали»", await son.locator("#start").isVisible());
  await tv.screenshot({ path: `${shots}/evening-clean.png` });
  await mum.locator(".dock [data-t=home]").click();
  check("и второй телефон тоже", await mum.locator("#start").isVisible());

  await mum.locator(".dock [data-t=more]").click();
  const label = await mum.locator("#renew b").innerText();
  check(`на втором телефоне: ${label}`, label === "Вернуть прошлый вечер");
  await mum.locator("#renew").click();
  // Сын в новом вечере вписал другие имена, открыл вопрос и держит «Начать», а мама тем временем возвращает прошлый
  await names(son, "Катя");
  await wait(900);
  await son.locator(".dock [data-t=more]").click();
  await son.locator("#renew").click();
  await son.locator("#moment .hold").dispatchEvent("pointerdown");
  await mum.locator(".sure[open] .yes").click();
  await tv.locator("#tv:not(.idle)").waitFor({ timeout: 4000 });
  check("вернули: ни кино, ни заставки", !(await tv.locator("#tv.opener, #ident.on").count()));
  await plays(before.at - 3);
  const again = await now();
  check(
    `та же песня с того же места: ${before.at.toFixed(1)} и ${again.at.toFixed(1)}`,
    (await mum.locator("#where").textContent()) === song && !!song && again.at < before.at + 8 && again.same,
  );
  await wait(1000);
  check("вопрос о другом вечере на телефоне закрылся сам", !(await son.locator(".sure").count()));
  check(
    "его слова вернулись, а «Особый момент» сам не начался",
    (await nameAt(son)) === "Оля" && !(await son.locator("body.vowing").count()),
  );
  await mum.locator(".dock [data-t=more]").click();
  check("снова можно начать новый", (await mum.locator("#renew b").innerText()) === "Начать новый вечер");
} catch (e) {
  check(e instanceof Error ? e.message.split("\n")[0]! : "сбой", false);
}
await browser.close();
process.exit(failed ? 1 : 0);
