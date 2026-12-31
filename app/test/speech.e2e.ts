/** Аркадий договаривает: второй экран не замолкает вслед за первым, перезапуск сервера не обрывает голос, а запись,
 *  которая оборвалась посередине, дочитывают субтитры, и музыка возвращается. Телевизор, который берёт куски не с того
 *  места, слышит запись целиком, а тот, что не открывает звук из памяти, берёт её по адресу. На iPad новый клип его не перебивает, а музыка уходит и возвращается без щелчка.
 *  На LG, где плеер один на голос и клип, голос идёт мимо плеера.
 *  Запуск: bun run test speech */
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import type { FromServer, View } from "../shared.ts";
import { PORT } from "./port.ts";
import { denied, refuse } from "./refuse.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/speech-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));

let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}

/** Субтитрами эти слова читают за 10 секунд, а запись идёт 14: немой экран заканчивает раньше */
const SAY =
  "Вот это было громко! Салат дослушал вместе с нами и просит добавки. Устраивайтесь поудобнее, ложки не убирайте: дальше ещё одна хорошая песня.";
const SECONDS = 14;
async function tone(seconds: number) {
  const args = `-v error -f lavfi -i sine=f=220:d=${seconds} -b:a 64k -ar 44100 -f mp3 -`.split(" ");
  return Buffer.from(await new Response(Bun.spawn(["ffmpeg", ...args]).stdout).arrayBuffer());
}
const mp3 = await tone(SECONDS);
/** Что сервис голоса отдаёт сейчас */
let take = mp3;
/** Слова каждый раз новые: запись, которая уже в памяти, сеть не проверила бы */
let times = 0;
const words = () => JSON.stringify({ say: `Номер ${++times}! ${SAY}`, remember: [] });
const fake = Bun.serve({
  port: PORT + 1,
  hostname: "127.0.0.1",
  fetch: (r) =>
    r.url.endsWith("/speak") ? new Response(take) : Response.json({ choices: [{ message: { content: words() } }] }),
});
await Bun.write(`${data}/.env`, `LLM_BASE_URL=http://127.0.0.1:${PORT + 1}\nLLM_API_KEY=x\nLLM_MODEL=x\n`);
/** Плохая сеть: половина записи пришла, дальше обрыв, и повторные просьбы не помогают */
const half = Math.floor(mp3.length / 2);
const torn = createServer((req, res) => {
  const from = Number(/\d+/.exec(req.headers.range ?? "")?.[0] ?? 0);
  if (from >= half) return void res.destroy();
  res.writeHead(206, {
    "Content-Type": "audio/mpeg",
    "Accept-Ranges": "bytes",
    "Content-Length": mp3.length - from,
    "Content-Range": `bytes ${from}-${mp3.length - 1}/${mp3.length}`,
  });
  res.write(mp3.subarray(from, half));
  setTimeout(() => res.destroy(), 1000);
});
await new Promise<void>((ok) => torn.listen(0, "127.0.0.1", ok));

const base = `http://127.0.0.1:${PORT}`;
/** Как Яндекс Браузер lite: просит у сервера с байта N, а от ответа отрезает ещё N. Заголовки при этом верные.
 *  Первый ответ на открытый Range ограничиваем 32 КиБ: иначе Chrome может скачать запись одним запросом.
 *  Это условие опыта, размер куска на телевизоре неизвестен. */
const ranges: string[] = [];
const lite = createServer((req, res) => {
  const { range } = req.headers;
  const from = Number(/=(\d+)/.exec(range ?? "")?.[1] ?? 0);
  const voice = req.url!.startsWith("/voice/");
  if (voice && range) ranges.push(range);
  const answer = async () => {
    const r = await fetch(base + req.url, { headers: range ? { Range: range } : {} });
    const body = Buffer.from(await r.arrayBuffer()).subarray(from);
    if (!r.ok || !body.length) return void res.destroy();
    const place = r.headers.get("content-range");
    const first = voice && range === "bytes=0-" && place && body.length > 32768;
    const part = first ? body.subarray(0, 32768) : body;
    res.writeHead(r.status, {
      "Content-Type": r.headers.get("content-type")!,
      "Accept-Ranges": "bytes",
      "Content-Length": part.length,
      ...(place && { "Content-Range": first ? `bytes 0-32767/${place.split("/")[1]}` : place }),
    });
    res.end(part);
  };
  answer().catch(() => res.destroy());
});
await new Promise<void>((ok) => lite.listen(0, "127.0.0.1", ok));
/** Пропускает через lite голос и пробу, с которой страница узнаёт такой браузер. Клипы проверяет stall, им хватит обычного адреса */
async function bend(page: Page) {
  const { port } = lite.address() as AddressInfo;
  await page.route(/\/(voice|clip)\//, (r) => {
    const asked = r.request().url();
    const sick = /\/voice\/|\/clip\/toon\./.test(asked);
    return r.continue({
      url: sick ? asked.replace(base, `http://127.0.0.1:${port}`) : asked.replace(/[?&]skew=1/, ""),
    });
  });
}
/** Клип заглушили или вернули ему звук. from: какой была громкость, loudest: самая большая за 1,2 с до этого,
 *  steps: сколько раз она за это время менялась, voice: звучал ли уже голос */
type Cut = { muted: boolean; from: number; loudest: number; steps: number; voice: boolean };
/** Как Safari на iPad: видео, которое пошло со звуком, ставит чужой звук на паузу. Так в коде WebKit
 *  (ConcurrentPlaybackNotPermitted), сам iPad здесь не проверить */
async function ipad(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "vendor", { get: () => "Apple Computer, Inc." });
    Object.defineProperty(navigator, "maxTouchPoints", { get: () => 5 });
    const cut = ({ target }: Event) => {
      const v = target as HTMLVideoElement;
      if (v.tagName !== "VIDEO" || v.muted || v.paused) return;
      for (const x of Object.values(window.players?.all ?? {})) if (x !== v && !x.paused) x.pause();
    };
    for (const what of ["playing", "volumechange"]) document.addEventListener(what, cut, true);
    // Клип, который вступил под голосом, на настоящем iPad громко щёлкает, даже немой
    const under: string[] = [];
    Object.assign(window, { under });
    for (const what of ["loadstart", "playing"])
      document.addEventListener(
        what,
        ({ target }) => {
          const { voice, video } = window.players?.all ?? {};
          if (target === video && voice && !voice.paused) under.push(`${what} ${voice.currentTime}`);
        },
        true,
      );
    // Щелчок это звук, оборванный на полной громкости. Записываем, какой она была, когда клип глушили и возвращали
    const cuts: Cut[] = [];
    Object.assign(window, { cuts });
    const past: { at: number; volume: number }[] = [];
    const of = HTMLMediaElement.prototype;
    const [volume, muted] = [
      Object.getOwnPropertyDescriptor(of, "volume")!,
      Object.getOwnPropertyDescriptor(of, "muted")!,
    ];
    const main = (x: HTMLMediaElement) => x === window.players?.all.video;
    Object.defineProperty(of, "volume", {
      ...volume,
      set(this: HTMLMediaElement, x: number) {
        if (main(this)) past.push({ at: performance.now(), volume: this.volume });
        volume.set!.call(this, x);
      },
    });
    Object.defineProperty(of, "muted", {
      ...muted,
      set(this: HTMLMediaElement, x: boolean) {
        if (main(this) && this.muted !== x && !this.paused) {
          const lately = past.filter((p) => performance.now() - p.at < 1200).map((p) => p.volume);
          const voice = !window.players!.all.voice!.paused;
          cuts.push({ muted: x, from: this.volume, loudest: Math.max(0, ...lately), steps: lately.length, voice });
        }
        muted.set!.call(this, x);
      },
    });
  });
}
/** Что прозвучало мимо плеера: с какой секунды начали, сколько отыграли, сколько всего и шёл ли в это время клип */
type Mixed = { from: number; spent: number; seconds: number; film: boolean };
/** Как телевизор LG: играет что-то одно, <audio> или <video>, и новое останавливает прежнее. Так описывает LG,
 *  на самом телевизоре не проверено */
async function lone(page: Page) {
  await page.addInitScript(() => {
    const agent =
      "Mozilla/5.0 (Linux; NetCast; U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36 SmartTV/10.0 Colt/2.0";
    Object.defineProperty(navigator, "userAgent", { get: () => agent });
    const of = HTMLMediaElement.prototype;
    const play = Object.getOwnPropertyDescriptor(of, "play")!.value as () => Promise<void>;
    const known = new Set<HTMLMediaElement>();
    of.play = function () {
      for (const x of known) if (x !== this && !x.paused) x.pause();
      known.add(this);
      return play.call(this);
    };
    const mixed: Mixed[] = [];
    Object.assign(window, { mixed });
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (when = 0, from = 0) {
      const seconds = this.buffer!.duration;
      if (seconds > 3) {
        const one = { from, spent: 0, seconds, film: false };
        const began = this.context.currentTime;
        const look = setInterval(() => {
          const v = document.querySelector("video")!;
          one.spent = this.context.currentTime - began;
          one.film ||= !v.paused && v.currentTime > 0;
          if (this.context.state === "closed") clearInterval(look);
        }, 100);
        mixed.push(one);
      }
      return start.call(this, when, from);
    };
  });
}
async function start() {
  const env = {
    ...process.env,
    SHOW_DATA: data,
    SHOW_PORT: String(PORT),
    VOICE_URL: `http://127.0.0.1:${PORT + 1}`,
  };
  const p = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${base}/robots.txt`).catch(() => null)) return p;
    await Bun.sleep(100);
  }
  throw new Error("Сервер не запустился");
}
let server = await start();
const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"];
const browser = await chromium.launch({ channel: "chrome", args });

/** Ждёт условия. Не дождались: дальше всё равно не о чем говорить */
async function until<T>(what: string, ok: () => T | Promise<T>, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) {
    const x = await ok();
    if (x) return x;
  }
  throw new Error(`Не дождались за ${ms / 1000} с: ${what}`);
}

/** Что было с голосом на экране: play, pause и ended по порядку, на какой секунде и откуда шла запись */
type Heard = { what: string; at: number; from: string };
type Look = {
  heard: Heard[];
  plays: boolean;
  talks: boolean;
  aside: boolean;
  at: number;
  volume: number;
  muted: boolean;
  links: number;
};
async function screen(room = "", before?: (page: Page) => Promise<void>) {
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  let links = 0;
  page.on("websocket", (ws) => {
    let first = true;
    ws.on("framereceived", ({ payload }) => {
      if (first && String(payload).includes('"type":"state"')) links++;
      if (String(payload).includes('"type":"state"')) first = false;
    });
  });
  if (room) await page.addInitScript((x) => localStorage.setItem("room", x), room);
  if (before) await before(page);
  await page.goto(`${base}/tv${room ? "" : "?new"}`);
  await page.locator("#hello .codes:not(:empty)").waitFor({ state: "attached", timeout: 15_000 });
  await page.evaluate(() => {
    const { voice } = window.players!.all;
    const heard: Heard[] = [];
    Object.assign(window, { heard });
    for (const what of ["play", "pause", "ended"])
      voice!.addEventListener(what, () =>
        heard.push({ what, at: voice!.currentTime, from: voice!.src.startsWith("blob:") ? "память" : "сеть" }),
      );
  });
  const look = async (): Promise<Look> => ({
    ...(await page.evaluate(() => {
      const { voice, video } = window.players!.all;
      const { classList } = document.querySelector("#tv")!;
      return {
        heard: (window as unknown as { heard: Heard[] }).heard,
        plays: !voice!.paused,
        talks: classList.contains("talk"),
        aside: classList.contains("aside"),
        at: voice!.currentTime,
        volume: video!.volume,
        muted: video!.muted,
      };
    })),
    links,
  });
  const forget = () => page.evaluate(() => void ((window as unknown as { heard: Heard[] }).heard.length = 0));
  return { page, look, forget };
}
/** Телефон без браузера */
async function phone(room: string) {
  const ws = new WebSocket(`${base.replace("http", "ws")}/live?room=${room}&me=speechtestphone1`);
  let view: View | undefined;
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as FromServer;
    if (m.type === "state") view = m;
    if (m.type === "progress" && view) Object.assign(view, { pos: m.pos, dur: m.dur });
  };
  await until("телефон на связи", () => view);
  return { view: () => view!, send: (x: unknown) => ws.send(JSON.stringify(x)), close: () => ws.close() };
}
/** Запись прошла один раз, до конца и без остановок. При конце Chrome шлёт ещё и pause */
const whole = ({ heard }: Look, seconds = SECONDS) =>
  heard.filter((x) => x.what === "play").length === 1 &&
  heard.at(-1)?.what === "ended" &&
  heard.every((x) => x.what !== "pause" || x.at > seconds - 0.5);

const sings = (p: Page) =>
  p.evaluate(() => {
    const v = document.querySelector("video")!;
    return !v.paused && v.currentTime > 1 && !document.querySelector("#ident")!.classList.contains("on");
  });

try {
  const mute = await screen();
  const room = (await mute.page.evaluate(() => localStorage.getItem("room")))!;
  const loud = await screen(room);
  // Здесь голос запрещён: этот экран читает субтитрами и договаривает раньше
  await mute.page.evaluate(() => {
    window.players!.all.voice!.play = () => Promise.reject(new DOMException("нельзя", "NotAllowedError"));
  });
  let hand = await phone(room);
  hand.send({ do: { a: "go", x: "clip" } });
  for (const { page } of [mute, loud]) await until("клип пошёл", () => sings(page), 30_000);
  /** До конца песни остаётся столько секунд */
  const near = async (left: number) => {
    await until("длина песни", () => hand.view().dur);
    hand.send({ do: { a: "seek", x: hand.view().dur - left } });
  };

  // Два экрана
  await near(16);
  await until("перебивка", () => hand.view().intro, 25_000);
  await until("голос", async () => (await loud.look()).at > 0.5);
  await until("немой экран договорил", async () => !(await mute.look()).aside);
  const other = await loud.look();
  check("первый договорил, второй ещё говорит", other.plays && other.talks && other.at < SECONDS - 1, other);
  await until("второй договорил", async () => !(await loud.look()).aside);
  const first = await loud.look();
  check("второй договорил до ended", whole(first), first.heard);
  check("запись он взял заранее", first.heard[0]?.from === "память", first.heard);
  await until("пульт знает, что он договорил", () => !hand.view().intro, 3000);
  await mute.page.context().close();

  // Перезапуск сервера. Следующая перебивка через песню
  await loud.forget();
  const { n } = hand.view();
  await until("новая песня", async () => hand.view().dur && (await sings(loud.page)), 25_000);
  if (hand.view().n === n) await near(3);
  await until("песня без перебивки прошла", () => hand.view().n > n && hand.view().dur, 25_000);
  await until("клип пошёл", () => sings(loud.page));
  await near(16);
  await until("вторая перебивка", () => hand.view().intro, 25_000);
  const { sayn } = hand.view();
  await until("голос", async () => (await loud.look()).at > 1.5);
  const { links } = await loud.look();
  hand.close();
  server.kill("SIGTERM");
  await server.exited;
  server = await start();
  await until("экран снова на связи", async () => (await loud.look()).links > links);
  await Bun.sleep(300); // состояние подействовало
  const back = await loud.look();
  check("сервер перезапущен, а он говорит дальше", back.plays && back.talks, back);
  hand = await phone(room);
  check("реплика та же", hand.view().sayn === sayn, [hand.view().sayn, sayn]);
  await until("договорил", async () => !(await loud.look()).aside);
  const second = await loud.look();
  check("после перезапуска договорил до ended", whole(second), second.heard);
  await until("пульт узнал и после перезапуска", () => !hand.view().intro, 3000);

  // Запись оборвалась посередине. Ответ гостю звучит по адресу, заранее его не взять
  await loud.forget();
  const { port } = torn.address() as AddressInfo;
  await loud.page.route("**/voice/*", (r) => r.continue({ url: `http://127.0.0.1:${port}/` }));
  hand.send({ ask: "Как дела?" });
  const talks = ({ at, talks }: Look) => talks && at > 1;
  await until("ответ", async () => talks(await loud.look()));
  const since = Date.now();
  let quiet = 1; // так тихо играла песня под его голосом
  const over = ({ aside, volume }: Look) => {
    quiet = Math.min(quiet, volume);
    return !aside;
  };
  await until("дочитал сам", async () => over(await loud.look()), 45_000);
  const spent = (Date.now() - since) / 1000;
  // Половина записи, три секунды тишины и вторая половина реплики буквами. Раньше тишина стояла до 40 секунд
  check("запись оборвалась: дочитал субтитрами и не завис", spent < 25, spent);
  const cut = await loud.look();
  check("запись и правда не дошла до конца", !cut.heard.some((x) => x.what === "ended"), cut.heard);
  await until("музыка вернулась", async () => (await loud.look()).volume > quiet * 3, 8000);
  hand.close();
  await loud.page.context().close();

  // Браузер берёт куски не с того места. Запись как у живого приветствия, десять секунд.
  take = await tone(10);
  const telly = await screen("", bend);
  const cuts: string[] = [];
  telly.page.on("request", (r) => {
    const { fail } = r.url().endsWith("/beat") ? JSON.parse(r.postData() ?? "{}") : {};
    if (String(fail).startsWith("Voice cut")) cuts.push(fail);
  });
  hand = await phone((await telly.page.evaluate(() => localStorage.getItem("room")))!);
  hand.send({ do: { a: "go", x: "clip" } });
  await until("клип пошёл", () => sings(telly.page), 30_000);
  await telly.forget();
  ranges.length = 0;
  hand.send({ ask: "Как дела?" });
  await until("ответ", async () => talks(await telly.look()));
  await until("договорил", async () => !(await telly.look()).aside, 30_000);
  const last = await telly.look();
  console.log("lite:", [...new Set(ranges)].join(", "), last.heard.at(-1)?.at, "с");
  check("куски не с того места: реплика дошла до ended", whole(last, 10) && !cuts.length, [last.heard, cuts]);
  check(
    "она шла из сети, и середину просили отдельно",
    last.heard[0]?.from === "сеть" && ranges.includes("bytes=32768-"),
    ranges,
  );
  hand.close();
  await telly.page.context().close();

  // Из памяти ничего не открывается. Перебивка взята заранее, а прозвучать должна по адресу, и песня после неё тоже
  take = mp3;
  const lg = await screen("", async (page) => void (await page.addInitScript(refuse)));
  const notes: string[] = [];
  lg.page.on("request", (r) => {
    const { fail } = r.url().endsWith("/beat") ? JSON.parse(r.postData() ?? "{}") : {};
    if (String(fail).startsWith("Voice")) notes.push(fail);
  });
  hand = await phone((await lg.page.evaluate(() => localStorage.getItem("room")))!);
  hand.send({ do: { a: "go", x: "clip" } });
  await until("клип пошёл", () => sings(lg.page), 30_000);
  await until("приветствие кончилось", async () => !(await lg.look()).aside, 30_000);
  await lg.forget();
  const { n: earlier } = hand.view();
  await near(16);
  await until("перебивка", () => hand.view().intro, 25_000);
  await until("Аркадий вступил", async () => (await lg.look()).talks);
  await until("договорил", async () => !(await lg.look()).aside, 45_000);
  const spoken = await lg.look();
  check("перебивку сначала пробовали взять из памяти", (await lg.page.evaluate(denied)).includes("AUDIO"));
  check(
    "из памяти не открылась: прозвучала по адресу, один раз и до конца",
    whole(spoken) && spoken.heard[0]?.from === "сеть",
    spoken.heard,
  );
  check(
    "в журнале одна тихая запись, и это не обрыв",
    notes.length === 1 && /^Voice by address: /.test(notes[0]!),
    notes,
  );
  await until("следующая песня идёт", async () => hand.view().n > earlier && (await sings(lg.page)), 25_000);
  hand.close();
  await lg.page.context().close();

  // LG. Первую реплику телевизор останавливает, и остаток идёт мимо плеера. Дальше голос звучит целиком, а клип под ним идёт
  take = mp3;
  const single = await screen("", lone);
  const cries: string[] = [];
  single.page.on("request", (r) => {
    const { fail } = r.url().endsWith("/beat") ? JSON.parse(r.postData() ?? "{}") : {};
    if (String(fail).startsWith("Voice")) cries.push(fail);
  });
  const mixed = () => single.page.evaluate(() => (window as unknown as { mixed: Mixed[] }).mixed);
  /** Дозвучала до конца. Часы звуковой системы смотрим раз в 0,1 с */
  const whollyMixed = (x?: Mixed) => !!x && x.from + x.spent > x.seconds - 0.3;
  const silent = async () => !(await single.look()).aside;
  hand = await phone((await single.page.evaluate(() => localStorage.getItem("room")))!);
  hand.send({ do: { a: "go", x: "clip" } });
  await until("клип пошёл", () => sings(single.page), 30_000);
  await until("приветствие кончилось", silent, 45_000);
  hand.send({ ask: "Как дела?" });
  await until("LG: ответ", async () => (await single.look()).talks);
  // Пока голос держит плеер, новое состояние с пульта зовёт run(): клип снова забирает плеер себе.
  // Без обновления состояния голос мог доиграть целиком, а клип всё это время стоял.
  await until("LG: голос пошёл", async () => (await single.look()).at > 0.5 || cries.length > 0);
  hand.send({ do: { a: "vol", x: hand.view().vol === 35 ? 40 : 35 } });
  await until("LG: договорил", silent, 45_000);
  const rest = await mixed();
  const cutAt = Number(/^Voice cut: paused, mixing, ([\d.]+) of/.exec(cries[0] ?? "")?.[1]);
  check("LG: продолжил с места остановки", rest.length === 1 && Math.abs(rest[0]!.from - cutAt) < 0.1, [rest, cries]);
  check("LG: остановленную реплику договорил мимо плеера", whollyMixed(rest.at(-1)), [
    rest,
    cries,
    (await single.look()).heard,
  ]);
  const count = rest.length;
  const song = hand.view().n;
  await near(16);
  await until("LG: перебивка", () => hand.view().intro, 25_000);
  await until("LG: Аркадий вступил", async () => (await single.look()).talks);
  await until("LG: договорил перебивку", silent, 45_000);
  const line = (await mixed()).slice(count);
  check(
    "LG: следующая реплика прозвучала один раз и целиком",
    line.length === 1 && !line[0]!.from && whollyMixed(line[0]),
    line,
  );
  check("LG: клип под голосом шёл", !!line[0]?.film, line);
  check("LG: в журнале одна запись", cries.length === 1 && /^Voice cut: paused, mixing/.test(cries[0]!), cries);
  await until("LG: следующая песня идёт", async () => hand.view().n > song && (await sings(single.page)), 25_000);
  // Ушли со страницы посреди реплики: этот звук телевизор сам не остановит
  hand.send({ ask: "Как дела?" });
  await until(
    "LG: ответ голосом",
    async () => ((await mixed()).at(-1)?.spent ?? 0) > 1 && (await mixed()).length > count + 1,
  );
  await single.page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await Bun.sleep(500);
  const gone = (await mixed()).at(-1)!.spent;
  await Bun.sleep(1000); // за это время голос не продолжился
  const later = (await mixed()).at(-1)!.spent;
  check("LG: страницу свернули, и голос замолчал", later === gone && later < SECONDS - 2, [gone, later]);
  await single.page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await until("LG: дочитал после возвращения", silent, 30_000);
  // Звуковой системы нет: субтитры, как раньше
  await single.page.evaluate(() => {
    window.AudioContext = class {
      constructor() {
        throw new Error("нет звука");
      }
    } as unknown as typeof AudioContext;
  });
  hand.send({ ask: "Как дела?" });
  await until("LG: ответ без звука", async () => (await single.look()).talks);
  await until("LG: дочитал субтитрами", silent, 20_000);
  check("LG: мимо плеера больше ничего не звучало", (await mixed()).length === count + 2, await mixed());
  hand.close();
  await single.page.context().close();

  // iPad. Аркадий вступает за восемь секунд до конца песни и говорит дольше: новый клип ждёт, пока он закончит
  take = mp3;
  const pad = await screen("", ipad);
  const loudly = () =>
    pad.page.evaluate(() => {
      const v = document.querySelector("video")!;
      return !v.muted && !v.paused && v.currentTime > 0;
    });
  hand = await phone((await pad.page.evaluate(() => localStorage.getItem("room")))!);
  hand.send({ do: { a: "go", x: "clip" } });
  await until("клип пошёл", () => sings(pad.page), 30_000);
  await until("песня со звуком", async () => !(await pad.look()).aside && (await loudly()));
  await pad.forget();
  const before = hand.view().n;
  await near(16);
  await until("перебивка", () => hand.view().intro, 25_000);
  await until("голос", async () => (await pad.look()).at > 0.5);
  const talking = await pad.look();
  check("iPad: под голосом клип молчит", talking.muted, talking);
  await until("договорил", async () => !(await pad.look()).aside, 45_000);
  const spoke = await pad.look();
  check("iPad: договорил без остановок", whole(spoke), spoke.heard);
  await until("iPad: новая песня началась", () => hand.view().n > before, 3000);
  const under = await pad.page.evaluate(() => (window as unknown as { under: string[] }).under);
  check("iPad: под его голосом новый клип не вступал", !under.length, under);
  await until("после слов песня снова со звуком", loudly, 5000);
  const cutsOnPad = () => pad.page.evaluate(() => (window as unknown as { cuts: Cut[] }).cuts);
  const edges = await cutsOnPad();
  const off = edges.filter((x) => x.muted).at(-1);
  check(
    "iPad: клип сначала стих и только потом замолчал, голос ещё не вступил",
    !!off && off.from <= 0.021 && off.loudest > 0.1 && off.steps > 5 && !off.voice,
    edges,
  );
  // Первая песня уже кончилась. Возврат звука слышен после ответа внутри второй песни, у неё своя громкость.
  const normal = () => (hand.view().vol / 100) ** 1.6 * hand.view().song.gain;
  const rises = () =>
    until("и дошёл до обычной громкости", async () => (await pad.look()).volume > normal() * 0.8, 6000);
  await rises();

  // Запись не пришла вовсе. Клип немым её не ждёт, под субтитрами музыка возвращается, и следующая песня их не ждёт.
  // Перебивка бывает через песню
  await pad.page.route("**/voice/*", () => {});
  const plain = hand.view().n;
  await near(3);
  await until("песня без перебивки прошла", () => hand.view().n > plain && hand.view().dur, 25_000);
  const wordless = hand.view().n;
  await near(16);
  await until("перебивка, а записи нет", () => hand.view().intro, 25_000);
  const lettered = async () => (await pad.look()).talks && (await loudly());
  await until("Аркадий в кадре", async () => (await pad.look()).aside);
  await Bun.sleep(3000); // за это время музыка не замолкла
  check("iPad: записи ещё нет, музыка играет", !(await pad.look()).talks && (await loudly()), await pad.look());
  await until("начал", async () => (await pad.look()).talks);
  await until("iPad: голоса нет, музыка вернулась под субтитры", lettered, 6000);
  await until("iPad: новая песня субтитров не ждёт", async () => hand.view().n > wordless && (await lettered()), 8000);
  await until("дочитал", async () => !(await pad.look()).aside);
  await pad.page.unroute("**/voice/*");
  await rises();

  // Запись едет четыре секунды: музыка её дожидается, и Аркадий говорит голосом
  take = await tone(4);
  let slow = true;
  await pad.page.route("**/voice/*", async (r) => {
    const first = slow && r.request().resourceType() === "media";
    if (first) slow = false;
    if (first) await Bun.sleep(4000);
    await r.continue();
  });
  await pad.forget();
  hand.send({ ask: "Как дела?" });
  await until("Аркадий в кадре", async () => (await pad.look()).aside);
  const asked = Date.now();
  await until("клип замолчал", async () => (await pad.look()).muted);
  const played = Date.now() - asked;
  await until("договорил", async () => !(await pad.look()).aside);
  const tardy = await pad.look();
  check("iPad: пока запись едет, музыка играет", !slow && played > 3000, [slow, played]);
  check("iPad: запись опоздала, но прозвучала целиком", whole(tardy, 4), tardy.heard);
  await pad.page.unroute("**/voice/*");
  await rises();
  take = mp3;

  // Голос остановил сам браузер: сначала один раз, потом при каждой попытке продолжить
  await pad.forget();
  hand.send({ ask: "Как дела?" });
  await until("ответ", async () => talks(await pad.look()));
  await pad.page.evaluate(() => window.players!.all.voice!.pause());
  const again = async () => {
    const { heard } = await pad.look();
    return heard.length > 2 && heard.at(-1)!.what === "play" ? heard : null;
  };
  const [stop, go] = (await until("голос продолжил сам", again, 3000)).slice(-2);
  check("чужая пауза: продолжил с того же места", stop!.what === "pause" && Math.abs(go!.at - stop!.at) < 0.3, [
    stop,
    go,
  ]);
  await pad.page.evaluate(() => {
    const { voice } = window.players!.all;
    voice!.addEventListener("play", () => voice!.pause());
    voice!.pause();
  });
  const from = Date.now();
  await until("дочитал субтитрами", async () => !(await pad.look()).aside, 45_000);
  const took = (Date.now() - from) / 1000;
  check("браузер стоит на своём: дочитал и не завис", took < 20, took);
  await until("и песня снова со звуком", loudly, 5000);
  const after = (await cutsOnPad()).slice(edges.length);
  const on = after.filter((x) => !x.muted).at(-1);
  check("iPad: звук вернулся с тишины", !!on && on.from <= 0.021 && !on.voice, after);
  const full = await pad.look();
  await rises();
  check("iPad: громкость росла плавно", full.volume < normal() * 0.8, [full.volume, normal()]);
  hand.close();
} catch (e) {
  check(e instanceof Error ? e.message : String(e), false);
} finally {
  await browser.close();
  server.kill();
  await server.exited;
  void fake.stop(true);
  for (const x of [torn, lite]) {
    x.closeAllConnections();
    x.close();
  }
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
