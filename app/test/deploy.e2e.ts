/** Выкладка у гостя на глазах: старая страница с новой сборкой, часть страницы не дошла, обновление без круга, тихий журнал.
 *  Запуск: bun run test deploy.
 *  WEBKIT: путь к WebKit, тогда всё проверяем в нём */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { type BrowserContextOptions, chromium, type Page, webkit } from "playwright-core";
import { PORT } from "./port.ts";
import { assets, DIST as old, pages, release, serve } from "./release.ts";
import { agree } from "./sure.ts";

const dir = mkdtempSync(`${tmpdir()}/deploy-`);
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}

const next = release(old, `${dir}/next`);

/** Выкладываем на одном сервере, а файлы теряются у гостей другого: проверки идут разом */
const calm = `http://127.0.0.1:${PORT}`;
const busy = `http://127.0.0.1:${PORT + 1}`;
const start = (base: string, dist: string) => serve(`${dir}/${new URL(base).port}`, Number(new URL(base).port), dist);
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

/** Файлы, которые не доходят: первые n раз. asked: сколько раз их просили, lost: сколько раз уже отказали */
async function lose(page: Page, what: RegExp, n: number) {
  const left = { n, asked: 0, lost: 0 };
  await page.route(what, async (r) => {
    left.asked++;
    if (left.n-- <= 0) return r.continue();
    await r.abort();
    left.lost++;
  });
  return left;
}
/** Ждёт и подгоняет часы страницы: паузы между попытками (lazy.ts) проходят быстро, а файлы едут по-настоящему.
 *  Только пока вечер на странице не начат: живой связи такие часы ни к чему. Шагов немного: за десять минут по часам
 *  страница вправе обновиться ещё раз. В Safari часы не трогаем */
async function hurry(page: Page, what: string, done: () => boolean) {
  const end = Date.now() + 40_000;
  for (let i = 0; !done(); i++) {
    if (Date.now() > end) throw new Error(`не дождались: ${what}`);
    // Страница как раз обновляется: подгоним в следующий раз
    if (!safari && i < 100) await page.clock.fastForward(500).catch(() => {});
    await Bun.sleep(50);
  }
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
  await servers[1].stop();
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
  const phoned = await lose(it.page, /assets\/phone-.*\.js/, 2);
  await lose(it.page, /assets\/solo-.*\.css/, 1);
  await lose(it.page, /assets\/solo-.*\.js/, 1);
  if (!safari) await it.page.clock.install();
  await it.page.goto(`${calm}/m`);
  // Дальше открывается эфир, и он ждёт по-настоящему
  if (!safari) await hurry(it.page, "третья попытка взять файл", () => phoned.asked > 2);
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
  if (!safari) await it.page.clock.install();
  await it.page.goto(`${calm}/m`);
  await hurry(it.page, "запись хозяину", () => it.fails.length > 0);
  // Страница просит ещё раз, но больше не обновляется
  if (safari) await Bun.sleep(9000);
  else {
    const { asked } = left;
    await hurry(it.page, "ещё одна попытка после записи", () => left.asked > asked);
    for (let i = 0; i < 100 && left.lost < left.asked; i++) await Bun.sleep(50);
    await Bun.sleep(1000); // отказ дошёл: будь здесь лишнее обновление, оно бы уже началось
  }
  check("файл не доходит: страница обновилась один раз", it.loads === 2, it.loads);
  check("файл не доходит: у хозяина одна запись", it.fails.length === 1, it.fails);
  left.n = 0;
  const { asked } = left;
  if (!safari) await hurry(it.page, "попытка после того, как связь появилась", () => left.asked > asked);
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

/** Браузер вставил в страницу своё, как Via на Android. Чужое не дошло или закрыто от чтения, а страница цела */
async function foreign() {
  const ways: [string, string, string, number, string, BrowserContextOptions?][] = [
    ["чужие стили не дошли", "/m", "/via_inject_blocker.css", 404, "#begin:enabled", phone],
    ["чужие стили закрыты от чтения", "/tv", "https://foreign.example/look.css", 200, CODE],
    ["чужой скрипт не дошёл", "/tv", "/extra.js", 404, CODE],
  ];
  await Promise.all(
    ways.map(async ([name, path, url, status, what, more]) => {
      const it = await guest(more);
      let asked = 0;
      await it.page.route(new URL(url, calm).href, (r) => {
        asked++;
        return r.fulfill({ status, contentType: "text/css", body: "html{--foreign:1}" });
      });
      await it.page.addInitScript((src) => {
        const style = src.endsWith(".css");
        const put = () => {
          const tag = document.createElement(style ? "link" : "script");
          if (style) Object.assign(tag, { rel: "stylesheet", href: src });
          else Object.assign(tag, { type: "module", src });
          document.head.append(tag);
        };
        // Скрипт вставляем, когда сторож уже слушает ошибки, а стили до него: он запоминает их, как только придёт
        if (!style) return addEventListener("DOMContentLoaded", put);
        new MutationObserver((_, eye) => {
          if (!document.head) return;
          eye.disconnect();
          put();
        }).observe(document, { childList: true, subtree: true });
      }, url);
      await it.page.goto(calm + path); // ждёт load, а с ним и чужой файл
      const ok = await sees(it.page, what);
      await Bun.sleep(1000); // сторож уже посмотрел: будь здесь лишнее обновление, оно бы началось
      check(`${name}: ${path} работает и не обновляется, журнал молчит`, ok && asked === 1 && quiet(it), [
        ok,
        asked,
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
const listed = assets(old)
  .filter((f) => f.endsWith(".js"))
  .flatMap((f) => /m\.f=\[([^\]]*)\]/.exec(readFileSync(`${old}/assets/${f}`, "utf8"))?.[1]?.split(",") ?? []);
check(
  "в сборке нет предзагрузки скриптов",
  pages(old).every((f) => !readFileSync(`${old}/${f}`, "utf8").includes("modulepreload")) &&
    listed.every((x) => x.includes(".css")),
  listed,
);

const fall = (e: unknown) => check(`проверка дошла до конца: ${String(e)}`, false);
await Promise.all([between(), flaky(), never(), dead(), foreign(), spare()].map((x) => x.catch(fall)));
await browser.close();
await Promise.all(servers.map((x) => x.stop()));
rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
