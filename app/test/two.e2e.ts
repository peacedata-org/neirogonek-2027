/** Два телевизора в одном вечере: второй входит по коду с первого и держится вровень.
 *  Запуск: bun run test two */
import { chromium, type Page } from "playwright-core";
import { base, shots } from "./site.ts";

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
  await page.locator("#hello .codes:not(:empty)").waitFor({ timeout: 15_000 });
  return page;
};
const room = (p: Page) => p.evaluate(() => localStorage.getItem("room"));
/** Не дождались: проверка не прошла, но дальше смотрим остальное */
const soon = (what: string, waiting: Promise<unknown>) => waiting.catch(() => check(`не дождались: ${what}`, false));
/** Начинает вечер: Аркадий здоровается сразу после заставки */
async function begin(p: Page) {
  await p.keyboard.press("Enter");
  await soon("приветствие", p.locator("#tv.talk").waitFor({ state: "attached", timeout: 20_000 }));
}
const state = (p: Page) =>
  p.evaluate(() => {
    const v = document.querySelector("video")!;
    return { at: v.currentTime, now: Date.now(), paused: v.paused, rate: v.playbackRate };
  });

async function together() {
  const [a, b] = await Promise.all([screen(), screen()]);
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

  await begin(a);
  const plays = (p: Page, id: string | null) =>
    p.waitForFunction(
      (x) => {
        const v = document.querySelector("video")!;
        return localStorage.getItem("room") === x && !v.paused && v.currentTime > 1;
      },
      id,
      { timeout: 20_000 },
    );
  const first = await room(a);
  await soon("клип на первом экране", plays(a, first));
  for (const d of code.replace(/\s/, "") + pin) await b.keyboard.press(d);
  await soon("клип на втором экране", plays(b, first));
  check("второй телевизор в том же вечере", (await room(a)) === (await room(b)));

  // Второй сверяется с первым раз в пять секунд и между сверками едет с прежней скоростью. Поэтому разница должна
  // продержаться дольше одной сверки, а скорость вернуться к обычной: иначе он просто проезжает мимо
  const HOLD = 6500;
  let g = { gap: Infinity, live: false, rate: 0 };
  let since = 0;
  let held = false;
  let calm = false;
  for (const end = Date.now() + 25_000; !(held && calm) && Date.now() < end; await wait(500)) {
    const [x, y] = await Promise.all([state(a), state(b)]);
    g = { gap: x.at - y.at - (x.now - y.now) / 1000, live: !x.paused && !y.paused, rate: y.rate };
    if (!g.live || Math.abs(g.gap) >= 0.25) since = 0;
    else since ||= Date.now();
    held = !!since && Date.now() - since >= HOLD;
    calm = Math.abs(g.rate - 1) <= 0.05;
  }
  check(`экраны идут вровень: разница ${g.gap.toFixed(2)} с`, held);
  check(`и второй идёт с обычной скоростью: ${g.rate.toFixed(2)}`, calm);

  // Под голосом «Дальше» только обрывает Аркадия, а нам нужна новая песня. Приветствие уже началось: его ждал begin
  for (const p of [a, b]) {
    const quiet = p.locator("#tv:not(.talk):not(.aside)");
    await soon("Аркадий договорил", quiet.waitFor({ state: "attached", timeout: 30_000 }));
  }
  const name = (p: Page) => p.locator("#now b").textContent();
  const before = await name(a);
  await b.keyboard.press("ArrowRight");
  await wait(300);
  await b.keyboard.press("ArrowRight");
  // Название следующей песни стоит на плашке уже после первой стрелки, анонсом. Ждём, когда песня заиграет
  const plate = (p: Page) =>
    p.locator("#now").evaluate((e) => ({
      label: e.querySelector("span")!.textContent,
      song: e.querySelector("b")!.textContent,
    }));
  const both = async () => {
    const [x, y] = await Promise.all([plate(a), plate(b)]);
    return [x, y].every((e) => e.label === "Сейчас играет" && e.song !== before) && x.song === y.song;
  };
  for (const end = Date.now() + 15_000; !(await both()) && Date.now() < end;) await wait(100);
  check("пульт второго телевизора переключает оба", await both());
}

/** «На ТВ»: красная стрелка идёт, а чёрточки на циферблате стоят. Второй экран тут ни при чём, поэтому вечер свой */
async function dial() {
  const p = await screen();
  await begin(p);
  await p.evaluate(() => {
    const ws = new WebSocket(`ws://${location.host}/live?room=${localStorage.getItem("room")}`);
    ws.onopen = () => ws.send(JSON.stringify({ do: { a: "go", x: "tv" } }));
  });
  await soon("циферблат", p.locator("#tv[data-m=tv] #dial").waitFor({ timeout: 10_000 }));
  const look = () =>
    p.evaluate(() => {
      const turn = (e: Element) => Number(/rotate\(([\d.]+)/.exec(e.getAttribute("transform") ?? "")?.[1] ?? -1);
      const e = document.querySelector("#dial")!;
      return { red: turn(e.querySelector("[stroke='#c3222f']")!), third: turn(e.querySelectorAll("path")[2]!) };
    });
  const was = await look();
  await wait(3000);
  const now = await look();
  const went = (now.red - was.red + 360) % 360;
  check(`секундная стрелка идёт: ${went}° за три секунды`, went >= 12 && went <= 24 && now.third === 12);
}

try {
  // Одна часть сорвалась: другую всё равно досматриваем
  for (const x of await Promise.allSettled([together(), dial()]))
    if (x.status === "rejected") check(x.reason instanceof Error ? x.reason.message : String(x.reason), false);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
