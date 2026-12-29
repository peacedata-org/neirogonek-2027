/** Плохая связь у пульта: одно нажатие это одна песня, кнопка ждёт и отпускает, время не прыгает назад.
 *  Запуск: bun run test slow */
import { chromium, type Frame, type Page, type WebSocketRoute } from "playwright-core";
import type { Command, FromServer, ToServer, View } from "../shared.ts";
import { firefox, found } from "./firefox.ts";
import { base, shots } from "./site.ts";

let failed = 0;
const check = (what: string, ok: boolean, more: unknown = "") => {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : more);
};
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const nap = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const until = async (what: () => unknown, ms = 9000) => {
  for (const end = Date.now() + ms; Date.now() < end; await nap(50)) if (await what()) return true;
  return false;
};

/** Связь пульта: как долго идут сообщения и что с ними по дороге случается */
class Net {
  /** Мс в каждую сторону */
  lag = 0;
  /** Нажатия, которые ушли с пульта */
  sent: Command[] = [];
  /** Нажатие пропало по дороге */
  lose = false;
  /** Ответы пропали по дороге */
  deaf = false;
  /** Связи нет совсем */
  off = false;
  /** Отчёты экрана о времени не приходят */
  dumb = false;
  /** Сколько отчётов экрана дошло с опозданием от полутора секунд */
  stale = 0;
  /** Что дописать к состоянию эфира */
  fake: ((v: View) => void) | null = null;
  /** Последнее состояние, как его видит сам сервер */
  view!: View;
  private queue = { up: Promise.resolve(), down: Promise.resolve() };
  private page: WebSocketRoute | null = null;

  /** Порядок сообщений связь не меняет, даже если стала быстрее */
  private carry(way: "up" | "down", work: () => void) {
    const at = Date.now() + this.lag;
    this.queue[way] = this.queue[way].then(async () => {
      if (at > Date.now()) await nap(at - Date.now());
      work();
    });
  }
  route(page: WebSocketRoute) {
    if (this.off) return void page.close();
    this.page = page;
    const server = page.connectToServer();
    page.onMessage((m) => {
      const x = JSON.parse(String(m)) as ToServer;
      if ("do" in x) this.sent.push(x.do);
      if ("do" in x && this.lose) return;
      this.carry("up", () => server.send(m));
    });
    server.onMessage((m) => {
      const x = JSON.parse(String(m)) as FromServer;
      if (x.type === "state") this.view = structuredClone(x);
      if (x.type === "progress" && this.view?.n === x.n) Object.assign(this.view, { pos: x.pos, dur: x.dur });
      if (this.deaf || (this.dumb && x.type === "progress")) return;
      const came = Date.now();
      this.carry("down", () => {
        if (this.page !== page) return;
        if (x.type === "progress" && Date.now() - came >= 1500) this.stale++;
        if (x.type === "state") this.fake?.(x);
        page.send(JSON.stringify(x));
      });
    });
  }
  async cut(ms = 0) {
    this.off = true;
    this.deaf = this.lose = false;
    this.queue = { up: Promise.resolve(), down: Promise.resolve() };
    const { page } = this;
    this.page = null;
    await page?.close();
    await nap(ms);
    this.off = false;
  }
  /** Что нажали с прошлого раза */
  take() {
    return this.sent.splice(0);
  }
  names = () => this.sent.map((x) => x.a).join();
}

/** Телевизор, уже начатый эфир и пульты к нему */
async function evening(clips?: (page: Page) => Promise<void>) {
  const tv = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
  await clips?.(tv);
  await tv.goto(`${base}/tv?new`);
  await tv.locator("#tiles .tile").first().waitFor({ state: "attached" });
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  const open = async (more: { width?: number; dark?: boolean; path?: string } = {}) => {
    const { width = 390, dark, path = `/remote#${room}` } = more;
    const c = await browser.newContext({
      viewport: { width, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
      colorScheme: dark ? "dark" : "light",
    });
    await c.addInitScript(() => {
      localStorage.setItem("taught", "1");
      localStorage.setItem("tip-screen", "1");
      // Какие кнопки ждали хоть мгновение
      const w = window as unknown as { waited: string[] };
      w.waited = [];
      new MutationObserver((all) => {
        for (const { target } of all)
          if ((target as Element).matches("button.wait")) w.waited.push((target as HTMLElement).dataset.a ?? "строка");
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ["class"] });
    });
    const p = await c.newPage();
    p.setDefaultTimeout(6000);
    p.on("pageerror", (e) => check(`ошибка на пульте: ${e.message}`, false));
    const net = new Net();
    // На /m свою связь держит и кадр эфира: её не трогаем
    await p.routeWebSocket(
      (url) => url.pathname === "/live" && url.searchParams.get("as") !== "tv",
      (ws) => net.route(ws),
    );
    await p.goto(base + path);
    return { p, net };
  };
  const begin = async () => {
    const one = await open();
    await one.p.locator("#start").tap();
    await until(() => one.net.view?.dur > 0, 15_000);
    return one;
  };
  return { tv, open, begin };
}
type Pult = { p: Page; net: Net };
const tab = (p: Page | Frame, name: string) => p.locator(`.dock [data-t=${name}]`).tap();
const label = (p: Page, a: string) => p.locator(`.acts [data-a=${a}] span`).innerText();
const waits = (p: Page, at = "button.wait") => p.locator(at).count();
const strip = async (p: Page) => ((await p.locator("#strip").isVisible()) ? p.locator("#strip span").innerText() : "");
const seconds = (p: Page) =>
  p.evaluate(() => {
    const [m, s] = document.querySelectorAll("#seek span")[0]!.textContent!.split(":");
    return Number(m) * 60 + Number(s);
  });
/** Двигает часы страницы вперёд, чтобы не ждать долгий срок. page.clock тут не годится: он подменил бы и performance.now,
 *  а по нему идёт время песни */
const later = (at: Page | Frame, ms: number) =>
  at.evaluate((ms) => {
    const { now } = Date;
    Date.now = () => now() + ms;
  }, ms);
/** На столько двигаем, когда ждём «не дошло». Больше нельзя: сервер подаёт голос раз в четыре секунды, и пульт решил бы,
 *  что связь оборвалась */
const SOONER = 5000;
const MISSED = "Нажатие не дошло. Попробуйте ещё раз";
const NEXT = ".acts [data-a=next]";

/** Хорошая связь: кнопка отвечает сразу, а ожидания не видно никогда */
async function good() {
  const { begin } = await evening();
  const { p, net } = await begin();
  await tab(p, "screen");
  // Палец коснулся и тут же ушёл: кнопка всё равно успевает показать, что её нажали
  const flash = await p.locator("#screen [data-a=mute]").evaluate(async (b) => {
    const at = performance.now();
    for (const x of ["pointerdown", "pointerup"]) b.dispatchEvent(new PointerEvent(x, { bubbles: true, pointerId: 9 }));
    const on = b.classList.contains("down");
    await new Promise((ok) => setTimeout(ok, 60));
    const [small, light] = [getComputedStyle(b).transform, getComputedStyle(b, "::before").opacity];
    while (b.classList.contains("down")) await new Promise((ok) => setTimeout(ok, 5));
    const ms = performance.now() - at;
    await new Promise((ok) => setTimeout(ok, 600));
    return { on, small, light, ms, after: b.className + getComputedStyle(b).transform };
  });
  check(
    "нажали: кнопка сжалась и вспыхнула сразу",
    flash.on && flash.small !== "none" && flash.light === "0.75",
    flash,
  );
  check(`держится не меньше 140 мс (${Math.round(flash.ms)})`, flash.ms >= 139 && flash.ms < 400, flash);
  check("и вернулась, какой была", flash.after === "none", flash);

  for (const at of ["#hold", "#hold", "#screen [data-a=mute]", "#screen [data-a=mute]", ".pad [data-a=up]"])
    await p
      .locator(at)
      .tap()
      .then(() => nap(400));
  await p.locator("#screen .side [data-a=back]").tap();
  await tab(p, "music");
  const { n } = net.view;
  await p.locator(NEXT).tap();
  await until(() => net.view.n > n && net.view.dur > 0, 12_000);
  await p.locator("#list .row:not(.on) .side").nth(2).tap();
  await nap(600);
  const seen = await p.evaluate(() => (window as unknown as { waited: string[] }).waited);
  check("на хорошей связи ожидания не видно", !seen.length, seen);
  check("и «не дошло» не говорим", (await strip(p)) !== MISSED);
}

/** Полторы секунды в каждую сторону: нажатие и ответ занимают три */
async function slow() {
  const { begin } = await evening();
  const { p, net } = await begin();
  await tab(p, "music");
  await nap(500);
  net.take();
  net.lag = 1500;
  const { n } = net.view;
  for (let k = 0; k < 10; k++) {
    await p.locator(NEXT).tap();
    await nap(100);
  }
  check("«Дальше» нажали 10 раз, ушло одно нажатие", net.names() === "next" && net.sent[0]!.n === n, net.sent);
  check("кнопка ждёт", (await waits(p, `${NEXT}.wait`)) === 1);
  check("и говорит, чем занята", (await label(p, "next")) === "Переключаем", await label(p, "next"));
  check("под названием сказано про связь", (await p.locator("#song").innerText()).includes("нажатие уже ушло"));
  await p.screenshot({ path: `${shots}/slow-wait.png` });
  check("дождалась и отпустила", await until(async () => !(await waits(p)), 5000));
  check("подпись прежняя", (await label(p, "next")) !== "Переключаем", await label(p, "next"));
  await nap(1700);
  check("ушла одна песня", net.view.n === n + 1, net.view.n - n);

  // Пауза
  await until(() => net.view.dur > 0);
  net.take();
  const play = p.locator(".acts [data-a=play]");
  await play.tap();
  await nap(500);
  check("пауза ждёт: «Ставим паузу»", (await label(p, "play")) === "Ставим паузу", await label(p, "play"));
  await play.tap();
  await until(async () => !(await waits(p)), 6000);
  check(
    "паузу нажали дважды: ушло «поставить», а не «переключи»",
    net.names() === "play" && net.sent[0]!.x === 0,
    net.sent,
  );
  check("пауза осталась паузой", net.view.paused && (await label(p, "play")) === "Продолжить", await label(p, "play"));
  await play.tap();
  await until(async () => !(await waits(p)) && !net.view.paused, 6000);

  // Стрелки: второе нажатие тут законное
  await tab(p, "screen");
  await nap(300);
  const before = net.view.n;
  net.take();
  for (let k = 0; k < 6; k++) {
    await p.locator(".pad [data-a=right]").tap();
    await nap(100);
  }
  await nap(4500);
  check("▶ нажали шесть раз: ушли все", net.names() === Array(6).fill("right").join(), net.sent);
  check("а песня сменилась одна", net.view.n === before + 1, net.view.n - before);
}

/** На пульте не один человек, а связь медленная */
async function crowd() {
  const { begin, open } = await evening();
  const { p, net } = await begin();
  // Двое нажали вместе
  const other = await open();
  await tab(other.p, "music");
  await tab(p, "music");
  await other.p.locator(NEXT).waitFor();
  await until(() => net.view.dur > 0 && other.net.view?.dur > 0, 15_000);
  net.lag = 600;
  await nap(1500);
  const both = net.view.n;
  await Promise.all([p.locator(NEXT).tap(), other.p.locator(NEXT).tap()]);
  await nap(2500);
  check("двое нажали «Дальше» вместе: ушла одна песня", net.view.n === both + 1, net.view.n - both);

  // Очередь
  await until(() => net.view.dur > 0, 15_000);
  net.lag = 1500;
  await nap(1600);
  const row = p.locator("#list .row:not(.on):not(.q)").nth(3);
  const id = await row.getAttribute("data-id");
  const mine = p.locator(`#list [data-id=${JSON.stringify(id)}]`);
  await mine.locator("button").first().tap();
  await nap(500);
  check(
    "песня сразу в очереди и ждёт ответа",
    (await mine.getAttribute("class"))!.includes("q") && (await waits(p, "#list .wait")) > 0,
  );
  /** Сосед что-то нажал: приходит состояние, в котором нашего заказа ещё нет */
  let gone = 0;
  const poke = other.p.locator("#hush").tap();
  for (const end = Date.now() + 4500; Date.now() < end; await nap(60))
    if (!(await mine.getAttribute("class"))!.includes("q")) gone++;
  await poke;
  check("и не мигает, пока ответ в пути", !gone, gone);
  check("строка больше не ждёт", !(await waits(p)));
}

/** Связь оборвалась, а ответа ещё нет */
async function cut() {
  const { begin } = await evening();
  const { p, net } = await begin();
  await tab(p, "music");
  await p.locator("#hush").tap();
  await nap(400);
  const curtain = () => p.locator("#off").isVisible();
  // Нажатие пропало вместе со связью
  net.take();
  net.lose = true;
  const { n } = net.view;
  await p.locator(NEXT).tap();
  await nap(500);
  await net.cut();
  check("нажатие пропало с обрывом: повторили сами", await until(() => net.view.n === n + 1, 8000), net.sent);
  check("повторили один раз", net.names() === "next,next", net.sent);
  check("кнопка отпустила", await until(async () => !(await waits(p)), 3000));
  await until(() => net.view.dur > 0, 15_000);

  // Дошло, а пропал ответ
  net.take();
  net.deaf = true;
  await p.locator(NEXT).tap();
  await until(() => net.view.n === n + 2);
  await net.cut();
  await nap(400);
  check("пропал только ответ: ждём связи", (await waits(p, `${NEXT}.wait`)) === 1 && !(await curtain()));
  check("связь вернулась, кнопка отпустила", await until(async () => !(await waits(p)), 8000));
  await nap(500);
  check("второй раз не листаем", net.view.n === n + 2 && net.names() === "next", net.sent);
  await until(() => net.view.dur > 0, 15_000);

  // Нажали, пока связи нет
  net.take();
  net.off = true;
  void net.cut(1500);
  await nap(300);
  const mute = net.view.mute;
  await tab(p, "screen");
  await p.locator("#screen [data-a=mute]").tap();
  await p.locator("#hold").tap();
  check("нажали без связи: оба дошли", await until(() => net.view.mute !== mute && net.view.paused, 8000), net.sent);
  check(
    "по одному разу",
    net
      .take()
      .map((x) => x.a)
      .sort()
      .join() === "mute,play",
  );
  await p.locator("#hold").tap();
  await until(() => !net.view.paused);

  // Старше пятнадцати секунд не повторяем. Ждать столько незачем: часы страницы двигаем сами
  await tab(p, "music");
  await nap(500);
  net.take();
  net.lose = true;
  await p.locator(NEXT).tap();
  await nap(100);
  await later(p, 15_000);
  await net.cut();
  check(
    "нажатие устарело: говорим, что не дошло",
    await until(async () => (await strip(p)) === MISSED, 6000),
    await strip(p),
  );
  await nap(500);
  check("и не посылаем", net.names() === "next" && !(await waits(p)), net.sent);
}

/** Связь жива, а нажатие пропало */
async function missed() {
  const { begin } = await evening();
  const { p, net } = await begin();
  await tab(p, "music");
  await p.locator("#hush").tap();
  await nap(400);
  net.lose = true;
  const at = Date.now();
  await p.locator(NEXT).tap();
  const seen = await until(async () => (await strip(p)) === MISSED, 14_000);
  const ms = Date.now() - at;
  check(`не дошло: говорим через восемь секунд (${(ms / 1000).toFixed(1)})`, seen && ms > 7900 && ms < 13_000);
  check("кнопка вернулась", !(await waits(p)) && (await label(p, "next")) === "Дальше", await label(p, "next"));
  await p.screenshot({ path: `${shots}/slow-missed.png` });
  net.lose = false;
  const { n } = net.view;
  await p.locator(NEXT).tap();
  check("и снова работает", await until(() => net.view.n === n + 1, 3000));

  // На паузе отчётов нет: о месте песни пульт помнит сам
  await until(() => net.view.pos > 0, 15_000);
  await p.locator("#hold").evaluate((e: HTMLElement) => e.click());
  await until(() => net.view.paused);
  await nap(500);
  const was = await seconds(p);
  net.lose = true;
  await p.locator('[data-s="15"]').tap();
  check("перемотка на паузе видна сразу", (await seconds(p)) >= was + 14);
  // Восемь секунд по настоящим часам уже ждали выше
  await later(p, SOONER);
  const back = await until(async () => (await seconds(p)) === was, 18_000);
  check("не дошла: время снова то, что в эфире", back, [was, await seconds(p)]);
}

/** Нажали несколько раз или вдвоём, а связь плохая: выходит ровно то, что просили последним */
async function twice() {
  const { begin, open } = await evening();
  const { p, net } = await begin();
  const boris = await open();
  await tab(boris.p, "music");
  await tab(p, "music");
  await nap(500);
  for (let k = 1; k < 4; k++) {
    await p.locator("#list .row:not(.on):not(.q) button").first().tap();
    await until(() => net.view.q === k);
    await nap(800); // касание сразу за прошлым «Музыка» не считает: строки только что сдвинулись
  }
  const [a, b, c] = net.view.up;
  net.take();
  net.lag = 1200;
  await p.locator(`#list [data-id=${JSON.stringify(c)}] .grip`).focus();
  await p.keyboard.press("ArrowUp");
  await nap(150);
  await p.keyboard.press("ArrowUp");
  await until(() => net.view.up[0] === c, 5000);
  check(
    "песню подняли на два места, не дожидаясь ответа",
    net.view.up.slice(0, 3).join() === [c, a, b].join(),
    net.sent,
  );
  check("ушло два шага", net.names() === "place,place", net.sent);
  await nap(2500);
  net.lag = 0;

  // «Сейчас» дошло, ответ пропал, а сосед эту песню уже пролистнул
  await p.locator("#list .row:not(.on):not(.q) button").first().tap();
  await until(() => net.view.q === 4);
  await nap(900);
  net.take();
  net.deaf = true;
  const { n } = net.view;
  await p.locator("#strip button", { hasText: "Сейчас" }).tap();
  check("«Сейчас» включило песню", await until(() => net.view.n === n + 1, 3000));
  await nap(3000);
  await boris.p.locator(NEXT).tap();
  await until(() => net.view.n === n + 2, 3000);
  await net.cut();
  await until(async () => !(await waits(p)), 8000);
  await nap(1200);
  check(
    "пролистнутую песню после обрыва снова не включаем",
    net.view.n === n + 2 && net.names() === "playNow" && net.sent[0]!.n === n,
    net.sent,
  );

  // Громкость крутили, пока связь пропадала
  await tab(p, "screen");
  net.take();
  net.lose = true;
  for (const x of ["95", "5"]) {
    await p.locator("#vol").fill(x);
    await nap(400);
  }
  await net.cut();
  check("громкость после обрыва: последняя", await until(() => net.view.vol === 5, 8000), net.sent);
  check("и только она", net.sent.filter((x) => x.x === 95).length === 1, net.sent);

  // «Меню» ещё в пути, а палец уже на «Окей»: это выбор в меню, а не пауза песни, которая пока видна на пульте
  await until(async () => !(await waits(p)), 5000);
  await nap(500);
  net.take();
  net.lag = 700;
  await p.locator("#screen .side [data-a=menu]").tap();
  await nap(200);
  await p.locator(".pad .ok").tap();
  await until(() => net.view.mode !== "clip" && net.sent.length > 1, 4000);
  await nap(1500);
  check("«Меню» и сразу «Окей»: выбираем, а не ставим паузу", net.names() === "menu,ok" && !net.view.paused, net.sent);
}

/** «Нажатие не дошло» видно, где бы человек ни был: на любой вкладке, на телефоне с эфиром и на лендинге */
async function seen() {
  const { begin, open } = await evening();
  await (await begin()).p.context().close();
  const look = async (name: string, page: Page, net: Net, at: Page | Frame = page) => {
    net.lose = true;
    await at.locator(name in TABS ? NEXT : "#screen [data-a=mute]").tap();
    if (name in TABS) await at.locator(`.dock [data-t=${TABS[name]}]`).tap();
    await later(at, SOONER);
    const box = at.locator("#strip");
    const shown = await until(async () => (await box.isVisible()) && (await box.innerText()).trim() === MISSED, 13_000);
    // Не только есть на странице, но и ничем не закрыта и вся в окне
    const clear =
      shown &&
      (await box.evaluate((e) => {
        const { left, right, top, bottom, x, y, width, height } = e.getBoundingClientRect();
        const over = document.elementFromPoint(x + width / 2, y + height / 2);
        return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight && e.contains(over);
      }));
    await page.screenshot({ path: `${shots}/slow-missed-${name}.png` });
    check(`${name}: «Нажатие не дошло» видно`, clear, { shown, clear });
  };
  const TABS: Record<string, string> = { Игры: "home", Пульт: "screen", Ещё: "more" };
  const land = async () => {
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true });
    await c.addInitScript(() => localStorage.setItem("taught", "1"));
    const page = await c.newPage();
    const net = new Net();
    await page.routeWebSocket(
      (url) => url.pathname === "/live" && url.searchParams.get("as") !== "tv",
      (ws) => net.route(ws),
    );
    await page.goto(base);
    await page.locator("body.live").waitFor();
    await page.locator("#start").click();
    await page.locator("body.on").waitFor();
    const at = page.frames().find((f) => f.url().endsWith("/remote"))!;
    await tab(at, "screen");
    await look("Лендинг", page, net, at);
  };
  await Promise.all([
    ...Object.keys(TABS).map(async (name) => {
      const { p, net } = await open();
      await tab(p, "music");
      await nap(500);
      await look(name, p, net);
    }),
    open({ path: "/m" }).then(async ({ p, net }) => {
      await p.locator("#begin:enabled").tap();
      await until(() => net.view?.dur > 0, 15_000);
      await look("Телефон с эфиром", p, net);
    }),
    land(),
  ]);
}

/** Отчёты экрана приходят с разным опозданием: секунды на пульте назад не идут */
async function time() {
  const { begin } = await evening();
  const { p, net } = await begin();
  await tab(p, "music");
  check("пока на экране заставка, время стоит, потом идёт", await until(async () => (await seconds(p)) > 0, 15_000));
  let [last, back, moved] = [await seconds(p), 0, 0];
  const from = last;
  const lags = [0, 2000, 300, 1700];
  /** more: смотрим и дальше, пока это так, но не вечно */
  const watch = async (ms: number, more = () => false) => {
    for (const end = Date.now() + ms; Date.now() < end || (more() && Date.now() < end + 12_000); await nap(60)) {
      const t = await seconds(p);
      back = Math.max(back, last - t);
      if (t !== last) moved++;
      last = t;
    }
  };
  for (const lag of lags) {
    net.lag = lag;
    // Экран шлёт отчёт раз в несколько секунд. На медленной связи ждём, пока опоздавший и правда придёт
    const { stale } = net;
    await watch(2300, () => lag >= 1500 && net.stale === stale);
    if (lag >= 1500) await watch(1000); // отчёт мог прийти только что: смотрим, что он сделал со временем
    await p.locator("#hush").tap(); // чужие и свои нажатия приносят секунду из прошлого отчёта
  }
  const went = moved > 5 && last > from + 6;
  check(`секунды шли (${from}…${last}) и ни разу не отступили`, back === 0 && went && net.stale >= 2, {
    back,
    moved,
    stale: net.stale,
  });

  // Перемотка: старые отчёты в пути её не отменяют
  net.lag = 1200;
  await nap(300);
  const at = await seconds(p);
  for (let k = 0; k < 3; k++) await p.locator('[data-s="15"]').tap();
  last = await seconds(p);
  check("перемотали трижды: время прыгнуло сразу", last >= at + 44, last - at);
  back = 0;
  await watch(6000);
  check("и обратно не вернулось", back === 0, back);
  check("экран там же", Math.abs(net.view.pos - at - 45) < 8, [net.view.pos, at]);
}

/** Экран стоит или отстал. Сам сервер этого тут не говорит: дописываем */
async function still() {
  const { begin, open } = await evening();
  const one = await begin();
  const look = async ({ p }: Pult) => ({
    song: await p.locator("#song").innerText(),
    eta: await p.locator("#eta").innerText(),
    t: await seconds(p),
    sled: await p.locator("#sled").getAttribute("style"),
  });
  const { p, net } = one;
  const poke = () => p.locator("#hush").tap();
  // Пока на экране заставка, время стоит и без нас
  await until(() => net.view.pos > 0, 20_000);
  await tab(p, "music");
  await nap(1500);
  // Клип в проверке идёт, а под нагрузкой встаёт и сам. Поэтому и время, и беду сочиняем целиком
  await until(async () => (await seconds(p)) > 3);
  net.dumb = true;
  const pos = (await seconds(p)) - 2;
  net.fake = (v) => Object.assign(v, { still: true, pos });
  await poke();
  await nap(700);
  const was = await look(one);
  check("экран ждёт интернет: так и сказано", was.song.endsWith("Телевизор ждёт интернет") && was.eta === "Стоим", was);
  check("время там же, где экран", was.t === pos, [was.t, pos]);
  await nap(3000);
  const now = await look(one);
  check("секунды, ползунок и сани стоят", now.t === was.t && now.sled === was.sled, [was, now]);
  net.fake = (v) => Object.assign(v, { still: false, late: 1 });
  await poke();
  await nap(700);
  const late = await look(one);
  check("один отстал", late.song.endsWith("Один экран отстал, догонит сам") && late.eta.startsWith("Ещё"), late);
  await nap(2500);
  check("а время идёт", (await seconds(p)) > late.t, [late.t, await seconds(p), net.view.still, net.view.pos]);
  net.fake = (v) => Object.assign(v, { still: false, late: 2 });
  await poke();
  await nap(500);
  check("отстали двое", (await look(one)).song.endsWith("Экраны отстали, догонят сами"));
  net.fake = (v) => Object.assign(v, { still: false, late: 0 });
  await poke();
  await nap(500);
  check("всё прошло, и строчка прежняя", /(Тронулись|Мчим с песней)$/.test((await look(one)).song));

  const solo = await open({ path: "/m" });
  await solo.p.locator("#begin:enabled").tap();
  await until(() => solo.net.view?.dur > 0, 15_000);
  solo.net.fake = (v) => (v.still = true);
  await solo.p.locator("#hush").tap();
  await nap(700);
  const m = await look(solo);
  check("/m: «Ждём интернет»", m.song === "Ждём интернет", m);
}

/** Подписи длиннее обычных, а страница от них не сдвигается */
async function narrow() {
  const { begin, open } = await evening();
  await begin();
  const one = async (width: number, path?: string) => {
    const { p, net } = await open({ width, path });
    if (path) await p.locator("#begin:enabled").tap();
    await until(() => net.view?.on && net.view.dur > 0, 15_000);
    if (!path) await tab(p, "music");
    await nap(1000);
    const place = () =>
      p.evaluate(() =>
        ["#now", ".acts", "#seek", ".vol", "#finder"].map((x) => {
          const r = document.querySelector(x)!.getBoundingClientRect();
          return [r.top + scrollY, r.height].map(Math.round).join("+");
        }),
      );
    const cut = () =>
      p.locator(".acts [data-busy]").evaluateAll((all) =>
        all
          .filter((e) => {
            const range = document.createRange();
            range.selectNodeContents(e);
            const [r, b] = [range.getBoundingClientRect(), e.closest("button")!.getBoundingClientRect()];
            return r.left < b.left + 1 || r.right > b.right - 1;
          })
          .map((e) => e.textContent),
      );
    const calm = await place();
    net.lose = true;
    for (const a of ["prev", "next", "play"]) await p.locator(`.acts [data-a=${a}]`).tap();
    await nap(1200);
    const [busy, wide] = [await place(), await cut()];
    check(`${path ?? "/remote"} ${width}: кнопки ждут, а страница на месте`, calm.join() === busy.join(), [calm, busy]);
    check(`${path ?? "/remote"} ${width}: подписи помещаются`, !wide.length, wide);
  };
  await Promise.all([one(320), one(390), one(320, "/m"), one(360, "/m"), one(390, "/m")]);
}

/** Песня уже новая, а клип экран ещё не открыл */
async function loading() {
  let hold = false;
  const { begin, open } = await evening(async (page) => {
    await page.route(/\/clip\//, async (r) => {
      if (hold) await until(() => !hold, 30_000);
      await r.continue().catch(() => {});
    });
  });
  const { p, net } = await begin();
  const guest = await open();
  await tab(guest.p, "music");
  await tab(p, "music");
  await nap(800);
  hold = true;
  const { n } = net.view;
  // Следующий клип телевизор скачал заранее, поэтому листаем, пока не дойдём до того, которого у него нет
  const empty = async () => {
    await p.locator(NEXT).tap();
    await nap(1500);
    return net.view.n > n && !net.view.dur;
  };
  check("клип не открывается", await until(empty, 12_000));
  const { n: at } = net.view;
  net.take();
  check("«Загружаем»", (await label(p, "next")) === "Загружаем", await label(p, "next"));
  check("в строке карты тоже", (await p.locator("#song").innerText()).endsWith("Телевизор загружает клип"));
  check("второй гость видит то же", (await label(guest.p, "next")) === "Загружаем");
  for (let k = 0; k < 5; k++) await p.locator(NEXT).tap();
  check("пока грузим, «Дальше» не шлёт", !net.sent.length, net.sent);
  await p.screenshot({ path: `${shots}/slow-load.png` });
  check("через пять секунд кнопка снова живая", await until(async () => (await label(p, "next")) === "Дальше", 5000));
  await p.locator(NEXT).tap();
  check("и листает", await until(() => net.view.n === at + 1, 3000));
  hold = false;
}

/** То же в настоящем Firefox. Подменять связь он не даёт, поэтому медленный посредник стоит перед сервером */
async function fox() {
  if (!found) return console.log("  ?? Firefox не установлен");
  const { begin, tv } = await evening();
  const { p, net } = await begin();
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  const port = Number(new URL(base).port);
  const to: string[] = [];
  let lag = 0;
  type Pipe = { url: string; server?: WebSocket };
  const between = Bun.serve<Pipe>({
    port: port + 6,
    hostname: "127.0.0.1",
    async fetch(req, self) {
      const { pathname, search } = new URL(req.url);
      if (pathname === "/live" && self.upgrade(req, { data: { url: `${base.replace("http", "ws")}/live${search}` } }))
        return;
      const r = await fetch(base + pathname + search);
      const headers = new Headers(r.headers);
      for (const x of ["content-encoding", "content-length"]) headers.delete(x);
      return new Response(r.body, { status: r.status, headers });
    },
    websocket: {
      open(ws) {
        const server = new WebSocket(ws.data.url);
        server.onmessage = (e) => void setTimeout(() => ws.readyState === 1 && ws.send(String(e.data)), lag);
        server.onclose = () => ws.close();
        ws.data.server = server;
      },
      message(ws, m) {
        const x = JSON.parse(String(m)) as ToServer;
        if ("do" in x) to.push(x.do.a);
        setTimeout(() => ws.data.server?.send(String(m)), lag);
      },
      close: (ws) => ws.data.server?.close(),
    },
  });
  const other = await firefox(port + 5);
  try {
    const page = await other.page(390, 844);
    const at = `http://127.0.0.1:${between.port}`;
    await page.go(`${at}/robots.txt`);
    await page.run(`localStorage.setItem("taught", "1")`);
    await page.go(`${at}/remote#${room}`);
    const says = (what: string, ok: boolean, more: unknown = "") => check(`Firefox: ${what}`, ok, more);
    says("пульт связался с эфиром", await page.until("document.querySelector('#code').textContent"));
    await page.tap(".dock [data-t=music]");
    says("длина песни пришла", await page.until("Number(document.querySelector('#bar').max) > 60"));
    await nap(400);
    lag = 1200;
    const { n } = net.view;
    const text = `document.querySelector("${NEXT} span").textContent`;
    for (let k = 0; k < 4; k++) await page.tap(NEXT).then(() => nap(120));
    says("кнопка ждёт", await page.until(`document.querySelector("${NEXT}.wait") && ${text} === "Переключаем"`, 2000));
    const look = `(async (b) => { const x = () => getComputedStyle(b, "::after").transform; const a = x(); await new Promise((ok) => setTimeout(ok, 130)); return a !== x() && getComputedStyle(b.querySelector("svg")).transform !== "none" })(document.querySelector("${NEXT}"))`;
    says("полоска и значок бегут", await page.run<boolean>(look));
    await page.shot(`${shots}/slow-firefox.png`);
    says("дождалась и отпустила", await page.until("!document.querySelector('button.wait')", 5000));
    await nap(1500);
    says("четыре нажатия, одна песня", to.filter((x) => x === "next").length === 1 && net.view.n === n + 1, to);
    lag = 0;
    await nap(1500);
    // Палец коснулся и ушёл
    await page.run(
      `(window.seen = [], new MutationObserver(() => seen.push(document.querySelector("#hush").classList.contains("down"))).observe(document.querySelector("#hush"), { attributes: true }), 1)`,
    );
    await page.tap("#hush");
    says(
      "касание видно, и кнопка возвращается",
      await page.until("seen[0] === true && !document.querySelector('#hush').className"),
    );
  } finally {
    await other.close();
    void between.stop(true);
  }
  p;
}

// Долгие первыми. good меряет миллисекунды, ей место в спокойном конце
const ALL = { time, missed, slow, crowd, twice, still, seen, cut, loading, fox, narrow, good };
/** Столько частей идёт разом. Другое число на пробу: SLOW=7 bun run test slow */
const TOGETHER = Number(process.env.SLOW) || 5;
// Каждой части свой вечер. Одну: bun test/slow.e2e.ts АДРЕС ПАПКА slow
const names = Object.keys(ALL) as (keyof typeof ALL)[];
const only = process.argv.slice(4) as typeof names;
const queue = only.length ? only : names;
const work = async () => {
  for (let k = queue.shift(); k; k = queue.shift()) {
    const name = k;
    await ALL[name]().catch((e: unknown) => check(`${name}: ${e instanceof Error ? e.message : String(e)}`, false));
  }
};
try {
  await Promise.all(Array.from({ length: TOGETHER }, work));
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
