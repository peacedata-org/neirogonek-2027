/** «На мандарины»: готовая и своя сумма, оплата картой, из кошелька и через СБП, «Спасибо». Денег не трогает: адреса
 *  ЮMoney и CloudTips подменены. Запуск: bun run test tips */
import { mkdirSync } from "node:fs";
import { type BrowserContextOptions, chromium } from "playwright-core";
import { served } from "./served.ts";

const shots = process.argv[2] ?? "/tmp/shots";
mkdirSync(shots, { recursive: true });
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}

const wallet = "4100100000000000";
const link = "https://pay.cloudtips.ru/p/abc123";
const site = await served();
await Bun.write(`${site.data}/tips.txt`, `${wallet}\n${link}\n`);
const chrome = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

/** paid: что ушло в ЮMoney последним */
async function visit(options: BrowserContextOptions, path = "/tips") {
  const context = await chrome.newContext(options);
  const seen = { paid: null as URLSearchParams | null };
  await context.route("https://yoomoney.ru/**", async (r) => {
    seen.paid = new URLSearchParams(r.request().postData() ?? "");
    await r.fulfill({ contentType: "text/html", body: "ЮMoney" });
  });
  await context.route("https://pay.cloudtips.ru/**", (r) => r.fulfill({ contentType: "text/html", body: "CloudTips" }));
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  await page.goto(site.base + path);
  /** Оплата открывается отдельной вкладкой. Ждём её адрес и закрываем */
  const leaves = async (press: () => Promise<unknown>) => {
    const [tab] = await Promise.all([context.waitForEvent("page"), press()]);
    await tab.waitForURL(/^https:/);
    const url = tab.url();
    await tab.close();
    return url;
  };
  return { context, page, seen, leaves };
}

try {
  const { context, page, seen, leaves } = await visit(PHONE);
  const card = page.locator("[value=AC]");
  const own = page.locator("#own");
  const total = page.locator("#total");
  const pick = (name: string) => page.locator(".pick").filter({ hasText: name });
  await own.waitFor();
  check("сразу выбрано кило", (await total.innerText()) === "200 ₽", await total.innerText());
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${shots}/phone.png`, fullPage: true });

  await pick("Ящик").click();
  check("сумма на кнопке идёт за выбором", (await total.innerText()) === "1000 ₽", await total.innerText());
  const till = await leaves(() => card.click());
  check(
    "оплата в отдельной вкладке, страница на месте",
    till.startsWith("https://yoomoney.ru/") && page.url() === `${site.base}/tips`,
    till,
  );
  const paid = Object.fromEntries(seen.paid ?? []);
  check(
    "в ЮMoney ушли кошелёк, сумма и способ",
    paid.receiver === wallet && paid.sum === "1000" && paid.paymentType === "AC" && paid["quickpay-form"] === "button",
    paid,
  );
  check("вернут на «Спасибо»", !!paid.successURL?.endsWith("/tips?spasibo"), paid);

  await own.fill("5");
  await card.click();
  check(
    "меньше десяти рублей не берём",
    (await own.evaluate((e: HTMLInputElement) => !e.validity.valid)) && context.pages().length === 1,
  );
  await own.fill("333");
  check("своя сумма видна на кнопке", (await total.innerText()) === "333 ₽", await total.innerText());
  await page.screenshot({ path: `${shots}/own.png`, fullPage: true });
  await leaves(() => page.locator("[value=PC]").click());
  check(
    "своя сумма уходит, способ «кошелёк»",
    seen.paid?.get("sum") === "333" && seen.paid.get("paymentType") === "PC" && seen.paid.getAll("sum").length === 1,
    [...(seen.paid ?? [])],
  );

  await page.goto(`${site.base}/tips`);
  await own.fill("5");
  await pick("Мандарин").click();
  check("выбрали готовую: своя стирается", (await own.inputValue()) === "");
  await leaves(() => card.click());
  check("забытое число не мешает", seen.paid?.get("sum") === "50", [...(seen.paid ?? [])]);

  await page.goto(`${site.base}/tips`);
  await page.locator("[value='200']").focus();
  await page.keyboard.press("ArrowRight");
  check("стрелка выбирает ящик", (await total.innerText()) === "1000 ₽", await total.innerText());
  await page.keyboard.press("ArrowRight");
  check("стрелка не попадает на пустую сумму", (await total.innerText()) === "50 ₽", await total.innerText());
  await page.keyboard.press("Tab");
  check("Tab дошёл до своей суммы", await own.evaluate((e) => e === document.activeElement));
  await page.keyboard.press("Tab");
  await leaves(() => page.keyboard.press("Enter"));
  check("мимо своей суммы прошли, готовая осталась", seen.paid?.get("sum") === "50", [...(seen.paid ?? [])]);

  await page.goto(`${site.base}/tips`);
  const sbp = await leaves(() => page.locator(".sbp").click());
  check("СБП ведёт на CloudTips", sbp === link, sbp);
  await context.close();

  const small = await visit({ ...PHONE, viewport: { width: 320, height: 568 } });
  const over = () => small.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check("на узком телефоне ничего не торчит", (await over()) <= 0, await over());
  await small.page.screenshot({ path: `${shots}/small.png`, fullPage: true });
  await small.context.close();

  const wide = await visit({ viewport: { width: 1280, height: 800 } });
  await wide.page.evaluate(() => document.fonts.ready);
  await wide.page.screenshot({ path: `${shots}/wide.png` });
  await wide.context.close();

  // Без скрипта: сломался или не дошёл
  const plain = await visit({ ...PHONE, javaScriptEnabled: false });
  check("без скрипта поля для своей суммы нет", await plain.page.locator("#own").isHidden());
  await plain.leaves(() => plain.page.locator("[value=AC]").click());
  check("без скрипта готовая сумма уходит", plain.seen.paid?.get("sum") === "200", [...(plain.seen.paid ?? [])]);
  await plain.context.close();

  const done = await visit(PHONE, "/tips?spasibo");
  check("после оплаты спасибо, а не снова просьба", await done.page.locator("#thanks").isVisible());
  check("формы там нет", !(await done.page.locator("form").count()));
  await done.page.evaluate(() => document.fonts.ready);
  await done.page.screenshot({ path: `${shots}/thanks.png`, fullPage: true });
  await done.context.close();

  // На лендинге может идти эфир: он остаётся в своей вкладке
  for (const [name, size] of Object.entries({ phone: PHONE, wide: { viewport: { width: 1280, height: 800 } } })) {
    const hello = await visit(size, "/");
    const treat = hello.page.locator("#mandarin");
    await treat.locator("a").scrollIntoViewIfNeeded();
    await hello.page.waitForFunction(() => document.querySelector<HTMLImageElement>("#mandarin img")!.naturalWidth > 0);
    await treat.screenshot({ path: `${shots}/hello-${name}.png` });
    const [tab] = await Promise.all([hello.context.waitForEvent("page"), treat.locator("a").click()]);
    await tab.waitForLoadState();
    check(`лендинг, ${name}: «Угостить» открывает /tips рядом`, tab.url() === `${site.base}/tips`, tab.url());
    check(`лендинг, ${name}: сам на месте`, new URL(hello.page.url()).pathname === "/", hello.page.url());
    await hello.context.close();
  }
} finally {
  await chrome.close();
  await site.stop();
}
console.log(failed ? `Не сошлось: ${failed}` : "Всё сошлось");
process.exit(failed ? 1 : 0);
