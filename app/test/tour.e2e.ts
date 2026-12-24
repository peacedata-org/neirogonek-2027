/** Туториал: робот нажимает только то, на что показывает рука, и должен дойти до конца. На пульте и на лендинге.
 *  Запуск: bun test/tour.e2e.ts http://адрес [папка для снимков] */
import { chromium, type Frame, type Page } from "playwright-core";

const [base = "http://127.0.0.1:2077", shots = "/tmp/shots"] = process.argv.slice(2);
let failed = 0;
const check = (what: string, ok: boolean) => {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
};
const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"];
const browser = await chromium.launch({ channel: "chrome", args });
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Идёт за рукой. Возвращает тексты шагов */
async function walk(page: Page, at: Page | Frame, snap: string) {
  const path: string[] = [];
  const end = Date.now() + 60_000;
  while (Date.now() < end) {
    const text = (await at.locator("#lesson b").innerText()).trim();
    if (text.startsWith("Теперь вечер")) return path;
    if (path.at(-1) !== text) {
      path.push(text);
      if ([1, 7, 21].includes(path.length) || /Аркади[йя]/.test(text))
        await page.screenshot({ path: `${shots}/tour-${snap}-${path.length}.png` });
    }
    // Карточка под ответом: идём к кнопке, а после неё дальше, не обратно к Аркадию
    if (text.startsWith("Аркадий говорит")) {
      await at.locator("#aid button").click();
      await wait(300);
      continue;
    }
    const got = at.locator("#got");
    if ((await got.isVisible()) && !text.includes("«Сказать»")) {
      await got.click();
      await wait(300);
      continue;
    }
    const aim = at.locator(".aim");
    if (!(await aim.count())) {
      await wait(150);
      continue;
    }
    if (text.startsWith("Ведите")) {
      await aim.evaluate((e: HTMLInputElement) => {
        e.value = String(Number(e.value) - 10);
        for (const x of ["input", "change"]) e.dispatchEvent(new Event(x, { bubbles: true }));
      });
    } else if (text.startsWith("Подержите")) {
      const b = (await aim.boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await wait(1300);
      await page.mouse.up();
    } else {
      await aim.click({ timeout: 4000 });
      if (text.startsWith("▶ два")) await aim.click({ timeout: 4000 });
    }
    await wait(500);
  }
  console.log("застрял на:", path.at(-1));
  return path;
}

async function home() {
  const tv = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await tv.goto(`${base}/tv?new`);
  await tv.locator("#tiles .tile").first().waitFor({ state: "attached" });
  const link = `${base}/remote#${await tv.evaluate(() => localStorage.getItem("room"))}`;
  const phone = async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 } });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => check(e.message, false));
    await page.goto(link);
    await page.locator("#lesson").waitFor();
    return page;
  };
  const first = await phone();
  const path = await walk(first, first, "phone");
  check(`пульт: пройдены все кнопки (${path.length})`, path.length >= 31);
  const said = path.findIndex((x) => x.includes("«Сказать»"));
  check("вопрос Аркадию написан и отправлен", said > 0 && path[said + 1]!.startsWith("Аркадий говорит"));
  const back = path.filter((x) => x.startsWith("Аркадий говорит")).length;
  const next = path.findIndex((x) => x.startsWith("Ведите"));
  check("после «Показать кнопку» сразу следующий шаг", back === 1 && next > said && next <= said + 4);
  await first.reload();
  await wait(1200);
  check("второй раз сам не начинается", await first.locator("#lesson").isHidden());
  // Гость посреди вечера: ему не предлагаем то, что мешает остальным
  const guest = await phone();
  check("гостю короткий туториал", (await guest.locator("#lesson strong").innerText()) === "Кнопка 1 из 11");
  await guest.screenshot({ path: `${shots}/tour-guest.png` });
  await guest.locator("#lesson button:last-child").click();
  check("«Пропустить туториал» убирает его", await guest.locator("#lesson").isHidden());
  check("и руку", await guest.locator("#hand").isHidden());
  await guest.locator(".dock [data-t=more]").click();
  await guest.locator("#teach").click();
  await guest.locator("#tour").click();
  check("можно пройти заново", (await guest.locator("#lesson strong").innerText()).startsWith("Кнопка"));
}
async function site() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => check(e.message, false));
  await page.goto(`${base}/`);
  await page.locator("body.live").waitFor();
  const frame = page.frames().find((f) => f.url().endsWith("/remote"))!;
  // Пульт появляется вместе с эфиром, поэтому первый шаг, «Начинаем эфир», уже сделан большой кнопкой
  await page.locator("#start").click();
  await frame.locator("#lesson.now").waitFor();
  const path = await walk(page, frame, "site");
  check(`сайт: пройдены все кнопки (${path.length})`, path.length >= 24);
  check("память гостя не тронута", (await page.evaluate(() => localStorage.getItem("taught"))) === null);
}
await Promise.all([home(), site()].map((x) => x.catch((e: Error) => check(e.message.split("\n")[0]!, false))));
await browser.close();
process.exit(failed ? 1 : 0);
