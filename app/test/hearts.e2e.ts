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
  await tv.locator("#tiles .tile").first().waitFor({ state: "attached" });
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
  /** Ждёт, пока начало очереди станет таким на обоих телефонах: свой рисует нажатие сам, ещё до ответа сервера.
   *  Потом даёт строкам доехать: касания в это время не считаются, а отказ сервера вернул бы прежний порядок */
  const settled = async (want: string[], more: () => Promise<boolean> = async () => true) => {
    const same = async (p: Page) => (await ids(p)).slice(0, want.length).join() === want.join();
    const end = Date.now() + 6000;
    while (!((await same(phone)) && (await same(other)) && (await more()))) {
      if (Date.now() > end) {
        check(`очередь стала такой на обоих телефонах: ${want.join()}`, false);
        break;
      }
      await phone.waitForTimeout(50);
    }
    await phone.waitForTimeout(550);
  };
  await phone.locator("#start").click();
  for (const p of [phone, other]) {
    await p.locator(".dock [data-t=music]").click();
    await p.locator("#list .row").first().waitFor();
  }
  await phone.locator("#list").scrollIntoViewIfNeeded();
  await phone.waitForTimeout(600);

  const was = await ids(phone);
  await phone.locator("#list .row .heart").nth(5).tap();
  await settled([was[0]!, was[5]!, was[1]!], async () => (await pressed(other, 1)) === "true");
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
  /** Без want ничего случиться не должно, поэтому ждём просто так */
  const swipe = async (k: number, by: number, { down = 0, shot = "", want = [] as string[] } = {}) => {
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
    if (want.length) await settled(want);
    else await phone.waitForTimeout(700);
  };
  const [on, a, b, c, d, e] = (await ids(phone)) as [string, string, string, string, string, string];
  await swipe(2, -160, { shot: "hearts-swipe", want: [on, a, c, d] });
  check("свайп влево уносит песню", !(await ids(phone)).includes(b) && (await ids(phone))[2] === c);
  check("нажатием он не считается", !(await phone.locator("#list .row.q").count()));
  await phone.screenshot({ path: `${shots}/hearts-undo.png` });
  await phone.locator("#strip button").tap();
  await settled([on, a, b, c, d]);
  check("«Вернуть» ставит на место", (await ids(phone)).slice(1, 4).join() === [a, b, c].join());
  await swipe(3, 170, { want: [on, a, b, d, e] });
  check("вправо тоже", !(await ids(phone)).includes(c));
  const same = await ids(phone);
  await swipe(2, 50);
  check("чуть потянули: осталась", (await ids(phone)).join() === same.join());
  await swipe(0, -170);
  check("ту, что играет, не унести", (await ids(phone))[0] === same[0]);
  const top = await phone.evaluate(() => scrollY);
  await swipe(3, 6, { down: -220 });
  check(
    "вверх список листается",
    (await phone.evaluate(() => scrollY)) > top + 80 && (await ids(phone)).join() === same.join(),
  );
  check("вбок страница не едет", (await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  await other.locator("#list").scrollIntoViewIfNeeded();
  await other.screenshot({ path: `${shots}/hearts-light.png` });

  await other.locator("#list .row").nth(2).scrollIntoViewIfNeeded();
  const row = (await other.locator("#list .row").nth(2).boundingBox())!;
  const list = await ids(other);
  const gone = list[2]!;
  await other.mouse.move(row.x + 200, row.y + 20);
  await other.mouse.down();
  await other.mouse.move(row.x + 60, row.y + 22, { steps: 8 });
  await other.mouse.up();
  await settled([...list.slice(0, 2), ...list.slice(3, 5)]);
  check("мышью тоже", !(await ids(other)).includes(gone));
  check("и это не заказ", !(await phone.locator("#list .row.q").count()));
} catch (e) {
  check(e instanceof Error ? e.message : String(e), false);
}
await browser.close();
process.exit(failed ? 1 : 0);
