/** Лендинг: живая проба включается, пульт управляет телевизором, чужую комнату не трогает.
 *  Запуск: bun run test hello. На живом сайте: bun test/hello.e2e.ts http://адрес [папка для снимков] */
import { chromium, type Page } from "playwright-core";
import { mute, old } from "./old.ts";
import { base, shots } from "./site.ts";

let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
/** Тянем маленький телевизор за указанное место и смотрим, куда он уехал */
async function drag(page: Page, at: string, dx: number, dy: number) {
  const was = (await page.locator("#screen").boundingBox())!;
  const from = (await page.locator(at).boundingBox())!;
  const [x, y] = [from.x + from.width * 0.3, from.y + from.height * 0.5];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
  const now = (await page.locator("#screen").boundingBox())!;
  return { dx: Math.round(now.x - was.x), dy: Math.round(now.y - was.y), ...now };
}
/** «Подключить пульт»: настоящий телефон читает код с экрана и ведёт эфир лендинга, а свой вечер не забывает */
async function pairs(page: Page, name: string) {
  const tv = page.frameLocator("#screen iframe");
  const side = page.frameLocator("#phone iframe");
  const window = page.locator("dialog.pairing");
  const focused = () => page.evaluate(() => document.activeElement?.id);
  const open = async () => {
    await page.locator("#pair").click();
    await window.locator(".code.on > svg").waitFor();
  };
  const row = await Promise.all(["#go", "#full", "#pair"].map(async (at) => (await page.locator(at).boundingBox())!));
  check(
    `${name}: «Подключить пульт» в ряду с соседями`,
    row.every((b) => b.y === row[0]!.y && b.height === 56),
  );
  for (const [how, shut] of [
    ["крестик", () => window.getByLabel("Закрыть").click()],
    ["Esc", () => page.keyboard.press("Escape")],
    ["щелчок мимо", () => page.mouse.click(20, 450)],
  ] as const) {
    await open();
    await shut();
    check(`${name}: ${how} закрывает окно, фокус на кнопке`, !(await window.count()) && (await focused()) === "pair");
  }
  await open();
  await page.waitForTimeout(500);
  if (shots) await page.screenshot({ path: `${shots}/hello-pair.png` });
  const png = await window.locator(".plate").screenshot();
  const zbar = Bun.spawnSync(["zbarimg", "-q", "--raw", "-"], { stdin: png });
  const url = zbar.stdout.toString().trim();
  check(`${name}: код читается: ${url.replace(/[\w-]{16}$/, "…")}`, /\/remote#demo-[\w-]{16}$/.test(url));
  const time = () => tv.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime);
  const t = await time();
  await page.keyboard.press("f");
  await page.waitForTimeout(500);
  const still = await page.evaluate(() => !document.fullscreenElement);
  check(`${name}: под окном эфир идёт, клавиши молчат`, (await time()) !== t && still);

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const mine = { remote: "мой-телевизор", solo: "мой-телефон", room: "мой-экран", taught: "1" };
  await context.addInitScript((x) => sessionStorage.length || Object.assign(localStorage, x), mine);
  const phone = await context.newPage();
  phone.setDefaultTimeout(9000);
  phone.on("pageerror", (e) => check(`телефон, ошибка: ${e.message}`, false));
  await phone.goto(url);
  await phone.locator("#screen").waitFor();
  await window.getByText("Пульт подключён").waitFor();
  await page.waitForTimeout(500);
  const face = (at: string) => window.locator(at).evaluate((e) => getComputedStyle(e).opacity);
  check(`${name}: вместо кода галочка`, (await face(".yes")) === "1" && (await face(".code")) === "0");
  if (shots) await page.screenshot({ path: `${shots}/hello-paired.png` });
  await window.waitFor({ state: "detached" });
  check(`${name}: телефон подключился, окно сказало об этом и ушло`, (await focused()) === "pair");
  await phone.waitForTimeout(600);
  if (shots) await phone.screenshot({ path: `${shots}/hello-pair-phone.png` });

  const frozen = tv.locator("#tv.off");
  await phone.locator(".pad .ok").click();
  await frozen.waitFor({ state: "attached" });
  await page.waitForTimeout(900); // надпись на кнопке проворачивается
  check(`${name}: пауза с телефона`, (await page.locator("#go").innerText()).trim() === "Включить эфир");
  await side.locator(".pad .ok").click();
  await frozen.waitFor({ state: "detached" });
  await phone.locator(".pad .ok[data-face*=Пауза]").waitFor();
  check(`${name}: пульт сбоку жив, телефон его видит`, true);
  const volume = () => tv.locator("#v").evaluate((v: HTMLVideoElement) => v.volume);
  await side.locator("#vol").fill("0");
  await tv.locator("#vol.on", { hasText: "Громкость 0" }).waitFor();
  check(`${name}: на нуле клип сразу молчит`, (await volume()) === 0);
  await page.locator('#sound[aria-pressed="false"]').waitFor({ state: "attached" });
  await page.locator("#read").evaluate((e: HTMLElement) => e.click());
  check(
    `${name}: при нуле Аркадий не читает отзыв`,
    await page.evaluate(() => !(window as unknown as { said: string[] }).said.length),
  );
  const song = (at: { locator: Page["locator"] }) => at.locator("#now b").innerText();
  const was = await song(phone);
  await phone.locator(".pad [data-a=right]").click();
  await phone.waitForTimeout(300);
  await phone.locator(".pad [data-a=right]").click();
  await page.waitForTimeout(1500);
  const now = await song(phone);
  check(`${name}: «дальше» с телефона сменило песню`, now !== was && now === (await song(side)));
  check(`${name}: новая песня тоже без звука`, (await volume()) === 0);
  await phone.locator("#vol").fill("35");
  await page.waitForTimeout(600);
  check(`${name}: громкость с телефона`, (await side.locator("#vol").inputValue()) === "35" && (await volume()) > 0);
  await phone.reload();
  await phone.locator("#screen").waitFor();
  check(`${name}: обновили телефон, он в том же эфире`, (await song(phone)) === (await song(side)));
  const kept = await phone.evaluate(
    (x) => Object.keys(x).every((k) => localStorage.getItem(k) === x[k as "room"]),
    mine,
  );
  check(`${name}: свой вечер телефон не забыл`, kept);
  await context.close();
}
/** Листаем сверху вниз: телевизор целиком на экране на каждом шаге и вверху */
async function stays(page: Page) {
  return page.evaluate(async () => {
    const at = scrollY;
    const lost: number[] = [];
    for (let y = 0; y <= 1500; y += 100) {
      scrollTo({ top: y, behavior: "instant" });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const { top, bottom, left, right } = document.querySelector(".set")!.getBoundingClientRect();
      if (top < 0 || top > innerHeight / 2 || left < 0 || right > innerWidth || bottom > innerHeight) lost.push(y);
    }
    scrollTo({ top: at, behavior: "instant" });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return lost;
  });
}
/** Старый компьютер и планшет (test/old.ts): эфир включается, пульт достаётся, окно с кодом закрывается */
async function aged(name: string, width: number, height: number) {
  const hasTouch = width < 1000;
  const context = await browser.newContext({ viewport: { width, height }, hasTouch });
  await old(context);
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/`);
  await page.locator("body.live").waitFor();
  await page.locator("#start").click();
  await page.waitForTimeout(1500);
  check(`${name}: «Включить эфир» без ошибок ${errors.join("; ")}`, !errors.length);
  check(`${name}: надписи уехали`, !(await page.locator(".ghost").count()));
  const video = page.frameLocator("#screen iframe").locator("video");
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime);
  for (let i = 0; i < 100 && !(await time()); i++) await page.waitForTimeout(200);
  check(`${name}: эфир пошёл`, (await time()) > 0);
  if (shots) await page.screenshot({ path: `${shots}/hello-${name}.png` });
  if (hasTouch) {
    await page.locator("#pull").click();
    await page.waitForTimeout(700);
    const box = (await page.locator("#phone").boundingBox())!;
    check(
      `${name}: пульт достали, он на экране (${Math.round(box.height)})`,
      box.height > 400 && box.y > 0 && box.y + box.height <= height + 1,
    );
    if (shots) await page.screenshot({ path: `${shots}/hello-${name}-пульт.png` });
    await page.locator("#pull").click();
    await page.waitForTimeout(700);
    // Значок на ручке пульта рисуют по атрибуту
    const sound = async () => [
      await page.locator("#sound").getAttribute("aria-pressed"),
      await page.locator("#sound .no").evaluate((e) => getComputedStyle(e).display !== "none"),
    ];
    const was = await sound();
    await page.locator("#sound").click();
    await page.waitForTimeout(700);
    const now = [...was, ...(await sound())].join();
    check(`${name}: значок звука перечеркнулся (${now})`, now === "true,false,false,true");
  }
  const window = page.locator("dialog.pairing");
  await page.locator("#pair").click();
  await window.locator(".code.on > svg").waitFor();
  await window.getByLabel("Закрыть").click();
  check(`${name}: окно с кодом открылось и закрылось`, !(await window.count()));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(`${name}: вбок не едет (${wide}), ошибок нет ${errors.join("; ")}`, wide <= 0 && !errors.length);
  const lost = await mute(page);
  check(`${name}: все aria дошли до атрибутов ${lost.slice(0, 4).join("; ")}`, !lost.length);
  await context.close();
}
/** Старый телефон: с лендинга в эфир одним нажатием */
async function pocket() {
  const viewport = { width: 375, height: 667 };
  const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
  await old(context);
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  page.on("pageerror", (e) => check(`старый телефон, ошибка: ${e.message}`, false));
  await page.goto(`${base}/`);
  await page.waitForTimeout(1500);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  check(`старый телефон: лендинг не шире экрана (${wide})`, wide <= viewport.width);
  await page.locator("#start").tap();
  await page.waitForURL("**/m");
  await page.locator("#veil").waitFor({ state: "attached" });
  await page.locator("#veil").waitFor({ state: "hidden", timeout: 15_000 });
  check("старый телефон: одно нажатие, и эфир включился", true);
  await context.close();
}
const args = ["--no-proxy-server", "--autoplay-policy=document-user-activation-required"];
const browser = await chromium.launch({ channel: "chrome", args });
const sizes = { большой: { width: 1440, height: 900 }, телефон: { width: 390, height: 844 } };
await Promise.all(
  Object.entries(sizes).map(async ([name, viewport]) => {
    const page = await browser.newPage({ viewport });
    page.setDefaultTimeout(9000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // Записываем каждую реплику страницы: пока идёт эфир, их быть не должно
    await page.addInitScript(() => {
      const said: string[] = [];
      Object.assign(window, { said });
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        if (this instanceof HTMLAudioElement && top === window) said.push(decodeURI(this.src).split("/").pop()!);
        return play.call(this);
      };
    });
    await page.goto(`${base}/`);
    await page.evaluate(() => localStorage.setItem("remote", "моя-комната"));
    const button = name === "телефон";
    await page.waitForFunction(() => (document.getElementById("teaser") as HTMLVideoElement).currentTime > 0.5);
    check(`${name}: на телевизоре идёт немой ролик`, await page.locator("#teaser").isVisible());
    if (button) {
      // Одна кнопка, и мы в настоящем вечере. Пробных телевизора и пульта на телефоне нет
      await page.waitForTimeout(1500);
      check(`${name}: лишнего не грузим`, !(await page.locator("iframe").count()));
      if (shots) await page.screenshot({ path: `${shots}/hello-${name}-start.png` });
      const set = (await page.locator(".set").boundingBox())!;
      check(`${name}: телевизор целиком на первом экране`, set.y >= 0 && set.y + set.height < 844);
      check(`${name}: телевизор не уходит с экрана`, !(await stays(page)).length);
      await page.locator("#reviews").scrollIntoViewIfNeeded();
      await page.locator(".set.small").waitFor();
      check(`${name}: листаем, телевизор едет следом`, true);
      await page.waitForTimeout(500);
      const a = await drag(page, "#start", -90, 200);
      check(
        `${name}: телевизор перетащили за кнопку, эфир не включился`,
        a.dx === -90 && a.dy === 200 && page.url() === `${base}/`,
      );
      const far = await drag(page, "#start", 900, -2000);
      check(`${name}: за край экрана не уходит`, far.x + far.width <= 390 && far.y >= 0);
      const t = () => page.evaluate(() => (document.getElementById("teaser") as HTMLVideoElement).currentTime);
      const before = await t();
      await page.waitForTimeout(400);
      check(`${name}: видео в нём играет`, (await t()) !== before);
      await page.locator("#shut").click();
      check(
        `${name}: его можно убрать, и мы на месте`,
        !(await page.locator(".set.small").count()) && new URL(page.url()).pathname === "/",
      );
      const sheet = page.locator("#all .sheet");
      const paper = (await sheet.boundingBox())!;
      const site = await page.locator(".note li a").getAttribute("href");
      check(`${name}: адрес в записке нажимается (${site})`, site === (name === "телефон" ? "/m#play" : "/tv"));
      check(
        `${name}: вся программа, шесть рубрик, список целиком в газете`,
        (await sheet.locator("h3").count()) === 6 &&
          (await sheet.locator("li").count()) > 30 &&
          (await sheet
            .locator("li")
            .evaluateAll(
              (all, right) => all.every((e) => e.getBoundingClientRect().right <= right),
              paper.x + paper.width,
            )),
      );
      const rows = page.locator("#program article");
      const second = rows.nth(1).locator("button").first();
      await second.scrollIntoViewIfNeeded();
      await second.click();
      check(
        `${name}: в программе открыта одна передача`,
        (await page.locator("#program .show:visible").count()) === 1 &&
          (await rows.nth(1).locator(".toon").isVisible()),
      );
      const y = (await second.boundingBox())!.y;
      check(`${name}: нажатая строка на экране`, y >= 0 && y < 844);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      check(`${name}: вбок не едет, ошибок нет ${errors.join("; ")}`, wide <= 0 && !errors.length);
      await page.locator("#off").click();
      check(`${name}: Аркадий не выключается`, (await page.locator("#answer").innerText()).startsWith("Не работает"));
      await page.locator("#start").click();
      await page.waitForURL("**/m");
      await page.locator("#veil").waitFor({ state: "attached" });
      await page.locator("#veil").waitFor({ state: "hidden", timeout: 15_000 });
      check(`${name}: одно нажатие, и эфир включился`, true);
      return;
    }
    await page.mouse.move(300, 300);
    await page.locator("body.live").waitFor({ timeout: 6000 });
    const over = await page.evaluate(() => {
      const { x, y, width } = document.getElementById("screen")!.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + 60)?.id;
    });
    check(`${name}: ролик лежит поверх студии`, over === "teaser");
    const tv = page.frameLocator("#screen iframe");
    const remote = page.frameLocator("#phone iframe");
    const phone = page.locator("#phone");
    check(`${name}: до эфира пульта не видно`, !(await phone.isVisible()));
    const set = (await page.locator(".stage").boundingBox())!;
    check(`${name}: телевизор целиком на первом экране`, set.y >= 0 && set.y + set.height <= 900);
    // Телевизор растёт плавно: каждый следующий кадр он не меньше, а надписи уезжают и убираются
    await page.evaluate(() => {
      const log: number[] = [];
      Object.assign(window, { log });
      const step = () => {
        log.push(document.querySelector(".stage")!.getBoundingClientRect().width);
        if (log.length < 90) requestAnimationFrame(step);
      };
      document.getElementById("start")!.addEventListener("click", () => requestAnimationFrame(step), { once: true });
    });
    await page.locator("#start").click();
    await page.waitForTimeout(1100);
    const log = await page.evaluate(() => (window as unknown as { log: number[] }).log);
    check(
      `${name}: телевизор вырос плавно (${Math.round(log[0]!)} → ${Math.round(log.at(-1)!)})`,
      log[0]! < log.at(-1)! - 100 && log.every((x, i) => !i || x >= log[i - 1]! - 1) && new Set(log).size > 8,
    );
    check(`${name}: надписи уехали`, !(await page.locator(".ghost").count()));
    check(`${name}: ролик уступил место эфиру`, !(await page.locator("#teaser").isVisible()));
    check(`${name}: звук включён сразу`, (await page.locator("#sound").getAttribute("aria-pressed")) === "true");
    const tall = await page.evaluate(() => innerHeight);
    const box = (await phone.boundingBox())!;
    check(`${name}: пульт весь на экране`, box.x + box.width <= 1440 && box.y >= 0 && box.y + box.height <= tall + 1);
    const seen = await remote
      .locator("#screen button:visible")
      .evaluateAll((all) => all.every((e) => e.getBoundingClientRect().bottom <= innerHeight - 60));
    check(`${name}: все кнопки видны без прокрутки`, seen);
    if (shots) await page.screenshot({ path: `${shots}/hello-${name}-start.png` });
    await page.waitForTimeout(6000);
    const video = await tv.locator("video").evaluate((v: HTMLVideoElement) => ({
      paused: v.paused,
      t: v.currentTime,
      muted: v.muted,
    }));
    check(`${name}: эфир пошёл с одного нажатия`, !video.paused && video.t > 0.5);
    check(`${name}: и со звуком`, !video.muted);
    const go = page.locator("#go");
    if (await go.isVisible()) {
      const says = async () => (await go.innerText()).trim();
      check(`${name}: большая кнопка теперь ставит на паузу`, (await says()) === "Эфир на паузу");
      await go.evaluate((e: HTMLElement) => e.click());
      await page.waitForTimeout(900);
      check(
        `${name}: нажали, эфир замер`,
        (await says()) === "Включить эфир" && (await tv.locator("#tv.off").count()) === 1,
      );
      await go.evaluate((e: HTMLElement) => e.click());
      await page.waitForTimeout(900);
      check(
        `${name}: ещё раз, и он идёт дальше`,
        (await says()) === "Эфир на паузу" && !(await tv.locator("#tv.off").count()),
      );
    }
    await pairs(page, name);
    await remote.locator("#screen [data-a=menu]").click();
    await page.waitForTimeout(1200);
    check(`${name}: меню открылось`, (await tv.locator("#tv").getAttribute("data-m")) === "menu");
    if (shots) await page.screenshot({ path: `${shots}/hello-${name}-menu.png` });
    const kept = await page.evaluate(() => [localStorage.getItem("remote"), localStorage.getItem("room")].join());
    check(`${name}: свой пульт гостя не сбит`, kept === "моя-комната,");
    {
      // Уехали вниз: телевизор едет следом, Аркадий со страницы эфир не перебивает
      const say = () => page.evaluate(() => (window as unknown as { said: string[] }).said);
      const stop = (at: string) =>
        page.evaluate((x) => document.querySelector(x)!.scrollIntoView({ block: "center", behavior: "instant" }), at);
      await page.locator("#go").click();
      await page.waitForTimeout(400);
      check(`${name}: на паузе телевизор не уходит с экрана`, !(await stays(page)).length);
      await page.locator("#go").click();
      await stop("#program");
      const small = page.locator(".set.small").waitFor();
      check(`${name}: маленький телевизор на месте`, await small.then(() => true).catch(() => false));
      if (shots) await page.screenshot({ path: `${shots}/hello-mini.png` });
      await page.waitForTimeout(500);
      const a = await drag(page, "#move", -300, 150);
      check(`${name}: телевизор с эфиром перетаскивается`, a.dx === -300 && a.dy === 150);
      for (const k of [1, 2, 3, 4]) {
        await page.locator("#program article h3 button").nth(k).click();
        await page.waitForTimeout(400);
      }
      // Пока сценка идёт, у неё класс play: чужое правило .play однажды сжало её вдвое
      const toon = page.locator("#program article.open .toon.play");
      await toon.waitFor({ timeout: 3000 }).catch(() => {});
      const sizes = await toon.evaluateAll((all) =>
        all.map((e) => [e.querySelector(".frame")!.clientWidth, e.parentElement!.clientWidth] as const),
      );
      check(
        `${name}: сценка идёт во всю ширину (${sizes.join("; ")})`,
        sizes.length === 1 && sizes.every(([frame, column]) => frame > column * 0.9),
      );
      const lesson = await remote.locator("#lesson").innerText();
      check(`${name}: пульт подсказывает по разделу`, lesson.includes("Как "));
      const line = (await page.locator("#program article.open").getAttribute("data-line"))!;
      check(`${name}: облачко о том, что на экране`, (await page.locator("#bubble").innerText()) === line);
      await page.locator("#off").click();
      check(`${name}: в эфире Аркадий со страницы молчит`, !(await say()).length);
      await page.locator("#read").click();
      check(`${name}: отзыв читает, только когда попросили`, (await say()).length === 1);
      await remote.locator(".dock [data-t=screen]").click();
      await remote.locator("#screen [data-a=mute]").click();
      await page.waitForTimeout(500);
      check(
        `${name}: звук выключается на пульте`,
        (await page.locator("#sound").getAttribute("aria-pressed")) === "false" &&
          (await tv.locator("#v").evaluate((v: HTMLVideoElement) => v.volume)) === 0,
      );
    }
    await page.locator("#off").click();
    check(
      `${name}: Аркадий не выключается`,
      (await page.locator("#answer").innerText()).match(/^(Не работает|Опять вы)/) !== null,
    );
    // Окно тянут за край прямо в эфире, пульт то открыт, то закрыт: экран всегда внутри телевизора
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    for (const [width, open] of [
      [1000, true],
      [1440, false],
      [1000, true],
      [700, true],
      [390, false],
      [1000, false],
      [1440, false],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(300);
      if (width <= 1100 && (await page.locator(".remote.open").count()) !== Number(open)) {
        await page.locator("#pull").click();
        await page.waitForTimeout(600);
      }
      const fits = await page.evaluate(() => {
        const box = (at: string) => document.querySelector(at)!.getBoundingClientRect();
        const [set, screen, remote] = [box(".set"), box("#screen"), box("#remote")];
        const inside = screen.left >= set.left && screen.right <= set.right && screen.bottom <= set.bottom;
        const filled = screen.width > set.width * 0.9 && set.width > 150;
        const clear = set.bottom <= remote.top + 1 || set.right <= remote.left + 1;
        return inside && filled && clear && set.top >= 0 && set.left >= 0 && set.right <= innerWidth;
      });
      check(`${name}: ширина ${width}, пульт ${open ? "открыт" : "как был"}, телевизор цел`, fits);
      if (shots) await page.screenshot({ path: `${shots}/hello-wide-${width}-${open}.png` });
    }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`${name}: вбок не едет, ошибок нет ${errors.join("; ")}`, wide <= 0 && !errors.length);
  }),
);
const relics = [
  ["старый компьютер", 1280, 800],
  ["старый планшет", 768, 1024],
] as const;
const fell = (name: string) => (e: Error) => check(`${name}: ${e.message.split("\n").slice(0, 3).join(" ")}`, false);
await Promise.all([
  ...relics.map(([name, width, height]) => aged(name, width, height).catch(fell(name))),
  pocket().catch(fell("старый телефон")),
]);
await browser.close();
process.exit(failed ? 1 : 0);
