/** Сердечки и свайп в «Очереди», пальцем и мышью. Запуск: bun run test hearts */
import { chromium, type Page } from "playwright-core";
import { base, shots } from "./site.ts";

let failed = 0;
const check = (what: string, ok: boolean) => {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
};
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const ids = (p: Page) =>
  p.evaluate(() => [...document.querySelectorAll<HTMLElement>("#list .row")].map((e) => e.dataset.id!));
const pressed = (p: Page, k: number) => p.locator("#list .row .heart").nth(k).getAttribute("aria-pressed");
try {
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto(`${base}/tv?new`);
  await tv.waitForTimeout(1200);
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  const open = async (dark: boolean) => {
    const c = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
      colorScheme: dark ? "dark" : "light",
    });
    await c.addInitScript(() => localStorage.setItem("taught", "1"));
    const p = await c.newPage();
    p.on("pageerror", (e) => check(e.message, false));
    await p.goto(`${base}/remote#${room}`);
    return p;
  };
  const phone = await open(true);
  const other = await open(false);
  await phone.locator("#start").click();
  for (const p of [phone, other]) await p.locator(".dock [data-t=music]").click();
  await phone.locator("#list").scrollIntoViewIfNeeded();
  await phone.waitForTimeout(600);

  const was = await ids(phone);
  await phone.locator("#list .row .heart").nth(5).tap();
  await phone.waitForTimeout(900);
  const now = await ids(phone);
  check("сердечко поднимает песню к самому началу", now[1] === was[5] && now[2] === was[1]);
  check("оно горит на обоих телефонах", (await pressed(phone, 1)) === "true" && (await pressed(other, 1)) === "true");
  await phone.locator("#list .row .heart").first().tap();
  await phone.waitForTimeout(400);
  check(
    "ту, что играет, тоже можно отметить",
    (await pressed(phone, 0)) === "true" && (await ids(phone))[0] === now[0],
  );

  const touch = await phone.context().newCDPSession(phone);
  const swipe = async (k: number, by: number, down = 0, shot = "") => {
    const row = phone.locator("#list .row").nth(k);
    await row.scrollIntoViewIfNeeded();
    const box = (await row.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const send = (type: "touchStart" | "touchMove" | "touchEnd", s: number) =>
      touch.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x: x + by * s, y: y + down * s }],
      });
    await send("touchStart", 0);
    for (let s = 1; s <= 10; s++) {
      await send("touchMove", s / 10);
      await phone.waitForTimeout(16);
    }
    if (shot) await phone.screenshot({ path: `${shots}/${shot}.png` });
    await send("touchEnd", 1);
    await phone.waitForTimeout(900);
  };
  const [, a, b, c] = (await ids(phone)) as [string, string, string, string];
  await swipe(2, -160, 0, "hearts-swipe");
  check("свайп влево уносит песню", !(await ids(phone)).includes(b) && (await ids(phone))[2] === c);
  check("нажатием он не считается", !(await phone.locator("#list .row.q").count()));
  await phone.screenshot({ path: `${shots}/hearts-undo.png` });
  await phone.locator("#strip button").tap();
  await phone.waitForTimeout(900);
  check("«Вернуть» ставит на место", (await ids(phone)).slice(1, 4).join() === [a, b, c].join());
  await swipe(3, 170);
  check("вправо тоже", !(await ids(phone)).includes(c));
  const same = await ids(phone);
  await swipe(2, 50);
  check("чуть потянули: осталась", (await ids(phone)).join() === same.join());
  await swipe(0, -170);
  check("ту, что играет, не унести", (await ids(phone))[0] === same[0]);
  const top = await phone.evaluate(() => scrollY);
  await swipe(3, 6, -220);
  check(
    "вверх список листается",
    (await phone.evaluate(() => scrollY)) > top + 80 && (await ids(phone)).join() === same.join(),
  );
  check("вбок страница не едет", (await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  await other.locator("#list").scrollIntoViewIfNeeded();
  await other.screenshot({ path: `${shots}/hearts-light.png` });

  await other.locator("#list .row").nth(2).scrollIntoViewIfNeeded();
  const row = (await other.locator("#list .row").nth(2).boundingBox())!;
  const gone = (await ids(other))[2]!;
  await other.mouse.move(row.x + 200, row.y + 20);
  await other.mouse.down();
  await other.mouse.move(row.x + 60, row.y + 22, { steps: 8 });
  await other.mouse.up();
  await other.waitForTimeout(900);
  check("мышью тоже", !(await ids(other)).includes(gone));
  check("и это не заказ", !(await phone.locator("#list .row.q").count()));
  await phone.locator("#lists [data-l=all]").click();
  await phone.locator("#list .row").nth(2).locator("button").first().tap();
  await phone.waitForTimeout(500);
  const ordered = phone.locator("#list .row.q");
  check("нажатие на песню по-прежнему заказывает", (await ordered.count()) === 1);
  await phone.screenshot({ path: `${shots}/order.png` });
  const cancel = async (p: Page, how: "tap" | "click") => {
    // В списках свой заказ отменяет второе нажатие, в «Очереди» любой заказ снимает крестик
    const own = await p.locator("#lists [data-l=all][aria-selected=true]").count();
    await p
      .locator(own ? "#list .row.q button" : "#list .row.q .side")
      .first()
      [how]();
    await p.waitForTimeout(500);
    return !(await p.locator("#list .row.q").count());
  };
  await phone.waitForTimeout(300);
  check("второе нажатие отменяет заказ", await cancel(phone, "tap"));
  await phone.screenshot({ path: `${shots}/order-off.png` });
  await phone.waitForTimeout(300);
  const song = phone.locator("#list .row").nth(4).locator("button").first();
  await song.tap();
  await phone.waitForTimeout(250);
  await song.tap();
  await phone.waitForTimeout(500);
  check("быстрое двойное нажатие это один заказ", (await ordered.count()) === 1);
  check("крестик в «Очереди» снимает его и с другого телефона", await cancel(other, "click"));
  check("и на первом он пропал", !(await ordered.count()));
} catch (e) {
  check(e instanceof Error ? e.message : String(e), false);
}
await browser.close();
process.exit(failed ? 1 : 0);
