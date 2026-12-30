/** Реклама: песня доиграла, и на экране ролик, на пульте плашка с промокодом. Окно, ссылка, пропуск и карточка в «Ещё».
 *  Запуск: bun run test ad */
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { AD } from "../ad.ts";
import type { FromServer, View } from "../shared.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const shots = process.argv[2] ?? "/tmp/shots-ad";
mkdirSync(shots, { recursive: true });
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
async function soon(what: () => boolean | Promise<boolean>, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100))
    if (await Promise.resolve(what()).catch(() => false)) return true;
  return false;
}

const data = mkdtempSync(`${tmpdir()}/ad-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
// Вечер, где реклама выйдет после этой песни. Пояс такой, что сейчас полдень: у полуночи рекламы нет
const room = "ad-evening-00001";
const now = new Date();
const zoneFix = 720 - (now.getUTCHours() * 60 + now.getUTCMinutes());
const ad = { from: 0, shown: 0, now: "soon" };
mkdirSync(`${data}/rooms`);
writeFileSync(
  `${data}/rooms/${room}.json`,
  JSON.stringify({
    on: true,
    mode: "clip",
    talks: true,
    ad,
    zoneFix,
    code: "123456",
    pin: "1234",
    who: "",
    demo: false,
  }),
);
const base = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
await soon(async () => (await fetch(`${base}/robots.txt`)).ok);

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"],
});
/** Что пульты сказали о рекламе серверу, для счёта */
const told: string[] = [];
async function open(path: string, width: number, height: number) {
  const context = await browser.newContext({ viewport: { width, height } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await context.addInitScript((id) => {
    localStorage.setItem("taught", "1");
    localStorage.setItem("tip-screen", "1");
    localStorage.setItem("tip-more", "1");
    localStorage.setItem("room", id);
  }, room);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  const seen = { view: null as View | null };
  page.on("websocket", (ws) => {
    ws.on("framesent", ({ payload }) => {
      const { ad } = JSON.parse(String(payload)) as { ad?: string };
      if (ad) told.push(ad);
    });
    ws.on("framereceived", ({ payload }) => {
      const m = JSON.parse(String(payload)) as FromServer;
      if (m.type === "state") seen.view = m;
      if (m.type === "progress" && seen.view) Object.assign(seen.view, { pos: m.pos, dur: m.dur });
    });
  });
  await page.goto(base + path);
  return { page, seen };
}
const plays = (page: Page) =>
  page.evaluate((clip) => {
    const v = [...document.querySelectorAll("video")].find((x) => x.currentSrc.includes(clip) || !x.paused);
    return !!v && !v.paused && v.currentTime > 0.5 && v.duration > 20 && v.duration < 24;
  }, AD.clip);

try {
  const { page: tv, seen } = await open("/tv", 960, 540);
  const { page: phone } = await open(`/remote#${room}`, 390, 844);
  check("экран знает о рекламе заранее", await soon(() => seen.view?.next[0]?.clip === AD.clip), seen.view?.next);
  check("песня пошла", await soon(() => seen.view!.dur > 0 && seen.view!.pos > 0), seen.view);
  const song = seen.view!.song.id;
  const strip = phone.locator("#ad-strip");
  check("до рекламы плашки нет", !(await strip.isVisible()));
  check("до рекламы «Ещё» не светится", !(await phone.locator('.dock [data-t="more"].airing').count()));
  check("пульт обещает песню, а не рекламу", !(await phone.locator("#now").textContent())!.includes(AD.title));

  // Полотно заранее стоит за экраном. Считаем разные положения переднего края до полного закрытия.
  await tv.evaluate(() => {
    const w = window as unknown as { cuts: number[] };
    w.cuts = [];
    new MutationObserver((all) => {
      for (const m of all)
        for (const x of m.addedNodes) {
          if (!(x instanceof Element && x.matches(".orbit-cut"))) continue;
          const i = w.cuts.push(0) - 1;
          const positions = new Set<number>();
          const sample = () => {
            if (!x.isConnected) return;
            const { left, right } = x.getBoundingClientRect();
            const edge = Math.round(i === 0 ? right : left);
            if (edge > 0 && edge < innerWidth && !x.closest(".swap")) positions.add(edge);
            w.cuts[i] = positions.size;
            if (left > 0 || right < innerWidth) requestAnimationFrame(sample);
          };
          requestAnimationFrame(sample);
        }
    }).observe(document.getElementById("tv")!, { childList: true });
  });
  // Подводки к рекламе нет: от конца песни до конца ролика Аркадий не говорит ни слова
  const spoke: string[] = [];
  const quiet = setInterval(() => {
    const v = seen.view;
    if (v?.say && (v.song.clip === AD.clip || v.next[0]?.clip === AD.clip)) spoke.push(v.say);
  }, 50);
  const cuts = () => tv.evaluate(() => (window as unknown as { cuts: number[] }).cuts);
  const entered = async (n: number) => {
    const positions = await cuts();
    return positions.length === n && (positions[n - 1] ?? 0) >= 3;
  };
  // Ставим песню почти в конец: дальше она доигрывает сама
  await phone.locator('[data-t="screen"]').click();
  await phone.locator("#bar").evaluate((x: HTMLInputElement) => {
    x.value = String(Number(x.max) - 5);
    x.dispatchEvent(new Event("input"));
    x.dispatchEvent(new Event("change"));
  });
  check("после песни в эфире реклама", await soon(() => seen.view!.song.clip === AD.clip, 30_000), seen.view!.song);
  check("ролик идёт на экране", await soon(() => plays(tv)));
  check("перед рекламой проехало полотно", await entered(1), await cuts());
  // Смотрим изнутри страницы раз в 200 мс: после пятой секунды ролик ничем не закрыт
  await tv.evaluate(() => {
    // У заранее загруженной рекламы адрес blob: без имени клипа.
    const v = [...document.querySelectorAll("video")].find((x) => !x.paused)!;
    const src = v.currentSrc;
    const w = window as unknown as { over: string[]; till: number };
    Object.assign(w, { over: [], till: 0 });
    setInterval(() => {
      if (v.currentSrc !== src || v.paused || v.currentTime < 5) return;
      w.till = v.currentTime;
      for (const x of ["#now.show", "#sms.on"]) if (document.querySelector(x)) w.over.push(`${x} ${v.currentTime}`);
    }, 200);
  });
  check(
    "на экране подписано «Реклама»",
    await soon(async () => {
      const text = await tv.locator("#now.show").textContent();
      return text!.includes(AD.artist) && text!.includes(AD.title);
    }),
  );
  await tv.screenshot({ path: `${shots}/ad-tv.png` });
  check("на пульте плашка", await soon(() => strip.isVisible()));
  const lit = phone.locator('.dock [data-t="more"].airing');
  check("«Ещё» светится", (await lit.count()) === 1);
  await phone.screenshot({ path: `${shots}/ad-strip.png`, animations: "disabled" });
  await phone.setViewportSize({ width: 320, height: 568 });
  await phone.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  check(
    "нижние кнопки можно прокрутить выше плашки",
    await soon(() =>
      strip.evaluate(
        (x) => document.querySelector("#smsOn")!.getBoundingClientRect().bottom <= x.getBoundingClientRect().top,
      ),
    ),
  );
  await phone.screenshot({ path: `${shots}/ad-strip-small.png` });
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.evaluate(() => window.scrollTo(0, 0));

  await strip.locator(".more").click();
  const box = phone.locator("dialog.advert");
  await box.waitFor();
  check("плашка ушла, открылось окно", !(await strip.isVisible()));
  await box.locator(".promo").click();
  check(
    "промокод в буфере",
    await soon(async () => (await phone.evaluate(() => navigator.clipboard.readText())) === AD.code),
  );
  await box.locator("a").evaluate((a: HTMLAnchorElement) => {
    a.addEventListener("click", (e) => e.preventDefault()); // в сеть не ходим
    a.click();
  });
  check(
    "переход по ссылке ушёл в счёт",
    await soon(() => ["strip", "window", "link"].every((x) => told.includes(x)), 3000),
    told,
  );
  check("ссылка на заказ", (await box.locator("a").getAttribute("href")) === AD.url);
  await phone.screenshot({ path: `${shots}/ad-window.png`, animations: "disabled" });
  await phone.keyboard.press("Escape");
  check("окно закрылось", await soon(async () => !(await box.count())));

  const clear = () =>
    tv.evaluate(() => {
      const { over, till } = window as unknown as { over: string[]; till: number };
      return { over, till };
    });
  check("ролик дошёл до промокода и адреса", await soon(async () => (await clear()).till > 18), await clear());
  check("анонс и чат ролик не закрывают", !(await clear()).over.length, await clear());
  await tv.screenshot({ path: `${shots}/ad-tv-end.png` });
  clearInterval(quiet);
  check("Аркадий перед рекламой и во время неё молчит", !spoke.length, spoke);
  const n = seen.view!.n;
  if (seen.view!.song.clip === AD.clip) await tv.keyboard.press("n");
  check(
    "после рекламы другая песня",
    await soon(() => seen.view!.n > n - 1 && seen.view!.song.clip !== AD.clip, 30_000),
  );
  check("после рекламы тоже", await soon(() => entered(2)), await cuts());
  check("прежняя песня не повторилась", seen.view!.song.id !== song);
  check("в истории рекламы нет", !seen.view!.hist.some(([id]) => id === AD.id));
  check("закрытая плашка не вернулась", !(await strip.isVisible()));
  check("«Ещё» светится и после ролика", (await lit.count()) === 1);

  await phone.locator('[data-t="more"]').click();
  const card = phone.locator("#ad");
  check(
    "картинка карточки загрузилась",
    await soon(() => card.locator("img").evaluate((x: HTMLImageElement) => x.naturalWidth > 0)),
  );
  await phone.screenshot({ path: `${shots}/ad-card.png`, animations: "disabled" });
  await phone.emulateMedia({ colorScheme: "dark" });
  await phone.screenshot({ path: `${shots}/ad-card-dark.png`, animations: "disabled" });
  await card.click();
  await box.waitFor();
  await phone.screenshot({ path: `${shots}/ad-window-dark.png`, animations: "disabled" });
  await box.locator("video").evaluate((v: HTMLVideoElement) => v.play());
  check("ролик играет в окне", await soon(() => plays(phone)));
  await box.locator(".no").click();
  check("«Закрыть» закрывает", await soon(async () => !(await box.count())));

  const { page: small } = await open(`/remote#${room}`, 320, 568);
  await small.locator('[data-t="more"]').click();
  await small.locator("#ad").click();
  const fits = () =>
    small
      .locator("dialog.advert")
      .evaluate((x) => x.scrollWidth <= x.clientWidth && x.querySelector(".film")!.getBoundingClientRect().top >= 0);
  check("на маленьком телефоне окно помещается", await soon(fits));
  check(
    "промокод виден целиком",
    await small.locator(".advert .promo").evaluate((x) => {
      const code = x.querySelector("b")!;
      return code.scrollWidth <= code.clientWidth && x.scrollWidth <= x.clientWidth;
    }),
  );
  await small.screenshot({ path: `${shots}/ad-small.png`, animations: "disabled" });
} catch (e) {
  check(e instanceof Error ? e.message : String(e), false);
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
