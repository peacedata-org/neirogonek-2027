/** Клипы не открываются: очередь песен цела, есть кнопка «Включить снова», эфир возвращается сам, причина в журнале.
 *  Запуск: bun run test stall.
 *  WEBKIT: путь к WebKit, тогда телефон проверяем в нём */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { type Browser, chromium, type Page, webkit } from "playwright-core";
import type { FromServer, State, View } from "../shared.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const KEY = "proverka-klipov-0123456789";
const PHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const TV = "Mozilla/5.0 (Linux; Android 9; MiTV) AppleWebKit/537.36 Chrome/79.0.0.0 Safari/537.36";
const base = `http://127.0.0.1:${PORT}`;
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}

const data = mkdtempSync(`${tmpdir()}/stall-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
const env = {
  ...process.env,
  SHOW_DATA: data,
  SHOW_PORT: String(PORT),
  ADMIN_KEY: KEY,
  VOICE_URL: "http://127.0.0.1:9",
};
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });

type Saved = State & { i: number; n: number; on: boolean; order: string[] };
/** good: клипы идут. lost: связи нет. junk: сервер отвечает, но это не видео. first: битый только первый клип вечера.
 *  only: идёт только первый, в запас ничего не скачать. rotten: у первого клипа с этого адреса испорчены байты */
type Net = "good" | "lost" | "junk" | "first" | "only" | "rotten";
/** Где в файле начинаются кадры и звук. Перед ними заголовок, у длинных песен он больше 300 КБ */
async function mdat(file: Blob) {
  for (let at = 0; at < file.size;) {
    const box = Buffer.from(await file.slice(at, at + 8).arrayBuffer());
    if (box.toString("latin1", 4) === "mdat") return at;
    at += Math.max(box.readUInt32BE(0), 8);
  }
  throw new Error("В клипе нет mdat");
}
/** Клип с сервера: первые секунды целы, дальше одни нули. Отдаём кусками, целый клип через проверку ехал бы долго */
async function rot(id: string, range = "bytes=0-") {
  const file = Bun.file(`${REAL}/clips/${id}.mp4`);
  const from = Number(/=(\d+)/.exec(range)?.[1] ?? 0);
  const body = Buffer.from(await file.slice(from, from + 1e6).arrayBuffer());
  const bad = (await mdat(file)) + 600_000 - from;
  if (bad < body.length) body.fill(0, Math.max(0, bad));
  const headers = { "Content-Range": `bytes ${from}-${from + body.length - 1}/${file.size}`, "Accept-Ranges": "bytes" };
  return { status: 206, contentType: "video/mp4", headers, body };
}
/** full: клип приезжает целиком, а сложить его в запас браузеру негде, и blob() срывается */
async function visit(browser: Browser, path: string, userAgent: string, start: Net, phone = false, full = false) {
  const more = phone ? { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true } : {};
  const c = await browser.newContext({ userAgent, viewport: { width: 1280, height: 720 }, ...more });
  // Проверка притворяется гостем, иначе её не считают
  await c.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => false });
    localStorage.setItem("taught", "1");
  });
  if (full)
    await c.addInitScript(() => {
      Response.prototype.blob = async function () {
        await this.arrayBuffer();
        throw new TypeError("Failed to fetch");
      };
    });
  const it = {
    net: start,
    asked: [] as string[],
    fails: [] as { clip?: string; sec?: number; fail?: string }[],
    reached: false,
    /** Запросы первого клипа при rotten. true: с нового адреса */
    tries: [] as boolean[],
  };
  await c.route(/\/clip\/[\w-]{11}/, async (r) => {
    const id = /clip\/([\w-]{11})/.exec(r.request().url())![1]!;
    if (!it.asked.includes(id)) it.asked.push(id);
    if (r.request().headers().range === "bytes=0-1") it.reached = true;
    if (it.net === "lost" || (it.net === "only" && it.asked[0] !== id)) return r.abort();
    if (it.net === "junk" || (it.net === "first" && it.asked[0] === id))
      return r.fulfill({
        status: 206,
        contentType: "video/mp4",
        headers: { "Content-Range": "bytes 0-8/9" },
        body: "not video",
      });
    if (it.net === "rotten" && it.asked[0] === id && r.request().resourceType() === "media") {
      const again = r.request().url().includes("again=");
      it.tries.push(again);
      if (!again) return r.fulfill(await rot(id, r.request().headers().range));
    }
    return r.continue();
  });
  const page = await c.newPage();
  page.on("request", (r) => {
    const said = r.url().endsWith("/beat") ? JSON.parse(r.postData() ?? "{}") : {};
    if (said.page === "clip") it.fails.push(said);
  });
  await page.goto(base + path);
  const frame = () => (phone ? page.frames().find((f) => f.url().includes("#solo-"))! : page.mainFrame());
  if (!(await soon(() => !!frame(), 8000))) throw new Error("Эфир на телефоне не открылся");
  const room = phone ? frame().url().split("#solo-")[1]! : await page.evaluate(() => localStorage.getItem("room")!);
  // Нажатие до первого ответа сервера пропадает. Код вечера рисует только он, data-m стоит в разметке и так
  if (!phone) await page.locator("#hello .qr svg").waitFor({ state: "attached" });
  const show = () => JSON.parse(readFileSync(`${data}/rooms/${room}.json`, "utf8")) as Saved;
  const plays = () =>
    frame().evaluate(() => {
      const v = document.querySelector("video")!;
      return !v.paused && !v.error && v.currentTime > 0.3;
    });
  return { c, page, it, room, show, plays, warn: () => page.locator("#warn").innerText() };
}
/** Ждёт, пока сбудется. Нет: false */
async function soon(what: () => Promise<boolean> | boolean, ms = 12_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(150))
    if (await Promise.resolve(what()).catch(() => false)) return true;
  return false;
}
const shoot = (page: Page, name: string) => shots && page.screenshot({ path: `${shots}/${name}.png` });

const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"];
for (let i = 0; i < 200 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(50);
const chrome = await chromium.launch({ channel: "chrome", args });
const safari = process.env.WEBKIT ? await webkit.launch({ executablePath: process.env.WEBKIT }) : null;
const mobile = safari ?? chrome;

/** Так было 26 декабря: страницу открыли, ни один клип не пошёл, и вечер сам пролистал четыре песни */
async function untouched() {
  const x = await visit(mobile, "/m", PHONE, "lost", true);
  await Bun.sleep(9500);
  check("вечер не включили: песни на месте", x.show().n === 1 && !x.show().on, x.show().n);
  await x.page.locator("#begin", { hasText: "Включить эфир" }).tap();
  check("включили без связи: кнопка «Включить снова»", await soon(() => seen(x.page)));
  const text = await x.page.locator("#veil small").innerText();
  check("и сказано, в чём дело", text === "Клипы не загружаются. Проверьте интернет", text);
  await shoot(x.page, "phone-lost");
  const n = x.show().n;
  await Bun.sleep(4000);
  check("ждём на той же песне", x.show().n === n && n === 1, [n, x.show().n]);
  x.it.net = "good";
  await soon(() => seen(x.page), 6000);
  if (await seen(x.page)) await x.page.locator("#begin").tap();
  check("связь вернулась: та же песня пошла", (await soon(x.plays)) && x.show().n === n, x.show().n);
  check("кнопка ушла", await soon(() => x.page.locator("#veil").isHidden(), 4000));
  await x.c.close();
}
/** Обрыв посреди песни */
const cut = (page: Page) => page.evaluate(() => document.querySelector("video")!.load());
const seen = (page: Page) => page.locator("#begin", { hasText: "Включить снова" }).isVisible();

async function telly() {
  const x = await visit(chrome, "/tv", TV, "only");
  await x.page.keyboard.press("Enter");
  check("телевизор: эфир пошёл", await soon(x.plays, 15_000));
  x.it.net = "lost";
  const was = x.show().n;
  await cut(x.page);
  check(
    "телевизор: просит ОК",
    await soon(async () => (await x.warn()).includes("ОК: включить снова")),
    await x.warn(),
  );
  await shoot(x.page, "tv-lost");
  check("телевизор: песню не сменил", x.show().n === was, [was, x.show().n]);
  x.it.net = "only";
  // Связь вернулась, никто ничего не нажал
  check("телевизор: вернулся сам", (await soon(x.plays, 20_000)) && x.show().n === was, [was, x.show().n]);
  check("телевизор: просьба ушла", (await x.warn()) === "");
  await x.c.close();
}

/** Песни, у которых клип не открылся */
let broken: string[] = [];
async function keys() {
  const x = await visit(chrome, "/tv", TV, "junk");
  await x.page.keyboard.press("Enter");
  check(
    "не идёт ни один: сказали",
    await soon(async () => (await x.warn()).startsWith("Браузер не открывает"), 30_000),
  );
  const n = x.show().n;
  check("пропустили две песни, не больше", n === 3, n);
  await Bun.sleep(9000);
  check("дальше не листаем", x.show().n === n, x.show().n);
  broken = x.show().order.slice(0, 3);
  x.it.net = "good";
  await soon(async () => (await x.warn()).includes("ОК"), 6000);
  await x.page.keyboard.press("Enter");
  check("ОК включает снова, а не ставит паузу", (await soon(x.plays, 5000)) && !x.show().paused, x.show().paused);
  await x.c.close();
}

async function single() {
  const x = await visit(chrome, "/tv", TV, "first");
  await x.page.keyboard.press("Enter");
  // Без озвучки экран ждёт, пока прочтут случайное приветствие: с заставкой это до 16,4 с.
  // Время на замену битого клипа считаем отдельно, когда Аркадий договорил.
  await x.page.locator("#tv.talk").waitFor({ timeout: 8000 });
  await x.page.locator("#tv.talk").waitFor({ state: "hidden", timeout: 15_000 });
  check("битый только один: берём следующий", (await soon(x.plays, 5000)) && x.show().n === 2, x.show().n);
  check("и ни о чём не просим", (await x.warn()) === "");
  await soon(() => x.it.asked.length > 2, 8000);
  await Bun.sleep(1000); // третий клип скачался в запас
  x.it.net = "lost";
  await cut(x.page);
  check("связи нет, но следующий в запасе: идёт он", (await soon(() => x.show().n === 3)) && (await soon(x.plays)));
  await x.c.close();
}

/** До телевизора дошли испорченные байты. Браузер помнит их по адресу, поэтому второй раз берём клип с нового */
async function rotten() {
  const x = await visit(chrome, "/tv", TV, "rotten");
  await x.page.evaluate(() => {
    const v = document.querySelector("video")!;
    v.addEventListener("error", () => v.src.includes("/clip/opener") || (v.dataset.fell ??= String(v.currentTime)));
  });
  const spot = () =>
    x.page.evaluate(() => {
      const v = document.querySelector("video")!;
      return { fell: Number(v.dataset.fell ?? -1), now: v.currentTime };
    });
  await x.page.keyboard.press("Enter");
  const fine = await soon(() => x.it.tries.includes(true), 30_000);
  check("байты испорчены: второй раз клип просим с нового адреса", fine && !x.it.tries[0], x.it.tries);
  check("та же песня пошла", (await soon(x.plays)) && x.show().n === 1, x.show().n);
  const { fell, now } = await spot();
  check("с того же места, а не сначала", fell > 0.5 && now >= fell - 0.1, { fell, now });
  const past = await soon(async () => (await spot()).now > fell + 3);
  check("и прошла испорченное", past && x.show().n === 1 && !x.it.fails.length, x.it.fails);
  await x.c.close();
}

/** Пока страница спрашивает сервер о битом клипе, песню уже сменили */
async function switched() {
  const x = await visit(chrome, "/tv", TV, "first");
  await x.page.keyboard.press("Enter");
  await soon(() => x.it.reached, 20_000);
  await x.page.keyboard.press("n");
  check("песню сменили раньше, чем ушла ошибка", (await soon(() => x.show().n === 2, 1200)) && !x.it.fails.length);
  await soon(() => x.it.fails.length > 0);
  const [fail] = x.it.fails;
  check("в ошибке клип, который упал", !!fail && fail.clip === x.it.asked[0] && fail.sec === 0, [fail, x.it.asked]);

  // Отрывок в игре: ни его песню, ни ту, что шла до игры, не называем
  const pult = new WebSocket(`${base.replace("http", "ws")}/live?room=${x.room}`);
  let view: View | null = null;
  pult.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as FromServer;
    if (m.type === "state") view = m;
  };
  const press = (a: string, n?: number | string) => pult.send(JSON.stringify({ do: { a, x: n } }));
  const now = () => view as View | null;
  await soon(() => !!now());
  press("tile", "battle");
  await soon(() => now()!.mode === "game");
  x.it.net = "junk";
  const nameless = () => x.it.fails.some((f) => f.clip === "");
  for (let i = 0; i < 30 && !nameless(); i++) {
    if (!now()!.game?.media) press("ok");
    await Bun.sleep(700);
  }
  check("отрывок игры песней не назван", nameless(), [x.it.fails, now()!.game?.media]);
  pult.close();
  await x.c.close();
}

/** Слабый телевизор: клип приехал, а держать его негде. Раньше страница качала его снова и снова каждые семь секунд */
async function crammed() {
  const x = await visit(chrome, "/tv", TV, "good", false, true);
  const whole: string[] = [];
  x.page.on("request", (r) => {
    const id = /clip\/([\w-]{11})/.exec(r.url())?.[1];
    if (id && r.resourceType() === "fetch" && !r.headers().range) whole.push(id);
  });
  await x.page.keyboard.press("Enter");
  check("запас срывается, а эфир идёт", await soon(x.plays, 25_000));
  check("клип в запас пробуем", await soon(() => whole.length > 0, 15_000));
  await Bun.sleep(17_000); // без растущей паузы вышло бы четыре раза
  check("раз за разом клип не качаем", whole.length === 2 && whole[0] === whole[1], whole);
  x.it.net = "junk";
  await cut(x.page);
  await soon(() => x.it.fails.length > 0);
  const said = x.it.fails[0]?.fail ?? "";
  check(
    "в причине видно, что с запасом",
    /, server 206, stock 0 clips, 0 MB, slipped 2, disk \d+ of [1-9]\d* MB, first /.test(said),
    said,
  );
  await x.c.close();
}

try {
  await Promise.all([untouched(), telly(), keys(), single(), switched(), crammed(), rotten()]);
  const enter = await fetch(`${base}/admin/enter`, { method: "POST", body: KEY, headers: { Origin: base } });
  const headers = { Cookie: enter.headers.get("set-cookie")!.split(";")[0]! };
  const log = (await (await fetch(`${base}/admin/journal`, { headers })).json()) as Record<string, string>[];
  const why = log.filter((x) => x.source === "Клип не открылся").map((x) => `${x.text} | ${x.place}`);
  if (shots) console.log(why.join("\n"));
  check("в журнале причина", why.some((x) => /SOURCE.*net \d, ready 0.*server silent/.test(x)), why); // prettier-ignore
  check("связь отличается от негодного файла", why.some((x) => /server 206/.test(x)), why); // prettier-ignore
  check("браузер коротко, номеров нет", why.every((x) => /(Chrome|Safari) \d+, \S+$/.test(x) && !/http|clip\//.test(x)), why); // prettier-ignore
  const list = (await (await fetch(`${base}/songs`)).json()) as { id: string; artist: string; title: string }[];
  const names = broken.map((id) => list.find((s) => s.id === id)!).map((s) => `${s.artist} — ${s.title}, `);
  check("песни названы", names.length === 3 && names.every((n) => why.some((x) => x.startsWith(n) && /, [\w-]{11}, \d+ с: /.test(x))), [names, why]); // prettier-ignore
  check(
    "отрывок в журнале без песни",
    why.some((x) => /^Не песня из каталога, \d+ с: /.test(x)),
    why,
  );
  const { signs } = (await (await fetch(`${base}/admin/data`, { headers })).json()) as {
    signs: { level: string; what: string }[];
  };
  const sign = signs.find((s) => s.what.startsWith("Клипы не"));
  check("у всех сразу: это уже тревога", sign?.level === "bad", signs);
} finally {
  await Promise.all([chrome.close(), safari?.close()]);
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
