/** Опенинг: кино въезжает в студию, за спиной Аркадия уже идёт клип вечера, потом клип вылетает на весь экран.
 *  Клипы рисует сама, data/ не нужна. Запуск: bun run test opener.
 *  Части идут отдельно, чтобы не ждать друг друга: start, film, song.
 *  Со своим фильмом: bun run build && bun test/opener.e2e.ts ЧАСТЬ ПАПКА_ДЛЯ_СНИМКОВ opener.mp4. CHROME: путь к браузеру, если Chrome не установлен */
import { AsyncLocalStorage } from "node:async_hooks";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { type Browser, type BrowserContextOptions, chromium, type Page } from "playwright-core";
import type { FromServer, View } from "../shared.ts";
import { PORT } from "./port.ts";

const [part, shots, own] = process.argv.slice(2);
if (shots) mkdirSync(shots, { recursive: true });
const dir = mkdtempSync(`${tmpdir()}/opener-`);
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
/** Ждёт, пока сбудется. false: не дождались */
async function holds(what: () => unknown, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(80)) if (await what()) return true;
  return false;
}
/** Что закрыть, когда сценарий кончится. Иначе его экраны крутят клип до конца всей части и мешают соседям */
const opened = new AsyncLocalStorage<(() => unknown)[]>();
const later = (close: () => unknown) => void opened.getStore()!.push(close);
/** Один сценарий. Упал: остальные доигрывают, а его ошибка остаётся в журнале */
async function scene(job: () => Promise<unknown>) {
  const all: (() => unknown)[] = [];
  try {
    await opened.run(all, job);
  } catch (e) {
    check("сценарий дошёл до конца", false, e instanceof Error ? (e.stack ?? e.message) : String(e));
  }
  for (const close of all.reverse())
    try {
      await close();
    } catch {} // браузер уже закрылся
}
/** Сценарии по очереди, разом не больше limit */
async function pool(limit: number, jobs: (() => Promise<unknown>)[]) {
  const queue = [...jobs];
  const seat = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await scene(job);
  };
  await Promise.all(Array.from({ length: limit }, seat));
}
const ffmpeg = async (args: string) => {
  const code = await Bun.spawn(["ffmpeg", "-v", "error", "-y", ...args.split(" ")]).exited;
  if (code) throw new Error(`ffmpeg: ${args}`);
};
const h264 = "-c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -movflags +faststart";
const page = await Bun.file(`${import.meta.dir}/../../tools/playlist/index.html`).text();
const { state } = (await Bun.file(`${import.meta.dir}/../../tools/playlist/playlist.json`).json()) as {
  state: { votes: Record<string, string>; alt: Record<string, number> };
};
type Row = { id: string; videos?: { id: string }[] };
const rows = (JSON.parse(page.split("const SONGS=")[1]!.split(";\n")[0]!) as Row[])
  .filter((s) => /must|yes/.test(state.votes[s.id] ?? "") && s.videos?.length)
  .slice(0, 6)
  .map((s) => s.videos![(state.alt[s.id] ?? 0) % s.videos!.length]!.id);
/** Короткое кино, битое и никакое, а ещё браузер, где звук ждёт нажатия, нужны не всем частям */
const [short, shy] = [part === "start", part !== "song"];
const drawn = Promise.all([
  ffmpeg(`-f lavfi -i testsrc2=s=854x480:r=25:d=60 -f lavfi -i sine=f=330:d=60 ${h264} ${dir}/clip.mp4`),
  short &&
    (own
      ? copyFileSync(own, `${dir}/opener.mp4`)
      : ffmpeg(`-f lavfi -i color=c=orange:s=854x480:r=25:d=4 -f lavfi -i sine=f=440:d=4 ${h264} ${dir}/opener.mp4`)),
  // Кино полной длины: в нём успевают загореться лампа и вступить позывные, см. web/prelude.ts
  own
    ? copyFileSync(own, `${dir}/long.mp4`)
    : ffmpeg(`-f lavfi -i color=c=teal:s=854x480:r=25:d=14 -f lavfi -i sine=f=440:d=14 ${h264} ${dir}/long.mp4`),
  ffmpeg(`-f lavfi -i sine=f=220:d=2 -b:a 64k ${dir}/voice.mp3`),
]);
const voice = Bun.serve({
  port: PORT + 3,
  hostname: "127.0.0.1",
  fetch: () => new Response(Bun.file(`${dir}/voice.mp3`)),
});

/** Сервер со своими клипами и своим опенингом: настоящим, битым или никаким */
async function serve(port: number, kind: "good" | "broken" | "none" | "long") {
  const data = `${dir}/${kind}`;
  for (const f of ["clips", "karaoke", "phrases"]) mkdirSync(`${data}/${f}`, { recursive: true });
  for (const id of rows) copyFileSync(`${dir}/clip.mp4`, `${data}/clips/${id}.mp4`);
  if (kind === "good") copyFileSync(`${dir}/opener.mp4`, `${data}/opener.mp4`);
  if (kind === "long") copyFileSync(`${dir}/long.mp4`, `${data}/opener.mp4`);
  if (kind === "broken") await Bun.write(`${data}/opener.mp4`, "не кино");
  const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(port), VOICE_URL: `http://127.0.0.1:${PORT + 3}` };
  const p = Bun.spawn(["bun", "server/index.ts"], {
    cwd: `${import.meta.dir}/..`,
    env,
    stdout: "ignore",
    stderr: "ignore",
  });
  for (let i = 0; i < 100 && !(await fetch(`http://127.0.0.1:${port}/`).catch(() => null)); i++) await Bun.sleep(100);
  return p;
}
const launch = (policy: string) =>
  chromium.launch({
    ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" }),
    args: ["--no-proxy-server", "--mute-audio", `--autoplay-policy=${policy}`],
  });
const [servers, free, strict] = await Promise.all([
  drawn.then(() =>
    Promise.all([
      serve(PORT + 4, "long"),
      ...(short ? [serve(PORT, "good"), serve(PORT + 1, "broken"), serve(PORT + 2, "none")] : []),
    ]),
  ),
  launch("no-user-gesture-required"),
  shy ? launch("document-user-activation-required") : null,
]);

type Mark = {
  t: number;
  opener: boolean;
  ident: boolean;
  m: string;
  talk: boolean;
  rate: number;
  src: string;
  on: boolean;
  at: number;
  left: number;
  power: boolean;
  muted: boolean;
  warn: boolean;
  /** Громкость видео */
  vol: number;
  /** Вспышка включения */
  lit: boolean;
  /** Рот открыт */
  open: boolean;
  /** Заставка на мониторе за Аркадием и насколько закрыта чёрная заслонка клипа */
  still: boolean;
  black: number;
  /** Плашка с названием песни видна хотя бы краем, хотя ей ещё не время */
  stray: boolean;
  /** Плашка выехала */
  plate: boolean;
  /** Песня, которая вступает ещё в кино: звучит ли, где и как громко */
  song: { on: boolean; at: number; vol: number };
};
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
/** Страница в своём окне, как у нового гостя */
async function tab(browser: Browser, options: BrowserContextOptions) {
  const context = await browser.newContext(options);
  later(() => context.close());
  const page = await context.newPage();
  later(() => page.unrouteAll({ behavior: "ignoreErrors" })); // придержанный клип отпускать уже некому
  return page;
}
/** Телефон рядом: команды без нажатий на телевизоре */
async function connect(port: number, room: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/live?me=openertestphone1&room=${room}`);
  later(() => ws.close());
  const seen: { view?: View; dur: number } = { dur: 0 };
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as FromServer;
    if (m.type === "state") seen.view = m;
    if (m.type === "state" || m.type === "progress") seen.dur = m.dur;
  };
  await new Promise((ok) => (ws.onopen = ok));
  return { send: (a: string, x?: unknown) => ws.send(JSON.stringify({ do: { a, x } })), seen, close: () => ws.close() };
}
/** Сюда перематываем песню, чтобы «с того же места» нельзя было спутать с «с начала» */
const FAR = 20;
/** Перемотка с телефона. Пока экран не сказал, сколько песня длится, сервер её не слушает */
async function wind({ send, seen }: Awaited<ReturnType<typeof connect>>) {
  if (!(await holds(() => seen.view && seen.dur > 0))) return false;
  const was = seen.view!.seek;
  send("seek", FAR);
  return holds(() => seen.view!.seek !== was);
}
/** То же для экрана в рамке: комната в её адресе. Телефон сразу уходит, лишний пульт эфир не меняет */
async function windFrame(page: Page, title: string) {
  const src = await page.locator(`iframe[title="${title}"]`).getAttribute("src");
  const p = await connect(PORT, /#(?:demo|solo)-([\w-]{16})$/.exec(src!)![1]!);
  const ok = await wind(p);
  p.close();
  return ok;
}
/** Видео само прошло целую секунду. Перемотка и новый файл не в счёт */
async function plays(look: () => Promise<{ at: number; on: boolean }>) {
  let [from, last] = [-1, -10];
  return holds(async () => {
    const { at, on } = await look();
    if (!on || at < last || at - last > 3) from = at;
    last = at;
    return at - from >= 1;
  });
}
/** quick: ждём не твёрдую паузу, а готовое кино. Годится, где сама загрузка не проверяется */
async function open(port: number, browser = free, more: { userAgent?: string; quick?: boolean } = {}) {
  const { quick, ...options } = more;
  const tv = await tab(browser, { viewport: { width: 1280, height: 720 }, ...options });
  const errors: string[] = [];
  tv.on("pageerror", (e) => errors.push(e.message));
  /** Что страница написала в журнал хозяина */
  const fails: string[] = [];
  tv.on("request", (r) => {
    const x = r.url().endsWith("/beat") ? JSON.parse(r.postData() ?? "{}") : {};
    if (x.fail) fails.push(x.fail);
  });
  await tv.addInitScript(() => {
    const log: unknown[] = [];
    Object.assign(window, { log });
    const sounds: HTMLAudioElement[] = [];
    const Real = Audio;
    window.Audio = function (...args: ConstructorParameters<typeof Audio>) {
      const a = new Real(...args);
      sounds.push(a);
      return a;
    } as unknown as typeof Audio;
    setInterval(() => {
      const tv = document.getElementById("tv");
      const v = document.querySelector("video");
      if (!tv || !v) return;
      const has = (c: string) => tv.classList.contains(c);
      const src = v.src.includes("opener") ? "opener" : v.src ? "clip" : "";
      const a = sounds.filter((x) => x.src.includes("/tune/"))[0];
      const on = (id: string) => document.getElementById(id)!.classList.contains("on");
      const now = document.getElementById("now")!;
      const [box, edge] = [now.firstElementChild!.getBoundingClientRect(), now.getBoundingClientRect()];
      log.push({
        t: Math.round(performance.now()),
        opener: has("opener"),
        ident: on("ident"),
        m: tv.dataset.m,
        talk: has("talk"),
        rate: v.playbackRate,
        src,
        on: !v.paused && v.readyState > 2,
        at: v.currentTime,
        left: v.duration - v.currentTime,
        power: has("power"),
        muted: v.muted,
        warn: on("warn"),
        vol: v.volume,
        lit: has("lit"),
        open: has("open"),
        still: getComputedStyle(document.getElementById("still")!).display !== "none",
        black: Number(getComputedStyle(document.getElementById("clip")!, "::after").opacity),
        stray: !now.matches(".show") && getComputedStyle(now).opacity !== "0" && box.right > edge.left + 8,
        plate: now.matches(".show"),
        song: { on: !!a && !a.paused && a.readyState > 2, at: a ? a.currentTime : 0, vol: a ? a.volume : 0 },
      });
    }, 40);
  });
  const cdp = await tv.context().newCDPSession(tv);
  // evaluate у Playwright считается нажатием и разрешает звук, поэтому спрашиваем через CDP
  const ask = async (expression: string) =>
    String((await cdp.send("Runtime.evaluate", { expression })).result.value ?? "");
  const log = async () => JSON.parse(await ask("JSON.stringify(log)")) as Mark[];
  /** Последняя запись. Весь журнал ради неё не возим: это грело бы процессор. Страница только открылась: записей нет */
  const last = async () => JSON.parse((await ask("JSON.stringify(log[log.length - 1])")) || "null") as Mark;
  const until = (what: (x: Mark) => boolean, ms = 40_000) =>
    holds(async () => {
      const x = (await last()) as Mark | null;
      return !!x && what(x);
    }, ms);
  const shot = async (name: string) => {
    if (shots)
      await Bun.write(`${shots}/${name}.png`, Buffer.from((await cdp.send("Page.captureScreenshot")).data, "base64"));
  };
  await tv.goto(`http://127.0.0.1:${port}/tv?new`);
  if (quick) {
    // Адрес кина страница ставит только по ответу сервера
    const ready = `(() => {
      const v = document.querySelector("video");
      return !!localStorage.getItem("room") && !!document.querySelector("#tv.idle") && v.src.includes("opener") && v.readyState > 2;
    })()`;
    if (!(await holds(async () => (await ask(ready)) === "true")))
      check("страница с кино открылась", false, await last());
  } else await Bun.sleep(1200);
  const phone = async () => connect(port, await ask("localStorage.getItem('room')"));
  return { tv, errors, fails, log, last, until, shot, ask, phone };
}
const press = (tv: Page, key = "Enter") => tv.keyboard.press(key);
/** Перемотка кино почти к лампе, где вступает песня. Заводим до начала кино, зовём после: сначала ждём звук песни, на
 *  перемотке он бы опоздал, и она честно не вступила бы. Начало кино целиком смотрит lamp */
function rewind(tv: Page) {
  const tune = tv.waitForResponse((r) => r.url().includes("/tune/"), { timeout: 15_000 });
  tune.catch(() => {}); // до ожидания могли и не дойти
  return async () => {
    await (await tune).finished();
    await Bun.sleep(300);
    await tv.evaluate(() => {
      const film = document.querySelector("video")!;
      if (film.currentTime < 7.5) film.currentTime = 7.5;
    });
  };
}
/** Включает кино и перематывает к лампе */
async function toLamp(tv: Page) {
  const go = rewind(tv);
  await press(tv);
  await go();
}
/** Лампа горит, и песня уже идёт */
const sings = (x: Mark) => x.opener && x.at > 9 && x.song.on && x.song.at > 0.5;

async function whole() {
  const { tv, errors, log, last, until, shot, phone } = await open(PORT);
  const p = await phone();
  const before = await last();
  check("опенинг загружен ещё до начала", before.src === "opener" && !before.on);
  await press(tv);
  check("пошёл на весь экран", await until((x) => x.opener && x.on && x.at > 0.3));
  await tv.evaluate(() => {
    const tv = document.getElementById("tv")!;
    const watch = new MutationObserver(() => {
      if (tv.classList.contains("opener")) return;
      watch.disconnect();
      requestAnimationFrame(() => {
        const v = document.querySelector("video")!;
        tv.dataset.joint = String(v.src.includes("opener") && v.offsetWidth > v.getBoundingClientRect().width);
      });
    });
    watch.observe(tv, { attributes: true, attributeFilter: ["class"] });
  });
  check("видео одно", (await tv.locator("video").count()) === 1);
  const box = await tv.locator("#clip").boundingBox();
  check("занимает весь кадр", !!box && box.width > 1279 && box.height > 719, box);
  check("телевизор включается", !!(await log()).find((x) => x.power));
  check("включился меньше чем за секунду", await until((x) => !x.power, 1500));
  await tv.mouse.move(640, 380);
  check(
    "даже под курсором в кино нет кнопок QR и полного экрана",
    !(await tv.locator("#again2:visible, #full:visible").count()),
  );
  check(
    "логотип и часы поверх кино",
    await tv.evaluate(() =>
      ["logo", "clock"].every((id) => {
        const s = getComputedStyle(document.getElementById(id)!);
        return (
          s.opacity === "1" && Number(s.zIndex) > Number(getComputedStyle(document.getElementById("clip")!).zIndex)
        );
      }),
    ),
  );
  if (own) await until((x) => x.opener && x.left < 0.35);
  await shot("1-last-frame");
  check("кончился студией", await until((x) => !x.opener && x.m === "studio"));
  await shot("2-studio");
  check("Аркадий заговорил", await until((x) => x.talk));
  check("студия успела появиться до замены кино", (await tv.locator("#tv").getAttribute("data-joint")) === "true");
  await shot("3-talk");
  const said = p.seen.view!.say;
  check(
    "приветствие переходит в подводку к этой песне",
    !!said && said.startsWith("Это Нейрогонёк, и мы уже начали!") && said.includes(`${p.seen.view!.song.artist}, «`),
    said,
  );
  check("клип вылетел на весь экран", await until((x) => x.m === "clip"));
  await Bun.sleep(1300);
  await shot("4-clip");
  const all = await log();
  const end = all.findIndex((x, i) => i > 0 && all[i - 1]!.opener && !x.opener);
  const talk = all.findIndex((x) => x.talk);
  const clip = all.findIndex((x, i) => i >= end && x.src === "clip" && x.on);
  check("клип играет раньше, чем слово Аркадия", clip > 0 && clip < talk && all[talk]!.on && all[talk]!.src === "clip");
  const [gap, wait] = [all[clip]!.t - all[end]!.t, all[talk]!.t - all[end]!.t];
  console.log(`     от конца кино до клипа ${gap} мс, до голоса ${wait} мс`);
  check("передача быстрая", gap < 700 && wait < 1500, { gap, wait });
  const flash = all.find((x) => x.lit)!;
  check("вспышка ждёт первого движения кино", flash.at > 0, flash);
  const bare = all.findIndex((x, i) => i >= end && !x.still);
  check(
    "заставка за Аркадием уступает уже идущему клипу, черноты нет",
    all[bare]!.src === "clip" && all[bare]!.at > 0 && all.slice(end, bare + 20).every((x) => x.still || !x.black),
    all.slice(bare - 1, bare + 2),
  );
  const film = all.findIndex((x) => x.opener);
  const turn = all.findIndex((x, i) => i > talk && x.m === "clip");
  const early = all.slice(film, turn + 25).filter((x) => x.stray);
  check("плашки с песней нет, пока Аркадий не договорил", !early.length, early.slice(0, 3));
  check("потом она выезжает", await until((x) => x.plate || x.at > 9.5, 9000).then(async () => (await last()).plate));
  check("старой заставки нет", !all.some((x) => x.ident));
  check(
    "клип под голосом не останавливался",
    all.slice(clip + 2).every((x) => x.on),
  );
  check("ошибок нет", !errors.length, errors);
}
/** TV Bro вместо Enter присылает щелчок под курсором, а курсор появляется в центре экрана */
const BRO =
  "Mozilla/5.0 (Linux; Android 11; MiTV-MSSP1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";
async function start(name: string, at: [number, number], ready: boolean, userAgent?: string) {
  const { tv, errors, fails, last, until, phone } = await open(PORT, free, userAgent ? { userAgent } : {});
  if (ready) {
    await phone();
    await tv.locator("#hello.ready").waitFor();
  }
  const what = `${name}, ${ready ? "телефон на связи" : "на экране код"}`;
  await tv.mouse.dblclick(...at); // нажали дважды: вечер не встаёт на паузу и кино не пропадает
  check(`${what}: щелчок начинает вечер`, await until((x) => x.opener && x.on && x.at > 0.3, 6000), [
    fails,
    await last(),
  ]);
  await Bun.sleep(700);
  if (userAgent) await tv.mouse.click(...at);
  check(`${what}: кино идёт дальше`, await tv.locator("#tv.opener:not(.off)").isVisible());
  check(`${what}: без ошибок`, !errors.length, errors);
}
/** Кнопки стартового экрана по щелчку делают своё, а не начинают вечер */
async function aside() {
  const { tv, phone } = await open(PORT, free, { userAgent: BRO });
  const p = await phone();
  await tv.locator("#hello.ready").waitFor();
  const idle = async () => !p.seen.view!.on && (await tv.locator("#tv.idle").count()) === 1;
  /** Первое ОК лишь зовёт курсор: про стрелку сказано, и лишняя строка ничего не вытолкнула с доски */
  const hint = async (what: string) => {
    const x = await tv.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const [board, title, text, big] = ["#board", "#hello div b", "#hello small", "#big"].map(box);
      const inside = title!.top >= board!.top && text!.left >= board!.left && text!.right <= board!.right;
      const apart = title!.bottom <= text!.top + 8 && text!.bottom <= big!.top;
      const words = document.querySelector("#hello small")!.textContent!;
      const node = document.querySelector("#hello small")!.firstChild!;
      /** Адрес и подсказка стоят каждый своей строкой: по скольку строк они занимают на самом деле */
      let at = words.indexOf("\n") + 1;
      const lines = words
        .slice(at)
        .split("\n")
        .map((x) => {
          const part = document.createRange();
          part.setStart(node, at);
          part.setEnd(node, at + x.length);
          at += x.length + 1;
          return new Set([...part.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top))).size;
        });
      return { inside, apart, words, lines };
    });
    check(
      `${what}: «стрелка, потом ОК» одной строкой`,
      x.words.endsWith("стрелка, потом\u00a0ОК") && x.lines.every((n) => n === 1),
      x,
    );
    check(`${what}: текст на доске и ничего не закрывает`, x.inside && x.apart, x);
  };
  await hint("телефон на связи");
  await tv.locator("#again").click();
  await tv.locator("#hello:not(.ready) .qr").waitFor();
  await hint("на экране код");
  check("щелчок по «Показать QR-код» показывает код", await idle());
  await tv.locator("#enter").click();
  await tv.mouse.click(1240, 400);
  check(
    "щелчок мимо открытой доски с кодом вечер не начинает",
    (await tv.locator("#pad.on").count()) === 1 && (await idle()),
  );
  await tv.locator("#keys button").last().click();
  const pill = (await tv.locator("#ways").boundingBox())!;
  await tv.mouse.click(pill.x + 4, pill.y + pill.height / 2);
  await Bun.sleep(300);
  check("щелчок между «Главная» и «Для ТВ» вечер не начинает", await idle());
  await tv.locator("#ways a").last().click();
  await tv.waitForURL("**/pc");
  check("«Для компа» уводит на свою страницу", !p.seen.view!.on);
  await tv.goBack();
  await tv.locator("#first").click();
  await tv.locator('#tv[data-m="story"]').waitFor({ timeout: 5000 });
  check("«Как это работает» открывает урок", p.seen.view!.mode === "story");
}
/** Пауза на полуслове: рот стоит, сняли паузу, договаривает */
async function hold() {
  const { tv, log, until, phone } = await open(PORT);
  const p = await phone();
  await press(tv);
  await until((x) => x.opener && x.at > 0.3);
  await press(tv, "MediaTrackNext");
  check("«Вперёд» пропускает даже в первую секунду", await until((x) => !x.opener, 1500));
  check("говорит с движением рта", await until((x) => x.talk && x.open, 8000));
  p.send("play");
  await tv.locator("#tv.off").waitFor();
  await Bun.sleep(200);
  const from = (await log()).length;
  await Bun.sleep(1500);
  const still = (await log()).slice(from);
  check("на паузе рот закрыт", still.length > 20 && still.every((x) => x.talk && !x.open), still.length);
  p.send("play");
  check("сняли паузу: рот снова движется", await until((x) => x.talk && x.open, 2000));
}
async function skip() {
  const { tv, last, until } = await open(PORT);
  await press(tv);
  await until((x) => x.opener && x.at > 0.5);
  await press(tv, "+");
  await Bun.sleep(200);
  check("громкость опенинг не обрывает", (await last()).opener);
  await press(tv);
  check("повторный ОК при включении не пропускает кино", await until((x) => x.opener && x.at > 2.6, 3500));
  await press(tv);
  check(
    "ОК пропускает, вечер идёт",
    (await until((x) => !x.opener && x.src === "clip" && x.on, 1000)) && (await until((x) => x.talk, 4000)),
  );
}
/** Лампа проектора: песня тихо вступает в кино, и клип подхватывает её с того же места */
async function lamp() {
  const { tv, errors, log, last, until, shot, phone } = await open(PORT + 4);
  const p = await phone();
  const asked: number[] = [];
  tv.on("request", (r) => r.url().includes("/tune/") && asked.push(Date.now()));
  await press(tv);
  await until((x) => x.opener && x.at > 0.1);
  check("до начала кино звук песни не просим", !asked.length);
  await until((x) => x.opener && x.at > 9);
  await shot("9-lamp");
  await until((x) => x.opener && x.at > 13);
  await shot("10-zoom");
  check("после кино Аркадий говорит", await until((x) => !x.opener && x.talk));
  await shot("11-lamp-talk");
  check("договорил", await until((x) => x.m === "clip" && !x.talk));
  await Bun.sleep(3500);
  const all = await log();
  const film = (at: number) => all.find((x) => x.opener && x.at >= at)!;
  const first = all.find((x) => x.song.on && x.song.at > 0)!;
  check("песня вступила вместе с лампой", first.opener && first.at > 8.05 && first.at < 8.6, first);
  check("вступила тихо", first.song.vol < 0.06, first);
  const loud = all.at(-1)!.vol;
  const [soft, more] = [film(10.8).song.vol / loud, film(13.8).song.vol / loud];
  check("под кино доля громкости 0,3, к концу около 0,5", soft > 0.25 && soft < 0.35 && more > 0.4 && more < 0.55, {
    soft,
    more,
  });
  check("позывные кино уступают песне", film(10.8).vol > 0.3 && film(11.8).vol < 0.03, [film(10.8), film(11.8)]);

  const end = all.findIndex((x, i) => i > 0 && all[i - 1]!.opener && !x.opener);
  const both = all.slice(end).filter((x) => x.src === "clip" && x.song.on && x.on && x.vol > 0.02);
  const apart = Math.max(...both.map((x) => Math.abs(x.song.at - x.at)));
  const over = all.findIndex((x, i) => i > end && !x.song.on);
  const took = all[over]!;
  // Где песня должна быть, если шла без остановки: меряем от середины кино
  const mark = film(12);
  const slip = took.at - mark.song.at - (took.t - mark.t) / 1000;
  const heard = (x: Mark) => (x.song.on ? x.song.vol : 0) + (x.src === "clip" && x.on ? x.vol : 0);
  const least = Math.min(...all.slice(end, over + 25).map(heard)) / loud;
  const talk = all.slice(end).find((x) => x.talk)!;
  console.log(
    `     лампа: песня с ${first.at.toFixed(2)} с кино, клип подхватил через ${took.t - all[end]!.t} мс на ${took.at.toFixed(2)} с, сдвиг ${Math.round(slip * 1000)} мс, вместе врозь на ${Math.round(apart * 1000)} мс, тише всего ${least.toFixed(2)}, под голос ${(heard(talk) / loud).toFixed(2)}`,
  );
  check("клип подхватил песню с её места", took.at > 5 && Math.abs(slip) < 0.15, { slip, took });
  check("вместе звучат в лад и недолго", both.length > 0 && apart < 0.1 && both.length < 14, { apart, n: both.length });
  check("щели в музыке нет", least > 0.15, least);
  check("к слову Аркадия песня притихла", heard(talk) / loud < 0.35, heard(talk) / loud);
  check("договорил, и песня громкая", loud > 0.3 && loud > 3 * took.vol, { loud, took: took.vol });
  check("после подхвата скорость обычная", took.rate === 1 && all.at(-1)!.rate === 1);
  p.send("kar");
  await Bun.sleep(300);
  const now = (await last()).at;
  check("сервер знает честное место песни", Math.abs(p.seen.view!.pos - now) < 6, { now, pos: p.seen.view!.pos });
  check("лампа: ошибок нет", !errors.length, errors);
}
/** Пульт, где вечер ещё не включили */
async function remote(port: number, room: string) {
  const p = await tab(free, PHONE);
  await p.addInitScript(() => localStorage.setItem("taught", "1"));
  await p.goto(`http://127.0.0.1:${port}/remote#${room}`);
  return p;
}
/** Вечер включили с телефона. Пока на экране кино или заставка, клипу рано: пульт не жалуется и «Дальше» слушается */
async function pult(port: number, name: string) {
  const film = name === "кино";
  const { tv, log, last, until, ask } = await open(port, free, { quick: film });
  const p = await remote(port, await ask("localStorage.getItem('room')"));
  const go = film ? rewind(tv) : async () => {};
  await p.locator("#start").tap();
  // Пульт уже смотрит на время: песня в кино зазвучит, а оно стоит
  const wound = go().then(() => "", String);
  await p.locator(".dock [data-t=music]").tap();
  const look = () =>
    p.evaluate(() => {
      const text = (at: string) => document.querySelector(at)!.textContent!;
      const [m, s] = text("#seek span").split(":");
      return {
        next: text(".acts [data-a=next] span"),
        line: text("#song"),
        t: Number(m) * 60 + Number(s),
      };
    });
  const seen: Awaited<ReturnType<typeof look>>[] = [];
  const began = until((x) => !x.opener && !x.ident && x.src === "clip" && x.on && x.at > 0.5);
  began.catch(() => {}); // сценарий мог упасть раньше, чем дождались
  for (let over = false; !over; await Bun.sleep(200)) {
    seen.push(await look());
    over = await Promise.race([began.then(() => true), Bun.sleep(1).then(() => false)]);
  }
  const lost = await wound;
  if (film) check("пульт, кино: песня вступила ещё в кино", (await log()).some(sings), lost);
  const bad = seen.find((x) => x.next !== "Дальше" || /загружа|интернет/i.test(x.line));
  check(`пульт, ${name}: про загрузку клипа молчит (${seen.length})`, seen.length > 12 && !bad, bad ?? seen.length);
  check(`пульт, ${name}: время до песни стоит`, !seen.slice(0, -5).some((x) => x.t), seen.at(-1));
  await Bun.sleep(1500);
  const [{ t }, { at }] = [await look(), await last()];
  check(`пульт, ${name}: секунды те же, что на экране`, Math.abs(at - t) < 2.5, { t, at });
}
/** «Дальше» с пульта обрывает кино сразу, даже на третьей секунде */
async function pultNext() {
  const { until, ask } = await open(PORT + 4, free, { quick: true });
  const p = await remote(PORT + 4, await ask("localStorage.getItem('room')"));
  await p.locator("#start").tap();
  await p.locator(".dock [data-t=music]").tap();
  await until((x) => x.opener && x.at > 2);
  await p.locator(".acts [data-a=next]").tap();
  check("пульт: «Дальше» обрывает кино сразу", await until((x) => !x.opener && x.src === "clip" && x.on, 2500));
}
/** Звука песни сервер не дал: вечер ровно как без лампы. Какой был код ответа, странице не видно */
async function noTune() {
  const { tv, errors, log, until } = await open(PORT + 4);
  await tv.route("**/tune/**", (r) => r.fulfill({ status: 503 }));
  await press(tv);
  check("звук песни 503: Аркадий говорит", await until((x) => !x.opener && x.talk));
  const all = await log();
  const start = all.find((x) => !x.opener && x.src === "clip" && x.on)!;
  check("звук песни 503: кино звучит целиком", all.find((x) => x.opener && x.at > 13)!.vol > 0.3);
  check("звук песни 503: клип с начала", start.at < 1 && !all.some((x) => x.song.on), start);
  check("звук песни 503: без ошибок", !errors.length, errors);
}
/** Ушли со страницы и вернулись, как при гашении экрана */
async function hide(page: Page, hidden: boolean) {
  await page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}
/** Экраном служит сам телефон, автозвук запрещён: песне хватает касания «Включить эфир» */
async function phoneLamp() {
  const page = await tab(strict!, PHONE);
  await page.addInitScript(() => {
    const Real = Audio;
    const sounds: HTMLAudioElement[] = [];
    window.Audio = function (...args: ConstructorParameters<typeof Audio>) {
      sounds.push(new Real(...args));
      return sounds[sounds.length - 1];
    } as unknown as typeof Audio;
    Object.assign(window, { early: () => sounds.some((a) => a.src.includes("/tune/") && !a.paused && a.currentTime) });
  });
  await page.goto(`http://127.0.0.1:${PORT + 4}/m`);
  await page.locator("#begin:enabled").tap();
  const tv = page.frameLocator("iframe").locator("#tv");
  await tv.and(page.frameLocator("iframe").locator(".opener")).waitFor();
  const look = () =>
    tv.evaluate((e) => ({
      opener: e.classList.contains("opener"),
      early: (window as unknown as { early: () => boolean }).early(),
      at: document.querySelector("video")!.currentTime,
    }));
  await Bun.sleep(9500);
  const film = await look();
  check("телефон: песня вступила в кино", film.opener && film.early, film);
  await hide(page, true);
  await Bun.sleep(700);
  const asleep = await look();
  check("телефон: в фоне замерли и кино, и песня", asleep.opener && !asleep.early && asleep.at - film.at < 0.3, asleep);
  await hide(page, false);
  await Bun.sleep(700);
  const back = await look();
  check("телефон: вернулись в то же кино с песней", back.opener && back.early && back.at > asleep.at, back);
  await page.frameLocator("iframe").locator("#tv.talk:not(.opener)").waitFor({ timeout: 20_000 });
  await Bun.sleep(1200);
  const clip = await look();
  check("телефон: дальше её ведёт клип", !clip.early && clip.at > 5 && clip.at < 11, clip);
}
/** Клип едет из сети две с половиной секунды: песня всё это время звучит, клип потом её догоняет */
async function slow() {
  const { tv, errors, log, until } = await open(PORT + 4);
  await tv.route(/\/clip\/[\w-]{11}/, async (r) => {
    if (r.request().resourceType() === "fetch") return r.abort(); // запас
    await Bun.sleep(2500);
    await r.continue();
  });
  await press(tv);
  await until((x) => !x.opener && x.song.on);
  check("клип опаздывает: он всё же подхватил", await until((x) => x.src === "clip" && x.on && !x.song.on, 12_000));
  await Bun.sleep(400);
  const all = await log();
  const end = all.findIndex((x, i) => i > 0 && all[i - 1]!.opener && !x.opener);
  const now = all.at(-1)!;
  const mark = all.find((x) => x.opener && x.at > 12)!;
  const slip = now.at - mark.song.at - (now.t - mark.t) / 1000;
  const least = Math.min(...all.slice(end).map((x) => (x.song.on ? x.song.vol : 0) + (x.on ? x.vol : 0)));
  check("клип опаздывает: песня не прерывалась и не прыгнула", least > 0.03 && Math.abs(slip) < 0.2, { least, slip });
  check("клип опаздывает: без ошибок", !errors.length, errors);
}
/** На телевизоре поиск кадра после каждой перемотки занимает время. До этого и картинка, и события ждут */
async function seek(ms: number) {
  const { tv, log, last, until, errors } = await open(PORT + 4, free, { userAgent: "Android TV", quick: true });
  await toLamp(tv);
  await until(sings);
  await tv.evaluate((ms) => {
    const v = document.querySelector("video")!;
    v.addEventListener("seeking", () => {
      v.playbackRate = 0;
      const hold = (e: Event) => e.stopImmediatePropagation();
      const events = ["seeked", "playing"];
      for (const type of events) v.addEventListener(type, hold, true);
      setTimeout(() => {
        v.playbackRate = 1;
        for (const type of events) {
          v.removeEventListener(type, hold, true);
          v.dispatchEvent(new Event(type));
        }
      }, ms);
    });
  }, ms);
  await press(tv);
  const name = `перемотка ${ms} мс`;
  check(name, await until((x) => x.src === "clip" && x.on && !x.song.on && x.vol > 0.05, 15_000));
  const hand = (await log()).filter((x) => x.src === "clip" && x.song.on);
  const together = hand.filter((x) => x.vol > 0.001);
  const moving = hand.slice(hand.findIndex((x) => !x.rate) + 1).find((x) => x.on && x.rate);
  const adjusted = hand.find((x) => moving && x.t > moving.t && (!x.on || x.rate !== 1 || x.vol > 0.001));
  check(`${name}: подождали, пока можно верить часам`, !!moving && !!adjusted && adjusted.t - moving.t >= 460, {
    moving,
    adjusted,
  });
  if (ms === 200)
    check(
      "клип вырвался вперёд и подождал песню на паузе",
      hand.some((x) => moving && x.t > moving.t && !x.on && x.at - x.song.at > 0.15 && x.rate === 1),
    );
  if (ms === 2000) {
    const lead = Math.max(...hand.filter((x) => !x.rate).map((x) => x.at - x.song.at));
    check("во вторую перемотку не вошли полсекунды сверки", lead > 1.9 && lead < 2.6, lead);
  }
  const apart = Math.max(...together.map((x) => Math.abs(x.at - x.song.at)));
  check(`${name}: до стыка без эха, на стыке в лад`, hand.some((x) => !x.rate) && together.length > 0 && apart < 0.1, {
    apart,
  });
  check(`${name}: скорость вернулась, ошибок нет`, (await last()).rate === 1 && !errors.length, errors);
}
/** Управление после лампы. does: чем, на экране или с телефона */
async function cut(
  name: string,
  does: (tv: Page, send: (a: string, x?: string) => void) => unknown,
  then: "goes" | "stops" | "new",
) {
  const { tv, errors, last, until, phone } = await open(PORT + 4, free, { quick: true });
  const p = await phone();
  await toLamp(tv);
  check(`${name}: песня звучит в кино`, await until(sings));
  let was = await last();
  if (then === "new")
    await tv.route(/\/clip\/[\w-]{11}/, async (r) => {
      await Bun.sleep(450);
      await r.continue();
    });
  await does(tv, p.send);
  if (name === "пауза") {
    check("кино и песня встали", await until((x) => x.opener && !x.on && !x.song.on, 2000));
    const stopped = await last();
    await Bun.sleep(900);
    const held = await last();
    check("на паузе не ушли вперёд", held.at === stopped.at && held.song.at === stopped.song.at, { stopped, held });
    p.send("play");
    check(
      "продолжились с того же места",
      await until((x) => x.opener && x.on && x.song.on && x.at > held.at && x.song.at > held.song.at, 2000),
    );
    was = await last(); // стоянка в счёт прошедшего времени не идёт
    await press(tv); // конец кино смотрит lamp, здесь важно, что песню после паузы подхватят с её места
  }
  const over = await until((x) => !x.opener, 6000);
  if (name === "пауза") check("пауза: кино кончилось", over);
  if (then === "new") {
    check(
      "до первого кадра другой песни заставка закрывает весь экран",
      await tv.evaluate(() => {
        const e = document.getElementById("still")!;
        return e.offsetWidth === document.getElementById("tv")!.offsetWidth && document.elementFromPoint(10, 10) === e;
      }),
    );
  }
  if (then === "stops") {
    await Bun.sleep(1200);
    const x = await last();
    check(`${name}: тишина`, !x.song.on && !x.on, x);
    return;
  }
  check(`${name}: песню ведёт клип`, await until((x) => x.src === "clip" && x.on && !x.song.on && x.vol > 0.05, 8000));
  const x = await last();
  const passed = (x.t - was.t) / 1000;
  if (then === "new") {
    check(`${name}: новая песня с начала`, x.at < passed, { x, passed });
    check("объявление старой песни снято", !p.seen.view?.say);
  } else {
    // Клип с нуля за это время мог бы сам обогнать прежнее место песни, поэтому нижняя граница идёт вместе с часами
    const ran = x.at - was.song.at;
    check(`${name}: с того же места`, ran > Math.max(0, passed - 0.7) && ran < passed + 0.6, { was, x, passed });
  }
  check(`${name}: без ошибок`, !errors.length, errors);
}
/** «Аркадий, тихо» снимает объявление до первого кадра клипа. Запоздалый playing не должен его вернуть */
async function quiet() {
  const { tv, log, until, phone } = await open(PORT + 4, free, { quick: true });
  const p = await phone();
  await toLamp(tv);
  await until(sings);
  await hide(tv, true);
  check("скрыли вкладку: кино и песня на паузе", await until((x) => x.opener && !x.on && !x.song.on, 1000));
  await hide(tv, false);
  check("вернулись: продолжаются вместе", await until((x) => x.opener && x.on && x.song.on, 1500));
  p.send("mute");
  check("без звука: и кино, и песня молчат", await until((x) => x.opener && x.song.on && !x.vol && !x.song.vol, 2000));
  p.send("mute");
  p.send("talks");
  check("выключили Аркадия: песня вышла на экран", await until((x) => x.m === "clip" && x.on && x.vol > 0.3, 4000));
  await Bun.sleep(1000);
  check("Аркадий не заговорил поверх клипа", !(await log()).some((x) => x.talk));
}
/** Кино показываем один раз. Обновили страницу: сразу та же песня с того же места */
async function again() {
  const { tv, errors, log, last, until, shot, ask, phone } = await open(PORT);
  const p = await phone();
  await press(tv);
  await until((x) => x.opener && x.at > 0.3);
  await press(tv, "MediaTrackNext");
  await until((x) => x.m === "clip" && x.src === "clip" && x.on);
  const wound = await wind(p);
  check("вечер начат", wound && (await until((x) => x.m === "clip" && x.src === "clip" && x.on && x.at > FAR + 1)));
  // После перемотки часы сервера стоят, пока экран сам не скажет, где он. Титры трогаем, чтобы сервер прислал место
  p.send("kar");
  check("экран доложил новое место", await holds(() => p.seen.view!.pos > FAR + 0.3), p.seen.view!.pos);
  p.send("kar");
  const song = p.seen.view!.song.id;
  await tv.reload();
  await Bun.sleep(500);
  check("обновили: сразу песня", await until((x) => x.m === "clip" && x.src === "clip" && x.on, 5000));
  await Bun.sleep(1500);
  const now = await last();
  check("та же и с того же места", p.seen.view!.song.id === song && now.at > FAR - 1, now);
  check(
    "ни кино, ни заставки, ни студии",
    !(await log()).some((x) => x.opener || x.ident || (x.m === "studio" && x.src)),
  );

  // Вечер продолжили на экране, где кино ещё не видели
  const forget = () => ask("localStorage.removeItem('opener')");
  await forget();
  await tv.reload();
  check("новый экран посреди вечера: кино идёт", await until((x) => x.opener && x.on && x.at > 0.3, 6000));
  check("потом студия с клипом", await until((x) => !x.opener && x.m === "studio" && x.src === "clip" && x.on));
  await shot("5-again-studio");
  check("клип вылетел на весь экран", await until((x) => x.m === "clip", 5000));
  check("песня прежняя", p.seen.view!.song.id === song && (await last()).at > FAR - 1);
  await forget();
  await tv.reload();
  await until((x) => x.opener && x.at > 2.6, 6000);
  await press(tv);
  check("ОК пропускает кино и здесь", await until((x) => !x.opener && x.m === "clip" && x.on, 5000));
  await forget();
  p.send("play");
  await until((x) => !x.on, 4000);
  await tv.reload();
  await Bun.sleep(3000);
  check("на паузе кино не начинаем", !(await log()).some((x) => x.opener));
  check("обновления без ошибок", !errors.length, errors);
}
async function menu() {
  const { tv, until, phone } = await open(PORT);
  const p = await phone();
  await press(tv);
  await until((x) => x.opener && x.at > 0.3);
  p.send("menu");
  check(
    "меню с телефона важнее опенинга",
    await until((x) => !x.opener && x.m === "menu" && x.src === "clip" && x.on, 4000),
  );
}
async function mute() {
  const { tv, last, until, phone } = await open(PORT, strict!);
  (await phone()).send("ok");
  check(
    "включили с телефона: кино идёт немым и просит ОК",
    await until((x) => x.opener && x.on && x.muted && x.warn, 5000),
    await last(),
  );
  await press(tv);
  check(
    "ОК включает звук и не пропускает",
    await until((x) => x.opener && x.on && !x.muted && !x.warn, 2000),
    await last(),
  );
}
async function landing() {
  const page = await tab(free, { viewport: { width: 1280, height: 800 } });
  const asked: string[] = [];
  const told: (string | null)[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/clip/opener")) asked.push(r.url());
    if (r.url().endsWith("/beat") && r.postData()?.includes(`"fail"`)) told.push(r.postData());
  });
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await Bun.sleep(2500);
  check("лендинг: до «Включить эфир» опенинг не качаем", !asked.length);
  await page.locator("#start").click();
  const tv = page.frameLocator('iframe[title="Телевизор"]').locator("#tv");
  const has = (c: string, ms: number) =>
    tv
      .and(page.frameLocator('iframe[title="Телевизор"]').locator(c))
      .waitFor({ timeout: ms })
      .then(
        () => true,
        () => false,
      );
  check("лендинг: опенинг пошёл", await has(".opener", 8000), [asked, told]);
  if (shots) await page.screenshot({ path: `${shots}/5-landing.png` });
  check("лендинг: после него говорит Аркадий", await has(".talk:not(.opener)", 32_000));
  if (shots) await page.screenshot({ path: `${shots}/6-landing-talk.png` });

  // Вернулись на лендинг: тот же вечер ждёт кнопки, кино второй раз не показываем
  const frame = page.frameLocator('iframe[title="Телевизор"]');
  await frame.locator('#tv[data-m="clip"]:not(.talk)').waitFor({ timeout: 30_000 });
  const look = () =>
    frame
      .locator("video")
      .evaluate((v: HTMLVideoElement) => ({ src: v.src, at: v.currentTime, on: !v.paused, muted: v.muted }));
  const wound = await windFrame(page, "Телевизор");
  check("лендинг: песня перемотана", wound && (await holds(async () => (await look()).at > FAR + 0.5)));
  const was = await look();
  await page.reload();
  check("лендинг: кнопка зовёт продолжить", /Продолжить эфир/.test(await page.locator("#start").innerText()));
  await page.locator("body.live").waitFor({ timeout: 8000 });
  await Bun.sleep(1200);
  check("лендинг: до кнопки тихо, раскладка прежняя", !(await look()).on && !(await page.locator("body.on").count()));
  if (shots) await page.screenshot({ path: `${shots}/7-landing-back.png` });
  await page.locator("#start").click();
  const goes = await plays(look);
  const now = await look();
  check(
    "лендинг: та же песня с того же места",
    goes && now.src === was.src && now.on && !now.muted && now.at > was.at - 3,
    {
      was,
      now,
    },
  );
  check("лендинг: кино второй раз не показали", !(await frame.locator("#tv.opener").count()));
  check(
    "лендинг: пульт рядом, туториал не повторяется",
    !(await page.frameLocator('iframe[title="Пульт"]').locator("#lesson:visible").count()),
  );
  if (shots) await page.screenshot({ path: `${shots}/8-landing-on.png` });
}
/** С главной кино начинается само. Первое нажатие на пульт приходится уже на опенинг. */
async function mobileLanding() {
  const page = await tab(free, PHONE);
  await page.addInitScript(() => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    const Real = Audio;
    window.Audio = function (...args: ConstructorParameters<typeof Audio>) {
      const a = new Real(...args);
      a.addEventListener("ended", () => {
        if (document.querySelector("#tv.talk:not(.opener)") && !a.muted && a.volume)
          heard.push(a.currentSrc.startsWith("data:") ? "тишина" : a.currentSrc);
      });
      return a;
    } as unknown as typeof Audio;
  });
  await page.goto(`http://127.0.0.1:${PORT}/`);
  const prepared = page.waitForRequest(/\/voice\//);
  await page.locator("#start").tap();
  await page.waitForURL("**/m");
  const greeting = (await prepared).url();
  const frame = page.frameLocator("iframe");
  await frame.locator("#tv.opener:not(.power)").waitFor();
  await page.locator(".dock [data-t=screen]").tap();
  await frame.locator('#tv[data-m="clip"]:not(.opener)').waitFor({ timeout: 35_000 });
  const heard = await frame.locator("#tv").evaluate(() => (window as unknown as { heard: string[] }).heard);
  check(
    "телефон с главной: после касания пульта приветствие прозвучало один раз",
    heard.length === 1 && heard[0] === greeting,
    heard,
  );
}
/** Экраном служит сам телефон: кино в начале, после обновления и пропуск касанием */
async function mobile() {
  const page = await tab(strict!, PHONE);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const tv = page.frameLocator("iframe").locator("#tv");
  const film = page.frameLocator("iframe").locator("#tv.opener:not(.wait), #tv.opener:not(.power)");
  const look = () =>
    tv.evaluate((e) => {
      const v = document.querySelector("video")!;
      return {
        opener: e.classList.contains("opener"),
        m: e.dataset.m,
        at: v.currentTime,
        on: !v.paused,
        muted: v.muted,
      };
    });
  const shows = async (name: string) => {
    await film.waitFor({ timeout: 8000 }).catch(() => {});
    await Bun.sleep(700);
    const x = await look();
    check(name, x.opener && x.on && !x.muted && x.at > 0.2, x);
  };
  /** «Продолжить», когда и пульт, и экран узнали вечер. Спрашиваем через CDP: запрос Playwright браузер принял бы за
   *  нажатие и разрешил бы звук. Посреди загрузки спросить некого */
  const cdp = await page.context().newCDPSession(page);
  const ready = `(() => {
    const e = document.getElementById("begin");
    const air = document.querySelector("iframe").contentDocument;
    return !e.disabled && !e.closest("[hidden]") && /Продолжить/.test(e.textContent) && !!air.querySelector("#tv:not(.idle)");
  })()`;
  const resume = async (name: string) => {
    const ask = () => cdp.send("Runtime.evaluate", { expression: ready }).then((x) => x.result.value === true);
    check(name, await holds(() => ask().catch(() => false), 15_000));
    await page.locator("#begin", { hasText: "Продолжить" }).tap();
  };
  await page.goto(`http://127.0.0.1:${PORT}/m`);
  await page.locator("#begin:enabled").tap();
  await shows("телефон: опенинг пошёл со звуком");
  if (shots) await page.screenshot({ path: `${shots}/7-phone.png` });
  await page.frameLocator("iframe").locator("#tv.talk:not(.opener)").waitFor({ timeout: 30_000 });
  await page.frameLocator("iframe").locator('#tv[data-m="clip"]').waitFor({ timeout: 30_000 });
  const wound = await windFrame(page, "Эфир");
  check("телефон: песня перемотана", wound && (await holds(async () => (await look()).at > FAR + 0.5)));
  const was = (await look()).at;
  await page.reload();
  await resume("телефон: открыли заново, кнопка зовёт продолжить");
  const resumed = await plays(look);
  const back = await look();
  check(
    "телефон: открыли заново, сразу песня",
    resumed && !back.opener && back.on && !back.muted && back.at > was - 3,
    {
      was,
      back,
    },
  );
  // Кино, которого здесь ещё не видели, пропускают касанием
  await page.evaluate(() => localStorage.removeItem("opener"));
  await page.reload();
  await resume("телефон: обновили ещё раз, кнопка на месте");
  await shows("телефон: кино посреди вечера, если его не видели");
  await page.locator("#tap").tap();
  check("телефон: раннее касание не пропускает кино", (await look()).opener);
  const air = page.frames().find((f) => f.url().includes("#solo-"))!;
  await air.waitForFunction(() => document.querySelector("video")!.currentTime >= 2.6, null, { timeout: 4000 });
  await page.locator("#tap").tap();
  check("телефон: касание после разгона завершает кино сразу", !(await look()).opener);
  const goes = await plays(look);
  const x = await look();
  check("телефон: касание пропускает, песня идёт дальше", goes && !x.opener && x.on && !x.muted && x.at > was - 3, {
    was,
    x,
  });
  check("телефон: без ошибок", !errors.length, errors);
}
async function fallback(port: number, name: string, said: RegExp | null) {
  const { tv, errors, fails, last, until } = await open(port);
  await press(tv);
  check(`${name}: обычная заставка`, await until((x) => x.ident && !x.opener, 3000), await last());
  check(
    `${name}: вечер идёт`,
    (await until((x) => x.talk && x.src === "clip" && x.on, 9000)) && !errors.length,
    errors,
  );
  // По ответу сервера журнал отличает нашу поломку от браузера, который не пускает видео
  check(`${name}: в журнале`, fails.length === (said ? 1 : 0) && (!said || said.test(fails[0]!)), fails);
}
try {
  if (part === "start") {
    const film = scene(whole);
    await Promise.all([
      film,
      ...[
        again,
        skip,
        menu,
        mute,
        landing,
        mobileLanding,
        mobile,
        () =>
          fallback(
            PORT + 1,
            "битый файл",
            /^opener, SOURCE, address, .*, server 206, stock \d+ clips, \d+ MB, slipped 0, disk \d+ of \d+ MB$/,
          ),
        () => fallback(PORT + 2, "файла нет", null),
      ].map((job) => scene(job)),
      // Остальные ждут, пока whole() снимет свои замеры по долям секунды
      film.then(() =>
        pool(5, [
          () => pult(PORT + 4, "кино"),
          () => pult(PORT + 2, "без кино"),
          hold,
          aside,
          () => start("TV Bro, центр", [640, 360], false, BRO),
          () => start("TV Bro, центр", [640, 360], true, BRO),
          () => start("TV Bro, по Аркадию", [1060, 430], true, BRO),
          () => start("мышь, по пустой доске", [900, 120], false),
          pultNext,
        ]),
      ),
    ]);
  } else if (part === "film") {
    // Одним сценарием: окна закрываются в конце, а не посреди замеров lamp()
    await scene(() => Promise.all([lamp(), slow(), phoneLamp(), noTune()]));
  } else if (part === "song") {
    // По три экрана: шесть сразу душат процессор, и песня опаздывает к лампе. Самые долгие первыми
    await pool(3, [
      () => seek(2000),
      () => seek(1000), // 300 мс это ровно граница, на которой клип ждёт или не ждёт песню
      quiet,
      () => cut("пауза", (_, send) => send("play"), "goes"),
      () => seek(200),
      () => cut("пропуск", (tv) => press(tv), "goes"),
      () => cut("меню", (_, send) => send("menu"), "goes"),
      () => cut("«На ТВ»", (_, send) => send("go", "tv"), "stops"),
      () => cut("другая песня", (_, send) => send("next"), "new"),
    ]);
  } else check(`есть часть ${part}`, false);
} finally {
  await Promise.all([free.close(), strict?.close()]);
  for (const s of servers) s.kill();
  await voice.stop(true);
  rmSync(dir, { recursive: true, force: true });
}
console.log(failed ? `Не прошло: ${failed}` : "Всё хорошо");
process.exit(failed ? 1 : 0);
