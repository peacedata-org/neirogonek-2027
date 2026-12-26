/** Опенинг: кино въезжает в студию, за спиной Аркадия уже идёт клип вечера, потом клип вылетает на весь экран.
 *  Клипы рисует сама, data/ не нужна. Запуск: bun run test opener.
 *  Со своим фильмом: bun run build && bun test/opener.e2e.ts ПАПКА_ДЛЯ_СНИМКОВ opener.mp4. CHROME: путь к браузеру, если Chrome не установлен */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import type { FromServer, View } from "../shared.ts";
import { PORT } from "./port.ts";

const [shots, own] = process.argv.slice(2);
if (shots) mkdirSync(shots, { recursive: true });
const dir = mkdtempSync(`${tmpdir()}/opener-`);
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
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
mkdirSync(`${dir}/clips`);
await Promise.all([
  ffmpeg(`-f lavfi -i testsrc2=s=854x480:r=25:d=60 -f lavfi -i sine=f=330:d=60 ${h264} ${dir}/clip.mp4`),
  own
    ? copyFileSync(own, `${dir}/opener.mp4`)
    : ffmpeg(`-f lavfi -i color=c=orange:s=854x480:r=25:d=4 -f lavfi -i sine=f=440:d=4 ${h264} ${dir}/opener.mp4`),
  ffmpeg(`-f lavfi -i sine=f=220:d=2 -b:a 64k ${dir}/voice.mp3`),
]);
const voice = Bun.serve({
  port: PORT + 3,
  hostname: "127.0.0.1",
  fetch: () => new Response(Bun.file(`${dir}/voice.mp3`)),
});

/** Сервер со своими клипами и своим опенингом: настоящим, битым или никаким */
async function serve(port: number, kind: "good" | "broken" | "none") {
  const data = `${dir}/${kind}`;
  for (const f of ["clips", "karaoke", "phrases"]) mkdirSync(`${data}/${f}`, { recursive: true });
  for (const id of rows) copyFileSync(`${dir}/clip.mp4`, `${data}/clips/${id}.mp4`);
  if (kind === "good") copyFileSync(`${dir}/opener.mp4`, `${data}/opener.mp4`);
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
const servers = await Promise.all([serve(PORT, "good"), serve(PORT + 1, "broken"), serve(PORT + 2, "none")]);
const launch = (policy: string) =>
  chromium.launch({
    ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" }),
    args: ["--no-proxy-server", "--mute-audio", `--autoplay-policy=${policy}`],
  });
const [free, strict] = await Promise.all([
  launch("no-user-gesture-required"),
  launch("document-user-activation-required"),
]);

type Mark = {
  t: number;
  opener: boolean;
  ident: boolean;
  m: string;
  talk: boolean;
  src: string;
  on: boolean;
  at: number;
  left: number;
  power: boolean;
  muted: boolean;
  warn: boolean;
};
async function open(port: number, browser = free) {
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errors: string[] = [];
  tv.on("pageerror", (e) => errors.push(e.message));
  await tv.addInitScript(() => {
    const log: unknown[] = [];
    Object.assign(window, { log });
    setInterval(() => {
      const tv = document.getElementById("tv");
      const v = document.querySelector("video");
      if (!tv || !v) return;
      const has = (c: string) => tv.classList.contains(c);
      const src = v.src.includes("opener") ? "opener" : v.src ? "clip" : "";
      const on = (id: string) => document.getElementById(id)!.classList.contains("on");
      log.push({
        t: Math.round(performance.now()),
        opener: has("opener"),
        ident: on("ident"),
        m: tv.dataset.m,
        talk: has("talk"),
        src,
        on: !v.paused && v.readyState > 2,
        at: v.currentTime,
        left: v.duration - v.currentTime,
        power: has("power"),
        muted: v.muted,
        warn: on("warn"),
      });
    }, 40);
  });
  const cdp = await tv.context().newCDPSession(tv);
  // evaluate у Playwright считается нажатием и разрешает звук, поэтому спрашиваем через CDP
  const ask = async (expression: string) =>
    String((await cdp.send("Runtime.evaluate", { expression })).result.value ?? "");
  const log = async () => JSON.parse(await ask("JSON.stringify(log)")) as Mark[];
  const until = async (what: (x: Mark) => boolean, ms = 40_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(80))
      if (what((await log()).at(-1)!)) return true;
    return false;
  };
  const shot = async (name: string) => {
    if (shots)
      await Bun.write(`${shots}/${name}.png`, Buffer.from((await cdp.send("Page.captureScreenshot")).data, "base64"));
  };
  await tv.goto(`http://127.0.0.1:${port}/tv?new`);
  await Bun.sleep(1200);
  /** Телефон рядом: команды без нажатий на телевизоре */
  const phone = async () => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}/live?me=openertestphone1&room=${await ask("localStorage.getItem('room')")}`,
    );
    const seen: { view?: View } = {};
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as FromServer;
      if (m.type === "state") seen.view = m;
    };
    await new Promise((ok) => (ws.onopen = ok));
    return { send: (a: string, x?: unknown) => ws.send(JSON.stringify({ do: { a, x } })), seen };
  };
  return { tv, errors, log, until, shot, ask, phone };
}
const press = (tv: Page, key = "Enter") => tv.keyboard.press(key);

async function whole() {
  const { tv, errors, log, until, shot, phone } = await open(PORT);
  const p = await phone();
  check("опенинг загружен ещё до начала", (await log()).at(-1)!.src === "opener" && !(await log()).at(-1)!.on);
  await press(tv);
  check("пошёл на весь экран", await until((x) => x.opener && x.on && x.at > 0.3));
  check("видео одно", (await tv.locator("video").count()) === 1);
  const box = await tv.locator("#clip").boundingBox();
  check("занимает весь кадр", !!box && box.width > 1279 && box.height > 719, box);
  check("телевизор включается", !!(await log()).find((x) => x.power));
  check("включился меньше чем за секунду", await until((x) => !x.power, 1500));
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
  check("старой заставки нет", !all.some((x) => x.ident));
  check(
    "клип под голосом не останавливался",
    all.slice(clip + 2).every((x) => x.on),
  );
  check("ошибок нет", !errors.length, errors);
}
async function skip() {
  const { tv, log, until } = await open(PORT);
  await press(tv);
  await until((x) => x.opener && x.at > 0.5);
  await press(tv, "+");
  await Bun.sleep(200);
  check("громкость опенинг не обрывает", (await log()).at(-1)!.opener);
  await press(tv);
  check(
    "ОК пропускает, вечер идёт",
    (await until((x) => !x.opener && x.src === "clip" && x.on, 3000)) && (await until((x) => x.talk, 4000)),
  );
}
/** Кино показываем один раз. Обновили страницу: сразу та же песня с того же места */
async function again() {
  const { tv, errors, log, until, shot, ask, phone } = await open(PORT);
  const p = await phone();
  await press(tv);
  await until((x) => x.opener && x.at > 0.3);
  await press(tv);
  check("вечер начат", await until((x) => x.m === "clip" && x.src === "clip" && x.at > 16));
  const song = p.seen.view!.song.id;
  await tv.reload();
  await Bun.sleep(500);
  check("обновили: сразу песня", await until((x) => x.m === "clip" && x.src === "clip" && x.on, 5000));
  await Bun.sleep(1500);
  const last = (await log()).at(-1)!;
  check("та же и с того же места", p.seen.view!.song.id === song && last.at > 11, last);
  check(
    "ни кино, ни заставки, ни студии",
    !(await log()).some((x) => x.opener || x.ident || (x.m === "studio" && x.src)),
  );

  // Вечер продолжили на экране, где кино ещё не видели
  const forget = () => ask("localStorage.removeItem('opener')");
  await forget();
  await tv.reload();
  await Bun.sleep(500);
  check("новый экран посреди вечера: кино идёт", await until((x) => x.opener && x.on && x.at > 0.3, 6000));
  check("потом студия с клипом", await until((x) => !x.opener && x.m === "studio" && x.src === "clip" && x.on));
  await shot("5-again-studio");
  check("клип вылетел на весь экран", await until((x) => x.m === "clip", 5000));
  check("песня прежняя", p.seen.view!.song.id === song && (await log()).at(-1)!.at > 11);
  await forget();
  await tv.reload();
  await Bun.sleep(500);
  await until((x) => x.opener && x.at > 0.3, 6000);
  await press(tv);
  check("ОК пропускает кино и здесь", await until((x) => !x.opener && x.m === "clip" && x.on, 5000));
  await forget();
  p.send("play");
  await until((x) => !x.on, 4000);
  await tv.reload();
  await Bun.sleep(500);
  await Bun.sleep(2500);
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
  const { tv, log, until, phone } = await open(PORT, strict);
  (await phone()).send("ok");
  check(
    "включили с телефона: кино идёт немым и просит ОК",
    await until((x) => x.opener && x.on && x.muted && x.warn, 5000),
    (await log()).at(-1),
  );
  await press(tv);
  check(
    "ОК включает звук и не пропускает",
    await until((x) => x.opener && x.on && !x.muted && !x.warn, 2000),
    (await log()).at(-1),
  );
}
async function landing() {
  const page = await (await free.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const asked: string[] = [];
  page.on("request", (r) => r.url().includes("/clip/opener") && asked.push(r.url()));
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
  check("лендинг: опенинг пошёл", await has(".opener", 8000));
  if (shots) await page.screenshot({ path: `${shots}/5-landing.png` });
  check("лендинг: после него говорит Аркадий", await has(".talk:not(.opener)", 32_000));
  if (shots) await page.screenshot({ path: `${shots}/6-landing-talk.png` });

  // Вернулись на лендинг: тот же вечер ждёт кнопки, кино второй раз не показываем
  const frame = page.frameLocator('iframe[title="Телевизор"]');
  await frame.locator('#tv[data-m="clip"]:not(.talk)').waitFor({ timeout: 30_000 });
  await Bun.sleep(4000);
  const look = () =>
    frame
      .locator("video")
      .evaluate((v: HTMLVideoElement) => ({ src: v.src, at: v.currentTime, on: !v.paused, muted: v.muted }));
  const was = await look();
  await page.reload();
  check("лендинг: кнопка зовёт продолжить", /Продолжить эфир/.test(await page.locator("#start").innerText()));
  await page.locator("body.live").waitFor({ timeout: 8000 });
  await Bun.sleep(1200);
  check("лендинг: до кнопки тихо, раскладка прежняя", !(await look()).on && !(await page.locator("body.on").count()));
  if (shots) await page.screenshot({ path: `${shots}/7-landing-back.png` });
  await page.locator("#start").click();
  await Bun.sleep(3500);
  const now = await look();
  check("лендинг: та же песня с того же места", now.src === was.src && now.on && !now.muted && now.at > was.at - 6, {
    was,
    now,
  });
  check("лендинг: кино второй раз не показали", !(await frame.locator("#tv.opener").count()));
  check(
    "лендинг: пульт рядом, туториал не повторяется",
    !(await page.frameLocator('iframe[title="Пульт"]').locator("#lesson:visible").count()),
  );
  if (shots) await page.screenshot({ path: `${shots}/8-landing-on.png` });
}
/** С главной кино начинается само. Первое нажатие на пульт приходится уже на опенинг. */
async function mobileLanding() {
  const page = await free.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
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
  const context = await strict.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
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
  await page.goto(`http://127.0.0.1:${PORT}/m`);
  await page.locator("#begin:enabled").tap();
  await shows("телефон: опенинг пошёл со звуком");
  if (shots) await page.screenshot({ path: `${shots}/7-phone.png` });
  await page.frameLocator("iframe").locator("#tv.talk:not(.opener)").waitFor({ timeout: 30_000 });
  await page.frameLocator("iframe").locator('#tv[data-m="clip"]').waitFor({ timeout: 30_000 });
  await Bun.sleep(3000);
  const was = (await look()).at;
  await page.reload();
  await Bun.sleep(3000); // запрос Playwright браузер принял бы за нажатие
  await page.locator("#begin", { hasText: "Продолжить" }).tap();
  await Bun.sleep(2500);
  const back = await look();
  check("телефон: открыли заново, сразу песня", !back.opener && back.on && !back.muted && back.at > was - 6, {
    was,
    back,
  });
  // Кино, которого здесь ещё не видели, пропускают касанием
  await page.evaluate(() => localStorage.removeItem("opener"));
  await page.reload();
  await Bun.sleep(3000);
  await page.locator("#begin", { hasText: "Продолжить" }).tap();
  await shows("телефон: кино посреди вечера, если его не видели");
  await page.locator("#tap").tap();
  await Bun.sleep(3500);
  const x = await look();
  check("телефон: касание пропускает, песня идёт дальше", !x.opener && x.on && !x.muted && x.at > was - 6, { was, x });
  check("телефон: без ошибок", !errors.length, errors);
}
async function fallback(port: number, name: string) {
  const { tv, errors, log, until } = await open(port);
  await press(tv);
  check(`${name}: обычная заставка`, await until((x) => x.ident && !x.opener, 3000), (await log()).at(-1));
  check(
    `${name}: вечер идёт`,
    (await until((x) => x.talk && x.src === "clip" && x.on, 9000)) && !errors.length,
    errors,
  );
}
try {
  await Promise.all([
    whole(),
    again(),
    skip(),
    menu(),
    mute(),
    landing(),
    mobileLanding(),
    mobile(),
    fallback(PORT + 1, "битый файл"),
    fallback(PORT + 2, "файла нет"),
  ]);
} finally {
  await Promise.all([free.close(), strict.close()]);
  for (const s of servers) s.kill();
  await voice.stop(true);
  rmSync(dir, { recursive: true, force: true });
}
console.log(failed ? `Не прошло: ${failed}` : "Всё хорошо");
process.exit(failed ? 1 : 0);
