/** Аркадий договаривает: второй экран не замолкает вслед за первым, перезапуск сервера не обрывает голос, а запись,
 *  которая оборвалась посередине, дочитывают субтитры, и музыка возвращается. Запуск: bun run test speech */
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import type { FromServer, View } from "../shared.ts";
import { PORT } from "./port.ts";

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
const tone = `-v error -f lavfi -i sine=f=220:d=${SECONDS} -b:a 64k -ar 44100 -f mp3 -`.split(" ");
const mp3 = Buffer.from(await new Response(Bun.spawn(["ffmpeg", ...tone]).stdout).arrayBuffer());
/** Слова каждый раз новые: запись, которая уже в памяти, сеть не проверила бы */
let times = 0;
const words = () => JSON.stringify({ say: `Номер ${++times}! ${SAY}`, remember: [] });
const fake = Bun.serve({
  port: PORT + 1,
  hostname: "127.0.0.1",
  fetch: (r) =>
    r.url.endsWith("/speak") ? new Response(mp3) : Response.json({ choices: [{ message: { content: words() } }] }),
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
  links: number;
};
async function screen(room = "") {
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
const whole = ({ heard }: Look) =>
  heard.filter((x) => x.what === "play").length === 1 &&
  heard.at(-1)?.what === "ended" &&
  heard.every((x) => x.what !== "pause" || x.at > SECONDS - 0.5);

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
} catch (e) {
  check(e instanceof Error ? e.message : String(e), false);
} finally {
  await browser.close();
  server.kill();
  await server.exited;
  void fake.stop(true);
  torn.closeAllConnections();
  torn.close();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
