/** Проверка эфира в настоящем браузере: свой порт и своё состояние, песни и клипы берём из data/ только для чтения.
 *  Запуск: bun run test e2e */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { loadSongs } from "../server/songs.ts";
import type { Line, State } from "../shared.ts";
import { selectTile } from "./menu.ts";
import { PORT as FIRST } from "./port.ts";

// PART: 1 это эфир и пульт, 2 это Аркадий между песнями и обрыв связи. test/run.ts зовёт их по отдельности.
// Без PART запускаем обе половины одновременно, каждую на своём порту и со своим состоянием
const PART = Number(process.env.PART ?? 0);
if (!PART) {
  const run = (part: number) =>
    Bun.spawn(["bun", import.meta.path, ...process.argv.slice(2)], {
      env: { ...process.env, PART: String(part), TEST_PORT: String(FIRST) },
      stdio: ["ignore", "inherit", "inherit"],
    }).exited;
  const codes = await Promise.all([run(1), run(2)]);
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const PORT = FIRST + PART;
const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/show-`);
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));

const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT) };
const start = async () => {
  const p = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
  for (let i = 0; i < 50; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/`).catch(() => null)) return p;
    await Bun.sleep(100);
  }
  throw new Error("Сервер не запустился");
};
type Saved = State & { i: number; order: string[] };
let room = "";
const state = () => Bun.file(`${data}/rooms/${room}.json`).json() as Promise<Saved>;
const errors: string[] = [];
let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}

/** Перебивку пишет поддельная модель: текст известной длины Аркадий ещё читает, когда начинается следующая песня */
const SAY =
  "Вот это было громко! Салат дослушал вместе с нами и просит добавки. Устраивайтесь поудобнее, ложки не убирайте: дальше ещё одна хорошая песня.";
const model =
  PART === 2
    ? Bun.serve({
        port: PORT + 4,
        hostname: "127.0.0.1",
        fetch: () => Response.json({ choices: [{ message: { content: JSON.stringify({ say: SAY, remember: [] }) } }] }),
      })
    : null;
if (model) await Bun.write(`${data}/.env`, `LLM_BASE_URL=http://127.0.0.1:${PORT + 4}\nLLM_API_KEY=x\nLLM_MODEL=x\n`);

let server = await start();
// Звук без нажатия запрещён, как в обычном браузере
const args = ["--no-proxy-server", "--autoplay-policy=document-user-activation-required"];
const browser = await chromium.launch({ channel: "chrome", args });
try {
  const tv = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  tv.on("pageerror", (e) => errors.push(`tv: ${e.message}`));
  // evaluate и screenshot у Playwright считаются нажатием и разрешают звук, поэтому до первого ОК идём через CDP
  const cdp = await tv.context().newCDPSession(tv);
  const peek = async (expression: string) =>
    (await cdp.send("Runtime.evaluate", { expression })).result.value as unknown;
  const shot = async (name: string) => {
    if (!shots) return;
    const { data: png } = await cdp.send("Page.captureScreenshot");
    await Bun.write(`${shots}/${name}.png`, Buffer.from(png, "base64"));
  };
  const time = () => tv.evaluate(() => document.querySelector("video")!.currentTime);
  const playing = () => tv.evaluate(() => !document.querySelector("video")!.paused);
  const setTime = (t: number) => tv.evaluate((x) => void (document.querySelector("video")!.currentTime = x), t);
  const ip = Object.values(networkInterfaces())
    .flat()
    .find((x) => x?.family === "IPv4" && x.address.startsWith("192.168."))?.address;
  const base = `http://${ip}:${PORT}`;
  await tv.goto(`${base}/tv?new`); // как с настоящего телевизора, по сети
  const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  await phone.addInitScript(() => localStorage.setItem("taught", "1"));
  const remote = async () => {
    const r = await phone.newPage();
    r.on("pageerror", (e) => errors.push(`пульт: ${e.message}`));
    await r.goto(`${base}/remote#${room}`);
    return r;
  };

  if (PART === 1) {
    await tv.waitForTimeout(1200);
    await shot("start");
    room = readdirSync(`${data}/rooms`)[0]!.replace(".json", "");
    const live = async (query: string, headers = {}) => (await fetch(`${base}/live?${query}`, { headers })).status;
    check(
      "чужой сайт и кривой код отбиты",
      (await live(`room=${room}`, { Origin: "http://evil.com" })) === 403 && (await live("room=../../x")) === 400,
    );

    const stranger = await phone.newPage();
    await stranger.goto(`${base}/remote#AAAAAAAAAAAAAAAA`);
    await stranger.waitForTimeout(600);
    check("с чужим кодом пульт не пускает", (await stranger.locator("#off b").innerText()).startsWith("Наведите"));
    await stranger.close();
    const r = await remote();
    await r.waitForTimeout(700);
    check("пульт подключился, кода в адресе нет", (await r.locator("#off").isHidden()) && !r.url().includes("#"));
    check("до старта тихо", (await peek("v.paused")) === true);
    await r.click("[data-t=screen]");
    await r.click(".ok");
    await tv.waitForTimeout(2000);
    await shot("ident");
    check("на заставке музыка ждёт", (await peek("v.paused")) === true);
    const silent = async () => (await peek("warn.className + v.paused + v.muted")) === "onfalsetrue";
    for (let i = 0; i < 40 && !(await silent()); i++) await tv.waitForTimeout(200);
    check("без нажатия клип идёт молча и просит включить звук", await silent());
    await tv.keyboard.press("Enter");
    // Не дождались: об этом скажут проверки ниже
    const going = () => {
      const v = document.querySelector("video")!;
      return !!document.fullscreenElement && !v.paused && v.currentTime > 1;
    };
    await tv.waitForFunction(going, null, { timeout: 8000 }).catch(() => {});
    check("ОК включает звук и весь экран", await tv.evaluate(() => !!document.fullscreenElement));
    await shot("clip");
    check("после заставки клип играет", (await playing()) && (await time()) > 1);
    check("пульт влезает без прокрутки", await r.evaluate(() => document.documentElement.scrollHeight <= innerHeight));
    if (shots) await r.screenshot({ path: `${shots}/remote-screen.png` });

    await r.click("#hold");
    await tv.waitForTimeout(400);
    check("пауза останавливает клип", !(await playing()));
    await r.click("#hold");
    await tv.waitForTimeout(400);
    check("и продолжает", await playing());
    await r.click("[data-a=menu]");
    await selectTile(tv, "orders", r);
    await tv.waitForTimeout(900);
    await shot("menu");
    check(
      "в меню клип идёт в телевизоре",
      (await playing()) && (await tv.locator("#clip").evaluate((e) => getComputedStyle(e).opacity)) === "1",
    );
    await r.click("[data-t=screen]");
    await r.click(".ok");
    await tv.waitForTimeout(900);
    await shot("card");
    await r.click("#screen [data-go=rest]");
    await tv.waitForTimeout(900);
    await shot("rest");
    await r.click("[data-go=tv]");
    await tv.waitForTimeout(400);
    check("ушли на ТВ: музыка ещё стихает", await playing());
    // Не дождались: об этом скажет проверка ниже
    await tv.waitForFunction(() => document.querySelector("video")!.paused, null, { timeout: 9000 }).catch(() => {});
    await shot("tv");
    check("стихла и встала на паузу", !(await playing()) && (await tv.locator("#standby").isVisible()));
    await r.click("[data-go=clip]");

    await r.click("[data-t=music]");
    await r.click("[data-l=all]");
    await r.fill("#find", "елка прованс");
    await r.waitForTimeout(500); // касания сразу после открытия поля не считаются
    await r.locator(".row button").first().click();
    await r.fill("#find", "гималаи");
    await r.locator(".row button").first().click();
    await tv.waitForTimeout(300);
    const s = await state();
    check(
      "два заказа встали по порядку",
      s.q === 2 && s.order[s.i + 1]!.includes("Прованс") && s.order[s.i + 2]!.includes("Гималаи"),
    );
    await r.click("#out");
    await r.click("[data-l=up]");
    await r.waitForTimeout(150);
    if (shots) await r.screenshot({ path: `${shots}/remote-music.png` });
    await r.click("#music [data-a=next]");
    await tv.waitForTimeout(1500);

    const now = await state();
    const { clip } = (await loadSongs(data)).find((x) => x.id === now.order[now.i])!;
    const words = ((await Bun.file(`${REAL}/karaoke/${clip}.json`).json()) as { lines: Line[] }).lines;
    await setTime(words[8]!.start + 0.1);
    await tv.waitForTimeout(900);
    const line = await tv.locator("#kar .cur").textContent();
    const t0 = await time();
    check("слова идут по времени", line === words.findLast((w) => w.start <= t0 + 0.1)?.text);
    await shot("words");
    await r.click("#words summary");
    await r.click("#music [data-a=kar]");
    await tv.waitForTimeout(900);
    check("субтитры выключаются", (await tv.locator("#kar div").count()) === 0);
    await r.click("#music [data-a=kar]");

    await r.locator("#bar").evaluate((b: HTMLInputElement) => {
      b.value = "60";
      b.oninput!(new InputEvent("input"));
      b.onchange!(new Event("change"));
    });
    await tv.waitForTimeout(600);
    const t1 = await time();
    await r.click('[data-s="15"]');
    await tv.waitForTimeout(500);
    const t2 = await time();
    check("перемотка на 1:00 и ещё +15", t1 > 59.5 && t1 < 62 && t2 - t1 > 14.5 && t2 - t1 < 17);
    if (!(t1 > 59.5 && t1 < 62 && t2 - t1 > 14.5 && t2 - t1 < 17)) console.log({ t1, t2, now: await state() });
    await r.click("#music [data-a=next]");
    await tv.waitForTimeout(800);
    await r.click("[data-l=hist]");
    await r.waitForTimeout(150);
    check("в истории есть Прованс", (await r.locator(".row").first().innerText()).includes("Прованс"));
  } else {
    // Заставку, код и первое нажатие проверяет первая половина. Здесь сразу клип, без приветствия.
    // Звук включён без ОК: waitForFunction у Playwright тоже считается нажатием
    await tv.locator("#hello .codes:not(:empty)").waitFor();
    room = (await tv.evaluate(() => localStorage.getItem("room")))!;
    const hand = new WebSocket(`${base.replace("http", "ws")}/live?room=${room}&me=0123456789abcdef`);
    await new Promise((ok, no) => {
      hand.onopen = ok;
      hand.onerror = () => no(new Error("Телефон без браузера не подключился"));
    });
    hand.send(JSON.stringify({ do: { a: "go", x: "clip" } }));
    const r = await remote();
    const sings = () => {
      const v = document.querySelector("video")!;
      return !document.querySelector("#ident")!.classList.contains("on") && v.currentTime > 1 && !v.paused && !v.muted;
    };
    await tv.waitForFunction(sings, null, { timeout: 20_000 }).catch(() => {
      throw new Error("Клип со звуком после заставки не пошёл");
    });
    hand.close();
    await r.click("[data-t=music]");
    const n = (await state()).n;
    const duration = await tv.evaluate(() => document.querySelector("video")!.duration);
    const quiet = () => !document.querySelector("#tv")!.classList.contains("talk");
    await tv.waitForFunction(quiet, null, { timeout: 20_000 });
    // Не ближе: по отчёту с этого места сервер ещё готовит перебивку
    await setTime(duration - 15);
    const talks = () => tv.evaluate(() => document.querySelector("#tv")!.classList.contains("talk"));
    await tv.waitForFunction(() => document.querySelector("#tv")!.classList.contains("talk"), null, {
      timeout: 25_000,
    });
    await shot("next");
    let s = await state();
    check(
      "Аркадий вступает за несколько секунд до конца, песня ещё идёт",
      s.n === n && s.intro && (await playing()) && duration - (await time()) > 3,
    );
    check(
      "за Аркадием доигрывает клип без карточки следующей песни",
      (await tv.locator('#tv[data-m="studio"] #clip video').isVisible()) && (await tv.locator("#board").isHidden()),
    );
    await setTime(duration - 3);
    for (let i = 0; i < 60 && (await state()).n === n; i++) await tv.waitForTimeout(200);
    await tv.waitForTimeout(800);
    await shot("between");
    s = await state();
    check("новая песня пошла прямо под его голос", s.n === n + 1 && s.intro && (await playing()) && (await talks()));
    for (let i = 0; i < 100 && (await state()).intro; i++) await tv.waitForTimeout(200);
    await tv.waitForTimeout(400);
    s = await state();
    check("договорил, песня идёт дальше", s.n === n + 1 && !s.intro && (await playing()) && (await time()) > 1);
    await r.click("#hush");
    await tv.waitForTimeout(300);
    check("перебивки выключаются на пульте", !(await state()).talks);

    await setTime(80);
    await tv.waitForTimeout(700);
    s = await state();
    const [at, since] = [await time(), Date.now()];
    server.kill("SIGINT");
    await server.exited;
    await tv.waitForTimeout(800);
    const blink = await r.evaluate(() => document.body.classList.contains("blink"));
    const calm = await r.locator("#off").isHidden();
    check("сервер упал: клип играет, пульт предупреждает, но не закрывается", (await playing()) && blink && calm);
    const got: string[] = [];
    tv.on("websocket", (ws) => ws.on("framereceived", (f) => got.push(String(f.payload))));
    server = await start();
    // Клип идёт и без сервера, поэтому ждём, что телевизор и правда на связи, и даём состоянию подействовать
    const linked = () => got.some((x) => x.includes('"type":"state"'));
    for (let i = 0; i < 75 && !linked(); i++) await tv.waitForTimeout(200);
    const calmed = () => !document.body.classList.contains("blink");
    await r.waitForFunction(calmed, null, { timeout: 15_000 }).catch(() => {});
    await tv.waitForTimeout(1000);
    check("предупреждение ушло", !(await r.evaluate(() => document.body.classList.contains("blink"))));
    // Столько клип должен был пройти с тех пор, как пропал сервер
    const passed = (Date.now() - since) / 1000;
    check(
      "пульт вернулся сам, клип не сбился",
      linked() && (await r.locator("#off").isHidden()) && (await time()) > at + passed - 2 && (await state()).n === s.n,
    );
    await tv.reload();
    await tv.waitForTimeout(1000);
    await tv.keyboard.press("Enter");
    await tv.waitForTimeout(800);
    check("после перезагрузки с того же места", (await time()) > 79);
    const other = await (await browser.newContext()).newPage();
    await other.goto(`${base}/tv`);
    await other.waitForTimeout(800);
    check("у другого телевизора свой эфир", (await other.locator("#hello b").innerText()) === "Это пульт");
  }
} finally {
  await browser.close();
  server.kill();
  void model?.stop(true);
  rmSync(data, { recursive: true });
}
check(`ошибок на страницах нет ${errors.join("; ")}`, !errors.length);
process.exit(failed ? 1 : 0);
