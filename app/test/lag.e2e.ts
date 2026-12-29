/** Плохой интернет у одного экрана: второй играет дальше, отставший догоняет, а зависли оба, и время стоит.
 *  Сначала один телевизор и поддельный сервер: что экран шлёт и как отвечает. Потом два экрана и пульт на настоящем.
 *  Половины: fake (один экран, сервер поддельный) и pair (два экрана на настоящем).
 *  Запуск: bun run test lag. Одна часть: LAG=rot bun run test lag-pair */
import { type BrowserContext, chromium, type Page, type WebSocketRoute } from "playwright-core";
import type { Command, FromServer, Report, ToServer, View } from "../shared.ts";
import { TILES } from "../tiles.ts";
import { PORT } from "./port.ts";
import { base, shots } from "./site.ts";

let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more).slice(0, 600));
}
/** Ждёт, пока сбудется. Нет: false */
async function soon(what: () => Promise<boolean> | boolean, ms = 12_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50))
    if (await Promise.resolve(what()).catch(() => false)) return true;
  return false;
}

// ——— Кран: у каждого экрана свой интернет ———

/** until: сколько секунд клипа уже отдаём, остальное ждёт. Не доля файла: 5% у одного клипа это секунда, у другого минута.
 *  stock: можно ли качать следующие клипы в запас. lost: клипы не открываются совсем. junk: сервер отвечает, но это не видео,
 *  slow: и клип приходит через столько мс. asked: сколько раз плеер просил клип, пока шло не видео */
type Net = { until: number; stock: boolean; lost: boolean; junk: boolean; slow: number; asked: number };
const nets: Net[] = [];
/** Где в файле лежит каждый кадр: [секунда, байт] по порядку в файле */
const maps = new Map<string, Promise<[number, number][]>>();
async function chart(clip: string) {
  const args = ["-v", "error", "-show_entries", "packet=pos,dts_time", "-of", "csv=p=0"];
  const p = Bun.spawn(["ffprobe", ...args, `${process.env.HOME_DATA}/clips/${clip}.mp4`]);
  const rows = (await new Response(p.stdout).text()).trim().split("\n");
  const all = rows.map((x) => x.split(",").map(Number) as [number, number]).filter((x) => x[1] > 0);
  if (all.length < 100) throw new Error(`Кадры клипа ${clip} не прочитались`);
  return all.sort((x, y) => x[1] - y[1]);
}
const tap = Bun.serve({
  port: PORT + 1,
  hostname: "127.0.0.1",
  idleTimeout: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const net = nets[Number(url.searchParams.get("net"))]!;
    const range = req.headers.get("range") ?? "bytes=0-";
    const file = await fetch(base + url.pathname, { headers: { range }, signal: req.signal });
    const from = /bytes (\d+)-/.exec(file.headers.get("content-range") ?? "")?.[1] ?? "0";
    const clip = url.pathname.split("/").pop()!;
    if (!maps.has(clip)) maps.set(clip, chart(clip));
    const map = await maps.get(clip)!;
    const reader = file.body!.getReader();
    let at = Number(from);
    let rest = new Uint8Array();
    const open = () => (net.until ? (map.find(([t]) => t > net.until)?.[1] ?? Infinity) : 0);
    const body = new ReadableStream({
      async pull(out) {
        while (!req.signal.aborted) {
          if (!rest.length) {
            const { done, value } = await reader.read();
            if (done) return out.close();
            rest = value;
          }
          const can = Math.min(rest.length, open() - at);
          if (can > 0) {
            out.enqueue(rest.slice(0, can));
            rest = rest.slice(can);
            at += can;
            return;
          }
          await Bun.sleep(40);
        }
      },
      cancel: () => reader.cancel(),
    });
    const headers = new Headers(file.headers);
    headers.set("Cache-Control", "no-store");
    return new Response(body, { status: file.status, headers });
  },
});
async function plug(c: BrowserContext, start: Partial<Net>) {
  const net = { until: Infinity, stock: false, lost: false, junk: false, slow: 0, asked: 0, ...start };
  const k = nets.push(net) - 1;
  await c.route(/\/clip\/[\w-]{11}/, async (r) => {
    if (net.lost) return r.abort();
    if (net.junk) {
      if (r.request().resourceType() === "media") {
        net.asked++;
        await Bun.sleep(net.slow);
      }
      const headers = { "Content-Range": "bytes 0-8/9" };
      return r.fulfill({ status: 206, contentType: "video/mp4", headers, body: "not video" }).catch(() => {}); // уже закрыли
    }
    if (r.request().resourceType() !== "media" && !net.stock) return r.abort();
    const { pathname } = new URL(r.request().url());
    return r.continue({ url: `http://127.0.0.1:${tap.port}${pathname}?net=${k}` });
  });
  return net;
}

// ——— Экран ———

const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"];
const browser = await chromium.launch({ channel: "chrome", args });
/** Перемотки и ход клипа записывает сама страница. mute: браузер не пускает клип без нажатия. gone: вкладка спрятана.
 *  off: связи с сервером нет, новая не открывается */
type Log = { seeks: number[]; steps: [now: number, at: number][]; gone: boolean; off: boolean; sockets: WebSocket[] };
async function screen(room: string, start: Partial<Net>, how: { mute?: boolean; gone?: boolean } = {}) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await c.addInitScript(
    ([room, how]) => {
      localStorage.setItem("room", room);
      localStorage.setItem("opener", "1");
      const log: Log = { seeks: [], steps: [], gone: !!how.gone, off: false, sockets: [] };
      const Real = WebSocket;
      window.WebSocket = class extends Real {
        constructor(url: string | URL) {
          super(url);
          log.sockets.push(this);
          if (log.off) this.close();
        }
      };
      Object.assign(window, { log });
      Object.defineProperty(document, "hidden", { get: () => log.gone });
      if (how.mute)
        HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException("нужно нажатие", "NotAllowedError"));
      const hands: Record<string, unknown> = {};
      Object.assign(window, { hands });
      MediaSession.prototype.setActionHandler = (key, f) => void (hands[key] = f);
      document.addEventListener("DOMContentLoaded", () => {
        const v = document.querySelector("video")!;
        v.addEventListener("seeking", () => log.seeks.push(v.currentTime));
        setInterval(() => log.steps.push([Date.now(), v.currentTime]), 100);
      });
    },
    [room, how] as const,
  );
  const net = await plug(c, start);
  const page = await c.newPage();
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  const log = () => page.evaluate(() => (window as unknown as { log: Log }).log);
  const at = () => page.evaluate(() => document.querySelector("video")!.currentTime);
  const spot = () => page.evaluate(() => ({ at: document.querySelector("video")!.currentTime, now: Date.now() }));
  const line = () => page.locator("#hud.on").allInnerTexts();
  return { page, net, log, at, spot, waits: async () => (await line()).join() === "Догружаем клип", line };
}
const code = () => `lag${crypto.randomUUID().replaceAll("-", "").slice(0, 13)}`;

// ——— Поддельный сервер ———

/** Настоящий вид вечера, дальше поддельный сервер меняет его сам */
async function sample() {
  const ws = new WebSocket(`${base.replace("http", "ws")}/live?as=tv&room=${code()}`);
  let v: View | null = null;
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as FromServer;
    if (m.type === "state") v = m;
  };
  ws.onopen = () => ws.send(JSON.stringify({ do: { a: "go", x: "clip" } }));
  await soon(() => !!v?.on);
  ws.close();
  return v! as View;
}
const real = await sample();
const songs = [real.song, ...real.next];

type Sent = { at: number; tv?: Report; do?: Command };
async function fake(start: Partial<Net>, how: Parameters<typeof screen>[2] = {}, change: Partial<View> = {}) {
  const x = await screen(code(), start, how);
  const quiet = { on: true, mode: "clip", paused: false, say: null, intro: false, opener: false, pos: 0, dur: 0 };
  let view = { ...real, ...quiet, n: 10, song: songs[0], next: songs.slice(1, 3), type: "state", ...change } as View;
  const sent: Sent[] = [];
  let socket: WebSocketRoute | null = null;
  let since = 0;
  const send = (m: object) => socket?.send(JSON.stringify(m));
  await x.page.routeWebSocket(/\/live/, (ws) => {
    socket = ws;
    since = Date.now();
    ws.onMessage((m) => void sent.push({ at: Date.now(), ...(JSON.parse(String(m)) as ToServer) } as Sent));
    send({ type: "ping", now: Date.now() });
    send(view);
  });
  const beat = setInterval(() => send({ type: "ping", now: Date.now() }), 4000);
  await x.page.goto(`${base}/tv`);
  await x.page.locator("#hello .qr svg").waitFor({ state: "attached" });
  return {
    ...x,
    sent,
    // Состояние отправили при подключении. Пока ждали QR, экран уже мог сообщить об остановке.
    born: since,
    /** Что экран говорил о клипе с этого момента */
    told: (since = 0) => sent.filter((m) => m.tv && m.at >= since).map((m) => m.tv!),
    async show(p: Partial<View>) {
      view = { ...view, ...p };
      send(view);
      await Bun.sleep(150);
    },
    /** Сосед сообщает, где он. Место доля песни, чтобы проверка не зависела от её длины */
    lead: (pos: number) => send({ type: "progress", n: view.n, pos, dur: 0 }),
    cut: () => void socket?.close(),
    /** Когда экран последний раз подключился */
    joined: () => since,
    stop: async () => {
      clearInterval(beat);
      await x.page.context().close();
    },
  };
}
type Fake = Awaited<ReturnType<typeof fake>>;
const stuck = (r: Report) => r.stuck === true;
/** Экран сказал, что встал. since: не раньше этого */
const stood = (x: Fake, since: number, ms = 25_000) => soon(() => x.told(since).some(stuck), ms);
const went = (x: Fake, since: number, ms = 8000) =>
  soon(() => {
    const all = x.told(since);
    return all.length > 0 && !stuck(all[all.length - 1]!);
  }, ms);

/** Клип не открывается, встаёт посреди песни, связь рвётся, пауза */
async function stops() {
  const x = await fake({ until: 0 });
  check("новый клип не открылся: сервер узнал", await stood(x, 0, 6000));
  const first = x.sent.find((m) => m.tv && stuck(m.tv));
  const after = (first?.at ?? 0) - x.born;
  check("не раньше двух секунд и сразу после", after > 1400 && after < 4000, after);
  check("места ещё нет, и мы его не выдумываем", !!first && first.tv!.n === 10 && !("dur" in first.tv!), first);
  check("на экране «Догружаем клип»", await soon(x.waits, 3000), await x.line());
  await Bun.sleep(5500);
  check("говорим об этом и дальше, раз в пять секунд", x.told(first!.at).filter(stuck).length === 2, x.told());
  let since = Date.now();
  x.net.until = 12;
  check("пошёл: сразу отчёт без «стоит»", await went(x, since), x.told(since));
  check("строчка ушла сама", await soon(async () => !(await x.line()).length, 1500), await x.line());

  since = Date.now();
  check("встал посреди песни: сервер узнал", await stood(x, since), x.told(since));
  const last = x.told(since).find(stuck)!;
  check("и знает, где", last.pos! > 3 && last.dur! > 60, last);
  const [stay, { seeks }] = [await x.at(), await x.log()];
  check("строчка на экране", await soon(x.waits, 3000), await x.line());
  await Bun.sleep(400); // проявляется плавно
  await x.page.screenshot({ path: `${shots}/lag-line.png` });
  for (let i = 1; i < 6; i++) {
    x.lead(stay + 3 * i);
    await Bun.sleep(300);
  }
  check("пока стоит, за соседом не перематывает", (await x.log()).seeks.length === seeks.length, seeks);

  since = Date.now();
  x.cut();
  check("связь вернулась: сервер узнал снова", await stood(x, since, 8000), x.told(since));
  await x.show({ paused: true });
  since = Date.now();
  check("пауза это не остановка", await went(x, since - 200, 2000), x.told(since));
  check("и строчки на паузе нет", !(await x.line()).length, await x.line());
  await Bun.sleep(3500);
  check("на паузе молчим", !x.told(since).some(stuck), x.told(since));
  since = Date.now();
  await x.show({ paused: false });
  check("паузу сняли, а клипа всё нет: снова стоит", await stood(x, since, 5000), x.told(since));
  await x.show({ mode: "menu" });
  check("в меню строчка не мешает", await soon(async () => !(await x.line()).length, 2000), await x.line());
  await x.stop();
}

/** Клип не открывается вовсе: просьба на экране своя, а сервер всё равно слышит, что песня стоит */
async function shut() {
  const x = await fake({ lost: true });
  check("клип не открывается: сервер узнал", await stood(x, 0, 6000), x.told());
  const warn = () => x.page.locator("#warn").innerText();
  check("экран просит включить снова", await soon(async () => (await warn()).startsWith("Клипы не загружаются"), 8000));
  const since = Date.now();
  await Bun.sleep(13_000);
  const words = x.sent.filter((m) => m.tv && m.at >= since);
  check("говорим об этом раз в пять секунд", words.filter((m) => stuck(m.tv!)).length >= 2, words);
  check("и ни разу не говорим, что идёт", words.every((m) => stuck(m.tv!)), words); // prettier-ignore
  check("второй строчки нет", !(await x.waits()), await x.line());
  x.net.lost = false;
  const now = Date.now();
  await x.page.keyboard.press("Enter");
  check("включили снова: пошёл, и сервер знает", await went(x, now), x.told(now));
  await x.stop();
}

/** Время на пульте ждёт первого отчёта экрана: после обрыва и после отрывка в игре он приходит сразу */
async function speaks() {
  const x = await fake({});
  await soon(async () => (await x.at()) > 2);
  for (const time of [1, 2]) {
    const was = x.joined();
    x.cut();
    await soon(() => x.joined() > was);
    await soon(() => x.told(x.joined()).length > 0, 3000);
    const late = (x.sent.find((m) => m.tv && m.at >= x.joined())?.at ?? Infinity) - x.joined();
    check(`связь вернулась, раз ${time}: отчёт сразу`, late < 1300, late);
  }
  const media = { clip: songs[1]!.clip, at: 20, gain: 1, mute: false };
  const quiz = {
    name: "movies",
    kind: "Кино",
    text: "Что это?",
    big: false,
    answer: null,
    note: null,
    step: 0,
    total: 5,
  };
  const game = { ...quiz, phase: "ask", score: [0, 0], teams: ["А", "Б"], media, picture: null, soon: null };
  await x.show({ mode: "game", game: game as View["game"] });
  check("отрывок пошёл", await soon(async () => (await x.at()) > 21), await x.at());
  const during = Date.now();
  await Bun.sleep(3000);
  check("во время отрывка о песне молчим", !x.told(during).length, x.told(during));
  const back = Date.now();
  await x.show({ mode: "clip", game: null, pos: 10 });
  const own = (r: Report) => r.n === 10 && r.pos! > 5 && r.pos! < 25 && !stuck(r);
  check("отрывок кончился: отчёт о песне сразу", await soon(() => x.told(back).some(own), 3000), x.told(back));
  await x.stop();
}

/** Догоняет соседа туда, чего ещё не скачал */
async function chases() {
  const x = await fake({ until: 60 });
  await soon(async () => (await x.at()) > 2);
  const seeks = async () => (await x.log()).seeks.length;
  const was = await seeks();
  /** Сосед ушёл далеко, экран прыгает к нему и встаёт: там ещё ничего нет */
  async function jump(place: number, k: number) {
    const since = Date.now();
    const go = async () => {
      x.lead(place);
      await Bun.sleep(400);
      return (await seeks()) === was + k;
    };
    check(`догонка ${k}: перемотал`, await soon(go, 8000), await x.log());
    check(`догонка ${k}: там пусто, и сервер это знает`, await stood(x, since, 6000), x.told(since));
    for (let i = 1; i < 5; i++) {
      x.lead(place + 4 * i);
      await Bun.sleep(400);
    }
    check(`догонка ${k}: стоит и ждёт, больше не прыгает`, (await seeks()) === was + k, await x.log());
    const now = Date.now();
    x.net.until = place + 12;
    check(`догонка ${k}: пошёл`, await went(x, now), x.told(now));
  }
  await jump(80, 1);
  await jump(110, 2);
  x.net.until = Infinity;
  for (let i = 0; i < 6; i++) {
    x.lead(140 + i);
    await Bun.sleep(400);
  }
  const rate = await x.page.evaluate(() => document.querySelector("video")!.playbackRate);
  check("две догонки сорвались: дальше в своём темпе", (await seeks()) === was + 2 && rate === 1, [
    await x.log(),
    rate,
  ]);
  await x.show({ n: 11, song: songs[1]!, next: songs.slice(2, 4) });
  await soon(async () => (await x.at()) > 1 && (await x.at()) < 20);
  const before = await seeks();
  // Только что открытый клип не перематываем, это проверяется раз в секунду: сосед говорит не единожды
  const again = async () => {
    x.lead(30);
    await Bun.sleep(400);
    return (await seeks()) > before;
  };
  check("со следующей песни снова вровень", (await soon(again, 3000)) && (await x.at()) > 29, await x.log());
  await x.stop();
}

/** Интернет хороший, а сосед трижды подряд оказался далеко: догонки удались, и лимит на них не тратится */
async function agile() {
  const x = await fake({});
  await soon(async () => (await x.at()) > 1);
  for (const [k, place] of [30, 60, 90, 120].entries()) {
    x.lead(place);
    const there = async () => Math.abs((await x.at()) - place) < 2.5;
    check(`удачная догонка ${k + 1}: рядом с соседом`, await soon(there, 1500), [place, await x.at()]);
    await Bun.sleep(1500);
    x.lead(await x.at()); // сверка: вровень
  }
  await x.stop();
}

/** Ни один клип не открывается, а сервер листает не сразу: сначала думает, что песню играет другой экран */
async function rotten() {
  const x = await fake({ junk: true });
  let n = 10;
  for (const end = Date.now() + 30_000; Date.now() < end; await Bun.sleep(100)) {
    const asked = x.sent.find((m) => m.tv?.n === n && m.tv.ended && m.tv.broken);
    if (!asked || Date.now() - asked.at < 2600) continue;
    n++;
    await x.show({ n, song: songs[n % songs.length]!, next: [songs[(n + 1) % songs.length]!] });
  }
  check("третий подряд битый клип: дело не в песнях, дальше не листаем", n === 12, n);
  const warn = await x.page.locator("#warn").innerText();
  check("и говорим об этом", warn.startsWith("Браузер не открывает клипы"), warn);
  x.net.junk = false;
  await x.page.keyboard.press("Enter");
  check("клипы починились: песня пошла", await soon(async () => (await x.at()) > 1, 8000), await x.at());
  await x.stop();
}

/** Стоит, но интернет ни при чём */
async function innocent() {
  const [shy, away] = await Promise.all([fake({}, { mute: true }), fake({ until: 0 }, { gone: true })]);
  await Bun.sleep(5000);
  check("ждёт нажатия: это не плохая сеть", !shy.told().some(stuck) && !(await shy.waits()), shy.told());
  check("спрятанная вкладка: молчим", !away.told().some(stuck) && !(await away.waits()), away.told());
  const since = Date.now();
  await away.page.evaluate(() => {
    (window as unknown as { log: Log }).log.gone = false;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  check("вернулись, а клипа нет: говорим", await stood(away, since, 5000), away.told());
  await Promise.all([shy.stop(), away.stop()]);

  const x = await fake({ stock: true });
  await soon(async () => (await x.at()) > 1);
  await x.page.evaluate(() => (document.querySelector("video")!.playbackRate = 0.07));
  const [slow, from] = [Date.now(), await x.at()];
  await Bun.sleep(4500);
  const gone = (await x.at()) - from;
  check("играет медленно, но играет", gone > 0 && gone < 2 && !x.told(slow).some(stuck), [gone, x.told(slow)]);
  await x.page.evaluate(() => (document.querySelector("video")!.playbackRate = 1));
  // Клип в запасе: следующая песня идёт и без сети
  const kept = () =>
    x.page.waitForResponse((r) => r.request().resourceType() === "fetch" && /\/clip\/[\w-]{11}/.test(r.url()));
  await (await kept()).finished();
  await Bun.sleep(1500);
  x.net.until = 0;
  const change = Date.now();
  await x.show({ n: 11, song: songs[1]!, next: songs.slice(2, 4) });
  const blob = () => x.page.evaluate(() => document.querySelector("video")!.src.startsWith("blob:"));
  check("сети нет, клип из запаса пошёл", (await soon(blob, 3000)) && (await soon(async () => (await x.at()) > 1)));
  await Bun.sleep(2500);
  check("и остановкой это не считаем", !x.told(change).some(stuck), x.told(change));
  await x.stop();
}

/** Что несут нажатия на телевизоре, клавиатуре и карточке на экране блокировки */
async function keys() {
  const x = await fake({});
  await soon(async () => (await x.at()) > 0.5);
  const press = async (what: string, work: () => Promise<unknown>, want: Command) => {
    const k = x.sent.length;
    await work();
    await soon(() => x.sent.slice(k).some((m) => m.do), 2000);
    const got = x.sent.slice(k).flatMap((m) => (m.do ? [m.do] : []));
    const { a, x: to, n } = got[0] ?? {};
    const ok = got.length === 1 && a === want.a && n === want.n && (want.a === "seek" ? Number(to) > 0 : to === want.x);
    check(what, ok, got);
  };
  const key = (k: string) => () => x.page.keyboard.press(k);
  const card = (k: string, more = {}) => {
    const call = ([k, more]: readonly [string, object]) =>
      (window as unknown as { hands: Record<string, (x: object) => void> }).hands[k]!(more);
    return async () => {
      await Bun.sleep(450); // одно нажатие, пришедшее и карточкой, и клавишей, она считает один раз
      await x.page.evaluate(call, [k, more] as const);
    };
  };
  await press("N: дальше с номером песни", key("n"), { a: "next", n: 10 });
  await press("▶▶ на пульте", key("MediaTrackNext"), { a: "next", n: 10 });
  await press("стрелка вправо во время песни", key("ArrowRight"), { a: "right", n: 10 });
  await press("стрелка влево во время песни", key("ArrowLeft"), { a: "left", n: 10 });
  await press("перемотка клавишей", key("BracketRight"), { a: "seek", n: 10 });
  const hold = async () => {
    await x.page.keyboard.down("ArrowRight");
    await x.page.keyboard.down("ArrowRight");
    await x.page.keyboard.up("ArrowRight");
  };
  await press("перемотка долгим нажатием", hold, { a: "seek", n: 10 });
  await press("пробел: просит паузу", key("Space"), { a: "play", x: 0 });
  await press("ОК во время песни остаётся ОК и просит паузу", key("Enter"), { a: "ok", x: 0 });
  await press("M: просит тишину", key("m"), { a: "mute", x: 1 });
  await press("K: слова", key("k"), { a: "kar", x: real.kar ? 0 : 1 });
  await press("Q: код", key("q"), { a: "qr", x: 1 });
  await press("карточка: дальше", card("nexttrack"), { a: "next", n: 10 });
  await press("карточка: назад", card("previoustrack"), { a: "prev", n: 10 });
  await press("карточка: перемотка", card("seekto", { seekTo: 40 }), { a: "seek", n: 10 });
  await press("карточка: пауза", card("pause"), { a: "play", x: 0 });
  // Пока стрелку держали, песня кончилась: человек просил не эту
  const late = async () => {
    await x.page.keyboard.down("ArrowRight");
    await x.show({ n: 11, song: songs[1]!, next: songs.slice(2, 4) });
    await x.page.keyboard.up("ArrowRight");
  };
  await press("песня сменилась под пальцем: номер прежний", late, { a: "right", n: 10 });
  await x.show({ paused: true, mute: true });
  await press("на паузе пробел: просит играть", key("Space"), { a: "play", x: 1 });
  await press("на паузе ОК: просит играть", key("Enter"), { a: "play", x: 1 });
  await press("M в тишине: просит звук", key("m"), { a: "mute", x: 0 });
  await press("карточка на паузе: играть", card("play"), { a: "play", x: 1 });
  await x.show({ paused: false, panel: 0 });
  await press("стрелка в настройках без номера", key("ArrowRight"), { a: "right" });
  await x.show({ panel: null, mode: "menu" });
  await press("стрелка в меню без номера", key("ArrowRight"), { a: "right" });
  await press("ОК в меню остаётся ОК", key("Enter"), { a: "ok" });

  // Первая команда ещё в пути, и на экране всё прежнее. Вторую выбираем не по нему
  await x.show({ mode: "clip" });
  await inRow(x, "два ОК подряд: оба просят одного", ["Enter", "Enter"], "ok0 ok0");
  await inRow(x, "«Назад» и сразу ОК: выбор в меню, а не пауза", ["Escape", "Enter"], "back ok");
  await x.show({});
  await inRow(x, "«Назад» и сразу держат стрелку: песню не мотаем", ["Escape", "+ArrowRight", "+ArrowRight", "-ArrowRight"], "back right right"); // prettier-ignore
  await x.show({ mode: "menu", sel: TILES.length + 2 });
  await inRow(x, "ушли с «На весь экран» и сразу ОК: выбор", ["ArrowLeft", "Enter"], "left ok");
  await x.stop();
}
/** Нажимает подряд, не дожидаясь ответа. + нажать, - отпустить */
async function inRow(x: Awaited<ReturnType<typeof fake>>, what: string, keys: string[], want: string) {
  const k = x.sent.length;
  for (const key of keys)
    if (key[0] === "+") await x.page.keyboard.down(key.slice(1));
    else if (key[0] === "-") await x.page.keyboard.up(key.slice(1));
    else await x.page.keyboard.press(key);
  await Bun.sleep(1000);
  const got = x.sent.slice(k).flatMap((m) => (m.do ? [m.do] : []));
  check(what, got.map((c) => (c.a === "ok" ? `ok${c.x ?? ""}` : c.a)).join(" ") === want, got);
}

/** Экран просит нажать ОК и включить снова, а сам уже пробует: это не пауза на весь вечер */
async function retries() {
  const x = await fake({ junk: true });
  const said = () => x.page.locator("#warn").innerText();
  const asks = async () => (await said()).includes("ключить снова");
  check("клип не открылся: просим нажать", await soon(asks), await said());
  await inRow(x, "«Назад» и сразу ОК: до меню дошло", ["Escape", "Enter"], "back ok");
  await x.show({});
  x.net.slow = 3000;
  await soon(asks);
  await x.page.waitForRequest((r) => r.resourceType() === "media" && r.url().includes("/clip/"), { timeout: 20_000 });
  await Bun.sleep(300);
  check("пробует сам, надпись прежняя", await asks(), await said());
  await inRow(x, "ОК в этот миг не пауза", ["Enter"], "");
  check("и видно, что нажатие дошло", (await said()) === "Включаю…", await said());
  await x.stop();
}

// ——— Два экрана и пульт на настоящем сервере ———

/** Какие клипы экран скачал в запас. Слушаем заранее: запас начинается ещё на прошлой песне */
function stocks(page: Page) {
  const kept = new Set<string>();
  page.on("requestfinished", (r) => {
    const clip = r.resourceType() === "fetch" && /\/clip\/([\w-]{11})/.exec(r.url());
    if (clip) kept.add(clip[1]!);
  });
  return kept;
}
/** Вечер, где два экрана уже идут вместе */
async function pair() {
  const room = code();
  const A = await screen(room, {});
  const B = await screen(room, {});
  await A.page.goto(`${base}/tv`);
  await A.page.locator("#hello .qr svg").waitFor({ state: "attached" });
  // Вечер открывает экран, до него пульту сюда нельзя
  const pult = new WebSocket(`${base.replace("http", "ws")}/live?room=${room}&me=${code()}`);
  let v: View | null = null;
  /** Где песня по словам сервера */
  const time: { at: number; n: number; pos: number }[] = [];
  pult.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as FromServer;
    if (m.type === "state") v = m;
    if (m.type === "state" || m.type === "progress") time.push({ at: Date.now(), n: m.n, pos: m.pos });
  };
  await soon(() => !!v);
  const act = (a: string, x?: string | number) => pult.send(JSON.stringify({ do: { a, x } }));
  act("go", "clip");
  await soon(async () => (await A.at()) > 0.5, 20_000);
  await B.page.goto(`${base}/tv`);
  await soon(async () => (await B.at()) > 0.5, 20_000);
  check("второй экран вошёл", await soon(() => v!.tvs === 2), v!.tvs);

  /** Следующая песня, каждому экрану свои секунды клипа */
  async function next(a: number, b: number) {
    [A.net.until, B.net.until] = [a, b];
    const n = v!.n;
    act("next");
    await soon(() => v!.n > n);
    const both = async () => (await A.at()) > 2 && (await B.at()) > 2 && (await A.at()) < 12;
    check(`песня ${v!.n} пошла на обоих`, await soon(both, 15_000), [await A.at(), await B.at()]);
    return v!.n;
  }
  return {
    A,
    B,
    act,
    next,
    time,
    now: () => v!,
    /** На сколько секунд A впереди. Замеры не одновременны, поправка на это внутри */
    gap: async () => {
      const [x, y] = await Promise.all([A.spot(), B.spot()]);
      return x.at - y.at - (x.now - y.now) / 1000;
    },
    stop: async () => {
      pult.close();
      await Promise.all([A, B].map((x) => x.page.context().close()));
    },
  };
}

/** Завис один: остальные играют дальше, он очнётся и догонит */
async function one() {
  const { A, B, next, time, now, gap, stop } = await pair();
  const n = await next(12, Infinity);
  const from = Date.now();
  check("экран A встал", await soon(A.waits, 22_000), await A.line());
  const down = Date.now();
  check("пульт знает: один экран отстал", await soon(() => now().late === 1 && !now().still, 3000), [
    now().late,
    now().still,
  ]);
  const seeks = (await A.log()).seeks.length;
  await Bun.sleep(10_500);
  await A.page.screenshot({ path: `${shots}/lag-one.png` });
  check("на втором строчки нет", !(await B.waits()));
  check("пока стоит, A не дёргаем", (await A.log()).seeks.length === seeks, (await A.log()).seeks);
  const passed = time.filter((t) => t.n === n && t.at > down);
  const ran = passed.length ? passed[passed.length - 1]!.pos - passed[0]!.pos : 0;
  check("время на пульте идёт", ran > 4, passed);
  check("и назад не ходит", passed.every((t, i) => !i || t.pos >= passed[i - 1]!.pos - 0.3), passed); // prettier-ignore

  A.net.until = Infinity;
  check("A очнулся и догнал", await soon(async () => Math.abs(await gap()) < 0.4, 20_000), await gap());
  check("отставших больше нет", await soon(() => !now().late && !now().still, 3000), [now().late, now().still]);
  await Bun.sleep(6000);
  check("и держится вровень", Math.abs(await gap()) < 0.4, await gap());
  const { steps } = await B.log();
  const mine = steps.filter(([at]) => at > from);
  let [pause, moved] = [0, mine[0]!];
  for (const step of mine) {
    if (step[1] !== moved[1]) moved = step;
    pause = Math.max(pause, step[0] - moved[0]);
  }
  const jump = Math.max(...mine.map(([now, at], i) => (i ? at - mine[i - 1]![1] - (now - mine[i - 1]![0]) / 1000 : 0)));
  check("второй всё это время шёл, не замирал и не прыгал", pause < 800 && jump < 0.8, { pause, jump });
  check("ни разу не отмотался", mine.every(([, at], i) => !i || at >= mine[i - 1]![1]), mine.filter(([, at], i) => i && at < mine[i - 1]![1])); // prettier-ignore
  check("песня та же", now().n === n, [n, now().n]);
  await stop();
}

/** Зависли оба: время стоит, песня потом идёт с того же места */
async function both() {
  const { A, B, next, time, now, gap, stop } = await pair();
  await next(12, 12);
  check("встали оба: время стоит", await soon(() => now().still === true, 22_000), [now().late, now().still]);
  check("отставших при этом нет", !now().late, now().late);
  await Bun.sleep(1000);
  const [stand, first, k] = [Math.max(await A.at(), await B.at()), Math.min(await A.at(), await B.at()), time.length];
  const here = time[k - 1]!.pos;
  check("пульт показывает место, где встали", here > first - 1.5 && here < stand + 1.5, [here, first, stand]);
  await Bun.sleep(7000);
  check("и дальше не идёт", time.slice(k).every((t) => Math.abs(t.pos - here) < 1.5), time.slice(k)); // prettier-ignore
  const back = Date.now();
  [A.net.until, B.net.until] = [Infinity, Infinity];
  check("интернет вернулся: пошли", await soon(() => !now().still && !now().late, 8000), [now().late, now().still]);
  // Первый шаг после остановки, а не место через полсекунды: Chrome просыпается не сразу
  const go = async (x: typeof A) => {
    const all = (await x.log()).steps.filter(([at]) => at > back);
    return all.find(([, at]) => at !== all[0]![1])?.[1] ?? NaN;
  };
  const from = [await go(A), await go(B)];
  check(
    "с того же места",
    from.every((at) => at > first - 0.5 && at < stand + 1),
    { from, first, stand },
  );
  await Bun.sleep(8000);
  check("и вровень", Math.abs(await gap()) < 0.4, await gap());
  await stop();
}

/** У одного экрана клип битый, у второго играет: песня у всех прежняя */
async function torn() {
  const { A, B, act, next, now, gap, stop } = await pair();
  const kept = stocks(B.page);
  B.net.stock = true;
  const n = await next(Infinity, Infinity);
  check("следующий клип в запасе", await soon(() => kept.has(now().next[0]!.clip), 30_000), [...kept]);
  await Bun.sleep(1500);
  const src = (to: string) => B.page.evaluate((x) => void (document.querySelector("video")!.src = x), to);
  const good = await B.page.evaluate(() => document.querySelector("video")!.src);
  await src("/robots.txt");
  await Bun.sleep(5500);
  act("vol", 70); // новое состояние: экран, ушедший вперёд сам, на нём подтянул бы за собой всех
  await Bun.sleep(1000);
  check("битый клип у одного: песню всем не меняет", now().n === n, [n, now().n]);
  check("пульт знает: один экран отстал", now().late === 1 && !now().still, [now().late, now().still]);
  const warn = await B.page.locator("#warn").innerText();
  check("на экране сказано, что случилось", warn.startsWith("Клип не открылся"), warn);
  check("второй играет", (await A.at()) > 6, await A.at());
  await src(good);
  const same = async () => Math.abs(await gap()) < 0.6 && !now().late;
  check("клип починился: вернулся сам и догнал", (await soon(same, 20_000)) && now().n === n, [
    await gap(),
    now().late,
  ]);
  await stop();
}

/** Новая песня у одного экрана с самого начала не видео, а у второго играет: песня остаётся */
async function spoilt() {
  const { A, B, act, next, now, stop } = await pair();
  const said = () => B.page.locator("#warn").innerText();
  B.net.junk = true;
  const n = now().n;
  act("next");
  await soon(() => now().n > n);
  check("у второго битый клип: он говорит об этом", await soon(async () => (await said()).startsWith("Клип не открылся")), await said()); // prettier-ignore
  await Bun.sleep(12_000);
  check("песня осталась", now().n === n + 1, [n, now().n]);
  check("первый её играет", (await A.at()) > 10, await A.at());
  check("пульт знает: один экран отстал", now().late === 1 && !now().still, [now().late, now().still]);
  B.net.junk = false;
  await next(Infinity, Infinity); // стоял с битой, а следующую играет вместе со всеми
  await stop();
}

/** Обоим экранам вместо клипов приходит не видео: песня меняется по одному разу и не дальше третьей */
async function rot() {
  const { A, B, act, next, time, now, gap, stop } = await pair();
  const said = (x: typeof A) => x.page.locator("#warn").innerText();
  const n = await next(Infinity, Infinity);

  A.net.junk = B.net.junk = true;
  B.net.slow = 6000; // второй узнаёт о беде позже, и до трёх они считают по-разному
  B.net.asked = 0;
  const from = time.length; // не по часам: сервер отвечает в ту же миллисекунду
  act("next");
  // Первую песню сменит первый экран, пока второй ждёт ответа на вторую попытку: счёт уже разошёлся. Дальше медлить незачем
  await Promise.all([Bun.sleep(8500), soon(() => B.net.asked > 1)]);
  B.net.slow = 1000;
  const waits = async () =>
    now().n === n + 3 && (await Promise.all([said(A), said(B)])).every((x) => /^(Браузер|Клип) не откры/.test(x));
  check("оба битые: после третьего клипа оба стоят и ждут", await soon(waits, 45_000), [await said(A), await said(B)]);
  // Счёт сошёлся, и листание остановили сами экраны: проверка пройдёт, но предел сервера она не увидела
  const words = [await said(A), await said(B)];
  if (!words[1]!.startsWith("Клип не открылся"))
    console.log("  ?? счёт у экранов сошёлся, предел сервера не проверен", words);
  await Bun.sleep(10_000); // за это время второй экран сам пробует ещё раз и снова просит следующую
  const went = time.filter((t, i) => i >= from && t.n !== time[i - 1]?.n);
  const lives = went.slice(1).map((t, i) => t.at - went[i]!.at);
  check("дошли до третьей и дальше не листаем", went.map((t) => t.n - n).join() === "1,2,3", went);
  check(
    "каждую песню сменили один раз: её успели попробовать оба",
    lives.every((x) => x > 2500),
    lives,
  );
  A.net.junk = B.net.junk = false;
  for (const x of [A, B]) await x.page.keyboard.press("Enter");
  const same = async () => (await A.at()) > 2 && Math.abs(await gap()) < 0.6;
  check("клипы починились: идут вместе на той же песне", (await soon(same, 20_000)) && now().n === n + 3, [
    now().n - n,
    await gap(),
  ]);
  await stop();
}

/** Один экран остался без интернета и ушёл на следующую песню сам, второй ещё в середине прежней */
async function apart() {
  const { A, B, act, next, now, gap, stop } = await pair();
  const kept = stocks(B.page);
  B.net.stock = true;
  const n = await next(Infinity, Infinity);
  check("следующий клип в запасе", await soon(() => kept.has(now().next[0]!.clip), 30_000), [...kept]);
  await Bun.sleep(1500);
  await B.page.evaluate(() => {
    const { log } = window as unknown as { log: Log };
    log.off = true;
    log.sockets.forEach((x) => x.close());
    document.querySelector("video")!.src = "/robots.txt";
  });
  const blob = () => B.page.evaluate(() => document.querySelector("video")!.src.startsWith("blob:"));
  check(
    "без связи берёт следующую песню из запаса",
    await soon(async () => (await blob()) && (await B.at()) > 1),
    now().n,
  );
  await B.page.evaluate(() => void ((window as unknown as { log: Log }).log.off = false));
  await soon(() => now().tvs === 2);
  await Bun.sleep(500);
  act("vol", 60);
  const together = async () => !(await blob()) && Math.abs(await gap()) < 0.6;
  check("связь вернулась: вечер на месте, вернулся к нему сам", (await soon(together, 25_000)) && now().n === n, [
    await gap(),
    n,
    now().n,
  ]);
  check("второй играет, как играл", (await A.at()) > 8, await A.at());
  await stop();
}

const halves: Record<string, Record<string, () => Promise<void>>> = {
  fake: { stops, shut, chases, agile, rotten, innocent, speaks, keys, retries },
  pair: { one, both, torn, spoilt, rot, apart },
};
// Половина приходит третьим аргументом, без неё идут обе. LAG важнее: названные части идут, какую бы половину ни позвали
const [half] = process.argv.slice(4);
const only = process.env.LAG?.split(",");
try {
  const all = { ...halves.fake, ...halves.pair };
  const some = Object.entries(only || !half ? all : (halves[half] ?? {})).filter(([x]) => !only || only.includes(x));
  if (!some.length) throw new Error(`Нет такой части: ${only?.join() ?? half}`);
  await Promise.all(some.map(([name, work]) => work().catch((e: Error) => check(`${name}: ${e.message}`, false))));
} finally {
  await browser.close();
  void tap.stop(true);
}
process.exit(failed ? 1 : 0);
