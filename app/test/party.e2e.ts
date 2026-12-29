/** Гости, тайные миссии и премия: телевизор и два телефона в настоящем браузере. Снимки показывают задания! */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { agree } from "./sure.ts";
import { mute, old } from "./old.ts";
import { MISSIONS } from "../server/parts/missions.ts";
import type { View } from "../shared.ts";
import { selectTile } from "./menu.ts";
import { PORT } from "./port.ts";
import { storyFits } from "./story-fit.ts";

// Миссии и премия друг от друга не зависят: без PARTY_PART запускаем обе части сразу
const PART = process.env.PARTY_PART;
if (!PART) {
  const codes = await Promise.all(
    ["missions", "awards"].map((part, k) => {
      const env = { ...process.env, PARTY_PART: part, TEST_PORT: String(PORT + k) };
      const cmd = ["bun", import.meta.path, ...process.argv.slice(2)];
      return Bun.spawn(cmd, { env, stdout: "inherit", stderr: "inherit" }).exited;
    }),
  );
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const near = `${import.meta.dir}/../../data`;
const REAL = process.env.HOME_DATA ?? (existsSync(near) ? near : `${process.env.HOME}/code/new-2027/data`);
const data = mkdtempSync(`${tmpdir()}/party-`);
const shots = process.argv[2] ?? "/tmp/shots-party";
mkdirSync(shots, { recursive: true });
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT) };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 80 && !(await fetch(base).catch(() => null)); i++) await Bun.sleep(100);

let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
const errors: string[] = [];
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
try {
  /** Всё, что сервер прислал странице */
  const listen = (page: Page) => {
    const got: string[] = [];
    page.on("websocket", (ws) => ws.on("framereceived", (f) => got.push(String(f.payload))));
    return got;
  };
  const tv = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  tv.on("pageerror", (e) => errors.push(e.message));
  const tvGot = listen(tv);
  let view: View | null = null;
  tv.on("websocket", (ws) =>
    ws.on("framereceived", (f) => {
      const m = JSON.parse(String(f.payload)) as View;
      if (m.type === "state") view = m;
    }),
  );
  const now = () => view!;
  await tv.goto(`${base}/tv?new`);
  await tv.waitForTimeout(600);
  const room = readdirSync(`${data}/rooms`)[0]!.replace(".json", "");
  const phone = async (aged = false) => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    if (aged) await old(page.context());
    await page.addInitScript(() => localStorage.setItem("taught", "1"));
    page.on("pageerror", (e) => errors.push(`пульт: ${e.message}`));
    await agree(page);
    const got = listen(page);
    await page.goto(`${base}/remote#${room}`);
    await page.locator('[data-t="more"]').click();
    await page.locator("#toGuests").click();
    await page.waitForTimeout(400);
    return { page, got };
  };
  /** Кадр на экране вместе со своей репликой. Она повторяет его слова, поэтому субтитры спрятаны и доску не закроют.
   *  was: что было до нажатия, тогда ждём следующий кадр */
  const drawn = async (was?: View) => {
    for (let i = 0; i < 200; i++) {
      const { story, say, sayn } = now();
      const next = !was || (story?.step !== was.story?.step && sayn !== was.sayn);
      if (story?.slide && say && next) {
        const ready = await tv.evaluate(
          (count) =>
            document.querySelector("#story header")!.children[1]!.textContent === count &&
            getComputedStyle(document.getElementById("sub")!).display === "none",
          `${story.step + 1} из ${story.total}`,
        );
        if (ready) return true;
      }
      await tv.waitForTimeout(50);
    }
    return false;
  };
  /** Доехало всё, что не крутится без конца. Не дождались: кадр уже стоит, мерим как есть */
  const calm = () =>
    tv
      .waitForFunction(
        () =>
          document
            .getAnimations()
            .every((a) => a.playState !== "running" || a.effect?.getComputedTiming().endTime === Infinity),
        null,
        { timeout: 2000, polling: 50 },
      )
      .catch(() => {});
  const shot = async (name: string) => {
    // Первый кадр после меню и Соня: меняется вся сцена
    if (/-(empty|live)$/.test(name)) await tv.waitForTimeout(900);
    else {
      if (!(await drawn())) check(`${name}: кадр на экране, субтитры под ним спрятаны`, false);
      await calm();
    }
    for (const [width, height] of [
      [1920, 1080],
      [1280, 720],
    ] as const) {
      await tv.setViewportSize({ width, height });
      await tv.waitForTimeout(150);
      if (height === 720 && name !== "awards-live") check(`${name} на 720p помещается`, await storyFits(tv));
      await tv.screenshot({ path: `${shots}/${name}-${height}.png` });
    }
    await tv.setViewportSize({ width: 1920, height: 1080 });
  };
  const fits = () => storyFits(tv);
  const title = () => tv.locator("#story h1").textContent();
  const onScreen = async () => {
    const now = await title();
    return MISSIONS.some((m) => m.text === now) && (await fits());
  };
  const until = async (text: string) => {
    for (let i = 0; i < 100; i++) {
      if ((await title())?.includes(text)) return true;
      await tv.waitForTimeout(200);
    }
    return false;
  };
  const step = async (key = "Enter") => {
    await tv.keyboard.press(key);
    await tv.waitForTimeout(250);
  };
  /** Следующий кадр той же передачи */
  const turn = async () => {
    const was = now();
    await tv.keyboard.press("Enter");
    if (!(await drawn(was)))
      check(`после кадра ${was.story!.step + 1} встал следующий, субтитры под ним спрятаны`, false);
  };

  // Заставка канала идёт, пока подключаются телефоны. Сначала видим её саму: до неё «заставки нет» тоже правда
  await tv.keyboard.press("Enter");
  await tv.locator("#ident.on").waitFor({ timeout: 10_000 });
  const [a, b] = await Promise.all([phone(), phone()]);
  await a.page.screenshot({ path: `${shots}/phone-empty.png`, fullPage: true });
  await tv.locator("#ident.on").waitFor({ state: "detached", timeout: 15_000 });
  await tv.waitForTimeout(300);
  await step("Escape");
  await selectTile(tv, PART === "awards" ? "awards" : "missions");

  const NAMES = ["Вега", "Людмила", "Константинопольский", "Мистер Кассиопеев"];
  const add = async (page: Page, name: string) => {
    await page.locator("#party form input").fill(name);
    await page.locator("#party form button").click();
    await page.waitForTimeout(250);
  };
  const addAll = async () => {
    for (const [k, name] of NAMES.entries()) await add(k % 2 ? b.page : a.page, name);
  };
  const missions = async () => {
    await step();
    check("без агентов телевизор зовёт к телефону", await until("Агентов пока нет"));
    check("миссии без агентов: инструкция помещается", await fits());
    await shot("missions-empty");
    // Реплики начинаются одинаково, а на экране только часть: сверяем с той, что сервер прислал последней
    const said = () => {
      const views = tvGot.map((x) => JSON.parse(x) as { type: string; say?: string | null });
      return views.filter((x) => x.type === "state").pop()?.say ?? "";
    };
    const stale = said();
    await addAll();
    check("имена видны на обоих телефонах", (await b.page.locator("#party .list .fact").count()) === 4);
    await add(b.page, "вега");
    check("повтор объясняем", /уже в списке/.test((await b.page.locator("#party p").first().textContent()) ?? ""));

    const free = (page: Page, name: string) => page.locator("#party .free button", { hasText: name });
    await free(a.page, "Вега").click();
    await free(b.page, NAMES[1]!).click();
    await a.page.waitForTimeout(400);
    const has = (got: string[], text: string) => got.some((x) => x.includes(text));
    const text = async (page: Page) => (await page.locator("#party .card p").first().textContent())!;
    const first = await text(a.page);
    const second = await text(b.page);
    check("телевизор сам увидел новых агентов", (await title()) === "В деле 2 агента");
    await tv.waitForTimeout(400);
    // Новые слова могли уже зазвучать, а вот прежних на экране быть не должно
    const caption = await tv
      .locator("#sub")
      .evaluate((e) => (getComputedStyle(e).opacity === "0" ? "" : e.textContent!));
    check(`старые субтитры новый кадр не закрывают: ${caption}`, said() !== stale && said().includes(caption));
    await a.page.screenshot({ path: `${shots}/phone-mission.png`, fullPage: true });
    await a.page.locator("#party .both").click();
    await a.page.waitForTimeout(300);
    const swapped = await text(a.page);
    check("задание меняется один раз", swapped !== first && !(await a.page.locator("#party .both").count()));
    await free(a.page, "Константинопольский").click();
    await a.page.locator("#party .main").last().click();
    await a.page.waitForTimeout(300);
    await a.page.locator("#party .main").first().click();
    await a.page.waitForTimeout(400);
    check("задания прячутся", !(await a.page.locator("#party .card p").count()));
    await a.page.screenshot({ path: `${shots}/phone-hidden.png`, fullPage: true });
    await a.page.reload();
    await a.page.locator('[data-t="more"]').click();
    await a.page.locator("#toGuests").click();
    await a.page.waitForTimeout(500);
    const cards = a.page.locator("#party .card");
    check("после перезагрузки телефон помнит своих агентов", (await cards.count()) === 2);
    await cards.first().locator("[aria-pressed]").click();
    await a.page.waitForTimeout(300);
    check("чужие миссии на другой телефон не уходили", ![first, swapped].some((t) => has(b.got, t)));
    check("и на первый тоже", !has(a.got, second));
    check("на телевизор до разоблачения не ушло ничего", !MISSIONS.some((m) => has(tvGot, m.text)));

    check("миссии с агентами: инструкция помещается", await fits());
    await shot("missions-start");
    let done = 0;
    for (let k = 1; k <= 3; k++) {
      await turn();
      check(`агент ${k}: задание на экране`, await onScreen());
      if (k === 1) await shot("missions-task");
      await turn();
      check(`агент ${k}: имя влезает`, NAMES.includes((await title())!) && (await fits()));
      if (/✓/.test((await tv.locator("#story .note").textContent())!)) done++;
      await shot(`missions-agent${k}`);
    }
    check("отметка «Выполнено» дошла", done === 1);
    await turn();
    check("итог", (await title()) === "Выполнено 1 из 3");
    check("итог миссий не закрывает реплику", await fits());
    await shot("missions-total");
    await step();
    check("после итога меню", await tv.locator("#menu").isVisible());
  };
  /** Старый телефон не знает dialog: шторка это просто слой поверх страницы */
  const aged = async () => {
    const { page } = await phone(true);
    const sheet = page.locator(".picker");
    const awards = sheet.locator(".all button");
    check("старый телефон: закрытой шторки не видно", await sheet.isHidden());
    await page.locator("#party [data-do=peek]").click();
    const second = page.locator("#party .prize").nth(1);
    const open = async () => {
      await second.click();
      await page.waitForTimeout(400);
    };
    await open();
    await page.screenshot({ path: `${shots}/phone-picker-old.png` });
    const now = await sheet.locator('.all [aria-pressed="true"] b').allTextContents();
    check("старый телефон: шторка открылась, награда отмечена", now.join() === (await second.locator("b").innerText()));
    await sheet.locator(".all").hover();
    await page.mouse.wheel(0, 9000);
    await page.waitForTimeout(400);
    const { y, height } = (await awards.last().boundingBox())!;
    check("старый телефон: шторка листается до конца", y > 100 && y + height <= 844);
    await sheet.getByLabel("Закрыть").click();
    check("старый телефон: крестик закрывает", await sheet.isHidden());
    await open();
    await page.goBack();
    await page.waitForTimeout(400);
    check("старый телефон: «Назад» закрывает", (await sheet.isHidden()) && (await second.isVisible()));
    await open();
    const next = await awards.last().locator("b").innerText();
    await awards.last().click();
    await page.waitForTimeout(400);
    check(
      "старый телефон: награда вручена",
      (await second.locator("b").innerText()) === next && (await sheet.isHidden()),
    );
    const lost = await mute(page);
    check(`старый телефон: все aria дошли до атрибутов ${lost.slice(0, 4).join("; ")}`, !lost.length);
    await page.context().close();
  };
  const awards = async () => {
    await step();
    check("без гостей телевизор просит имена", await until("Кого награждаем"));
    check("премия без гостей: инструкция помещается", await fits());
    await shot("awards-empty");
    await addAll();
    await b.page.locator("#party [data-do=peek]").click();
    const prizes = b.page.locator("#party .prize");
    const values = () => prizes.locator("b").allTextContents();
    const sheet = b.page.locator(".picker");
    const was = await values();
    await prizes.first().click();
    await b.page.waitForTimeout(400);
    check("шторка не зовёт клавиатуру", !(await sheet.locator("input").evaluate((e) => e === document.activeElement)));
    await b.page.screenshot({ path: `${shots}/phone-picker.png` });
    await b.page.emulateMedia({ colorScheme: "dark" });
    await b.page.screenshot({ path: `${shots}/phone-picker-dark.png` });
    await b.page.emulateMedia({ colorScheme: "light" });
    await sheet
      .locator(".all button")
      .filter({ has: b.page.getByText(was[1]!, { exact: true }) })
      .click();
    await b.page.waitForTimeout(300);
    const now = await values();
    check("награды меняются местами", now[0] === was[1] && now[1] === was[0] && new Set(now).size === 4);
    await prizes.first().click();
    await b.page.mouse.click(190, 30);
    check("нажали мимо: шторка закрылась", !(await sheet.isVisible()));
    const OWN = "Высокопревосходительство новогоднего сто";
    await prizes.first().click();
    await sheet.locator("input").fill(OWN);
    await sheet.locator("input").press("Enter");
    await b.page.waitForTimeout(300);
    check("своя номинация вписалась", (await values())[0] === OWN && !(await sheet.isVisible()));
    await b.page.screenshot({ path: `${shots}/phone-awards.png`, fullPage: true });
    await aged();
    check(
      "на телефоне ничего не вылезает вбок",
      await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    );

    check("появились гости, и кадр сменился", await until("Награды нашли"));
    check("премия с гостями: инструкция помещается", await fits());
    await shot("awards-start");
    const winners: string[] = [];
    const shown: string[] = [];
    for (let k = 0; k < 5; k++) {
      await turn();
      check(`номинация ${k + 1} влезает`, (await title())!.startsWith("«") && (await fits()));
      shown.push((await title())!);
      if (!k) await shot("awards-prize");
      if (shown[k] === `«${OWN}»`) await shot("awards-own");
      if (!k) await add(a.page, "Лира"); // опоздавший гость
      if (!k) check("номинация сама сменилась именем", await until(NAMES[0]!));
      else await turn();
      winners.push((await title())!);
      check(`победитель ${k + 1} влезает`, await fits());
      await shot(`awards-winner${k + 1}`);
    }
    check(
      "награду получил каждый, и опоздавший тоже",
      [...NAMES, "Лира"].every((n) => winners.includes(n)),
    );
    check("своя номинация прозвучала", shown.includes(`«${OWN}»`));
    await turn();
    await shot("awards-sonya");
    await step();
    check("в финале кошка Соня", /Соня/.test((await tv.locator("#live").textContent())!));
    await shot("awards-live");
  };
  await (PART === "awards" ? awards() : missions());
  check("ошибок на страницах нет", !errors.length);
  if (errors.length) console.log(errors);
} finally {
  await browser.close();
  server.kill();
  await server.exited;
  rmSync(data, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
