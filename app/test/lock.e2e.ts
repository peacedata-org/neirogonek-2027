/** Карточка плеера на экране блокировки: песня, игра, передача, опенинг, пауза на /pc, /tv с телефона, /m и в пробе на лендинге.
 *  Настоящего экрана блокировки у Chrome без окна нет: смотрим, что страница ему отдаёт, и сами жмём его кнопки.
 *  Запуск: bun run test lock */
import { cpSync, existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { type BrowserContextOptions, chromium, type Frame, type Page } from "playwright-core";
import type { FromServer, View } from "../shared.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/lock-`);
for (const f of ["clips", "karaoke", "covers", "opener.mp4"])
  if (existsSync(`${REAL}/${f}`)) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 100 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(100);

let failed = 0;
let passed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (ok) passed++;
  else failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"];
const browser = await chromium.launch({ channel: "chrome", args });
const PHONE =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const TELLY =
  "Mozilla/5.0 (Linux; Android 11; MiTV-MOOQ1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/90.0.4430.210 Safari/537.36";

type Hands = Record<string, ((x: object) => void) | null>;
type Spy = { hands: Hands; place: MediaPositionState | null };
let guests = 0;
/** Страница, которая запоминает, что отдали плееру телефона. old: браузер не знает перемотки */
async function open(path: string, more: BrowserContextOptions & { old?: boolean; fresh?: boolean } = {}) {
  const { old = false, fresh = false, ...options } = more;
  const extraHTTPHeaders = { "x-forwarded-for": `198.51.100.${++guests}` };
  const context = await browser.newContext({ viewport: { width: 960, height: 540 }, extraHTTPHeaders, ...options });
  await context.addInitScript(
    ([old, fresh]) => {
      if (!fresh) localStorage.setItem("opener", "1");
      localStorage.setItem("taught", "1");
      const spy: Spy = { hands: {}, place: null };
      Object.assign(window, { spy });
      const proto = MediaSession.prototype;
      proto.setActionHandler = (key, f) => {
        if (old && key === "seekto") throw new TypeError("не умею");
        spy.hands[key] = f as Hands[string];
      };
      proto.setPositionState = (x) => void (spy.place = x ?? null);
    },
    [old, fresh],
  );
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (e) => check(`${path}: ошибка на странице: ${e.message}`, false));
  const files: string[] = [];
  /** Что страница написала в журнал хозяина */
  const fails: string[] = [];
  page.on("request", (r) => {
    files.push(new URL(r.url()).pathname);
    if (r.url().endsWith("/beat") && r.postData()?.includes(`"fail"`)) fails.push(r.postData()!);
  });
  await page.goto(base + path, { waitUntil: "domcontentloaded" });
  return { page, files, fails };
}
const card = (f: Frame) =>
  f.evaluate(() => {
    const { metadata: m, playbackState: state } = navigator.mediaSession;
    const { hands, place } = (window as unknown as { spy: Spy }).spy;
    const keys = Object.keys(hands).filter((k) => hands[k] && k !== "enterpictureinpicture");
    const v = document.querySelector("video")!;
    const art = m?.artwork[0];
    return {
      title: m?.title ?? "",
      artist: m?.artist ?? "",
      album: m?.album ?? "",
      art: art ? new URL(art.src).pathname : "",
      size: art?.sizes,
      state,
      keys: keys.sort().join(" "),
      place,
      t: v.currentTime,
      paused: v.paused,
    };
  });
type Card = Awaited<ReturnType<typeof card>>;
const press = (f: Frame, key: string, more: object = {}) =>
  f.evaluate(([k, x]) => (window as unknown as { spy: Spy }).spy.hands[k]?.({ action: k, ...x }), [key, more] as const);
/** Ждём, пока карточка станет такой. Не дождались: возвращаем, что есть */
async function until(f: Frame, want: (c: Card) => boolean, ms = 15_000) {
  const end = Date.now() + ms;
  let c = await card(f);
  while (!want(c) && Date.now() < end) {
    await Bun.sleep(100);
    c = await card(f);
  }
  return c;
}
/** Второй пульт: видит состояние вечера и даёт команды */
async function remote(room: string) {
  const ws = new WebSocket(`${base.replace("http", "ws")}/live?room=${room}`);
  let now: View | null = null;
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as FromServer;
    if (m.type === "state") now = m;
    // Длину и место песни сервер шлёт отдельно
    if (m.type === "progress" && now?.n === m.n) now = { ...now, pos: m.pos, dur: m.dur };
  };
  /** Не дождались: говорим чего, иначе проверка молча шла бы дальше */
  const see = async (want: (v: View) => boolean, ms = 12_000) => {
    for (const end = Date.now() + ms; !(now && want(now)); await Bun.sleep(50))
      if (Date.now() > end) {
        check(
          `пульт не дождался: ${want}`,
          false,
          now && { mode: now.mode, n: now.n, dur: now.dur, paused: now.paused },
        );
        break;
      }
    return now!;
  };
  await see(() => true);
  return { see, act: (a: string, x?: string | number) => ws.send(JSON.stringify({ do: { a, x } })) };
}
const ALL = "nexttrack pause play previoustrack seekto";

async function whole(name: string, path: string, more: Parameters<typeof open>[1] = {}) {
  const say = (what: string, ok: boolean, x?: unknown) => check(`${name}: ${what}`, ok, x);
  const { page } = await open(path, more);
  const f = page.mainFrame();
  const songs = more.old ? "nexttrack pause play previoustrack" : ALL;
  let c = await until(f, (x) => !!x.title);
  say("до эфира фирменная карточка", c.title === "Нейрогонёк" && c.art === "/cover/brand", c);
  say("до эфира кнопок «вперёд» и «назад» нет", c.keys === "pause play" && c.state === "none", c);
  const tv = await remote(await page.evaluate(() => localStorage.getItem("room")!));
  await press(f, "play");
  let v = await tv.see((x) => x.on);
  say("«играть» до эфира его включает", v.on);
  c = await until(f, (x) => x.title === v.song.title, 25_000);
  const right = (x: Card, s: View["song"]) =>
    x.title === s.title && x.artist === s.artist && x.album === "Нейрогонёк" && x.art === `/cover/${s.clip}`;
  say("песня: название, артист, обложка", right(c, v.song) && c.size === "512x512", c);
  say("песня: все кнопки", c.keys === songs && c.state === "playing", c);
  const pic = await fetch(base + c.art);
  const bytes = (await pic.arrayBuffer()).byteLength;
  say("обложка открывается", pic.status === 200 && pic.headers.get("content-type") === "image/jpeg" && bytes > 3000);

  const first = v;
  await press(f, "nexttrack");
  v = await tv.see((x) => x.n > first.n);
  c = await until(f, (x) => right(x, v.song));
  say("«вперёд»: следующая песня", v.song.id !== first.song.id && right(c, v.song), c);
  await press(f, "previoustrack");
  v = await tv.see((x) => x.song.id === first.song.id);
  c = await until(f, (x) => right(x, first.song));
  say("«назад»: прошлая песня", right(c, first.song), c);

  // Одно нажатие, которое браузер отдал и карточке, и клавишей
  const n = v.n;
  await f.evaluate(() => {
    (window as unknown as { spy: Spy }).spy.hands.nexttrack!({});
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "MediaTrackNext", bubbles: true }));
  });
  await Bun.sleep(700);
  v = await tv.see((x) => x.n > n);
  say("двойное нажатие считаем один раз", v.n === n + 1, [n, v.n]);

  await tv.see((x) => x.dur > 0);
  await until(f, (x) => !!x.place && x.t > 0.3);
  if (!more.old) {
    await press(f, "seekto", { seekTo: 45 });
    c = await until(f, (x) => x.t > 44 && (x.place?.position ?? 0) > 44);
    say("перемотка", c.t > 44 && c.t < 55 && c.place!.duration! > 60, c);
  }
  await press(f, "pause");
  v = await tv.see((x) => x.paused);
  c = await until(f, (x) => x.paused && x.state === "paused");
  say("пауза: эфир, клип и карточка согласны", v.paused && c.paused && c.state === "paused", c);
  await press(f, "play");
  v = await tv.see((x) => !x.paused);
  c = await until(f, (x) => !x.paused && x.state === "playing");
  say("играть: снова идёт", !v.paused && !c.paused && c.state === "playing", c);

  // Клип остановил сам браузер, эфир об этом не знает
  await f.evaluate(() => document.querySelector("video")!.pause());
  c = await until(f, (x) => x.state === "paused");
  say("позвонили: карточка показывает паузу", c.state === "paused" && !(await tv.see(() => true)).paused, c);
  await press(f, "play");
  c = await until(f, (x) => !x.paused && x.state === "playing");
  say("позвонили: «играть» снова пускает клип, эфир не на паузе", !c.paused && !(await tv.see(() => true)).paused, c);

  // Игра
  tv.act("tile", "battle");
  c = await until(f, (x) => x.art === "/cover/battle");
  say("игра: название и рисунок", c.title === "Музыкальная битва" && c.artist === "Аркадий объясняет правила", c);
  say("игра: «назад» нет, «вперёд» есть", c.keys === "nexttrack pause play" && !c.place, c);
  await press(f, "nexttrack");
  v = await tv.see((x) => x.game?.phase !== "rules");
  if (v.game!.phase === "title") await press(f, "nexttrack");
  v = await tv.see((x) => x.game?.phase === "ask");
  c = await until(f, (x) => x.artist.startsWith("Вопрос"));
  const line = `Вопрос 1 из ${v.game!.total}, ${v.game!.teams[0]} 0 : 0 ${v.game!.teams[1]}`;
  say("игра: номер вопроса и счёт", c.artist === line, c);
  await press(f, "pause");
  await tv.see((x) => x.paused);
  await press(f, "nexttrack");
  v = await tv.see((x) => !x.paused);
  say("игра на паузе: «вперёд» продолжает, а не открывает ответ", !v.paused && v.game!.phase === "ask", v.game);
  // Пульт узнаёт об этом на миг раньше страницы, а она пока приняла бы нажатие за то же «играть»
  await until(f, (x) => x.state === "playing");
  await press(f, "nexttrack");
  v = await tv.see((x) => x.game?.phase === "answer");
  await Bun.sleep(300);
  c = await card(f);
  const { answer } = v.game!;
  say("игра: «вперёд» открывает ответ, на карточке его нет", !!answer && !JSON.stringify(c).includes(answer), c);
  tv.act("score", 0);
  await tv.see((x) => x.game?.phase === "react");
  c = await until(f, (x) => x.artist.includes("1 : 0"));
  say("игра: счёт обновился", c.artist.endsWith("Оливье 1 : 0 Шуба"), c);
  await press(f, "nexttrack");
  v = await tv.see((x) => x.game?.step === 1);
  say("игра: дальше второй вопрос", v.game!.step === 1, v.game);
  tv.act("stop");

  // Передача
  await tv.see((x) => x.mode === "menu");
  tv.act("tile", "news");
  v = await tv.see((x) => x.mode === "story" && !!x.story?.total);
  c = await until(f, (x) => x.art === "/cover/news" && x.artist.startsWith("1 из"));
  say("передача: название, рисунок, номер", c.title === "Семейные новости", c);
  say("передача: на первом кадре «назад» нет", c.keys === "nexttrack pause play", c);
  await press(f, "nexttrack");
  c = await until(f, (x) => x.artist.startsWith("2 из"));
  say("передача: «вперёд» листает", c.keys === "nexttrack pause play previoustrack", c);
  await press(f, "previoustrack");
  c = await until(f, (x) => x.artist.startsWith("1 из"));
  say("передача: «назад» возвращает", c.artist.startsWith("1 из"), c);

  tv.act("go", "tv");
  c = await until(f, (x) => x.state === "paused");
  say("«На ТВ»: карточка на паузе", c.artist === "Эфир ждёт" && c.keys === "pause play", c);
  await press(f, "play");
  v = await tv.see((x) => x.mode === "clip");
  c = await until(f, (x) => right(x, v.song) && x.state === "playing");
  say("«На ТВ»: «играть» возвращает песню", right(c, v.song) && c.state === "playing", c);
}

/** Экран телефона погас или снова горит */
const dark = (page: Page, on: boolean) =>
  page.evaluate((on) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => on });
    document.dispatchEvent(new Event("visibilitychange"));
  }, on);

/** Опенинг: «вперёд» его пропускает */
async function film() {
  if (!existsSync(`${data}/opener.mp4`)) return console.log("  ?? опенинга в данных нет");
  const { page } = await open("/pc?new", { fresh: true });
  const f = page.mainFrame();
  await page.locator("#hello.on").waitFor();
  await until(f, (x) => !!x.title);
  await page.keyboard.press("Enter");
  await page.locator("#tv.opener").waitFor();
  const c = await until(f, (x) => x.keys.includes("nexttrack"));
  check(
    "опенинг: фирменная карточка",
    c.art === "/cover/brand" && c.state === "playing" && !c.keys.includes("prev"),
    c,
  );
  await until(f, (x) => x.t > 1);
  await press(f, "pause");
  const p = await until(f, (x) => x.paused && x.state === "paused");
  check("опенинг: пауза с карточки, кино стоит, карточка ждёт «играть»", p.paused && p.state === "paused", p);
  await Bun.sleep(600); // второе нажатие сразу карточка сочтёт повтором
  await press(f, "play");
  const g = await until(f, (x) => !x.paused && x.state === "playing" && x.t > p.t + 0.3);
  const on = await page.locator("#tv.opener").count();
  check("опенинг: «играть» продолжает с того же места", !!on && g.t > p.t && g.t < p.t + 5 && g.state === "playing", g);
  // Экран погас: кино ждёт, хотя для сервера эфир идёт
  await dark(page, true);
  const h = await until(f, (x) => x.paused && x.state === "paused", 3000);
  check("опенинг: экран погас, карточка на паузе", h.paused && h.state === "paused", h);
  await dark(page, false);
  const l = await until(f, (x) => !x.paused && x.state === "playing" && x.t > h.t);
  check("опенинг: экран включили, кино идёт дальше", !l.paused && l.state === "playing" && l.t < h.t + 5, l);
  await press(f, "nexttrack");
  await page.locator("#tv:not(.opener)").waitFor();
  const d = await until(f, (x) => x.art !== "/cover/brand");
  check("опенинг: «вперёд» пропускает, дальше песня", d.art !== "/cover/brand" && d.keys === ALL, d);
}

/** Полночь (репетиция): карточка фирменная и без кнопок, потом снова песня */
async function eve() {
  const { page } = await open("/pc");
  const f = page.mainFrame();
  await until(f, (x) => !!x.title);
  const tv = await remote(await page.evaluate(() => localStorage.getItem("room")!));
  tv.act("ok");
  await until(f, (x) => x.keys === ALL, 25_000);
  tv.act("drill", "short");
  let c = await until(f, (x) => x.art === "/cover/brand", 45_000);
  check("полночь: фирменная карточка без кнопок", c.keys === "pause play" && c.state === "playing", c);
  await Bun.sleep(2000); // сервер замечает полночь раз в секунду, раньше выйти из неё нельзя
  tv.act("eve", "off");
  c = await until(f, (x) => x.keys === ALL, 25_000);
  check("после полуночи снова песня", c.keys === ALL && c.art !== "/cover/brand", c);
}

/** Весь вечер на телефоне: эфир в рамке */
async function solo() {
  const viewport = { width: 390, height: 844 };
  const { page } = await open("/m", { viewport, isMobile: true, hasTouch: true, userAgent: PHONE });
  await page.locator("#begin:enabled").tap();
  const f = page.frames().find((x) => x.url().includes("/tv"))!;
  await page.waitForFunction(() => localStorage.getItem("solo"));
  const tv = await remote(await page.evaluate(() => localStorage.getItem("solo")!));
  const v = await tv.see((x) => x.on);
  let c = await until(f, (x) => x.title === v.song.title, 25_000);
  check("/m: песня с обложкой и кнопками", c.art === `/cover/${v.song.clip}` && c.keys === ALL, c);
  await press(f, "pause");
  c = await until(f, (x) => x.state === "paused" && x.paused);
  check("/m: пауза", (await tv.see((x) => x.paused)).paused && c.paused, c);
  await press(f, "play");
  c = await until(f, (x) => x.state === "playing" && !x.paused);
  check("/m: играть", !(await tv.see((x) => !x.paused)).paused && !c.paused, c);
  // Экран погас: вместо клипа играет его звуковая дорожка, карточка управляет ею. Плеера нет на странице: ловим его при запуске
  await f.evaluate(() => {
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      if (this.src.includes("/tune/")) Object.assign(window, { radio: this });
      return play.call(this);
    };
  });
  const radio = () => f.evaluate(() => (window as unknown as { radio?: HTMLMediaElement }).radio?.paused === false);
  const sounds = async (want: boolean) => {
    for (const end = Date.now() + 8000; Date.now() < end && (await radio()) !== want;) await Bun.sleep(100);
    return (await radio()) === want;
  };
  await dark(page, true);
  check("/m: экран погас, песня звучит", await sounds(true));
  c = await until(f, (x) => x.paused && x.state === "playing");
  check("/m: экран погас, карточка играет", c.state === "playing" && c.paused && !(await tv.see(() => true)).paused, c);
  await press(f, "pause");
  c = await until(f, (x) => x.state === "paused");
  check("/m: «пауза» с погасшим экраном", c.state === "paused" && (await sounds(false)), c);
  await press(f, "play");
  c = await until(f, (x) => x.state === "playing");
  check("/m: «играть» с погасшим экраном", c.state === "playing" && (await sounds(true)) && c.paused, c);
  const n = (await tv.see(() => true)).n;
  await press(f, "nexttrack");
  check("/m: «вперёд» с погасшим экраном", (await tv.see((x) => x.n > n)).n > n && (await sounds(true)));
}

/** Опенинг внутри телефона: экран погас, кино стоит, а сервер считает, что эфир идёт */
async function soloFilm() {
  if (!existsSync(`${data}/opener.mp4`)) return;
  const viewport = { width: 390, height: 844 };
  const more = { viewport, isMobile: true, hasTouch: true, userAgent: PHONE, fresh: true };
  const { page, fails } = await open("/m?new", more);
  await page.locator("#begin:enabled").tap();
  const f = page.frames().find((x) => x.url().includes("/tv"))!;
  await f.locator("#tv.opener").waitFor();
  const a = await until(f, (x) => x.t > 1 && x.state === "playing");
  await dark(page, true);
  const c = await until(f, (x) => x.paused && x.state === "paused", 3000);
  check("/m, опенинг: экран погас, карточка на паузе", a.t > 1 && c.paused && c.state === "paused", [fails, a, c]);
  await dark(page, false);
  const d = await until(f, (x) => !x.paused && x.state === "playing" && x.t > c.t);
  check("/m, опенинг: экран включили, кино идёт дальше", !d.paused && d.state === "playing" && d.t < c.t + 5, d);
}

async function rest() {
  const { page, files } = await open("/tv?new", { userAgent: TELLY });
  await page.locator("#hello.on").waitFor();
  await page.keyboard.press("Enter");
  await Bun.sleep(4000);
  const c = await card(page.mainFrame());
  check(
    "телевизор: модуль не скачан",
    files.some((x) => x.includes("/index-")) && !files.some((x) => x.includes("/lock-")),
  );
  check(
    "телевизор: кнопки карточки не заняты",
    c.keys === "" && !c.title && !files.some((x) => x.includes("/cover/")),
    c,
  );

  const demo = await open(`/tv#demo-${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`);
  const d = await until(demo.page.mainFrame(), (x) => !!x.title);
  check(
    "проба на лендинге: карточка есть",
    d.title === "Нейрогонёк" && demo.files.some((x) => x.includes("/lock-")),
    d,
  );

  const get = async (path: string) => {
    const r = await fetch(base + path);
    return { status: r.status, body: r.ok ? Bun.hash(await r.arrayBuffer()) : 0 };
  };
  const brand = await get("/cover/brand");
  check(
    "обложки нет: фирменная картинка",
    brand.status === 200 && (await get("/cover/zzzzzzzzzzz")).body === brand.body,
  );
  for (const x of ["battle", "reviews", "movies", "own", "art", "news", "missions", "awards", "guide"]) {
    const { status, body } = await get(`/cover/${x}`);
    check(`рисунок ${x}`, status === 200 && body !== brand.body);
  }
  for (const x of ["battle.jpg", "..%2f..%2fshow.db", "%2e%2e%2fart%2fp01", "a/b", "", "zzzzzzzzzzzz"])
    check(`чужое имя «${x}» не отдаём`, (await get(`/cover/${x}`)).status === 404);
}
try {
  const viewport = { width: 390, height: 844 };
  const all = await Promise.allSettled([
    whole("/pc", "/pc"),
    whole("/tv на телефоне", "/tv", { userAgent: PHONE, viewport, isMobile: true, hasTouch: true, old: true }),
    film(),
    eve(),
    solo(),
    soloFilm(),
    rest(),
  ]);
  for (const x of all) if (x.status === "rejected") check(String(x.reason), false);
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
console.log(failed ? `Не прошло: ${failed} из ${passed + failed}` : `Все проверки прошли: ${passed}`);
process.exit(failed ? 1 : 0);
