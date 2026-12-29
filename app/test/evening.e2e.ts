/** Вечер не начинается заново: дома сам, по коду, по телефону, который его помнит.
 *  Запуск: bun run test evening */
import { chromium, type Page } from "playwright-core";
import type { Entry } from "../shared.ts";
import { base, shots } from "./site.ts";

let failed = 0;
const check = (what: string, ok: boolean) => {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
};
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
/** Ждёт, пока сбудется. Нет: false. Страница посреди перезагрузки ответить не может, это ещё не «нет» */
async function until(what: () => Promise<boolean>, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50))
    if (await what().catch(() => false)) return true;
  return false;
}
/** То же, но дальше без этого нельзя */
async function must(name: string, what: () => Promise<boolean>) {
  if (!(await until(what))) throw new Error(`Не дождались: ${name}`);
}
const blank = async () => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on("pageerror", (e) => check(e.message, false));
  return page;
};
const room = (p: Page) => p.evaluate(() => localStorage.getItem("room"));
/** Код вечера рисует только ответ сервера: раньше него нажатие пропадёт */
const drawn = async (p: Page) => !!(await room(p)) && (await p.locator("#hello .qr svg").count()) > 0;
/** Экран со своим новым вечером */
const screen = async (url: string) => {
  const page = await blank();
  await page.goto(base + url);
  await must(`код вечера на ${url}`, () => drawn(page));
  return page;
};
/** Вечер на экране идёт. В разметке студия ещё спит, поэтому страница посреди перезагрузки сюда не попадёт */
const goes = async (p: Page) => (await p.locator("#tv:not(.idle)").count()) === 1;
try {
  const first = await screen("/tv?new");
  const evening = await room(first);
  await first.keyboard.press("Enter");
  await must("первый вечер начался", () => goes(first));
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
  phone.on("pageerror", (e) => check(e.message, false));
  await phone.addInitScript(() => void (location.protocol === "http:" && localStorage.setItem("taught", "1")));
  await phone.goto(`${base}/remote#${evening}`);
  await phone.locator(".dock [data-t=more]").click();
  await phone.locator("#evening summary").click();
  const digits = async () => (await phone.locator("#code").innerText()).replace(/\D/g, "");
  await until(async () => (await digits()).length === 6);
  const code = await digits();
  const pin = await phone.locator("#pin").innerText();
  check("и пароль из четырёх", /^\d{4}$/.test(pin));
  check(`на пульте виден код (${code.length} цифр)`, code.length === 6);
  await phone.locator("#evening").scrollIntoViewIfNeeded();
  await phone.screenshot({ path: `${shots}/evening-code.png` });

  // Страница сама спрашивает, нет ли дома прошлого вечера: ответ должен успеть прийти, и в нём пусто
  let offered: unknown = "не спросила";
  const other = await blank();
  await other.route("**/evening", async (r) => {
    const response = await r.fetch();
    if (r.request().method() === "GET") offered = ((await response.json()) as Entry).room;
    await r.fulfill({ response });
  });
  await other.goto(`${base}/pc`);
  await must("код вечера на /pc", async () => offered !== "не спросила" && (await drawn(other)));
  check("экран занят: второму свой вечер", offered === null && (await room(other)) !== evening);
  for (const d of `${code}${pin === "0000" ? "1111" : "0000"}`) await other.keyboard.press(d);
  let grumble = "";
  await until(async () => !!(grumble = await other.locator("#refusal").innerText()));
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
  /** Номер вечера страница запоминает раньше, чем открывает его: ждём, пока вечер пойдёт */
  const inside = (p: Page) => until(async () => (await room(p)) === evening && (await goes(p)));
  check("по коду открылся прошлый вечер", await inside(other));
  await other.context().close();
  // Телевизор спрашивает о прошлом вечере один раз, при загрузке: сервер уже должен знать, что экран закрыли
  await must("сервер заметил, что экран закрыли", async () => {
    const free = (await (await fetch(`${base}/evening`)).json()) as Entry;
    return free.room === evening;
  });

  const back = await blank();
  await back.goto(`${base}/tv`);
  check("дома новый браузер сам вернулся в вечер", await inside(back));

  const fresh = await screen("/tv?new");
  const link = `${base}/remote#${await room(fresh)}`;
  await phone.goto("about:blank");
  await phone.goto(link);
  await phone.locator("#resume").waitFor({ timeout: 8000 });
  await phone.screenshot({ path: `${shots}/evening-resume.png` });
  await phone.locator("#resume button").first().click();
  check("телефон привёл новый экран в прошлый вечер", await inside(fresh));
  const own = () => phone.evaluate(() => localStorage.getItem("remote"));
  check("и сам вернулся туда же", await until(async () => (await own()) === evening));

  const lost = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
  let entered: string | null = null;
  // Ответ читаем по дороге: после него страница перезагрузится
  await lost.route("**/evening", async (r) => {
    const response = await r.fetch();
    if (r.request().method() === "POST" && response.ok()) entered = ((await response.json()) as Entry).room;
    await r.fulfill({ response });
  });
  await lost.goto(`${base}/remote`);
  await lost.locator("#off input").first().fill(code);
  await lost.locator("#off input").last().fill(pin);
  await lost.screenshot({ path: `${shots}/evening-enter.png` });
  await lost.locator("#off form button").click();
  // Посреди перезагрузки #off в документе ещё нет, и это не «вошёл»: hidden пульт ставит, когда открылся
  check(
    "телефон без комнаты вошёл по коду",
    await until(async () => entered === evening && (await lost.locator("#off[hidden]").count()) === 1),
  );
} catch (e) {
  check(e instanceof Error ? e.message.split("\n")[0]! : "сбой", false);
}
await browser.close();
process.exit(failed ? 1 : 0);
