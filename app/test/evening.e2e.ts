/** Вечер не начинается заново: дома сам, по коду, по телефону, который его помнит. Запускать на сервере без других проверок.
 *  Запуск: bun test/evening.e2e.ts http://адрес [папка для снимков] */
import { chromium, type Page } from "playwright-core";

const [base = "http://127.0.0.1:2077", shots = "/tmp/shots"] = process.argv.slice(2);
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
try {
  const first = await screen("/tv?new");
  const evening = await room(first);
  await first.keyboard.press("Enter");
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
  phone.on("pageerror", (e) => check(e.message, false));
  await phone.addInitScript(() => void (location.protocol === "http:" && localStorage.setItem("taught", "1")));
  await phone.goto(`${base}/remote#${evening}`);
  await wait(900);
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
  check(`неверный пароль: ${grumble}`, /^(Мимо|Не подошло)/.test(grumble));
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
} catch (e) {
  check(e instanceof Error ? e.message.split("\n")[0]! : "сбой", false);
}
await browser.close();
process.exit(failed ? 1 : 0);
