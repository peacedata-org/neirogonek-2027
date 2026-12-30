/** «На мандарины»: ползунок, точная сумма, фраза, оплата картой, из кошелька и через СБП, «Спасибо». Денег не трогает: адреса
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
const address = "TXYZabcdefghijkmnopqrstuvwxyz12345";
await Bun.write(
  `${site.data}/tips.txt`,
  `${wallet}\n${link}\nTRON ${address}\nEVM ${address}evm\nBITCOIN ${address}btc\n`,
);
const chrome = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

/** paid: что ушло в ЮMoney последним */
async function visit(options: BrowserContextOptions, path = "/tips") {
  const context = await chrome.newContext({ reducedMotion: "reduce", ...options });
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
  const range = page.locator("#range");
  const saying = page.locator("#saying");
  const heap = () => page.locator(".box .in").count();
  const costs = async (sum: number) =>
    (await total.innerText()) === `${sum} ₽` && (await own.inputValue()) === `${sum}`;
  await own.waitFor();
  check("сразу кило за 200", (await costs(200)) && (await heap()) === 5, await total.innerText());
  check(
    "при двухстах фраза как в поговорке",
    (await saying.innerText()).startsWith("Не имей сто рублей, а имей сто друзей!"),
  );
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${shots}/phone.png`, fullPage: true });

  // Тянем мандарин пальцем до края и обратно
  const box = (await range.boundingBox())!;
  const at = (part: number) => box.x + 30 + (box.width - 60) * part;
  await page.mouse.move(at(0.3), box.y + 30);
  await page.mouse.down();
  await page.mouse.move(at(0.8), box.y + 30, { steps: 8 });
  const some = await heap();
  check("тянем вправо: мандаринов больше", some > 10 && some < 27, some);
  check("ползунок под пальцем не прыгает", (await range.boundingBox())!.y === box.y);
  await page.mouse.move(at(1.2), box.y + 30, { steps: 8 });
  check("до края: пять тысяч и вся гора", (await costs(5000)) && (await heap()) === 27, await total.innerText());
  check("на краю ползунок не прыгает", (await range.boundingBox())!.y === box.y);
  check("фраза выросла", (await saying.innerText()).includes("имей 2500 друзей! Каждый даст по 2 рубля, будет 5000"));
  await page.waitForFunction(() => document.getAnimations().every((x) => x.playState !== "running"));
  await page.screenshot({ path: `${shots}/most.png` });
  await page.mouse.move(at(-0.2), box.y + 30, { steps: 8 });
  await page.mouse.up();
  check(
    "обратно до края: один мандарин за пятьдесят",
    (await costs(50)) && (await heap()) === 1,
    await total.innerText(),
  );

  await own.fill("600");
  check("вписали 600: триста друзей", (await saying.innerText()).startsWith("Не имей 300 рублей, а имей 300 друзей!"));
  const place = Number(await range.inputValue());
  check("ползунок встал на своё место", place > 500 && place < 600, place);
  await page.locator("#more").click();
  check("плюс добавляет два рубля", await costs(602), await total.innerText());
  check("301 друга, а не друзей", (await saying.innerText()).startsWith("Не имей 301 рубля, а имей 301 друга!"));
  await page.locator("#less").click();
  await page.locator("#less").click();
  check("минус убирает", await costs(598), await total.innerText());
  await own.fill("333");
  await own.press("Tab");
  check("нечётное поправили", await costs(334), await total.innerText());
  await own.fill("5");
  await own.press("Tab");
  check("меньше пятидесяти не берём", await costs(50), await total.innerText());
  await own.fill("99999");
  await own.press("Tab");
  check("больше предела карты не берём", await costs(15_000), await total.innerText());
  await own.fill("");
  await own.press("Tab");
  check("пустое поле вернуло прежнюю сумму", await costs(15_000), await total.innerText());

  await own.fill("1000");
  await range.focus();
  await page.keyboard.press("ArrowRight");
  check("стрелка тоже двигает на два рубля", await costs(1002), await total.innerText());
  await page.keyboard.press("ArrowLeft");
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
  check("сумма в запросе одна", seen.paid?.getAll("sum").length === 1, [...(seen.paid ?? [])]);
  check("вернут на «Спасибо»", !!paid.successURL?.endsWith("/tips?spasibo"), paid);
  await own.fill("77");
  await leaves(() => page.locator("[value=PC]").click());
  check(
    "сразу после ввода уходит поправленная сумма, способ «кошелёк»",
    seen.paid?.get("sum") === "78" && seen.paid.get("paymentType") === "PC",
    [...(seen.paid ?? [])],
  );

  await page.locator("#coins > summary").click();
  await page.locator("#coins .qr svg").first().waitFor();
  check("крипта: адрес и QR-код", (await page.locator("#coins code:visible").allInnerTexts()).join() === address);
  const drawn = await page
    .locator("#coins use:visible")
    .evaluateAll((all) => all.map((x) => (x as SVGUseElement).getBBox().width));
  check("знаки монет и сети нарисованы", drawn.length === 12 && drawn.every((x) => x > 0), drawn);
  await page.locator("#coins").screenshot({ path: `${shots}/coins.png` });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.locator("#coins button").first().click();
  await page.locator("#coins button", { hasText: "Скопировано" }).waitFor();
  check("адрес скопирован", (await page.evaluate(() => navigator.clipboard.readText())) === address);

  const sbp = await leaves(() => page.locator(".sbp").click());
  check("СБП ведёт на CloudTips", sbp === link, sbp);
  for (const [net, end] of [
    ["Base", "evm"],
    ["Bitcoin", "btc"],
  ] as const) {
    await page.locator(".nets label", { hasText: net }).click();
    const shown = (await page.locator("#coins section:visible").allInnerTexts()).join();
    check(`сеть ${net}: открыт только её адрес`, shown.startsWith(net) && shown.includes(address + end), shown);
  }
  await context.close();

  // Подсказка: мандарин едет сам, сумма стоит. Тронули плюс или сам ползунок, и она кончилась
  for (const how of ["плюс", "палец"]) {
    const { page, context } = await visit({ ...PHONE, reducedMotion: "no-preference" });
    const range = page.locator("#range");
    await page.waitForFunction(
      () =>
        Number(document.querySelector<HTMLInputElement>("#range")!.value) > 400 &&
        document.querySelectorAll(".box .in").length > 6,
    );
    const [total, own] = [page.locator("#total"), page.locator("#own")];
    check(
      `подсказка, ${how}: сумма прежняя`,
      (await total.innerText()) === "200 ₽" && (await own.inputValue()) === "200",
    );
    await page.screenshot({ path: `${shots}/hint.png` });
    const box = (await range.boundingBox())!;
    if (how === "плюс") await page.locator("#more").click();
    else await page.mouse.click(box.x + 30 + (box.width - 60) * 0.8, box.y + 30);
    const sum = Number(await own.inputValue());
    const want = how === "плюс" ? [202, 202] : [1900, 2100];
    check(`подсказка, ${how}: сумма от гостя`, sum >= want[0]! && sum <= want[1]!, sum);
    check(`подсказка, ${how}: стрелочек нет`, (await page.locator(".hint").count()) === 0);
    // Отпущенный ползунок встаёт на чётные рубли: это меньше единицы из тысячи. Подсказка возит его на 220
    const moved = await range.evaluate(async (e: HTMLInputElement) => {
      const was = Number(e.value);
      for (let i = 0; i < 20; i++) await new Promise(requestAnimationFrame);
      return Math.abs(Number(e.value) - was);
    });
    check(`подсказка, ${how}: ползунок больше не едет сам`, moved < 3, moved);
    await context.close();
  }

  const small = await visit({ ...PHONE, viewport: { width: 320, height: 568 } });
  const over = () => small.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check("на узком телефоне ничего не торчит", (await over()) <= 0, await over());
  await small.page.screenshot({ path: `${shots}/small.png`, fullPage: true });
  await small.context.close();

  const wide = await visit({ viewport: { width: 1280, height: 800 } });
  await wide.page.evaluate(() => document.fonts.ready);
  await wide.page.screenshot({ path: `${shots}/wide.png` });
  const ark = async () => (await wide.page.locator(".hero").boundingBox())!.y;
  const before = await ark();
  await wide.page.locator("#coins > summary").click();
  await wide.page.locator("#coins .qr svg").first().waitFor();
  // Страница сама подъехала: выбранная сеть видна целиком вместе с QR-кодом
  await wide.page.waitForFunction(() => {
    const box = document.querySelector("#coins .qr svg")!.getBoundingClientRect();
    return box.top > 0 && box.bottom < innerHeight;
  });
  check("открыли крипту: Аркадий на месте", Math.abs((await ark()) - before) < 1, [before, await ark()]);
  await wide.context.close();

  // Без скрипта: сломался или не дошёл
  const plain = await visit({ ...PHONE, javaScriptEnabled: false });
  check(
    "без скрипта точного поля нет, ползунок есть",
    (await plain.page.locator("#own").isHidden()) && (await plain.page.locator("#range").isVisible()),
  );
  await plain.leaves(() => plain.page.locator("[value=AC]").click());
  check("без скрипта сумму шлёт ползунок", plain.seen.paid?.get("sum") === "200", [...(plain.seen.paid ?? [])]);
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
