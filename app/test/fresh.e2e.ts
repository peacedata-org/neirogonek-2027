/** Выкладка у тех, кто уже открыл страницу: сама сменилась там, где терять нечего, и не тронута там, где есть что.
 *  Запуск: bun run test fresh */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { type BrowserContext, type BrowserContextOptions, chromium } from "playwright-core";
import { markOf } from "../mark.ts";
import { OFF } from "../server/fresh.ts";
import type { FromServer, Pages } from "../shared.ts";
import { PORT } from "./port.ts";
import { DIST, edit, studio } from "./release.ts";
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
/** А здесь пульт поправили сразу, телевизор прежний */
const only = edit(DIST, `${dir}/d`, "p", "D");
/** Метки сборки, как их назовёт сервер */
const marks = (dist: string) => {
  const [tv, remote] = ["index", "p"].map((x) => markOf(readFileSync(`${dist}/${x}.html`, "utf8")));
  return { tv: tv!, remote: remote! };
};
const until = async (what: () => unknown, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(40)) if (await what()) return true;
  return false;
};

const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const PHONE = { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true };
const errors: string[] = [];
async function open(url: string, more: BrowserContextOptions = {}, from?: BrowserContext) {
  const context = from ?? (await browser.newContext({ viewport: { width: 1280, height: 720 }, ...more }));
  const page = await context.newPage();
  await page.addInitScript(() => {
    if (location.protocol !== "http:") return; // сервер погасили посреди загрузки: это страница ошибки браузера
    localStorage.setItem("taught", "1");
    for (const x of ["home", "music", "screen", "more", "guests", "host"]) localStorage.setItem(`tip-${x}`, "1");
  });
  await agree(page);
  const it = { page, loads: 0, fails: [] as string[], marks: null as Pages | null };
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) it.loads++;
    if (r.url().endsWith("/beat") && r.postData()?.includes(`"fail"`)) it.fails.push(r.postData()!);
  });
  // Метки, которые сервер назвал этой странице последними
  page.on("websocket", (ws) =>
    ws.on("framereceived", ({ payload }) => {
      const m = JSON.parse(String(payload)) as FromServer;
      if (m.type === "ping" && m.pages) it.marks = m.pages;
    }),
  );
  await page.goto(url);
  return it;
}
type Guest = Awaited<ReturnType<typeof open>>;
/** Страница узнала именно эти метки. Не узнала: ждать дальше, что она ничего не сделает, бессмысленно */
async function told(name: string, x: Guest, want: { tv: string; remote: string }) {
  const knows = () => x.marks?.tv === want.tv && x.marks.remote === want.remote;
  if (!(await until(knows))) throw new Error(`${name}: страница не узнала метки ${JSON.stringify([want, x.marks])}`);
}
/** Узнала о выкладке, и прошло три её секунды: на себя она смотрит раз в секунду */
async function heard(name: string, them: Guest[], dist: string) {
  await Promise.all(them.map((x) => told(name, x, marks(dist))));
  await Bun.sleep(3000);
}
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
  const s = await studio(`${dir}/one`, PORT);
  const [idle, wide, pad, on] = await Promise.all([1, 2, 3, 4].map(() => open(`${s.base}/tv`)));
  const before = await code(idle!, TV_CODE);
  await code(wide!, TV_CODE);
  await wide!.page.keyboard.press("f");
  await pad!.page.keyboard.press("ArrowDown");
  await on!.page.keyboard.press("Enter");
  const home = await open(`${s.base}/`);
  await s.deploy(both);
  await heard("выкладка", [idle!, wide!, pad!, on!], both);
  check("минута покоя не прошла: страница прежняя", idle!.loads === 1);
  await Promise.all([idle!, wide!, pad!, on!].map(minute));
  check(
    "вечер не включён: страница телевизора обновилась сама",
    (await became(idle!, "B", 12_000)) && idle!.loads === 2,
  );
  check("комната и код прежние", (await code(idle!, TV_CODE)) === before);
  // Минута прошла у всех разом, и первая уже обновилась: остальным хватило бы и секунды
  await Bun.sleep(3000);
  check("на весь экран: осталась прежней", !(await version(wide!)) && wide!.loads === 1);
  check("и всё ещё на весь экран", await wide!.page.evaluate(() => !!document.fullscreenElement));
  check("открыт набор кода: осталась прежней", !(await version(pad!)) && pad!.loads === 1);
  check("вечер идёт: страница не перезагружалась", on!.loads === 1);
  check("лендинг не тронут", !(await version(home)) && home.loads === 1);
  check("новая страница по кругу не ходит", idle!.loads === 2);
  const said = [idle!, wide!, pad!, on!, home].map((x) => x.fails);
  check("хозяину писать не о чем", !said.some((x) => x.length), said);
  await s.stop();
}

/** Пульт и /m: меняются, когда к телефону вернулись, и встают на то же место */
async function phones() {
  const s = await studio(`${dir}/two`, PORT + 1);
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
  await heard("пульты", [music!, typing!, held!, idle!, air, alone], remote);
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

/** Рубильник выключен, и страница ждёт. Включили: обновилась, если отдали и правда новую */
async function stopped() {
  const s = await studio(`${dir}/three`, PORT + 2);
  const [tv, cut] = [await open(`${s.base}/tv`), await open(`${s.base}/tv`)];
  for (const x of [tv, cut]) await code(x, TV_CODE);
  // Посредник отдаёт прежнюю страницу: переходить на неё незачем
  const old = await Bun.file(`${DIST}/index.html`).text();
  let gave = 0;
  await cut.page.route(/\/tv$/, (r) => {
    gave++;
    return r.fulfill({ body: old, contentType: "text/html" });
  });
  writeFileSync(`${s.data}/${OFF}`, "");
  await s.deploy(both);
  await Promise.all([tv, cut].map(minute));
  await Bun.sleep(8000);
  check("рубильник выключен: страница прежняя", tv.loads === 1 && !(await version(tv)));
  rmSync(`${s.data}/${OFF}`);
  check("рубильник включили: обновилась", (await became(tv, "B", 20_000)) && tv.loads === 2);
  await until(() => gave);
  await Bun.sleep(1500);
  check("вместо новой отдают прежнюю: не перезагружаемся", gave > 0 && cut.loads === 1, [gave, cut.loads]);
  await s.stop();
}

/** Новая едет долго: рубильник успевают повернуть, пока она в пути */
async function late() {
  const s = await studio(`${dir}/four`, PORT + 3);
  const x = await open(`${s.base}/tv`);
  await code(x, TV_CODE);
  let asked = false;
  let arrive = () => {};
  const road = new Promise<void>((ok) => (arrive = ok));
  await x.page.route(/\/tv$/, async (r) => {
    asked = true;
    await road;
    await r.continue();
  });
  await s.deploy(both);
  await minute(x);
  await until(() => asked, 20_000);
  writeFileSync(`${s.data}/${OFF}`, "");
  await told("рубильник, пока новая ехала", x, { tv: "", remote: "" });
  await Bun.sleep(300); // нам слово сервера бывает слышно чуть раньше, чем самой странице
  arrive();
  await Bun.sleep(1500);
  check("рубильник выключили, пока новая ехала: не перезагружаемся", asked && x.loads === 1, [asked, x.loads]);
  await s.stop();
}

/** Выкладка поправила только пульт */
async function other() {
  const s = await studio(`${dir}/five`, PORT + 4);
  const tv = await open(`${s.base}/tv`);
  await code(tv, TV_CODE);
  await s.deploy(only);
  await told("правка пульта", tv, { tv: marks(DIST).tv, remote: marks(only).remote });
  await minute(tv);
  await Bun.sleep(8000);
  check("правили только пульт: телевизору всё равно", tv.loads === 1);
  await s.stop();
}

const fall = (name: string) => (e: Error) => check(`${name}: ${e.message.split("\n").slice(0, 3).join(" ")}`, false);
await Promise.all([
  screens().catch(fall("экраны")),
  phones().catch(fall("телефоны")),
  stopped().catch(fall("рубильник")),
  late().catch(fall("рубильник в пути")),
  other().catch(fall("правка пульта")),
]);
check("ошибок на страницах нет", !errors.length, errors);
await browser.close();
rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
