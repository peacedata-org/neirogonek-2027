/** Что лендинг отправляет в Яндекс Метрику. Настоящий адрес сайта подставной, настоящий только сам тег:
 *  всё, что он шлёт, перехвачено, счётчик не засоряется. Запуск: bun run test metrika */
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { type BrowserContextOptions, type Page, chromium } from "playwright-core";
import { COUNTER } from "../web/consent.ts";
import { PORT } from "./port.ts";

const local = `http://127.0.0.1:${PORT}`;
const SITE = "https://neirogonek.dorblustudio.ru";
const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/metrika-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
const server = Bun.spawn(["bun", "server/index.ts"], {
  cwd: `${import.meta.dir}/..`,
  env: { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" },
  stdout: "ignore",
  stderr: "ignore",
});
let failed = 0;
const check = (what: string, ok: boolean, saw: unknown = "") => {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : saw);
};
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const tag = await fetch(`https://mc.yandex.ru/metrika/tag.js?id=${COUNTER}`).then((r) => r.text());

/** Открывает лендинг и собирает всё, что ушло бы в Яндекс.
 *  soon: дальше нажимают кнопки, хватит первого запроса. Остальные ищут лишнее, им нужна вся пауза */
async function visit(
  path: string,
  referer?: string,
  more: BrowserContextOptions = {},
  site = SITE,
  dnt = false,
  from = "",
  clock = false,
  soon = false,
) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...more });
  // Автопроверки эфир не считает, а здесь смотрим как раз на счёт
  await context.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  if (dnt) await context.addInitScript(() => Object.defineProperty(navigator, "doNotTrack", { value: "1" }));
  if (from)
    await context.addInitScript((x) => Object.defineProperty(Document.prototype, "referrer", { get: () => x }), from);
  const sent: { url: string; body: string }[] = [];
  let tags = 0;
  // Эфир живёт на связи с сервером: её тоже ведём на временный
  await context.routeWebSocket(/\/live\?/, (ws) => {
    const u = new URL(ws.url());
    const real = new WebSocket(`${local.replace("http", "ws")}${u.pathname}${u.search}`);
    const early: string[] = [];
    real.onopen = () => early.splice(0).forEach((m) => real.send(m));
    real.onmessage = (m) => ws.send(String(m.data));
    ws.onMessage((m) => void (real.readyState === 1 ? real.send(String(m)) : early.push(String(m))));
    ws.onClose(() => real.close());
  });
  await context.routeWebSocket(/yandex/, (ws) => ws.onMessage((m) => sent.push({ url: ws.url(), body: String(m) })));
  await context.route("**/*", async (route) => {
    const q = route.request();
    const u = new URL(q.url());
    if (u.origin === site) {
      // Клип целиком через подмену не гоним: Chrome падает. Даём по мегабайту
      const from = /^bytes=(\d+)-/.exec(q.headers().range ?? "")?.[1];
      const headers: HeadersInit = from ? { Range: `bytes=${from}-${Number(from) + 1_000_000}` } : {};
      const to = local + u.pathname + u.search;
      const r = await fetch(to, { method: q.method(), redirect: "manual", headers, body: q.postData() }).catch(
        () => null,
      );
      if (!r) return route.abort();
      const got = Object.fromEntries(r.headers);
      delete got["content-encoding"];
      return route.fulfill({ status: r.status, headers: got, body: Buffer.from(await r.arrayBuffer()) });
    }
    if (u.pathname === "/metrika/tag.js") {
      tags++;
      return route.fulfill({ contentType: "text/javascript", body: tag });
    }
    if (/yandex/.test(u.host)) {
      sent.push({ url: q.url(), body: q.postData() ?? "" });
      return route.fulfill({
        headers: { "Access-Control-Allow-Origin": site, "Access-Control-Allow-Credentials": "true" },
        contentType: "application/json",
        body: "{}",
      });
    }
    return route.abort();
  });
  if (clock) await context.clock.install();
  const page = await context.newPage();
  await page.goto(site + path, { waitUntil: "domcontentloaded", ...(referer ? { referer } : {}) });
  /** Запросы посещений и целей: что в адресе страницы и в источнике */
  const hits = () =>
    sent
      .filter((x) => x.url.includes(`/watch/${COUNTER}`))
      .map((x) => {
        const all = new URLSearchParams(`${new URL(x.url).search.slice(1)}&${x.body}`);
        return {
          page: all.get("page-url") ?? "",
          from: all.get("page-ref") ?? "",
          quiet: all.has("nohit"),
        };
      });
  if (soon) {
    for (let i = 0; i < 100 && !hits().length; i++) await page.waitForTimeout(100);
    if (!hits().length) check(`${path}: посещение ушло за 10 секунд`, false, sent);
    await page.waitForTimeout(300); // вслед идёт запрос с пометкой nohit
  } else await page.waitForTimeout(3000);
  const raw = () => sent.map((x) => decodeURIComponent(x.url.replace(/%(?![\da-f]{2})/gi, "%25")) + x.body).join("\n");
  return { page, context, hits, raw, tags: () => tags };
}
const goals = (v: Awaited<ReturnType<typeof visit>>, name: string) =>
  v.hits().filter((x) => x.page.startsWith("goal://") && x.page.endsWith(`/${name}`)).length;

async function sources() {
  const v = await visit("/?utm_source=tg&x=1#demo", "https://t.me/secret/42?q=1");
  const [first] = v.hits();
  check("из адреса ушла только метка", first?.page === `${SITE}/?utm_source=tg`, v.hits());
  check("источник без страницы", first?.from === "https://t.me/", v.hits());
  check("ни x, ни #, ни страницы источника нет нигде", !/x=1|demo|secret|q=1/.test(v.raw()), v.raw());
  await v.context.close();
}
async function own() {
  const v = await visit("/", `${SITE}/privacy`);
  // Свой адрес тег сам отбрасывает: внешнего источника нет
  check("со своей страницы внешнего источника нет", v.hits()[0]?.from === "" && !v.raw().includes("privacy"), v.hits());
  await v.context.close();
}
async function android() {
  const v = await visit("/", undefined, {}, SITE, false, "android-app://org.telegram.messenger/chat");
  check("Телеграм на Android виден", v.hits()[0]?.from === "android-app://org.telegram.messenger/", v.hits());
  await v.context.close();
}
async function direct() {
  const v = await visit("/");
  await v.context.close();
  // Запуск счётчика шлёт ещё один запрос, с пометкой nohit: это не просмотр
  const views = v.hits().filter((x) => !x.quiet);
  check("посещение засчитано один раз", views.length === 1 && views[0]!.page === `${SITE}/`, v.hits());
}
async function clicks() {
  const v = await visit("/", undefined, {}, SITE, false, "", false, true);
  await v.page.evaluate(() => document.getElementById("start")!.click());
  await v.page.waitForTimeout(500);
  check("цель start один раз", goals(v, "start") === 1, v.hits());
  const link = v.page.locator('.off a[href="/pc"]');
  await link.evaluate((a: HTMLElement) => a.click());
  await v.page.waitForURL("**/pc");
  await v.page.waitForTimeout(700);
  check("цель air ушла, переход случился", goals(v, "air") === 1, v.hits());
  check("эфир ещё не включили: Метрики там нет", v.tags() === 1, v.tags());
  await v.context.close();
}
async function phone() {
  const mobile = { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true };
  const v = await visit("/", undefined, mobile, SITE, false, "", false, true);
  await v.page
    .locator('a[href="/m#play"]')
    .first()
    .evaluate((a: HTMLElement) => a.click());
  await v.page.waitForURL("**/m");
  await v.page.waitForTimeout(700);
  check("телефон: цель air", goals(v, "air") === 1, v.hits());
  await v.context.close();
}
/** Кто читает и ничего не нажимает, через 15 секунд уже не отказ */
async function stays() {
  const v = await visit("/");
  const before = v.hits().length;
  await v.page.waitForTimeout(14_000);
  check("через 15 секунд ушло «не отказ»", v.hits().length > before && /[=:]nb:1:/.test(v.raw()), v.raw());
  await v.context.close();
}
/** Прыжок на часах страницы, потом живой тик, чтобы сработали посекундные таймеры */
const tick = async (page: Page, seconds = 61) => {
  await page.clock.fastForward(seconds * 1000);
  await page.waitForTimeout(120);
};
const start = (page: Page) =>
  page.url().endsWith("/m") ? page.locator("#begin:enabled").click() : page.keyboard.press("Enter");
/** Эфир на своей странице: от запуска до получаса */
async function onAir(path: string, kind: string, more: BrowserContextOptions, agent = "") {
  const live = (v: Awaited<ReturnType<typeof visit>>) => goals(v, `live_${kind}`);
  const v = await visit(
    path,
    "https://pikabu.ru/story/1",
    agent ? { ...more, userAgent: agent } : more,
    SITE,
    false,
    "",
    true,
  );
  const on = await v.page.evaluate(() => location.pathname);
  for (let i = 0; i < 50 && !v.hits().length; i++) await v.page.waitForTimeout(100);
  check(`${on}: открыли и не начали, визит уже есть, эфира нет`, v.hits().length > 0 && !live(v), v.hits());
  await start(v.page);
  for (let i = 0; i < 50 && !live(v); i++) await v.page.waitForTimeout(100);
  const others = ["tv", "pc", "phone"].filter((k) => k !== kind);
  check(
    `${on}: эфир отмечен сразу, и видно, что это ${kind}`,
    live(v) === 1 && !others.some((k) => goals(v, `live_${k}`)),
    v.hits(),
  );
  const early = () => [30, 60, 180].map((s) => goals(v, `watch_s${s}`)).join();
  if (kind === "tv") {
    // Таймер проснулся сразу за двумя порогами.
    await tick(v.page, 66);
  } else {
    await tick(v.page, 20);
    check(`${on}: до полуминуты`, early() === "0,0,0", v.hits());
    await tick(v.page, 20);
    check(`${on}: полминуты`, early() === "1,0,0", v.hits());
    await tick(v.page, 26);
  }
  check(`${on}: минута`, early() === "1,1,0" && !goals(v, "watch30"), v.hits());
  await tick(v.page);
  check(`${on}: до трёх минут`, early() === "1,1,0", v.hits());
  await tick(v.page);
  check(`${on}: три минуты`, early() === "1,1,1", v.hits());
  await tick(v.page);
  check(`${on}: эфир пошёл`, v.tags() === 1 && live(v) === 1 && !goals(v, "watch5"), v.hits());
  check(
    `${on}: адрес без комнаты, источник без страницы`,
    v.hits()[0]?.page === SITE + on && v.hits()[0]?.from === "https://pikabu.ru/",
    v.hits(),
  );
  for (let i = 0; i < 4; i++) await tick(v.page);
  check(`${on}: пять минут`, goals(v, "watch5") === 1 && !goals(v, "watch30"), v.hits());
  for (let i = 0; i < 28; i++) await tick(v.page);
  check(`${on}: ранние цели по одному разу`, early() === "1,1,1", v.hits());
  check(`${on}: полчаса один раз`, goals(v, "watch30") === 1 && goals(v, "watch5") === 1 && live(v) === 1, v.hits());
  await v.context.close();
}
async function silent(what: string, site: string, dnt: boolean) {
  const v = await visit("/", undefined, {}, site, dnt);
  const errors: string[] = [];
  v.page.on("pageerror", (e) => errors.push(e.message));
  await v.page.evaluate(() => document.getElementById("start")!.click());
  await v.page.locator('.off a[href="/pc"]').evaluate((a: HTMLElement) => a.click());
  await v.page.waitForURL("**/pc");
  check(`${what}: тишина, переход работает`, !v.tags() && !v.raw() && !errors.length, [v.tags(), v.raw(), errors]);
  await v.context.close();
}
try {
  for (let i = 0; i < 100 && !(await fetch(`${local}/robots.txt`).catch(() => null)); i++) await Bun.sleep(100);
  /** Лендинг: всё, что смотрим за несколько секунд */
  const landing = () =>
    Promise.all([
      sources(),
      own(),
      android(),
      direct(),
      clicks(),
      phone(),
      silent("не отслеживать", SITE, true),
      silent("чужой адрес", "https://example.test", false),
    ]);
  const airs = () =>
    Promise.all([
      onAir("/pc?new", "pc", {}), // new: иначе эфир продолжит вечер из прошлой проверки и обновит страницу, источник пропадёт
      onAir("/m", "phone", { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true }),
      onAir(
        "/tv?new",
        "tv",
        {},
        "Mozilla/5.0 (Linux; Android 9; MiTV-AXSO0) AppleWebKit/537.36 Chrome/79.0 Safari/537.36",
      ),
    ]);
  // «Не отказ» ждёт настоящие секунды. Страница у него своя, остальные идут рядом
  await Promise.all([stays(), landing().then(airs)]);
} finally {
  await browser.close();
  server.kill();
  await server.exited;
  rmSync(data, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
