/** ОК, нажатое раньше, чем страница телевизора ожила, не пропадает и не срабатывает дважды.
 *  Запуск: bun run test early */
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import type { FromServer, View } from "../shared.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const base = `http://127.0.0.1:${PORT}`;
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
const data = mkdtempSync(`${tmpdir()}/early-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
for (let i = 0; i < 200 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(50);
// Звук без нажатия запрещён, как в жизни: раннее нажатие должно его открыть
const chrome = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });

/** Чего страница ждёт в миг нажатия: своего кода или первого ответа сервера */
type Slow = "code" | "answer";
async function visit(slow: Slow, room = "") {
  const c = await chrome.newContext({ viewport: { width: 1280, height: 720 } });
  await c.addInitScript((id) => {
    localStorage.setItem("taught", "1");
    if (id) localStorage.setItem("room", id);
  }, room);
  await c.route("**/evening", (r) => r.fulfill({ json: { room: null, seen: false } }));
  let free = () => {};
  const gate = new Promise<void>((ok) => (free = ok));
  let view: View | null = null;
  const oks: unknown[] = [];
  if (slow === "code") await c.route(/\/assets\/index-.*\.js$/, async (r) => (await gate, r.continue()));
  await c.routeWebSocket(/\/live/, (ws) => {
    const up = ws.connectToServer();
    ws.onMessage((m) => {
      if ((JSON.parse(String(m)) as { do?: { a: string } }).do?.a === "ok") oks.push(m);
      up.send(m);
    });
    up.onMessage(async (m) => {
      if (slow === "answer") await gate;
      const x = JSON.parse(String(m)) as FromServer;
      if (x.type === "state") view = x;
      ws.send(m);
    });
  });
  const page = await c.newPage();
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  await page.goto(`${base}/tv`, { waitUntil: "commit" });
  // Картинка есть, guard.ts пришёл. Доски с кнопкой до ответа сервера нет, но ОК по привычке жмут и без неё
  await page.waitForFunction(() => performance.getEntriesByType("resource").some((x) => x.name.includes("/guard-")));
  await page.waitForTimeout(slow === "code" ? 300 : 900);
  return { c, page, free, oks, view: () => view as View | null };
}
async function soon(what: () => boolean | Promise<boolean>, ms = 12_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await what()) return true;
  return false;
}
const plays = (page: Page) => async () =>
  page.evaluate(() => {
    const v = document.querySelector("video")!;
    return !v.paused && !v.muted && v.currentTime > 0.3 && !document.getElementById("warn")!.innerText;
  });

/** after: что делают с кнопкой, когда ответ уже пришёл */
async function starts(
  what: string,
  slow: Slow,
  press: (page: Page) => Promise<void>,
  after?: (page: Page) => Promise<void>,
) {
  const x = await visit(slow);
  await press(x.page);
  await x.page.waitForTimeout(300);
  check(`${what}: сервер ещё ничего не слышал`, !x.oks.length && !x.view()?.on, x.oks);
  x.free();
  await after?.(x.page);
  check(`${what}: вечер начался`, await soon(() => !!x.view()?.on), x.view()?.on);
  check(`${what}: песня идёт со звуком`, await soon(plays(x.page)), await x.page.locator("#warn").innerText());
  check(`${what}: один раз, не на паузе`, x.oks.length === 1 && !x.view()!.paused, [x.oks, x.view()!.paused]);
  await x.c.close();
}
/** Нажали то, что вечер не начинает */
async function rests(what: string, slow: Slow, press: (page: Page) => Promise<void>) {
  const x = await visit(slow);
  await press(x.page);
  x.free();
  await soon(() => !!x.view());
  await x.page.waitForTimeout(1500);
  check(`${what}: вечер сам не начался`, !!x.view() && !x.view()!.on && !x.oks.length, x.oks);
  await x.c.close();
}
/** Вечер уже идёт, страницу открыли заново: ОК по привычке не ставит его на паузу */
async function running() {
  const room = "early-evening-01";
  const first = await visit("answer", room);
  first.free();
  await soon(() => !!first.view());
  await first.page.keyboard.press("Enter");
  await soon(() => !!first.view()?.on);
  // Обе ничего не меняют, поэтому открываем их разом
  const again = async (slow: Slow) => {
    const x = await visit(slow, room);
    await x.page.keyboard.press("Enter");
    x.free();
    await soon(() => !!x.view());
    await x.page.waitForTimeout(1500);
    check(`вечер уже шёл (${slow}): не на паузе`, x.view()!.on && !x.view()!.paused && !x.oks.length, x.oks);
    await x.c.close();
  };
  await Promise.all([again("code"), again("answer")]);
  await first.c.close();
}
const enter = (page: Page) => page.keyboard.press("Enter");
/** Держат ОК: телевизор шлёт одно нажатие за другим */
const hold = async (page: Page) => {
  for (let i = 0; i < 20; i++) {
    await page.keyboard.down("Enter");
    await page.waitForTimeout(50);
  }
};
const letGo = async (page: Page) => (await hold(page), page.keyboard.up("Enter"));
/** Набирали код, передумали и закрыли: ОК внутри доски был не про вечер */
const pad = async (page: Page) => {
  await page.locator("#enter").click();
  await enter(page);
  await page.keyboard.press("Escape");
};
const twice = async (page: Page) => {
  await enter(page);
  await page.mouse.click(300, 300);
  await enter(page);
};
const all = () =>
  Promise.all([
    starts("ОК до кода", "code", enter),
    starts("ОК до ответа", "answer", enter),
    starts("ОК задолго до ответа", "answer", async (p) => (await enter(p), p.waitForTimeout(1500))),
    starts("щелчок TV Bro до кода", "code", (p) => p.mouse.click(960, 160)),
    starts("щелчок TV Bro до ответа", "answer", (p) => p.mouse.click(960, 160)),
    starts("три нажатия подряд", "answer", twice),
    starts("держат ОК, ждём ответа", "answer", hold, letGo),
    starts("держат ОК, ждём кода", "code", hold, letGo),
  ]);
try {
  // Все вкладки разом компьютеру тяжелы: вечера начинаем после коротких частей, а долгие идут рядом с ними
  const short = Promise.all([
    rests("ничего не нажали", "code", async () => {}),
    rests("стрелка", "answer", (p) => p.keyboard.press("ArrowRight")),
    rests("набор кода", "answer", pad),
  ]);
  await Promise.all([
    // Звук к этому времени TV Bro уже не пустит
    rests("нажали слишком давно", "code", async (p) => (await enter(p), p.waitForTimeout(4200))),
    running(),
    short.then(all),
  ]);
} finally {
  await chrome.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
