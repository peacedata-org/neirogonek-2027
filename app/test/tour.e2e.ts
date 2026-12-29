/** Туториал: робот нажимает только то, на что показывает рука, и должен дойти до конца. На пульте и на лендинге.
 *  Запуск: bun run test tour */
import { chromium, type Frame, type Page } from "playwright-core";
import { base, shots } from "./site.ts";

let failed = 0;
const check = (what: string, ok: boolean) => {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
};
const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"];
const browser = await chromium.launch({ channel: "chrome", args });
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Ждём, пока станет так. false: не дождались */
async function until(test: () => boolean | Promise<boolean>, limit = 6000) {
  for (const end = Date.now() + limit; Date.now() < end; await wait(30)) if (await test()) return true;
  return test();
}
/** Сколько заказов видит этот телефон: последнее состояние от сервера, а не догадка страницы */
const orders = new Map<Page, number>();

/** Идёт за рукой. Возвращает тексты шагов. meet: что сделать, когда шаг показали */
async function walk(page: Page, at: Page | Frame, snap: string, meet?: (step: string) => Promise<void>) {
  const path: string[] = [];
  const end = Date.now() + 60_000;
  const read = async () => (await at.locator("#lesson b").innerText()).trim();
  while (Date.now() < end) {
    const text = await read();
    /** Рука перешла к следующему шагу. Не перешла: нажмём ещё раз */
    const next = () => until(async () => (await read()) !== text, 700);
    if (text.startsWith("Теперь вечер")) return path;
    if (path.at(-1) !== text) {
      path.push(text);
      if ([1, 4, 6, 10, 21].includes(path.length) || /Аркади[йя]|Позовите/.test(text))
        await page.screenshot({ path: `${shots}/tour-${snap}-${path.length}.png` });
      await meet?.(text);
    }
    // Карточка под ответом: идём к кнопке, а после неё дальше, не обратно к Аркадию
    if (text.startsWith("Аркадий говорит")) {
      await at.locator("#aid button").click();
      await next();
      continue;
    }
    const got = at.locator("#got");
    if ((await got.isVisible()) && !text.includes("«Сказать»")) {
      await got.click();
      await next();
      continue;
    }
    const aim = at.locator(".aim");
    if (!(await aim.count())) {
      await wait(150);
      continue;
    }
    if (text.startsWith("Впишите имена")) {
      await aim.locator("input").first().fill("Зина");
      await aim.locator("button").first().click();
    } else if (text.startsWith("Ведите")) {
      await aim.evaluate((e: HTMLInputElement) => {
        e.value = String(Number(e.value) - 10);
        for (const x of ["input", "change"]) e.dispatchEvent(new Event(x, { bubbles: true }));
      });
    } else if (text.startsWith("Подержите")) {
      // Пока телевизор открывает клип, пульт не знает его длины: мотать нечего, и палец просто нажал бы ▶
      const known = () => at.locator("#bar").evaluate((e) => Number((e as HTMLInputElement).max) > 1);
      if (!(await until(known, 20_000))) throw new Error("не дождались песни, которую можно перемотать");
      const b = (await aim.boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await wait(1300);
      await page.mouse.up();
    } else {
      await aim.click({ timeout: 4000 });
      if (text.startsWith("▶ два")) await aim.click({ timeout: 4000 });
    }
    await next();
  }
  console.log("застрял на:", path.at(-1));
  return path;
}

/** Сколько шагов обещает карточка */
const card = (at: Page | Frame) => at.locator("#lesson strong").innerText();
/** Телевизор и телефоны к нему */
async function evening(steps?: string[]) {
  const tv = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await tv.goto(`${base}/tv?new`);
  await tv.locator("#tiles .tile").first().waitFor({ state: "attached" });
  const link = `${base}/remote#${await tv.evaluate(() => localStorage.getItem("room"))}`;
  return async (taught = false) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 } });
    if (taught) await context.addInitScript(() => localStorage.setItem("taught", "1"));
    const page = await context.newPage();
    page.on("websocket", (ws) =>
      ws.on("framereceived", ({ payload }) => {
        if (!String(payload).startsWith("{")) return;
        const m = JSON.parse(String(payload)) as { type?: string; q?: number };
        if (m.type === "state") orders.set(page, m.q ?? 0);
      }),
    );
    if (steps)
      page.on("websocket", (ws) =>
        ws.on("framesent", ({ payload }) => {
          if (!String(payload).startsWith("{")) return;
          const cmd = (JSON.parse(String(payload)) as { do?: { a: string; lesson?: boolean } }).do;
          if (cmd?.lesson) steps.push(cmd.a);
        }),
      );
    page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => check(e.message, false));
    await page.goto(link);
    if (!taught) await page.locator("#lesson").waitFor();
    return page;
  };
}
/** Из «Ещё»: полный, по всем кнопкам */
async function whole() {
  const open = await evening();
  const phone = await open(true);
  // Сосед заранее заказал песни, а на шаге с заказом нажмёт «Назад»: заказов станет больше, но не от ученика
  const near = await open(true);
  await near.locator(".dock [data-t=music]").click();
  for (let i = 0; i < 6; i++) {
    // После перестановки строк пульт не принимает повторное касание 450 мс.
    if (i) await wait(500);
    const was = orders.get(phone) ?? 0;
    await near.locator("#list .row:not(.on):not(.q) .side").nth(i).click();
    if (!(await until(() => (orders.get(phone) ?? 0) > was))) throw new Error(`${i + 1}-й заказ соседа не дошёл`);
  }
  await phone.locator(".dock [data-t=more]").waitFor();
  await wait(600);
  check("кто уже прошёл, того не учим", await phone.locator("#lesson").isHidden());
  await phone.locator(".dock [data-t=more]").click();
  await phone.locator("#teach").click();
  await phone.locator("#tour").click();
  check("полный: по всем кнопкам", (await card(phone)) === "Кнопка 1 из 32");
  let met = false;
  const path = await walk(phone, phone, "whole", async (step) => {
    if (!step.startsWith("Нажмите на песню")) return;
    met = true;
    const count = () => near.locator("#lists button").first().innerText();
    const was = await count();
    const old = orders.get(phone);
    await near.locator("#music [data-a=prev]").click();
    if (!(await until(async () => orders.get(phone) !== old && (await count()) !== was)))
      check("новый заказ увидели оба телефона", false);
    // Ученику засчитали бы шаг сразу или на ближайшем обходе карточки: даём этому случиться
    await wait(500);
    check(`чужое «Назад» добавило песню в «Заказали» (${was})`, (await count()) !== was);
    check("но шаг с заказом не засчитан", (await phone.locator("#lesson b").innerText()).trim() === step);
  });
  check("шаг с заказом был", met);
  check(`полный: пройдены все кнопки (${path.length})`, path.length >= 32);
}
async function home() {
  const steps: string[] = [];
  const phone = await evening(steps);
  const first = await phone();
  check("на первом телефоне семь шагов", (await card(first)) === "Шаг 1 из 7");
  const path = await walk(first, first, "phone");
  check(
    "только заказ и смена по подсказке отмечены как учебные",
    steps.includes("add") && steps.includes("right") && steps.every((x) => x === "add" || x === "right"),
  );
  if (process.env.STEPS) console.log(path.join("\n"));
  check(`пульт: дошли до конца (${path.length})`, path.at(-1)!.startsWith("Все зашли"));
  const said = path.findIndex((x) => x.includes("«Сказать»"));
  check("вопрос Аркадию написан и отправлен", said > 0 && path[said + 1]!.startsWith("Аркадий говорит"));
  const back = path.filter((x) => x.startsWith("Аркадий говорит")).length;
  const next = path.findIndex((x) => x.startsWith("Позовите"));
  check("после «Показать кнопку» следующий шаг, обратно к Аркадию не тянем", back === 1 && next > said);
  const strong = first.locator("#lesson strong");
  await first.locator("#lesson").waitFor({ state: "hidden", timeout: 9000 });
  // Дальше подсказки по одной, когда вкладку открыли сами
  await first.locator(".dock [data-t=more]").click();
  await first.locator("#toGuests").click();
  check("на новой вкладке подсказка", (await strong.innerText()) === "Подсказка");
  await first.screenshot({ path: `${shots}/tour-tip.png` });
  await first.locator("#got").click();
  await first.locator(".dock [data-t=home]").click();
  await first.locator(".dock [data-t=more]").click();
  await first.locator("#toGuests").click();
  await wait(500);
  check("и только один раз", await first.locator("#lesson").isHidden());
  await first.reload();
  await wait(1200);
  check("второй раз сам не начинается", await first.locator("#lesson").isHidden());
  // Гость посреди вечера: ему не предлагаем то, что мешает остальным
  const guest = await phone();
  check("гостю короткий туториал", (await card(guest)) === "Шаг 1 из 3");
  await guest.screenshot({ path: `${shots}/tour-guest.png` });
  await guest.locator("#lesson button:last-child").click();
  check("«Пропустить туториал» убирает его", await guest.locator("#lesson").isHidden());
  check("и руку", await guest.locator("#hand").isHidden());
  await guest.locator(".dock [data-t=more]").click();
  await guest.locator("#teach").click();
  await guest.locator("#tour").click();
  check("можно пройти заново", (await card(guest)).startsWith("Кнопка"));
}
async function site() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => check(e.message, false));
  await page.goto(`${base}/`);
  await page.locator("body.live").waitFor();
  const frame = page.frames().find((f) => f.url().endsWith("/remote"))!;
  // Пульт появляется вместе с эфиром, его включили большой кнопкой
  await page.locator("#start").click();
  await frame.locator("#lesson.now").waitFor();
  await page.locator("body.on").waitFor();
  check("на лендинге шесть шагов, эфир уже включён", (await card(frame)) === "Шаг 1 из 6");
  const path = await walk(page, frame, "site");
  if (process.env.STEPS) console.log(path.join("\n"));
  check(`сайт: дошли до конца (${path.length})`, path.at(-1)!.startsWith("Все зашли"));
  const kept = await page.evaluate(() => ["remote", "solo", "room"].some((k) => localStorage.getItem(k)));
  check("вечера гостя не тронуты", !kept);
}
await Promise.all([home(), site(), whole()].map((x) => x.catch((e: Error) => check(e.message.split("\n")[0]!, false))));
await browser.close();
process.exit(failed ? 1 : 0);
