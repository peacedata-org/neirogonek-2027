/** Что лендинг отправляет в Яндекс Метрику. Настоящий адрес сайта подставной, настоящий только сам тег:
 *  всё, что он шлёт, перехвачено, счётчик не засоряется. Запуск: bun test/metrika.e2e.ts [порт] */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { type BrowserContextOptions, chromium } from "playwright-core";
import { COUNTER } from "../web/consent.ts";

const port = process.argv[2] ?? "2119";
const local = `http://127.0.0.1:${port}`;
const SITE = "https://neirogonek.dorblustudio.ru";
const data = mkdtempSync(`${tmpdir()}/metrika-`);
const server = Bun.spawn(["bun", "server/index.ts"], {
  cwd: `${import.meta.dir}/..`,
  env: { ...process.env, SHOW_DATA: data, SHOW_PORT: port },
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

/** Открывает лендинг и собирает всё, что ушло бы в Яндекс */
async function visit(
  path: string,
  referer?: string,
  more: BrowserContextOptions = {},
  site = SITE,
  dnt = false,
  from = "",
) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...more });
  if (dnt) await context.addInitScript(() => Object.defineProperty(navigator, "doNotTrack", { value: "1" }));
  if (from)
    await context.addInitScript((x) => Object.defineProperty(Document.prototype, "referrer", { get: () => x }), from);
  const sent: { url: string; body: string }[] = [];
  let tags = 0;
  await context.routeWebSocket(/yandex/, (ws) => ws.onMessage((m) => sent.push({ url: ws.url(), body: String(m) })));
  await context.route("**/*", async (route) => {
    const q = route.request();
    const u = new URL(q.url());
    if (u.origin === site) {
      const r = await fetch(local + u.pathname + u.search, { method: q.method(), redirect: "manual" }).catch(
        () => null,
      );
      if (!r) return route.abort();
      const headers = Object.fromEntries(r.headers);
      delete headers["content-encoding"];
      return route.fulfill({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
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
  const page = await context.newPage();
  await page.goto(site + path, { waitUntil: "domcontentloaded", ...(referer ? { referer } : {}) });
  await page.waitForTimeout(3000);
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
  const v = await visit("/");
  await v.page.evaluate(() => document.getElementById("start")!.click());
  await v.page.waitForTimeout(500);
  check("цель start один раз", goals(v, "start") === 1, v.hits());
  const link = v.page.locator('.off a[href="/pc"]');
  await link.evaluate((a: HTMLElement) => a.click());
  await v.page.waitForURL("**/pc");
  await v.page.waitForTimeout(700);
  check("цель air ушла, переход случился", goals(v, "air") === 1, v.hits());
  check("на эфире Метрики нет", v.tags() === 1, v.tags());
  await v.context.close();
}
async function phone() {
  const v = await visit("/", undefined, { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  await v.page
    .locator('a[href="/m#play"]')
    .first()
    .evaluate((a: HTMLElement) => a.click());
  await v.page.waitForURL("**/m");
  await v.page.waitForTimeout(700);
  check("телефон: цель air", goals(v, "air") === 1, v.hits());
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
  await Promise.all([sources(), own(), android(), direct()]);
  await Promise.all([clicks(), phone()]);
  await Promise.all([silent("не отслеживать", SITE, true), silent("чужой адрес", "https://example.test", false)]);
} finally {
  await browser.close();
  server.kill();
  await server.exited;
  rmSync(data, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
