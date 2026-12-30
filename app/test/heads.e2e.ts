/** Начала следующих песен: на медленной связи листаем четыре песни подряд, и плеер просит у сервера только продолжение.
 *  Запуск: bun run test heads. Запросы подменять через page.route() нельзя: Playwright тогда выключает кэш, а он здесь и
 *  проверяется. Поэтому перед сервером стоит свой, с ETag и месяцем в кэше, как у Caddy, а связь тормозит сам Chrome */
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"; // prettier-ignore
import { tmpdir } from "node:os";
import { type BrowserContextOptions, chromium } from "playwright-core";
import { version } from "../server/files.ts";
import { HEADS_OFF } from "../server/fresh.ts";
import type { FromServer, Gap, ToServer, View } from "../shared.ts";
import { HEAD } from "../web/heads.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/heads-`);
const base = `http://127.0.0.1:${PORT}`;
/** Столько байт в начале */
const SIZE = 1e6;
/** О конце закачки Playwright говорит чуть позже, чем она кончилась, мс */
const NEAR = 100;
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
const until = async (what: () => unknown, ms = 25_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (await what()) return true;
  return false;
};

// Клип один на все песни: четыре минуты по 0,6 Мбит/с, как обычный в эфире. В мегабайт входит тринадцать секунд
const reel = `${data}/reel.mp4`;
const film = "-f lavfi -i testsrc2=s=320x180:r=10:d=240 -f lavfi -i sine=f=300:r=44100:d=240 -c:v libx264 -preset ultrafast -b:v 500k -minrate 500k -maxrate 500k -bufsize 1000k -x264-params nal-hrd=cbr -g 20 -pix_fmt yuv420p -c:a aac -b:a 96k -movflags +faststart"; // prettier-ignore
if (await Bun.spawn(["ffmpeg", "-v", "error", ...film.split(" "), reel], { stdin: "ignore" }).exited)
  throw new Error("Клип для проверки не собрался");
mkdirSync(`${data}/clips`);
for (const f of readdirSync(`${REAL}/clips`)) if (/^[\w-]{11}\.mp4$/.test(f)) symlinkSync(reel, `${data}/clips/${f}`);
symlinkSync(`${REAL}/karaoke`, `${data}/karaoke`);
for (const f of ["loudness", "still"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
// С версиями настоящих файлов сервер решил бы, что заменили все песни, и минутами мерил бы их громкость
const known = JSON.parse(readFileSync(`${REAL}/keyframes.json`, "utf8")) as object;
const same = { n: 0, v: version(reel) };
writeFileSync(`${data}/keyframes.json`, JSON.stringify(Object.fromEntries(Object.keys(known).map((c) => [c, same]))));
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
await until(() => fetch(base).catch(() => null));

/** Что плеер взял с сервера: 304 значит, что своё начало у Chrome верное, а 206 несёт байты начиная с from */
type Sent = { clip: string; status: number; from: number };
type Pipe = { url: string; up?: WebSocket };
/** Сервер перед сервером, у каждого экрана свой. Целый клип качает воркер, и тормозить его Chrome не умеет: он лёг бы в запас
 *  раньше, чем мы листнём. Поэтому такой клип не приезжает вовсе, и страница должна бросить его перед плеером */
function front(port: number) {
  const it = { at: `http://127.0.0.1:${port}`, sent: [] as Sent[], gaps: [] as Gap[], off: false };
  const file = Bun.file(reel);
  const ETag = `"${version(reel)}"`;
  Bun.serve<Pipe>({
    port,
    hostname: "127.0.0.1",
    idleTimeout: 120, // плеер с полным буфером молчит подолгу
    async fetch(req, self) {
      const { pathname, search } = new URL(req.url);
      if (pathname === "/live" && self.upgrade(req, { data: { url: `${base.replace("http", "ws")}/live${search}` } }))
        return;
      const [, clip] = /^\/clip\/([\w-]{11})$/.exec(pathname) ?? [];
      const range = req.headers.get("range") ?? "";
      const [, a, b] = /^bytes=(\d+)-(\d*)$/.exec(range) ?? [];
      if (!clip) {
        const headers = { "User-Agent": req.headers.get("user-agent") ?? "", ...(range && { Range: range }) };
        const body = req.method === "POST" ? await req.text() : undefined;
        const r = await fetch(base + pathname + search, { method: req.method, headers, body, redirect: "manual" });
        const own = new Headers(r.headers);
        for (const x of ["content-encoding", "content-length"]) own.delete(x);
        return new Response(r.body, { status: r.status, headers: own });
      }
      const [from, to] = [Number(a ?? 0), Math.min(Number(b || Infinity), file.size - 1)];
      const status = req.headers.get("if-none-match") === ETag ? 304 : a ? 206 : 200;
      if (req.headers.get("sec-fetch-dest") === "video") it.sent.push({ clip, status, from });
      else if (status !== 304 && range !== HEAD) return new Promise<Response>(() => {});
      const headers = { ETag, "Cache-Control": "public, max-age=2592000", "Accept-Ranges": "bytes" };
      if (status === 304) return new Response(null, { status, headers });
      const more = {
        "Content-Type": "video/mp4",
        ...(a ? { "Content-Range": `bytes ${from}-${to}/${file.size}` } : {}),
      };
      return new Response(file.slice(from, to + 1), { status, headers: { ...headers, ...more } });
    },
    websocket: {
      open(ws) {
        const up = (ws.data.up = new WebSocket(ws.data.url));
        up.onmessage = (e) => {
          const m = JSON.parse(String(e.data)) as FromServer;
          if (m.type === "ping" && m.pages) it.off = m.pages.heads === false;
          if (ws.readyState === 1) ws.send(String(e.data));
        };
        up.onclose = () => ws.close();
      },
      async message(ws, m) {
        const x = JSON.parse(String(m)) as ToServer;
        if ("tv" in x && x.tv.gap) it.gaps.push(x.tv.gap);
        const up = ws.data.up!;
        await until(() => up.readyState === WebSocket.OPEN, 5000);
        up.send(String(m));
      },
      close: (ws) => ws.data.up?.close(),
    },
  });
  return it;
}

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"],
});
// Около полуночи начал не берут, а проверки идут и ночью: живём там, где сейчас день или вечер
const hour = (new Date().getUTCHours() + 3) % 24;
const timezoneId = hour > 5 && hour < 22 ? "Europe/Moscow" : "Asia/Vladivostok";

/** Закачка, которую начала сама страница, а не плеер. ok: доехала целиком */
type Load = { clip: string; start: number; end: number; ok: boolean };
const errors: string[] = [];
/** Экран на связи 4 Мбит/с, где уже идёт песня */
async function screen(path: string, port: number, more: BrowserContextOptions = {}) {
  const net = front(port);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId, ...more });
  // Клип встал посреди песни. В самом начале каждый новый ждёт первых байт, это не в счёт
  await context.addInitScript(() => {
    const stalls = ((window as unknown as { stalls: string[] }).stalls = []) as string[];
    const heard = ({ target }: Event) => {
      const { src, currentTime } = target as HTMLVideoElement;
      if (currentTime > 1) stalls.push(`${src} ${currentTime}`);
    };
    document.addEventListener("waiting", heard, true);
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(`${path}: ${e.message}`));
  const heads: Load[] = [];
  const wholes: Load[] = [];
  const loads = new Map<object, Load>();
  page.on("request", (r) => {
    const [, clip] = /\/clip\/([\w-]{11})(\?|$)/.exec(r.url()) ?? [];
    if (!clip || r.resourceType() !== "fetch") return;
    const load = { clip, start: performance.now(), end: Infinity, ok: false };
    loads.set(r, load);
    (r.headers().range === HEAD ? heads : wholes).push(load);
  });
  const over = (ok: boolean) => (r: object) => {
    const load = loads.get(r);
    if (load) Object.assign(load, { end: performance.now(), ok });
  };
  page.on("requestfinished", over(true));
  page.on("requestfailed", over(false));
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  const bytes = 4e6 / 8;
  await cdp.send("Network.emulateNetworkConditions", {
    ...{ offline: false, latency: 150, downloadThroughput: bytes, uploadThroughput: bytes },
  });

  const solo = path === "/m";
  await page.goto(net.at + path + (solo ? "" : "?new"));
  if (solo) {
    await page.locator("#begin:enabled").waitFor();
    await page.tap("#begin");
  } else await page.locator("#hello .codes:not(:empty)").waitFor();
  let room: string | null = null; // телефон запоминает её, только когда вечер начался
  await until(async () => (room = await page.evaluate((key) => localStorage.getItem(key), solo ? "solo" : "room")));
  let view: View | undefined;
  const remote = new WebSocket(`${base.replace("http", "ws")}/live?room=${room}&me=0123456789abcdef`);
  remote.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as FromServer;
    if (m.type === "state") view = m;
  };
  const act = (a: string, x?: string | number) => remote.send(JSON.stringify({ do: { a, x } }));
  await until(() => view && (view.on || !solo));
  act("hush");
  act("go", "clip");
  act("talks", 0);
  const air = () => (solo ? page.frames().find((f) => f.url().includes("/tv")) : page.mainFrame())!;
  const look = () =>
    air().evaluate(() => {
      const v = document.querySelector("video")!;
      const { stalls } = window as unknown as { stalls: string[] };
      const { buffered, currentTime: at, src, paused } = v;
      const ahead = buffered.length ? buffered.end(buffered.length - 1) - at : 0;
      return { at, src, plays: !paused && v.readyState > 2, ahead, holes: buffered.length - 1, stalls };
    });
  const it = {
    ...{ net, heads, wholes, look, act },
    view: () => view!,
    /** Идёт эта песня, и не первый миг */
    sings: () =>
      until(async () => {
        const x = await look();
        return x.plays && x.at > 0.5 && x.src.includes(view!.song.clip);
      }),
    async next() {
      const { n } = view!;
      act("next");
      return (await until(() => view!.n > n)) && (await it.sings());
    },
  };
  check(`${path}: песня пошла`, await it.sings(), await look());
  return it;
}
type Screen = Awaited<ReturnType<typeof screen>>;

/** Телефон и компьютер: набираем четыре начала и листаем */
async function flips(path: string, x: Screen) {
  const queue = x.view().next.map((s) => s.clip);
  check(`${path}: сервер назвал четыре следующие песни`, queue.length === 4, queue);
  const got = () => x.heads.filter((h) => h.ok).length;
  check(`${path}: взяты четыре начала`, await until(() => got() === 4, 60_000), x.heads);
  const order = x.heads.map((h) => h.clip);
  check(`${path}: по очереди и каждое один раз`, order.join() === queue.join(), [order, queue]);
  check(`${path}: строго по одному`, x.heads.every((h, i) => !i || h.start > x.heads[i - 1]!.end - NEAR), x.heads); // prettier-ignore
  // Иначе проверка ничего не стоит: на быстрой связи и без начал всё гладко
  const slowest = Math.min(...x.heads.map((h) => h.end - h.start));
  check(`${path}: связь правда медленная, самое быстрое начало ехало ${Math.round(slowest)} мс`, slowest > 1500);
  if (path === "/pc") {
    check("/pc: потом пошли целые клипы", await until(() => x.wholes.length, 5000));
    check("/pc: и ни один не толкался с началами", x.wholes.every((w) => w.start > x.heads[3]!.end - NEAR), [x.heads, x.wholes]); // prettier-ignore
  } else check("/m: целых клипов до половины песни нет", !x.wholes.length, x.wholes);
  const calm = await x.look();
  check(`${path}: песня ни разу не встала`, !calm.stalls.length, calm);

  for (const [i, clip] of queue.entries()) {
    const mark = x.net.sent.length;
    const plays = await x.next();
    const { song } = x.view();
    const asked = () => x.net.sent.slice(mark).filter((s) => s.clip === clip);
    const rest = () => asked().some((s) => s.status === 206 && s.from >= SIZE);
    const ok = plays && song.clip === clip && (await until(rest, 5000));
    // Ноль при 304 это вопрос «не сменился ли файл», самих байт в ответе нет
    const twice = asked().filter((s) => s.status !== 304 && s.from < SIZE);
    check(`${path}: листнули ${i + 1}-й раз, с сервера едет только продолжение`, ok && !twice.length, asked());
  }
  const whole = await until(async () => ((v) => v.ahead > 18 && !v.holes)(await x.look()));
  const last = await x.look();
  check(`${path}: начало и продолжение сошлись без дыры`, whole, last);
  check(`${path}: и после листания ничего не встало`, !last.stalls.length, last);
  const told = () => x.net.gaps.filter((g) => !g.first);
  check(
    `${path}: о каждой смене сказано, что начало было`,
    (await until(() => told().length >= 4)) && told().every((g) => g.head && !g.kept),
    told(),
  );
}

/** Песню выбрали в списке, начала её нет. Пока прежняя стихает, страница берёт, сколько успеет, и плеер продолжает оттуда */
async function pick(path: string, x: Screen) {
  const { n, up, next, song } = x.view();
  const [heads, sent] = [x.heads.length, x.net.sent.length];
  const known = new Set([song.clip, ...next.map((s) => s.clip), ...x.heads.map((h) => h.clip)]);
  x.act("playNow", up[12]);
  await until(() => x.view().n > n);
  const { clip } = x.view().song;
  const plays = await x.sings();
  check(`${path}: выбранная песня новая, и она пошла`, plays && !known.has(clip), clip);
  check(`${path}: её начало попросили, пока прежняя стихала`, x.heads[heads]?.clip === clip, x.heads.slice(heads));
  const asked = () => x.net.sent.slice(sent).filter((s) => s.clip === clip && s.status !== 304);
  const goes = (await until(() => asked().length, 5000)) && asked().every((s) => s.from > 0);
  check(`${path}: плеер продолжил с того, что успело доехать`, goes, asked());
}

/** Рубильник: файл в data, и новых начал нет, а эфир идёт */
async function lever(x: Screen) {
  writeFileSync(`${data}/${HEADS_OFF}`, "");
  check("рубильник дошёл до страницы", await until(() => x.net.off));
  await until(() => x.heads.every((h) => h.end < Infinity), 12_000);
  const { length } = x.heads;
  await x.next(); // в конце очереди теперь песня, начала которой ещё нет
  await until(async () => (await x.look()).ahead > 16);
  await Bun.sleep(2500); // решают раз в секунду: за это время взяли бы
  check("рубильник повернули: новых начал не берут", x.heads.length === length, x.heads.slice(length));
}

try {
  const phone = { viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true };
  const [pc, , tv] = await Promise.all([
    screen("/pc", PORT + 1).then(async (x) => (await flips("/pc", x), x)),
    screen("/m", PORT + 2, phone).then(async (x) => (await flips("/m", x), pick("/m", x))),
    screen("/tv", PORT + 3),
  ]);
  check("/tv: впереди достаточно, а начал телевизор не берёт", (await until(async () => (await tv.look()).ahead > 16)) && !tv.heads.length, tv.heads); // prettier-ignore
  await lever(pc);
  check("ошибок на страницах нет", !errors.length, errors);
} catch (e) {
  check(e instanceof Error ? e.message : String(e), false);
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
