/** Выкладка у тех, кто уже открыл страницу: сама сменилась там, где терять нечего, и не тронута там, где есть что.
 *  Запуск: bun run test fresh */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { type BrowserContext, type BrowserContextOptions, chromium, type Page } from "playwright-core";
import { OFF } from "../server/fresh.ts";
import { PORT } from "./port.ts";
import { DIST, edit, serve } from "./release.ts";
import { agree } from "./sure.ts";

const dir = mkdtempSync(`${tmpdir()}/fresh-`);
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
/** Б: поправили и телевизор, и пульт. В: после Б поправили только пульт */
const both = edit(edit(DIST, `${dir}/b1`, "index", "B"), `${dir}/b`, "p", "B");
const remote = edit(both, `${dir}/c`, "p", "C");

/** Сервер, где выкладывают */
async function studio(port: number) {
  const data = `${dir}/${port}`;
  let server = await serve(data, port, DIST, { SHOW_FRESH: "0" });
  return {
    base: server.base,
    data,
    async deploy(dist: string) {
      await server.stop();
      server = await serve(data, port, dist, { SHOW_FRESH: "0" });
    },
    stop: () => server.stop(),
  };
}
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const PHONE = { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true };
const errors: string[] = [];
async function open(url: string, more: BrowserContextOptions = {}, from?: BrowserContext) {
  const context = from ?? (await browser.newContext({ viewport: { width: 1280, height: 720 }, ...more }));
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("taught", "1");
    for (const x of ["home", "music", "screen", "more", "guests", "host"]) localStorage.setItem(`tip-${x}`, "1");
  });
  await agree(page);
  const it = { page, loads: 0, fails: [] as string[] };
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) it.loads++;
    if (r.url().endsWith("/beat") && r.postData()?.includes(`"fail"`)) it.fails.push(r.postData()!);
  });
  await page.goto(url);
  return it;
}
type Guest = Awaited<ReturnType<typeof open>>;
const version = (x: Guest) => x.page.locator("html").getAttribute("data-release");
const code = (x: Guest, at: string) => x.page.locator(`${at}:not(:empty)`).first().innerText();
/** Дождались новой версии. false: за это время не сменилась */
const became = (x: Guest, name: string, timeout: number) =>
  x.page
    .locator(`html[data-release=${name}]`)
    .waitFor({ timeout, state: "attached" })
    .then(
      () => true,
      () => false,
    );
/** Прошла минута: ждать её по-настоящему незачем, переводим часы внутри страницы */
const minute = ({ page }: Guest) =>
  page.evaluate(() => {
    const real = performance.now.bind(performance);
    performance.now = () => real() + 61_000;
  });
/** Телефон убрали и достали */
async function pocket({ page }: Guest) {
  const turn = (hidden: boolean) =>
    page.evaluate((x) => {
      Object.defineProperty(document, "hidden", { get: () => x, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await turn(true);
  await Bun.sleep(300);
  await turn(false);
}

const TV_CODE = "#hello .codes";
/** Экран, где вечер не включён: обновляется через минуту покоя, а занятый остаётся */
async function screens() {
  const s = await studio(PORT);
  const [idle, wide, pad, on] = await Promise.all([1, 2, 3, 4].map(() => open(`${s.base}/tv`)));
  const before = await code(idle!, TV_CODE);
  await code(wide!, TV_CODE);
  await wide!.page.keyboard.press("f");
  await pad!.page.keyboard.press("ArrowDown");
  await on!.page.keyboard.press("Enter");
  const home = await open(`${s.base}/`);
  await s.deploy(both);
  await Bun.sleep(6000);
  check("минута покоя не прошла: страница прежняя", idle!.loads === 1);
  await Promise.all([idle!, wide!, pad!, on!].map(minute));
  check(
    "вечер не включён: страница телевизора обновилась сама",
    (await became(idle!, "B", 12_000)) && idle!.loads === 2,
  );
  check("комната и код прежние", (await code(idle!, TV_CODE)) === before);
  await Bun.sleep(8000);
  check("на весь экран: осталась прежней", !(await version(wide!)) && wide!.loads === 1);
  check("и всё ещё на весь экран", await wide!.page.evaluate(() => !!document.fullscreenElement));
  check("открыт набор кода: осталась прежней", !(await version(pad!)) && pad!.loads === 1);
  check("вечер идёт: страница не перезагружалась", on!.loads === 1);
  check("лендинг не тронут", !(await version(home)) && home.loads === 1);
  check("новая страница по кругу не ходит", idle!.loads === 2);
  check("хозяину писать не о чем", ![idle!, wide!, pad!, on!, home].some((x) => x.fails.length));
  await s.stop();
}

/** Пульт и /m: меняются, когда к телефону вернулись, и встают на то же место */
async function phones() {
  const s = await studio(PORT + 1);
  const tv = await open(`${s.base}/tv?new`);
  const room = await tv.page.evaluate(() => localStorage.getItem("room"));
  await code(tv, TV_CODE);
  await tv.page.keyboard.press("Enter");
  const guest = () => open(`${s.base}/remote#${room}`, PHONE);
  const [music, typing, held, idle] = await Promise.all([guest(), guest(), guest(), guest()]);
  const tab = (x: Guest, name: string) => x.page.locator(`.dock [data-t=${name}]`).click();
  await tab(music!, "music");
  await music!.page.locator("#lists [data-l=all]").click();
  await music!.page.locator("#list .row").first().waitFor();
  await Bun.sleep(700);
  await music!.page.evaluate(() => scrollTo(0, 2400));
  await Bun.sleep(300);
  await tab(typing!, "music");
  await typing!.page.locator("#find").fill("абба");
  await tab(held!, "more");
  await held!.page.locator("#evening summary").click();
  await tab(idle!, "screen");
  const air = await open(`${s.base}/m`, PHONE);
  const alone = await open(`${s.base}/m`, PHONE);
  await air.page.locator("#begin:enabled").click();
  await alone.page.locator("#begin:enabled").waitFor();
  const pass = await alone.page.locator("#code").textContent();
  // В соседней вкладке этого же телефона открыли пульт другого вечера
  const mine = await music!.page.locator("#code").textContent();
  await music!.page.evaluate(() => localStorage.setItem("remote", "AAAAAAAAAAAAAAAA"));

  await s.deploy(remote);
  await Bun.sleep(5000);
  check("пульт в руках: сам не обновляется", music!.loads === 1 && !(await version(music!)));
  for (const x of [music!, typing!, held!, air, alone]) await pocket(x);
  const seen = async (x: Guest) => ({
    y: await x.page.evaluate(() => scrollY),
    list: await x.page.locator("#lists [aria-selected=true]").getAttribute("data-l"),
    tab: await x.page.locator(".dock [aria-selected=true]").getAttribute("data-t"),
    open: await x.page.locator("#music").isVisible(),
  });
  check("пульт достали из кармана: обновился", (await became(music!, "C", 8000)) && music!.loads === 2);
  await Bun.sleep(1200);
  const spot = await seen(music!);
  check(
    "и открыт на том же месте",
    spot.open && spot.tab === "music" && spot.list === "all" && Math.abs(spot.y - 2400) < 5,
    spot,
  );
  const its = await music!.page.locator("#code").textContent();
  check("и ведёт свой вечер, а не тот, что в соседней вкладке", !!mine && its === mine, [mine, its]);
  check("/m, где вечер не включён: обновился, вечер тот же", await became(alone, "C", 8000));
  await alone.page.locator("#begin:enabled").waitFor();
  check("код вечера на /m прежний", (await alone.page.locator("#code").textContent()) === pass);
  await Bun.sleep(3000);
  check("набирают песню: пульт прежний", typing!.loads === 1 && !(await version(typing!)));
  check("раскрыт код вечера: пульт прежний", held!.loads === 1 && !(await version(held!)));
  check("эфир на /m идёт: не тронут", air.loads === 1 && !(await version(air)));
  check("пульт не доставали: прежний", idle!.loads === 1 && !(await version(idle!)));
  // Поправили только пульт: со страницей телевизора ничего не должно быть
  check("пульты на экране телевизора не отразились", tv.loads === 1);
  await s.stop();
}

/** Рубильник и беда со связью: страница ждёт */
async function stopped() {
  const s = await studio(PORT + 2);
  const [tv, cut, late] = [await open(`${s.base}/tv`), await open(`${s.base}/tv`), await open(`${s.base}/tv`)];
  for (const x of [tv, cut, late]) await code(x, TV_CODE);
  // Посредник отдаёт прежнюю страницу: переходить на неё незачем
  const old = await Bun.file(`${DIST}/index.html`).text();
  await cut.page.route(/\/tv$/, (r) => r.fulfill({ body: old, contentType: "text/html" }));
  // А сюда новая едет долго: рубильник успеют повернуть, пока она в пути
  let asked = false;
  let arrive = () => {};
  const road = new Promise<void>((ok) => (arrive = ok));
  await late.page.route(/\/tv$/, async (r) => {
    asked = true;
    await road;
    await r.continue();
  });
  writeFileSync(`${s.data}/${OFF}`, "");
  await s.deploy(both);
  await Promise.all([tv, cut, late].map(minute));
  await Bun.sleep(8000);
  check("рубильник выключен: страница прежняя", tv.loads === 1 && !(await version(tv)));
  rmSync(`${s.data}/${OFF}`);
  check("рубильник включили: обновилась", (await became(tv, "B", 20_000)) && tv.loads === 2);
  check("вместо новой отдают прежнюю: не перезагружаемся", cut.loads === 1);
  for (let i = 0; i < 100 && !asked; i++) await Bun.sleep(100);
  writeFileSync(`${s.data}/${OFF}`, "");
  await Bun.sleep(6500);
  arrive();
  await Bun.sleep(1500);
  check("рубильник выключили, пока новая ехала: не перезагружаемся", asked && late.loads === 1, [asked, late.loads]);
  rmSync(`${s.data}/${OFF}`);
  // Следующая выкладка поправила только пульт
  await s.deploy(remote);
  await minute(tv);
  await Bun.sleep(8000);
  check("правили только пульт: телевизору всё равно", tv.loads === 2);
  await s.stop();
}

const fall = (name: string) => (e: Error) => check(`${name}: ${e.message.split("\n").slice(0, 3).join(" ")}`, false);
await Promise.all([
  screens().catch(fall("экраны")),
  phones().catch(fall("телефоны")),
  stopped().catch(fall("рубильник")),
]);
check("ошибок на страницах нет", !errors.length, errors);
await browser.close();
rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
