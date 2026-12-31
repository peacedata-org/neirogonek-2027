/** Сайт эфира. Телевизор открывает «/», телефон по коду с экрана попадает на «/p». */
import { loadAd } from "./ad.ts";
import { ROOT } from "./root.ts";
import { song, tune } from "./tune.ts";
import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { DAY } from "../day.ts";
import { type Entry, type FromServer, MOSCOW, type Song } from "../shared.ts";
import { TILES } from "../tiles.ts";
import { Admin } from "./admin.ts";
import { beat } from "./beat.ts";
import { Brain } from "./brain.ts";
import { crew, patrol } from "./llm.ts";
import { isBot, kindOf } from "./device.ts";
import { watchPlaces, where } from "./geo.ts";
import { Gate, grumble, GRUMBLES, REST } from "./gate.ts";
import { makeFresh } from "./fresh.ts";
import { HELLOS, opener } from "./hello.ts";
import { journal, placeOf } from "./journal.ts";
import { library } from "./library.ts";
import { borrowFrom, cleanLink, Links, type Report } from "./links.ts";
import { Fail } from "./errors.ts";
import { address, LIMITS, SOCKETS } from "./limits.ts";
import { Stopwatch } from "./machine.ts";
import { pulse } from "./pulse.ts";
import { mirrors } from "./mirrors.ts";
import { type Client, Rooms } from "./rooms.ts";
import { Midnight } from "./midnight.ts";
import { trueZone } from "./parts/midnight-plan.ts";
import { SEO } from "./seo.ts";
import { shelve } from "./shelf.ts";
import { keep } from "./sentry.ts";
import { moderator } from "./moderator.ts";
import { sift } from "./skips.ts";
import { SmsChat } from "./sms.ts";
import { wrap } from "./gift.ts";
import { dress, songUrl } from "./song-link.ts";
import { GIFT } from "../tags.ts";
import { listed } from "./taste.ts";
import { dressTips, PAYS, ways } from "./tips.ts";
import { Trivia } from "./trivia.ts";
import { Voice } from "./voice.ts";

const DATA = process.env.SHOW_DATA ?? `${ROOT}/../data`;
const DIST = process.env.SHOW_DIST ?? `${ROOT}/dist`;
const PORT = Number(process.env.SHOW_PORT ?? 2028);

// При запуске и раз в сутки: по дате файла на полке видно, когда он был в эфире в последний раз
const shelf = () => shelve(`${DIST}/assets`, `${DATA}/assets`);
shelf();
setInterval(shelf, DAY).unref();
opener.ready = existsSync(`${DATA}/opener.mp4`);
const { songs, quiz } = await library(DATA);
const list = songs.map(listed);
const byClip = new Map(songs.map((s) => [s.clip, s]));
const secrets = Bun.file(`${DATA}/.env`);
const env = Object.fromEntries(
  ((await secrets.exists()) ? await secrets.text() : "")
    .split("\n")
    .filter((l) => l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);
const voice = new Voice(`${DATA}/voice`);
/** HELPER_URL стоит на сервере и ведёт на домашний компьютер, SHOW_LENDS=1 на самом компьютере */
const helper = process.env.HELPER_URL;
const links = new Links(`${DATA}/links`, undefined, undefined, undefined, helper ? borrowFrom(helper) : undefined);
const brain = new Brain(env);
const sms = new SmsChat(`${DATA}/sms.json`, moderator(env));
const rooms = new Rooms(
  songs,
  quiz,
  `${DATA}/rooms`,
  brain,
  voice,
  links,
  new Trivia(`${DATA}/show.db`),
  new Midnight(DATA),
  sms,
);
rooms.ad = loadAd(DATA);
const { crashed } = keep(DATA, rooms);
sift(songs, pulse);
setInterval(() => sift(songs, pulse), DAY).unref();
watchPlaces(DATA);
mirrors.watch(`${DATA}/mirrors.json`, songs, rooms.taken, rooms.remind);
patrol(env);
const answers = new Stopwatch("answer");
const gate = new Gate(rooms.find);
setInterval(() => gate.sweep(), 60_000).unref();
/** Озвучиваем меню заранее, чтобы отвечал сразу. Голос просыпается дольше сайта, поэтому ждём его. */
async function warmUp(tries = 40) {
  if (await voice.say(TILES[0]!.line)) {
    for (const t of TILES) await voice.say(t.line);
    for (const line of HELLOS) await voice.say(line);
    for (const line of Object.values(GRUMBLES).flat()) await voice.say(line);
  } else if (tries) setTimeout(warmUp, 5000, tries - 1);
}
void warmUp();

/** Адрес в домашней сети: только настоящие сетевые карты, без VPN и докера. */
function homeIp() {
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    const ip = addresses?.find((x) => x.family === "IPv4" && !x.internal);
    if (ip && existsSync(`/sys/class/net/${name}/device`)) return ip.address;
  }
  return "127.0.0.1";
}

const NO_STORE = { "Cache-Control": "no-store" };
const fail = (status: number) => new Response(null, { status, headers: NO_STORE });
/** Чужой код на наших страницах не запустится, даже если в разметку однажды просочится текст гостя. Яндексу место нужно для Метрики */
const GUARD =
  "script-src 'self' https://mc.yandex.ru https://mc.yandex.com https://yastatic.net; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";
/** Из страниц в поиске нужны только лендинг и справка */
const page = (name: string, body: BodyInit = Bun.file(`${DIST}/${name}.html`)) =>
  new Response(body, {
    headers: {
      "Cache-Control": "no-cache",
      "Content-Type": "text/html;charset=utf-8",
      "Content-Security-Policy": GUARD,
      ...(name === "hello" || name === "help" || name === "privacy" ? {} : { "X-Robots-Tag": "noindex" }),
    },
  });
const cardOf = (clip: string) => `${DATA}/cards/${clip}.jpg`;
const giftPage = async () => page("hello", wrap(await Bun.file(`${DIST}/hello.html`).text()));
/** Эфир по ссылке на песню */
const songPage = async (name: string, song: Song) =>
  page(name, dress(await Bun.file(`${DIST}/${name}.html`).text(), song, existsSync(cardOf(song.clip))));

async function tips(thanks: boolean) {
  const found = ways(
    await Bun.file(`${DATA}/tips.txt`)
      .text()
      .catch(() => ""),
  );
  if (!found.wallet)
    return new Response(null, {
      status: 302,
      headers: { ...NO_STORE, Location: found.link ?? "/", "X-Robots-Tag": "noindex" },
    });
  const r = page("tips", dressTips(await Bun.file(`${DIST}/tips.html`).text(), found, thanks));
  r.headers.set("Content-Security-Policy", GUARD.replace("form-action 'self'", `$& ${PAYS}`));
  return r;
}

const video = (path: string, range: string | null, skew: boolean) => ranged(Bun.file(path), range, "video/mp4", skew);
/** skew: тело шлём с самого начала файла, хотя в заголовках всё как просили. Зачем, сказано у skewed в web/ahead.ts */
function ranged(file: Blob, range: string | null, type: string, skew: boolean) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range ?? "");
  const headers = { "Cache-Control": "private, max-age=86400", "Content-Type": type, "Accept-Ranges": "bytes" };
  if (!m || (!m[1] && !m[2])) return new Response(file, { headers });
  const start = m[1] ? Number(m[1]) : Math.max(0, file.size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), file.size - 1) : file.size - 1;
  if (start > end) return fail(416);
  return new Response(file.slice(skew ? 0 : start, end + 1), {
    status: 206,
    headers: { ...headers, ...(skew ? NO_STORE : {}), "Content-Range": `bytes ${start}-${end}/${file.size}` },
  });
}

const fresh = makeFresh(DIST, DATA);
pulse.page(fresh.mark, journal.version);
const ping = (more: object = {}) => JSON.stringify({ type: "ping", now: Date.now(), ...more } satisfies FromServer);
const sockets = new Map<string, number>();
let connected = 0;
const admin = new Admin(process.env.ADMIN_KEY, {
  rooms,
  voice,
  links,
  brain,
  models: crew(env),
  sms,
  crashed,
  songs,
  page: `${DIST}/admin.html`,
  started: Date.now(),
});

/** Лендинг на главной, эфир для компьютера и для телевизора, пульт, весь вечер на одном телефоне.
 *  Короткие старые адреса тоже живы */
const PAGES: Record<string, string | undefined> = {
  "/": "hello",
  "/pc": "index",
  "/tv": "index",
  "/remote": "p",
  "/m": "p",
  "/p": "p",
  "/help": "help",
  "/privacy": "privacy",
};

/** Открыли по домашней сети */
const near = (host: string) =>
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(host);
/** Пояс телевизора. Браузер скрыл его: дома верим этому компьютеру, на публичном сайте берём Москву */
function clockAt(said: string | null, clock: number, host: string) {
  if (said && Math.abs(Number(said)) <= 14 * 60) return trueZone(Number(said), clock || Date.now(), Date.now());
  return near(host) ? -new Date().getTimezoneOffset() : MOSCOW;
}

/** Продолжить вечер по коду и паролю. На ошибки ворчит Аркадий */
async function enter(req: Request, ip: string) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const part = (key: string, max: number) => {
    const x = body?.[key];
    return typeof x === "string" ? x.slice(0, max) : "";
  };
  const got = gate.enter(ip, part("me", 32), part("code", 6), part("pin", 4));
  if (got.room !== null) return Response.json({ room: got.room } satisfies Entry, { headers: NO_STORE });
  const say = grumble(got.left, got.wait === REST);
  const voiced = voice.ready(say);
  if (!voiced) void voice.say(say); // к следующему разу успеет
  const answer: Entry = { room: null, say, voice: voiced, left: got.left, minutes: Math.ceil(got.wait / 60_000) };
  return Response.json(answer, { headers: NO_STORE });
}

/** Скачать клип для сервера: дома площадки сговорчивее. Заголовок отсекает чужие страницы в браузере */
async function lend(req: Request, server: Bun.Server<Client>) {
  if (req.headers.get("x-lend") !== "1") return fail(403);
  const link = cleanLink((await req.text()).slice(0, 500));
  if (!link) return fail(400);
  server.timeout(req, 0); // качаем до нескольких минут и всё это время молчим
  // Длинный ролик одним ответом не дождаться: сразу говорим, что он длинный, а потом отвечаем раз в минуту.
  // Название гость тоже ждёт раньше самого клипа, его отдаём тому, кто умеет принять (X-Title)
  type News = { long: boolean; title?: string };
  let tell = (_: News) => {};
  const early = new Promise<News>((ok) => (tell = ok));
  let news: News = { long: false };
  const again = req.headers.has("x-again");
  if (again) setTimeout(() => tell(news), 60_000);
  const hear: Report = (stage, title) => {
    news = { long: news.long || stage === "long", title };
    if (!again && (news.long || (title && req.headers.has("x-title")))) tell(news);
  };
  // Ответили или сервер повесил трубку: дальше ролик ждёт только тот, кто спросит снова
  const gone = new AbortController();
  req.signal.addEventListener("abort", () => gone.abort());
  try {
    const got = await Promise.race([links.add(link, hear, gone.signal).then((song) => ({ song })), early]);
    return Response.json(got, { headers: NO_STORE });
  } catch (e) {
    const { kind, detail } = e instanceof Fail ? e : new Fail("other", String(e));
    return Response.json({ why: kind, detail }, { headers: NO_STORE });
  } finally {
    gone.abort();
  }
}

function live(req: Request, url: URL, server: Bun.Server<Client>, ip: string) {
  if (connected >= SOCKETS.total || (sockets.get(ip) ?? 0) >= SOCKETS.perAddress) return fail(429);
  const host = req.headers.get("host") ?? "";
  const origin = req.headers.get("origin");
  const room = url.searchParams.get("room") ?? "";
  // Чужой сайт не должен управлять эфиром из браузера гостя
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== host)) return fail(403);
  if (!/^[\w-]{16}$/.test(room)) return fail(400);
  const home = /^(localhost|127\.)/.test(host) ? `${homeIp()}:${PORT}` : undefined;
  const id = crypto.randomUUID();
  const me = url.searchParams.get("me") ?? "";
  const tv = url.searchParams.get("as") === "tv";
  const previous = url.searchParams.get("previous") ?? "";
  const agent = req.headers.get("user-agent") ?? "";
  const via = url.searchParams.get("via") ?? "";
  const kind = kindOf(agent, via, url.searchParams.has("touch"));
  const demo = url.searchParams.has("demo");
  const robot = url.searchParams.has("robot") || isBot(agent);
  const raw = url.searchParams.get("tag");
  const ago = Number(url.searchParams.get("ago") ?? NaN);
  const zone = tv ? clockAt(url.searchParams.get("zone"), Number(url.searchParams.get("clock")), host) : undefined;
  return server.upgrade(req, {
    data: {
      id,
      me: /^[\w-]{16}$/.test(me) ? me : id,
      ip,
      room,
      tv,
      legacyMenu: tv && !url.searchParams.has("frames"),
      noCollect: tv && !url.searchParams.has("collect"),
      noAds: tv && !url.searchParams.has("ads"),
      noPotter: !url.searchParams.has("potter"),
      potterLast: url.searchParams.get("potter") === "",
      previous: tv && !demo && /^[\w-]{16}$/.test(previous) ? previous : undefined,
      zone,
      home,
      demo,
      // Страница, открытая до обновления, про СМС-чат не знает
      sms: tv && url.searchParams.has("sms"),
      screen: (tv && /^[a-z]{16}$/.exec(url.searchParams.get("screen") ?? "")?.[0]) || undefined,
      mark: (tv && /^\w{1,16}$/.exec(url.searchParams.get("mark") ?? "")?.[0]) || undefined,
      full: tv && url.searchParams.has("full") ? url.searchParams.get("full") === "1" : undefined,
      kind,
      solo: via === "m",
      // Страница, открытая до обновления, про inside молчит. Почти все такие пульты нарисованы на лендинге
      inside: !tv && demo && url.searchParams.get("inside") !== "0",
      told: url.searchParams.has("told"),
      robot,
      // Не запоминаем, а спрашиваем каждый раз: сразу после запуска экраны уже вернулись, а база ещё читается
      get place() {
        return tv && !demo && !robot ? where(ip) : null;
      },
      tag: raw && ago >= 0 ? { raw, ago } : undefined,
    },
  })
    ? undefined
    : fail(400);
}

const server = Bun.serve<Client>({
  hostname: "0.0.0.0",
  port: PORT,
  maxRequestBodySize: 10_000, // нам шлют только коды, вести и ссылки
  idleTimeout: 120, // клип на паузе или с полным буфером молчит подолгу
  fetch(req, srv) {
    const since = performance.now();
    queueMicrotask(() => answers.add(performance.now() - since)); // сработает сразу после ответа
    const url = new URL(req.url);
    const path = url.pathname;
    const skew = url.searchParams.get("skew") === "1";
    const ip = address(srv.requestIP(req)?.address ?? "", req.headers.get("x-forwarded-for"));
    if (!LIMITS.http.ok(ip)) return fail(429);
    if (path === "/evening" && req.method === "POST") return enter(req, ip);
    if (path === "/beat" && req.method === "POST") return beat(req, ip, byClip);
    if (path === "/admin/live") return admin.connect(req, srv, ip);
    if (path === "/admin" || path.startsWith("/admin/")) return admin.handle(req, url, ip);
    if (path === "/lend" && req.method === "POST" && process.env.SHOW_LENDS === "1") return lend(req, srv);
    if (req.method !== "GET" && req.method !== "HEAD") return fail(405);
    const name = PAGES[path];
    const asked = /^(index|p)$/.test(name ?? "") && byClip.get(url.searchParams.get("s") ?? "");
    if (name) return asked ? songPage(name, asked) : page(name);
    if (path === GIFT) return giftPage();
    if (path === "/tips") return tips(url.searchParams.has("spasibo"));
    const link = /^\/s\/([\w-]{11})\/?$/.exec(path);
    if (link) {
      // Песню убрали из эфира: открываем сайт как обычно
      const to = byClip.has(link[1]!)
        ? songUrl(kindOf(req.headers.get("user-agent") ?? ""), link[1]!, url.search)
        : `/${url.search}`;
      return new Response(null, { status: 302, headers: { ...NO_STORE, Location: to } });
    }
    if (path.startsWith("/swap/")) return fresh.gives(path) ? page("index") : fail(404);
    // Привыкли к адресам с .html или со слешем на конце. Якорь браузер донесёт сам
    if (path === "/help.html" || path === "/help/")
      return new Response(null, { status: 301, headers: { Location: `/help${url.search}` } });
    if (path === `${GIFT}/`) return new Response(null, { status: 301, headers: { Location: GIFT + url.search } });
    if (path === "/hello") return new Response(null, { status: 301, headers: { Location: `/${url.search}` } });
    const seo = SEO[path];
    if (seo) return new Response(seo.body, { headers: { "Content-Type": seo.type, "Cache-Control": "no-cache" } });
    // /og.jpg: прежний адрес картинки, его помнят мессенджеры и поиск
    if (path === "/gift.jpg" || path === "/og.jpg") return new Response(Bun.file(`${ROOT}/web/hello/gift.jpg`));
    // Продолжить вечер без кода: дома сразу, на сайте только подсказка, что эфир уже был
    if (path === "/evening") {
      const id = url.searchParams.get("room");
      if (id) return Response.json({ room: rooms.has(id) ? id : null }, { headers: NO_STORE });
      const home = near(req.headers.get("host") ?? "") && !req.headers.has("x-forwarded-for");
      return Response.json({ room: home ? rooms.latest() : null, seen: rooms.seen(ip) }, { headers: NO_STORE });
    }
    if (path === "/live") return live(req, url, srv, ip);
    if (path === "/songs") return Response.json(list, { headers: { ...NO_STORE, "X-Robots-Tag": "noindex" } });
    if (/^\/assets\/[\w.-]+$/.test(path)) {
      const from = [DIST, DATA].find((dir) => existsSync(dir + path));
      if (!from) return fail(404);
      return new Response(Bun.file(from + path), {
        headers: { "Cache-Control": "public, max-age=31536000, immutable" },
      });
    }
    const art = /^\/art\/([\w-]+\.webp)$/.exec(path);
    if (art) {
      const file = `${ROOT}/web/art/${art[1]}`;
      if (!existsSync(file)) return fail(404);
      return new Response(Bun.file(file), { headers: { "Cache-Control": "public, max-age=86400" } });
    }
    // Картинка для карточки плеера: рисунок игры или обложка песни. У новой песни её ещё нет: тогда фирменная
    const cover = /^\/cover\/([a-z]{2,10}|[\w-]{11})$/.exec(path);
    if (cover) {
      const drawn = `${ROOT}/web/cover`;
      const file = [`${drawn}/${cover[1]}.jpg`, `${DATA}/covers/${cover[1]}.jpg`].find((f) => existsSync(f));
      return new Response(Bun.file(file ?? `${drawn}/brand.jpg`), {
        headers: { "Cache-Control": `public, max-age=${file ? 86400 : 600}`, "X-Robots-Tag": "noindex" },
      });
    }
    const card = /^\/card\/([\w-]{11})$/.exec(path);
    if (card) {
      if (!existsSync(cardOf(card[1]!))) return fail(404);
      return new Response(Bun.file(cardOf(card[1]!)), {
        headers: { "Cache-Control": "public, max-age=86400", "X-Robots-Tag": "noindex" },
      });
    }
    const said = /^\/voice\/([0-9a-f]{16})$/.exec(path);
    if (said) {
      const file = voice.file(said[1]!);
      if (!existsSync(file)) return fail(404);
      return ranged(Bun.file(file), req.headers.get("range"), "audio/mpeg", skew);
    }
    if (path === "/clip/opener")
      return opener.ready ? video(`${DATA}/opener.mp4`, req.headers.get("range"), skew) : fail(404);
    const toon = /^\/clip\/toon\.(\w+)$/.exec(path);
    if (toon) {
      const file = `${ROOT}/web/guide/${toon[1]}.mp4`;
      return existsSync(file) ? video(file, req.headers.get("range"), skew) : fail(404);
    }
    const hum = /^\/tune\/([\w-]{11})(?:\/(\d{1,5}))?$/.exec(path);
    if (hum) {
      const own = `${DATA}/clips/${hum[1]}.mp4`;
      const from = existsSync(own) ? own : links.file(hum[1]!, "ready.mp4");
      if (!from || !existsSync(from)) return fail(404);
      if (!hum[2])
        return song(from).then((x) => (x ? ranged(x, req.headers.get("range"), "audio/mp4", skew) : fail(503)));
      const headers = { "Content-Type": "audio/mp4", "Cache-Control": "private, max-age=3600" };
      return tune(from, Number(hum[2])).then((audio) => (audio ? new Response(audio, { headers }) : fail(503)));
    }
    const m = /^\/(clip|words)\/([\w-]{11})$/.exec(path);
    const ours = m && (m[1] === "clip" ? `${DATA}/clips/${m[2]}.mp4` : `${DATA}/karaoke/${m[2]}.json`);
    const file = ours && !existsSync(ours) ? links.file(m[2]!, m[1] === "clip" ? "ready.mp4" : "words.json") : ours;
    if (!m || !file || !existsSync(file)) return fail(404);
    return m[1] === "clip"
      ? video(file, req.headers.get("range"), skew)
      : new Response(Bun.file(file), { headers: NO_STORE });
  },
  error(e) {
    console.log("Запрос не обработан:", e);
    journal.note("error", "Сервер", e, placeOf(e));
    return fail(500);
  },
  websocket: {
    maxPayloadLength: 10_000,
    // Экран открылся и не читает: копить ему мегабайты незачем, вернётся сам
    backpressureLimit: 1_000_000,
    closeOnBackpressureLimit: true,
    idleTimeout: 20,
    open(ws) {
      if (ws.data.owner) return admin.open(ws);
      connected++;
      sockets.set(ws.data.ip, (sockets.get(ws.data.ip) ?? 0) + 1);
      ws.subscribe("all");
      ws.send(ping({ pages: fresh.pages() })); // часы нужны телевизору сразу
      if (ws.data.sms) {
        ws.subscribe("sms");
        ws.send(JSON.stringify(sms.air()));
      }
      void rooms.open(ws);
    },
    close(ws, code) {
      if (ws.data.owner) return admin.close(ws);
      connected--;
      // Страницу закрыли сами: 1001 или 1005. Всё остальное это обрыв
      const { tv, demo, solo, robot } = ws.data;
      // Телефон с эфиром обрывается, когда гаснет его экран. Это не беда сети, и связей у него две, считаем одну
      if (code === 1006 && !demo && !robot && (tv || !solo)) pulse.count(tv && !solo ? "drop:screen" : "drop:remote");
      if (code === 1006 && !demo && !robot && tv && !solo) {
        admin.torn(ws.data.room);
        pulse.placed("drop", ws.data.place);
      }
      const left = (sockets.get(ws.data.ip) ?? 1) - 1;
      if (left > 0) sockets.set(ws.data.ip, left);
      else sockets.delete(ws.data.ip);
      void rooms.close(ws);
    },
    message(ws, text) {
      const since = performance.now();
      if (ws.data.owner) {
        if (LIMITS.messages.ok(ws.data.id)) admin.hear(ws, String(text));
        return;
      }
      if (!LIMITS.messages.ok(ws.data.id)) return ws.close(1008, "слишком часто");
      if (!LIMITS.crowd.ok(ws.data.ip) || !LIMITS.evening.ok(ws.data.room)) return;
      void rooms.message(ws, String(text)).then(() => answers.add(performance.now() - since));
    },
  },
});
setInterval(() => server.publish("all", ping()), 4000);
fresh.watch(() => server.publish("all", ping({ pages: fresh.pages() })));
sms.tell = (news) => void server.publish("sms", JSON.stringify(news));

console.log(
  `Песен в эфире: ${songs.length}\nНа этом компьютере: http://localhost:${PORT}/pc\nНа телевизоре:      http://${homeIp()}:${PORT}/tv\nОстановить: Ctrl+C`,
);
process.on("SIGINT", () => {
  console.log("\nЭфир окончен");
  process.exit();
});
