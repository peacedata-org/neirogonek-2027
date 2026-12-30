/** Ссылка на песню: один щелчок, и она играет без кино и заставки, адрес идёт за эфиром, обновление страницы вечер не сбивает.
 *  Запуск: bun run test song-link */
import { type BrowserContextOptions, chromium, type Frame, type Page } from "playwright-core";
import type { FromServer, Listed, View } from "../shared.ts";
import { base, shots } from "./site.ts";

let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
async function soon(what: () => boolean | Promise<boolean>, ms = 12_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await what()) return true;
  return false;
}
const ANDROID =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const TELLY =
  "Mozilla/5.0 (Linux; Android 11; MiTV-MOOQ1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/90.0.4430.210 Safari/537.36";
const LINUX = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const PC = { viewport: { width: 1280, height: 720 }, userAgent: LINUX };
const PHONE = { viewport: { width: 390, height: 844 }, userAgent: ANDROID, hasTouch: true, isMobile: true };
// Звук без нажатия запрещён, как в жизни
const chrome = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });

const songs = (await (await fetch(`${base}/songs`)).json()) as Listed[];
/** Последнее состояние эфира берём прямо из связи страницы с сервером */
async function visit(path: string, options: BrowserContextOptions) {
  const context = await chrome.newContext(options);
  const page = await context.newPage();
  page.on("pageerror", (e) => check(`${path}: ошибка на странице: ${e.message}`, false));
  const seen = { view: null as View | null };
  page.on("websocket", (ws) =>
    ws.on("framereceived", ({ payload }) => {
      const m = JSON.parse(String(payload)) as FromServer;
      if (m.type === "state") seen.view = m;
    }),
  );
  await page.goto(base + path);
  return { context, page, seen };
}
const sounds = (f: Page | Frame) => () =>
  f.evaluate(() => {
    const v = document.querySelector("video")!;
    return !v.paused && !v.muted && v.currentTime > 0.3 && v.src.includes("opener") === false;
  });
const drawn = (page: Page, what: string) =>
  page.locator(what).evaluate((x) => (x as HTMLImageElement).complete && (x as HTMLImageElement).naturalWidth > 0);
const fits = (page: Page, what: string) => page.locator(what).evaluate((x) => x.scrollWidth <= x.clientWidth + 1);
const at = (page: Page) => page.evaluate(() => location.pathname + location.search);
/** Кино и заставка не показались ни разу за это время */
const plain = (f: Page | Frame) =>
  f.evaluate(() => !document.querySelector("#tv.opener") && !document.querySelector("#ident.on"));

async function pick() {
  const { context, seen } = await visit("/pc", PC);
  await soon(() => !!seen.view);
  const next = seen.view!.next.map((s) => s.clip);
  await context.close();
  return next;
}

async function pc(clip: string, other: string) {
  const { context, page, seen } = await visit(`/s/${clip}`, PC);
  check("компьютер: адрес /pc", (await at(page)) === `/pc?s=${clip}`, await at(page));
  await page.locator("#door button").waitFor();
  await page.waitForTimeout(800);
  check("компьютер: кадр или обложка загрузились", await soon(() => drawn(page, "#door img")));
  check("компьютер: название помещается", await soon(() => fits(page, "#door b")));
  await page.screenshot({ path: `${shots}/link-pc-door.png` });
  check("компьютер: без нажатия вечер стоит", !!seen.view && !seen.view.on, seen.view?.on);
  await page.locator("#door button").click();
  check("компьютер: в эфире та самая песня", await soon(() => !!seen.view?.on && seen.view.song.clip === clip));
  check("компьютер: без кино и заставки", await plain(page));
  check("компьютер: песня идёт со звуком", await soon(sounds(page)));
  check("компьютер: кнопка ушла, код для телефона показан", await page.locator("#summon .qr svg").isVisible());
  check("компьютер: Аркадий молчит", !seen.view!.say && !(await page.locator("#door").count()));
  await page.screenshot({ path: `${shots}/link-pc-air.png` });

  const n = seen.view!.n;
  await page.keyboard.press("n");
  check("компьютер: песня сменилась", await soon(() => seen.view!.n !== n));
  const now = () => seen.view!.song.clip;
  check(
    "компьютер: адрес сменился с ней",
    await soon(async () => (await at(page)) === `/pc?s=${now()}`),
    await at(page),
  );
  const playing = now();
  await page.waitForTimeout(3000);
  await page.reload();
  await page.waitForTimeout(1500);
  check("компьютер: обновили страницу, кнопки нет", !(await page.locator("#door").count()));
  check("компьютер: та же песня не с начала", now() === playing && seen.view!.pos > 1, [now(), seen.view!.pos]);

  // В ту же вкладку вставили другую ссылку, Enter вместо мыши
  await page.goto(`${base}/s/${other}`);
  await page.locator("#door button").waitFor();
  await page.keyboard.press("Enter");
  check("компьютер: другая ссылка в той же вкладке", await soon(() => now() === other && !seen.view!.paused));
  check("компьютер: и она звучит", await soon(sounds(page)));
  await context.close();
}

async function phone(clip: string) {
  // Адрес скопировали с компьютера
  const { context, page, seen } = await visit(`/pc?s=${clip}`, PHONE);
  await page.locator("#begin:enabled").waitFor();
  check("телефон: переехали на /m", (await at(page)) === `/m?s=${clip}`, await at(page));
  check("телефон: просит «Играть»", (await page.locator("#begin").innerText()).trim() === "Играть");
  await page.waitForTimeout(800);
  check("телефон: кадр или обложка загрузились", await soon(() => drawn(page, "#from img")));
  check("телефон: название помещается", await soon(() => fits(page, "#from b")));
  await page.screenshot({ path: `${shots}/link-phone-door.png` });
  check("телефон: без нажатия вечер стоит", !!seen.view && !seen.view.on);
  await page.locator("#begin").tap();
  check("телефон: в эфире та самая песня", await soon(() => !!seen.view?.on && seen.view.song.clip === clip));
  const air = page.frames().find((f) => f.url().includes("#solo-"))!;
  check("телефон: без кино и заставки", await plain(air));
  check("телефон: песня идёт со звуком", await soon(sounds(air)));
  check("телефон: кнопка ушла, пульт на месте", await soon(async () => !(await page.locator("#veil").isVisible())));
  check("телефон: пульт открыт", await page.locator("#screen").isVisible());
  await page.screenshot({ path: `${shots}/link-phone-air.png` });
  await page.locator(".dock [data-t=more]").tap();
  const name = await page.locator("#share-song small").innerText();
  check(
    "телефон: в «Ещё» можно поделиться песней",
    songs.some((s) => name.includes(s.title)),
    name,
  );
  await page.screenshot({ path: `${shots}/link-phone-more.png` });
  await page.reload();
  await page.waitForTimeout(2500);
  check("телефон: после обновления песню заново не просит", (await page.locator("#from").isVisible()) === false);
  check("телефон: песня та же", seen.view!.song.clip === clip);
  await context.close();
}

/** Нажали «Играть», и связь пропала вместе с нажатием */
async function torn(clip: string, options: BrowserContextOptions) {
  const phone = options === PHONE;
  const who = phone ? "телефон" : "компьютер";
  const context = await chrome.newContext(options);
  const page = await context.newPage();
  let [lost, on] = [0, ""];
  await page.routeWebSocket(/\/live/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((m) => {
      const now = JSON.parse(String(m)) as FromServer;
      if (now.type === "state") on = now.on ? now.song.clip : "";
      ws.send(m);
    });
    ws.onMessage((m) => {
      if (lost || !String(m).includes('"a":"song"')) return server.send(m);
      lost = Date.now();
      void server.close();
      void ws.close();
    });
  });
  await page.goto(`${base}/s/${clip}`);
  const play = page.locator(phone ? "#begin:enabled" : "#door button");
  await play.click();
  check(`${who}: нажатие пропало`, await soon(() => !!lost));
  if (phone) {
    await page.waitForTimeout(1500);
    check("телефон: песню не забыли", await page.locator("#from").isVisible());
    await play.click({ timeout: 12_000 }); // кнопка вернулась
  }
  check(`${who}: связь вернулась, играет та самая песня`, await soon(() => on === clip, 15_000), on);
  const gone = page.locator(phone ? "#veil" : "#door");
  check(`${who}: кнопка ушла`, await soon(async () => !(await gone.isVisible())));
  await context.close();
}

/** Браузер ничего не запоминает: адрес за песней не идёт, зато обновление страницы вечер не сбивает */
async function forgetful(clip: string) {
  const context = await chrome.newContext(PHONE);
  await context.addInitScript(() => {
    for (const key of ["localStorage", "sessionStorage"])
      Object.defineProperty(window, key, {
        get() {
          throw new DOMException("Нет доступа", "SecurityError");
        },
      });
  });
  const page = await context.newPage();
  await page.goto(`${base}/s/${clip}`);
  await page.locator("#begin:enabled").tap();
  check("без хранилища: песня убрана из адреса", await soon(async () => (await at(page)) === "/m"), await at(page));
  const code = page.locator("#code:not(:empty)");
  const before = await code.textContent();
  await page.reload();
  check("без хранилища: после обновления тот же вечер", (await code.textContent()) === before);
  check("без хранилища: песню заново не просит", !(await page.locator("#from").isVisible()));
  await context.close();
}

async function telly(clip: string) {
  const { context, page, seen } = await visit(`/s/${clip}`, { ...PC, userAgent: TELLY });
  await page.locator("#door button").waitFor();
  check("телевизор: адрес /tv", (await at(page)) === `/tv?s=${clip}`, await at(page));
  await page.keyboard.press("Enter");
  check("телевизор: ОК включает песню", await soon(() => !!seen.view?.on && seen.view.song.clip === clip));
  check("телевизор: она звучит", await soon(sounds(page)));
  check("телевизор: одно нажатие, не пауза", !seen.view!.paused);
  await context.close();
}

async function plainVisits(clip: string) {
  const get = (path: string, agent = LINUX) =>
    fetch(base + path, { redirect: "manual", headers: { "user-agent": agent } });
  const card = await (await get(`/pc?s=${clip}`)).text();
  check(
    "мессенджеру: картинка и адрес песни",
    card.includes(`/s/${clip}"`) && /og:image" content="[^"]+\/c(ard|over)\//.test(card),
  );
  check("мессенджеру: общего заголовка нет", (card.match(/og:title/g) ?? []).length === 1);
  const gift = await (await get("/podarok")).text();
  const pictures = [...gift.matchAll(/og:image" content="([^"]+)"/g)].map((m) => new URL(m[1]!).pathname);
  check(
    "«Поделиться»: лендинг с открыткой",
    pictures.join() === "/gift.jpg" && gift.includes('id="start"'),
    pictures.join(),
  );
  const picture = await get("/gift.jpg");
  check("открытка на месте", picture.status === 200 && picture.headers.get("content-type") === "image/jpeg");
  const old = await (await get("/og.jpg")).arrayBuffer();
  check("по прежнему адресу она же", old.byteLength === (await picture.arrayBuffer()).byteLength);
  check("слеш на конце не мешает", (await get("/podarok/")).headers.get("location") === "/podarok");
  check("обычный адрес прежний", (await (await get("/pc")).text()).includes("персональный новогодний"));
  check("песни нет: на главную", (await get("/s/AAAAAAAAAAA")).headers.get("location") === "/");
  check("телефону сразу /m", (await get(`/s/${clip}`, ANDROID)).headers.get("location") === `/m?s=${clip}`);
  const { context, page } = await visit("/pc?s=AAAAAAAAAAA", PC);
  await page.waitForTimeout(800);
  check(
    "незнакомый номер: обычный вход",
    !(await page.locator("#door").count()) && (await page.locator("#big").isVisible()),
  );
  await context.close();
}

try {
  const [one, two, three] = await pick();
  await Promise.all([pc(one!, two!), phone(two!), telly(three!), plainVisits(one!)]);
  await Promise.all([torn(one!, PC), torn(two!, PHONE), forgetful(three!)]);
} finally {
  await chrome.close();
}
process.exit(failed ? 1 : 0);
