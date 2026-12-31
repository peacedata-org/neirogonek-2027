/** Клипы не открываются: очередь песен цела, есть кнопка «Включить снова», эфир возвращается сам, причина в журнале.
 *  Запуск: bun run test stall.
 *  WEBKIT: путь к WebKit, тогда телефон проверяем в нём */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { type Browser, chromium, type Frame, type Page, webkit } from "playwright-core";
import type { FromServer, State, View } from "../shared.ts";
import { WORDS } from "../server/weak.ts";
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

/** Отдаёт клипы с меткой файла, как Caddy на сайте. /torn: бросает связь посреди клипа. Ответ начат как положено,
 *  поэтому страница узнаёт об этом только в конце. /thin: отдаёт первые секунды и замолкает, а связь держит.
 *  /drip: дальше шлёт по 5 КБ в секунду, как 30 декабря, и клип стоит. /jerk: по 16 КБ в секунду, и он то и дело дёргается */
const TORN = 3_000_000;
const DRIP = 1250;
const JERK = 4000;
const caddy = createServer(async (req, res) => {
  const [, id, torn] = req.url!.split("/");
  const file = Bun.file(`${REAL}/clips/${id}.mp4`);
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
  const [from, to] = m ? [Number(m[1]), Math.min(Number(m[2] || Infinity), file.size - 1)] : [0, file.size - 1];
  const headers = { "Content-Type": "video/mp4", "Content-Length": to + 1 - from, ETag: `"${file.lastModified}"` };
  res.writeHead(m ? 206 : 200, m ? { ...headers, "Content-Range": `bytes ${from}-${to}/${file.size}` } : headers);
  if (torn === "thin" || torn === "drip" || torn === "jerk") {
    res.flushHeaders();
    const end = Math.min(to + 1, (await mdat(file)) + 600_000);
    const part = Buffer.from(await file.slice(from, Math.max(from, end)).arrayBuffer());
    if (part.length) res.write(part);
    if (torn === "thin") return;
    const step = torn === "jerk" ? JERK : DRIP;
    for (let at = Math.max(from, end); at <= to && !res.destroyed; at += step) {
      res.write(Buffer.from(await file.slice(at, Math.min(at + step, to + 1)).arrayBuffer()));
      await Bun.sleep(250);
    }
    return;
  }
  const body = Buffer.from(await file.slice(from, torn ? Math.min(to + 1, from + TORN) : to + 1).arrayBuffer());
  if (!torn || to + 1 - from <= TORN) res.end(body);
  else res.write(body, () => setTimeout(() => res.destroy(), 100));
}).listen(PORT + 1, "127.0.0.1");

type Saved = State & { i: number; n: number; on: boolean; order: string[] };
/** good: клипы идут. lost: связи нет. junk: сервер отвечает, но это не видео. first: битый только первый клип вечера.
 *  only: идёт только первый, в запас ничего не скачать. torn: клип играет, а каждая закачка в запас рвётся через 3 МБ.
 *  rotten: у первого клипа с этого адреса испорчены байты. shifted: браузер берёт куски не с того места.
 *  thin: первый клип доезжает только до первых секунд. hush: то же, но новый запрос с нового адреса уже отвечает.
 *  drip: после первых секунд клип едет по капле. jam: то же, но в обход (side в web/haul.ts) едет быстро.
 *  jerk: как jam, но капля побольше, и клип то и дело сдвигается */
type Net =
  | "good"
  | "lost"
  | "junk"
  | "first"
  | "only"
  | "torn"
  | "rotten"
  | "shifted"
  | "thin"
  | "hush"
  | "drip"
  | "jam"
  | "jerk";
/** Как Яндекс Браузер lite: просит у сервера с байта N, а от ответа отрезает ещё N. Заголовки при этом верные.
 *  Кусок без конца отдаём по мегабайту, целый клип через проверку ехал бы долго */
async function shift(url: string, range: string) {
  const [from, to] = [Number(/=(\d+)/.exec(range)![1]), Number(/-(\d+)$/.exec(range)?.[1] ?? Infinity)];
  const upTo = Math.min(to, from * 2 + 1e6);
  const r = await fetch(url, { headers: { Range: `bytes=${from}-${upTo}` } });
  const size = Number(r.headers.get("content-range")?.split("/")[1]);
  const body = Buffer.from(await r.arrayBuffer()).subarray(from, to === Infinity ? from + 1e6 : undefined);
  if (r.status !== 206 || !body.length) return null;
  const headers = { "Content-Range": `bytes ${from}-${from + body.length - 1}/${size}`, "Accept-Ranges": "bytes" };
  return { status: 206, contentType: "video/mp4", headers, body };
}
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
  if (full) {
    const junk = `Response.prototype.blob = async function () {
      await this.arrayBuffer();
      throw new TypeError("Failed to fetch");
    };`;
    await c.addInitScript(junk);
    // Клип складывает воркер, у него всё своё
    await c.route(/\/assets\/stock-/, async (r) => {
      const response = await r.fetch();
      await r.fulfill({ response, body: junk + (await response.text()) });
    });
  }
  const it = {
    net: start,
    asked: [] as string[],
    fails: [] as { clip?: string; sec?: number; fail?: string }[],
    reached: false,
    /** Запросы первого клипа при rotten. true: с нового адреса */
    tries: [] as boolean[],
    /** Сколько раз клип просили заново с нового адреса */
    anew: 0,
    /** Сколько кусков просили в обход */
    round: 0,
    /** Запросы по особому адресу: сколько, и сколько из них с середины клипа */
    skew: { all: 0, inside: 0 },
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
    const file = `http://127.0.0.1:${PORT + 1}/${id}`;
    // На этом клипе Chrome встаёт на 4,16 с при buffered.end 7,819 с и readyState 2.
    if (it.net === "thin" && it.asked[0] === id)
      return r.continue({ url: `http://127.0.0.1:${PORT + 1}/-66fWsPnG_U/thin` });
    // Клип и тут один и тот же: песни случайные, а первых 600 КБ у одной хватает на секунду, у другой на полминуты
    if (["hush", "drip", "jam", "jerk"].includes(it.net) && it.asked[0] === id) {
      const anew = r.request().url().includes("again=");
      if (anew) it.anew++;
      const round = r.request().url().includes("side=1");
      if (round) it.round++;
      const way = it.net === "hush" ? (anew ? "" : "/thin") : it.net === "drip" ? "/drip" : round ? "" : it.net === "jerk" ? "/jerk" : "/drip"; // prettier-ignore
      return r.continue({ url: `http://127.0.0.1:${PORT + 1}/-66fWsPnG_U${way}` });
    }
    if (r.request().resourceType() !== "fetch") return r.continue();
    if (it.net === "torn") return r.continue({ url: `${file}/torn` });
    // Воркер с подменённым blob() на чужой порт Chrome не пускает: ответ приносим сами. Вкладку могли уже закрыть
    if (full && it.net === "good")
      return void r
        .fetch({ url: file })
        .then((response) => r.fulfill({ response }))
        .catch(() => {});
    return r.continue();
  });
  if (start === "shifted")
    await c.route(/\/clip\//, async (r) => {
      const { range } = r.request().headers();
      const answer = range ? await shift(r.request().url(), range) : null;
      return answer ? r.fulfill(answer) : range ? r.abort() : r.continue();
    });
  const page = await c.newPage();
  page.on("request", (r) => {
    if (/[?&]skew=1/.test(r.url()) && !r.url().includes("/toon.")) {
      it.skew.all++;
      if (/=[1-9]\d{5}/.test(r.headers().range ?? "")) it.skew.inside++;
    }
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
/** Начинает вечер без приветствия. Голоса здесь нет, экран «читает» случайные слова и до их конца битую песню не меняет */
async function begin({ room }: { room: string }) {
  const pult = new WebSocket(`${base.replace("http", "ws")}/live?room=${room}`);
  /** Что сервер сказал о вечере: null, пока молчит */
  let on: boolean | null = null;
  pult.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as FromServer;
    if (m.type === "state") on = m.on;
  };
  const known = await soon(() => on !== null);
  if (known) pult.send(JSON.stringify({ do: { a: "go", x: "clip" } }));
  const went = known && (await soon(() => on === true));
  pult.close();
  if (!went) throw new Error("Вечер с пульта не начался");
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
  const small = await plate(
    x.page.frames().find((f) => f.url().includes("#solo-"))!,
    WORDS.phone,
  );
  check("подсказка о слабой связи на телефоне помещается", small.lines <= 3 && small.fits, small);
  x.it.net = "good";
  await soon(() => seen(x.page), 6000);
  if (await seen(x.page)) await x.page.locator("#begin").tap();
  check("связь вернулась: та же песня пошла", (await soon(x.plays)) && x.show().n === n, x.show().n);
  check("кнопка ушла", await soon(() => x.page.locator("#veil").isHidden(), 4000));
  await x.c.close();
}
/** Плашка о слабой связи с такими словами: сколько в ней строк и помещается ли она в верхнюю треть кадра */
const plate = (where: Frame, words: string) =>
  where.evaluate((words) => {
    const e = document.getElementById("weak")!;
    const was = e.textContent;
    e.textContent = words;
    const [r, box] = [e, document.getElementById("tv")!].map((x) => x.getBoundingClientRect()) as [DOMRect, DOMRect];
    const { lineHeight, paddingTop } = getComputedStyle(e);
    e.textContent = was;
    return {
      lines: Math.round((r.height - 2 * parseFloat(paddingTop)) / parseFloat(lineHeight)),
      fits: r.left >= box.left && r.right <= box.right && r.bottom <= box.top + box.height / 3,
    };
  }, words);
/** Связь жива, а данных нет: начало клипа идёт, дальше впереди пусто */
async function thin() {
  const x = await visit(chrome, "/tv", TV, "thin");
  const weak = async () => (await x.page.locator("#weak.on").count()) > 0;
  await x.page.keyboard.press("Enter");
  check("связь слабая: начало клипа идёт", await soon(x.plays, 20_000));
  check("сразу о связи не говорим", !(await weak()));
  // Приветствие без озвучки читают до 16 с, под ним ожидание не в счёт. Дальше полминуты
  check("полминуты ждём данных: подсказка", await soon(weak, 75_000), x.show().n);
  console.log(
    "thin",
    await x.page
      .locator("video")
      .evaluate((v: HTMLVideoElement) => [v.currentTime, v.buffered.length && v.buffered.end(0), v.readyState]),
  );
  const text = await x.page.locator("#weak").innerText();
  check("слова для телевизора", text === WORDS.tv, text);
  await shoot(x.page, "tv-weak");
  for (const words of [WORDS.tv, WORDS.pc]) {
    const it = await plate(x.page.mainFrame(), words);
    check("она в две строки", it.lines <= 2 && it.fits, it);
  }
  const pult = new WebSocket(`${base.replace("http", "ws")}/live?room=${x.room}`);
  await new Promise((ok) => (pult.onopen = ok));
  pult.send(JSON.stringify({ do: { a: "tile", x: "battle" } }));
  const game = await soon(async () => (await x.page.locator('#tv[data-m="game"]').count()) > 0, 5000);
  check("в игре её нет", game && !(await weak()), game);
  pult.close();
  await x.c.close();
}
/** Клип встал: на какой секунде. Меньше нуля: не встал */
async function stood(page: Page, ms = 40_000) {
  const now = () => page.evaluate(() => document.querySelector("video")!.currentTime);
  let [at, since] = [-1, Date.now()];
  const still = await soon(async () => {
    const x = await now();
    if (x !== at) [at, since] = [x, Date.now()];
    return at > 0.3 && Date.now() - since > 3000;
  }, ms);
  return still ? at : -1;
}
/** 30 декабря 2026 вечер простоял на одной песне 27 минут, пока не обновили страницу: ответ с клипом замолчал, а связь
 *  не закрылась. Браузер ждёт такой ответ без конца */
async function hush() {
  // new: сценарий начинается позже других, а дома новая страница садится в вечер, который уже идёт
  const x = await visit(chrome, "/tv?new", TV, "hush");
  await begin(x);
  check("ответ замолчит: начало клипа идёт", await soon(x.plays, 20_000));
  const n = x.show().n;
  const fell = await stood(x.page);
  check("ответ замолчал: клип встал", fell > 0, fell);
  const now = () => x.page.evaluate(() => document.querySelector("video")!.currentTime);
  const goes = fell > 0 && (await soon(async () => (await now()) > fell + 2, 45_000));
  const then = await now();
  check("клип просят заново, и он идёт дальше сам", goes && x.it.anew > 0, { fell, then, anew: x.it.anew });
  check("та же песня и с того же места", goes && x.show().n === n && then < fell + 15, [n, x.show().n, fell, then]);
  check("о слабой связи не говорим", !(await x.page.locator("#weak.on").count()));
  await x.c.close();
}
/** Клип едет медленно, но едет: начинать его заново значит потерять то, что приехало */
async function drip() {
  const x = await visit(chrome, "/tv?new", TV, "drip");
  await begin(x);
  check("клип едет по капле: начало идёт", await soon(x.plays, 20_000));
  check("клип встал", (await stood(x.page)) > 0);
  await Bun.sleep(22_000); // дольше первого срока в NUDGE, web/stall.ts
  check("его не трогаем", x.it.anew === 0, x.it.anew);
  const src = await x.page.evaluate(() => document.querySelector("video")!.src);
  check("в обход так же медленно: клип остаётся на прежнем адресе", x.it.round > 0 && !src.startsWith("blob:"), [x.it.round, src]); // prettier-ignore
  check("и связи не перебираем без конца", x.it.round <= 4, x.it.round);
  await x.c.close();
}
/** 30 декабря 2026 вечер дважды простоял по 27 минут: одна связь еле везла, а новая с того же телевизора летала.
 *  jerk: капля то и дело двигает клип, и счёт до обхода раньше каждый раз начинался с нуля */
async function jam(net: "jam" | "jerk") {
  const x = await visit(chrome, "/tv?new", TV, net);
  await begin(x);
  check(`${net}, связь задушена: начало клипа идёт`, await soon(x.plays, 20_000));
  const n = x.show().n;
  const fell = await stood(x.page);
  check(`${net}: клип встал и едет по капле`, fell > 0, fell);
  const now = () =>
    x.page.evaluate(() => {
      const { currentTime, src } = document.querySelector("video")!;
      return { at: currentTime, blob: src.startsWith("blob:") };
    });
  const goes =
    fell > 0 &&
    (await soon(
      async () => {
        const { at, blob } = await now();
        return blob && at > fell + 2;
      },
      net === "jerk" ? 60_000 : 45_000,
    ));
  const then = await now();
  check(`${net}: клип забрали в обход, и он идёт дальше сам`, goes && then.blob, { fell, then, round: x.it.round });
  check(
    `${net}: та же песня и с того же места`,
    goes && x.show().n === n && then.at < fell + (net === "jerk" ? 25 : 15),
    [n, x.show().n, fell, then],
  );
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
  await begin(x);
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
  await begin(x);
  // Сюда входят заставка и обе попытки открыть битый клип
  check("битый только один: берём следующий", (await soon(x.plays, 15_000)) && x.show().n === 2, x.show().n);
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
  check("здоровому браузеру особый адрес не достался", x.it.skew.all === 0, x.it.skew);
  await x.c.close();
}

/** Яндекс Браузер lite на телевизоре: перемотка приводила в мусор, и клип падал */
async function shifted() {
  const x = await visit(chrome, "/tv", TV, "shifted");
  await x.page.keyboard.press("Enter");
  check("куски не с того места: эфир пошёл", await soon(x.plays, 25_000));
  // Скачанное в запас играет и так, а нужен клип из сети
  const now = () =>
    x.page.evaluate(() => {
      const v = document.querySelector("video")!;
      return { at: v.currentTime, src: v.src, error: v.error?.message ?? "" };
    });
  const { src } = await now();
  check("клип взят по особому адресу", src.startsWith("blob:") || src.includes("skew=1"), src);
  const net = await x.page.evaluate(() => {
    const v = document.querySelector("video")!;
    const id = /\/clip\/([\w-]{11})/.exec(v.src)?.[1];
    if (id) v.currentTime = v.duration * 0.6;
    return id ? v.duration * 0.6 : 0;
  });
  check("клип из сети, перематывать есть что", net > 30, net);
  const past = await soon(async () => (await now()).at > net + 2, 20_000);
  check("перемотка на середину: клип идёт", past && !(await now()).error, await now());
  check("за серединой ходили в сеть", x.it.skew.inside > 0, x.it.skew);
  const said = x.it.fails.map((f) => f.fail);
  check("в журнал ушло одно тихое слово", said.join() === "clip parts are shifted", said);
  check("песня та же", x.show().n === 1, x.show().n);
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
  const pieces: { what: string; at: number }[] = [];
  x.page.on("request", (r) => {
    const id = /clip\/([\w-]{11})/.exec(r.url())?.[1];
    const { range } = r.headers();
    if (!id || r.resourceType() !== "fetch" || range === "bytes=0-1") return;
    if (range) pieces.push({ what: `${id} ${range}`, at: Date.now() });
    else whole.push(id);
  });
  await begin(x);
  check("запас срывается, а эфир идёт", await soon(x.plays, 25_000));
  check("клип в запас пробуем", await soon(() => whole.length > 0, 15_000));
  // Весь ритм пауз проверяют ahead.test.ts и ahead-pieces.test.ts. Здесь ждём второй кусок: видно, что настоящий воркер
  // после первого счёт не обнулил
  await soon(() => pieces.length > 1, 46_000);
  await Bun.sleep(1000);
  check("второй раз целиком его не качаем", whole.length === 1, whole);
  const same = pieces.every((p) => p.what === `${whole[0]} bytes=0-999999`);
  const apart = pieces.length === 2 && pieces[1]!.at - pieces[0]!.at >= 4500;
  check("и один и тот же кусок по кругу тоже", apart && same, pieces);
  x.it.net = "junk";
  await cut(x.page);
  await soon(() => x.it.fails.length > 0);
  const said = x.it.fails[0]?.fail ?? "";
  check(
    "в причине видно, что с запасом",
    /, server 206, stock 0 clips, 0 MB, slipped [2-4], disk \d+ of [1-9]\d* MB, first /.test(said),
    said,
  );
  await x.c.close();
}

/** Связь рвётся посреди каждой закачки. Раньше запас каждый раз начинали с нуля, и к обрыву он оставался пустым */
async function shaky() {
  const x = await visit(chrome, "/tv", TV, "torn");
  await begin(x);
  check("связь рвётся: эфир пошёл", await soon(x.plays, 25_000));
  check("следующую песню берём в запас", await soon(() => x.it.asked.length > 1, 15_000), x.it.asked);
  // Запас берут по одному: третью просят, только когда вторая уже легла целиком, хотя связь рвалась
  check("вторая легла в запас, берём третью", await soon(() => x.it.asked.length > 2, 28_000), x.it.asked);
  x.it.net = "lost";
  const src = () => x.page.evaluate(() => document.querySelector("video")!.src);
  const [n, was] = [x.show().n, await src()];
  await x.page.keyboard.press("n");
  const next = await soon(async () => (await src()) !== was && (await x.plays()));
  check("связи нет, а следующая песня идёт", next && x.show().n === n + 1, [n, x.show().n]);
  check("она из запаса", (await src()).startsWith("blob:"), await src());
  await x.c.close();
}

try {
  await Promise.all([
    untouched(),
    telly(),
    keys(),
    single(),
    switched(),
    crammed(),
    shaky(),
    rotten(),
    shifted(),
    // Разом им нельзя: несколько стоящих вечеров для сервера уже общий сбой, и подсказки в thin не было бы
    thin().then(() => Promise.all([hush(), drip(), jam("jam"), jam("jerk")])),
  ]);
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
  const { signs, machine } = (await (await fetch(`${base}/admin/data`, { headers })).json()) as {
    signs: { level: string; what: string }[];
    machine: { hints: number };
  };
  check("подсказка у хозяина в счёте, и она одна", machine.hints === 1, machine.hints);
  const sign = signs.find((s) => s.what.startsWith("Клипы не"));
  check("у всех сразу: это уже тревога", sign?.level === "bad", signs);
} finally {
  await Promise.all([chrome.close(), safari?.close()]);
  server.kill();
  caddy.close();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
