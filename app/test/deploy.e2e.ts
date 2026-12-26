/** Выкладка у гостя на глазах: старая страница с новой сборкой, часть страницы не дошла, обновление без круга, тихий журнал.
 *  Запуск: bun run test deploy.
 *  WEBKIT: путь к WebKit, тогда всё проверяем в нём */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { type BrowserContextOptions, chromium, type Page, webkit } from "playwright-core";
import { PORT } from "./port.ts";
import { agree } from "./sure.ts";

const app = `${import.meta.dir}/..`;
const dir = mkdtempSync(`${tmpdir()}/deploy-`);
const real = process.env.HOME_DATA ?? `${app}/../data`;
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}

/** Две сборки: код один, а имена всех файлов разные, как после правки в общем для всех месте */
const old = process.env.SHOW_DIST ?? `${app}/dist`;
const next = `${dir}/next`;
cpSync(old, next, { recursive: true });
const names = readdirSync(`${old}/assets`).filter((f) => /-[\w-]{8}\.(js|css)$/.test(f));
const renamed = (f: string) =>
  f.replace(/-[\w-]{8}\.(js|css)$/, (x) => `-${x.slice(1, 9).split("").reverse().join("")}${x.slice(9)}`);
const pages = readdirSync(next).filter((f) => f.endsWith(".html"));
for (const f of [...pages, ...names.map((x) => `assets/${x}`)]) {
  let text = readFileSync(`${next}/${f}`, "utf8");
  for (const x of names) text = text.replaceAll(x, renamed(x));
  writeFileSync(`${next}/${f}`, text);
}
for (const f of names) renameSync(`${next}/assets/${f}`, `${next}/assets/${renamed(f)}`);

/** Выкладываем на одном сервере, а файлы теряются у гостей другого: проверки идут разом */
const calm = `http://127.0.0.1:${PORT}`;
const busy = `http://127.0.0.1:${PORT + 1}`;
async function start(base: string, dist: string) {
  const { port } = new URL(base);
  const data = `${dir}/${port}`;
  if (!existsSync(data)) {
    mkdirSync(data);
    for (const f of ["clips", "karaoke"]) symlinkSync(`${real}/${f}`, `${data}/${f}`);
    for (const f of ["loudness", "still", "keyframes"]) cpSync(`${real}/${f}.json`, `${data}/${f}.json`);
  }
  const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: port, SHOW_DIST: dist, VOICE_URL: "http://127.0.0.1:9" };
  const server = Bun.spawn(["bun", "server/index.ts"], { cwd: app, env, stdout: "ignore" });
  for (let i = 0; i < 200 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(50);
  return server;
}
async function stop(server: Bun.Subprocess) {
  server.kill();
  await server.exited;
}
const servers = await Promise.all([start(calm, old), start(busy, old)]);

const args = ["--no-proxy-server", "--mute-audio"];
const safari = process.env.WEBKIT;
const browser = await (safari
  ? webkit.launch({ executablePath: safari })
  : chromium.launch({ channel: "chrome", args }));
const phone = { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true };

/** Гость. loads: сколько раз открылась страница, fails: что ушло хозяину в журнал */
async function guest(more: BrowserContextOptions = {}) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, ...more })).newPage();
  const it = { page, loads: 0, fails: [] as string[] };
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) it.loads++;
    if (r.url().endsWith("/beat") && r.postData()?.includes(`"fail"`)) it.fails.push(r.postData()!);
  });
  await agree(page);
  return it;
}
const sees = (page: Page, what: string, timeout = 12_000) =>
  page
    .locator(what)
    .first()
    .waitFor({ timeout, state: "attached" })
    .then(
      () => true,
      () => false,
    );
/** Телевизор поговорил с сервером: в нём есть код вечера */
const CODE = "#hello .codes:not(:empty)";
const quiet = (x: Awaited<ReturnType<typeof guest>>) => x.loads === 1 && !x.fails.length;

/** Файлы, которые не доходят: первые n раз */
async function lose(page: Page, what: RegExp, n: number) {
  const left = { n };
  await page.route(what, (r) => (left.n-- > 0 ? r.abort() : r.continue()));
  return left;
}

/** Выкладка застала одних с пустой страницей, где файлы ещё едут, а других с давно открытой */
async function between() {
  const ways: [string, string, BrowserContextOptions?][] = [
    ["/m", "#begin:enabled", phone],
    ["/tv", CODE],
    ["/", "body.live"],
    [`/remote#${"a".repeat(16)}`, "#off form:not([hidden])", phone],
  ];
  let go = () => {};
  const deployed = new Promise<void>((ok) => (go = ok));
  const early = await Promise.all(
    ways.map(async ([path, what, more]) => {
      const it = await guest(more);
      await it.page.route(/\/assets\/.*\.(js|css)$/, async (r) => {
        await deployed;
        await r.continue();
      });
      await it.page.goto(busy + path, { waitUntil: "commit" });
      return { it, path, what };
    }),
  );
  const help = await guest();
  await help.page.goto(`${busy}/help`);
  await stop(servers[1]);
  servers[1] = await start(busy, next);
  go();
  for (const { it, path, what } of early) {
    // Лендинг включает телевизор, когда его тронули
    for (let i = 0; path === "/" && i < 40 && !(await it.page.locator(what).count()); i++) {
      await it.page.mouse.move(300 + (i % 2), 300);
      await Bun.sleep(200);
    }
    const styled = async () => (await it.page.evaluate(() => document.styleSheets.length)) > 0;
    const ok = (await sees(it.page, what)) && (await styled());
    check(`открыли в миг выкладки: ${path.split("#")[0]} работает, гость ничего не заметил`, ok && quiet(it), it.fails);
  }
  await help.page.locator(".show").first().scrollIntoViewIfNeeded();
  check(
    "справку открыли до выкладки: показ едет и после",
    (await sees(help.page, ".show.ready")) && quiet(help),
    help.fails,
  );
}

/** Телефон в дороге: файлы доходят не с первого раза */
async function flaky() {
  const it = await guest(phone);
  await lose(it.page, /assets\/phone-.*\.css/, 1);
  await lose(it.page, /assets\/phone-.*\.js/, 2);
  await lose(it.page, /assets\/solo-.*\.css/, 1);
  await lose(it.page, /assets\/solo-.*\.js/, 1);
  await it.page.goto(`${calm}/m`);
  const ok = await sees(it.page, "#begin:enabled", 20_000);
  const air = ok && (await it.page.locator("#air").evaluate((e) => getComputedStyle(e).position !== "static"));
  check("файлы дошли не с первого раза: эфир открылся сам, со стилями, журнал молчит", air && quiet(it), [
    it.loads,
    it.fails,
  ]);
}

/** Файл не доходит совсем: одно обновление, одна запись хозяину, а появилась связь, и эфир открылся */
async function never() {
  const it = await guest(phone);
  const left = await lose(it.page, /assets\/phone-.*\.js/, 1e9);
  await it.page.goto(`${calm}/m`);
  for (let i = 0; i < 250 && !it.fails.length; i++) await Bun.sleep(100);
  await Bun.sleep(9000); // за это время страница просит ещё раз, но больше не обновляется
  check("файл не доходит: страница обновилась один раз", it.loads === 2, it.loads);
  check("файл не доходит: у хозяина одна запись", it.fails.length === 1, it.fails);
  left.n = 0;
  check(
    "файл не доходит: появилась связь, и эфир открылся сам",
    (await sees(it.page, "#begin:enabled")) && it.loads === 2,
  );
}

/** Не дошёл главный файл или стили: работать на странице некому, и обновляет её сторож */
async function dead() {
  const ways: [string, string, RegExp, number, BrowserContextOptions?][] = [
    ["/m без общего файла", "#begin:enabled", /assets\/tour-.*\.js/, 1, phone],
    ["/tv без главного файла", CODE, /assets\/index-.*\.js/, 1],
    ["/tv без стилей", CODE, /assets\/index-.*\.css/, 1],
    ["/pc совсем без главного файла", CODE, /assets\/index-.*\.js/, 1e9],
  ];
  await Promise.all(
    ways.map(async ([name, what, file, n, more]) => {
      const it = await guest(more);
      await lose(it.page, file, n);
      await it.page.goto(calm + name.split(" ")[0]);
      for (let i = 0; i < 100 && it.loads < 2; i++) await Bun.sleep(100);
      const ok = await sees(it.page, what, n === 1 ? 12_000 : 4000);
      const once = it.loads === 2;
      if (n === 1)
        check(`${name}: страница обновилась сама и работает, журнал молчит`, ok && once && !it.fails.length, it.fails);
      else
        check(`${name}: одно обновление и одна запись хозяину`, !ok && once && it.fails.length === 1, [
          it.loads,
          it.fails,
        ]);
    }),
  );
}

/** Компьютер остался без карточки плеера: эфиру она не нужна, обновлять из-за неё страницу нельзя */
async function spare() {
  const it = await guest();
  await lose(it.page, /assets\/lock-/, 1e9);
  await it.page.goto(`${calm}/pc`);
  const ok = await sees(it.page, CODE);
  for (let i = 0; i < 120 && !it.fails.length; i++) await Bun.sleep(100);
  await Bun.sleep(1000);
  check("необязательная часть не дошла: эфир идёт, страница не обновлялась", ok && it.loads === 1, it.loads);
  check("необязательная часть не дошла: у хозяина одна запись", it.fails.length === 1, it.fails);
}

/** Chrome эту беду не показывает, поэтому смотрим саму сборку: с предзагрузкой Safari после одного сбоя
 *  не открывает файл, сколько страницу ни обновляй */
const listed = names
  .filter((f) => f.endsWith(".js"))
  .flatMap((f) => /m\.f=\[([^\]]*)\]/.exec(readFileSync(`${old}/assets/${f}`, "utf8"))?.[1]?.split(",") ?? []);
check(
  "в сборке нет предзагрузки скриптов",
  pages.every((f) => !readFileSync(`${old}/${f}`, "utf8").includes("modulepreload")) &&
    listed.every((x) => x.includes(".css")),
  listed,
);

const fall = (e: unknown) => check(`проверка дошла до конца: ${String(e)}`, false);
await Promise.all([between(), flaky(), never(), dead(), spare()].map((x) => x.catch(fall)));
await browser.close();
await Promise.all(servers.map(stop));
rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
