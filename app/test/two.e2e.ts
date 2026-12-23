/** Два телевизора в одном вечере: второй входит по коду с первого и держится вровень.
 *  Запуск: bun test/two.e2e.ts http://адрес [папка для снимков] */
import { chromium, type Page } from "playwright-core";

const [base = "http://127.0.0.1:2077", shots = "/tmp/shots"] = process.argv.slice(2);
let failed = 0;
const check = (what: string, ok: boolean) => {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
};
const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"];
const browser = await chromium.launch({ channel: "chrome", args });
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const screen = async () => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on("pageerror", (e) => check(e.message, false));
  await page.goto(`${base}/tv?new`);
  await wait(1200);
  return page;
};
const [a, b] = [await screen(), await screen()];
const room = (p: Page) => p.evaluate(() => localStorage.getItem("room"));
const words = await a.locator("#hello .codes").innerText();
await a.screenshot({ path: `${shots}/two-start.png` });
const [, code = "", pin = ""] = /Код (\d{3}\s\d{3}), пароль\s(\d{4})/.exec(words) ?? [];
check("код и пароль видны рядом с QR", !!pin);

const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
await phone.addInitScript(() => localStorage.setItem("taught", "1"));
await phone.goto(`${base}/remote`);
await phone.locator("#off form input").first().fill(code);
await phone.locator("#off form input").last().fill(pin);
await phone.locator("#off form button").click();
await a.locator("#hello.ready").waitFor({ timeout: 8000 });
check("телефон без камеры вошёл по коду с экрана", true);

await a.keyboard.press("Enter");
await wait(9000);
for (const d of code.replace(/\s/, "") + pin) await b.keyboard.press(d);
await b.waitForTimeout(3000);
check("второй телевизор в том же вечере", (await room(a)) === (await room(b)));
const state = (p: Page) =>
  p.evaluate(() => {
    const v = document.querySelector("video")!;
    return { src: v.currentSrc || v.src, at: v.currentTime, now: Date.now(), paused: v.paused };
  });
await wait(17_000);
const gap = async () => {
  const [x, y] = await Promise.all([state(a), state(b)]);
  return { gap: x.at - y.at - (x.now - y.now) / 1000, live: !x.paused && !y.paused };
};
const g = await gap();
check(`экраны идут вровень: разница ${g.gap.toFixed(2)} с`, g.live && Math.abs(g.gap) < 0.25);
const n = () => a.locator("#now b").textContent();
const before = await n();
await b.keyboard.press("ArrowRight");
await wait(300);
await b.keyboard.press("ArrowRight");
await wait(2500);
check(
  "пульт второго телевизора переключает оба",
  (await n()) !== before && (await n()) === (await b.locator("#now b").textContent()),
);
// «На ТВ»: красная стрелка идёт, а чёрточки на циферблате стоят
await a.evaluate(() => {
  const ws = new WebSocket(`ws://${location.host}/live?room=${localStorage.getItem("room")}`);
  ws.onopen = () => ws.send(JSON.stringify({ do: { a: "go", x: "tv" } }));
});
await wait(1500);
const dial = () =>
  a.evaluate(() => {
    const turn = (e: Element) => Number(/rotate\(([\d.]+)/.exec(e.getAttribute("transform") ?? "")?.[1] ?? -1);
    const e = document.querySelector("#dial")!;
    return { red: turn(e.querySelector("[stroke='#c3222f']")!), third: turn(e.querySelectorAll("path")[2]!) };
  });
const was = await dial();
await wait(3000);
const now = await dial();
const went = (now.red - was.red + 360) % 360;
check(`секундная стрелка идёт: ${went}° за три секунды`, went >= 12 && went <= 24 && now.third === 12);
await browser.close();
process.exit(failed ? 1 : 0);
