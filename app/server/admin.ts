/** Страница хозяина. Нет ADMIN_KEY в окружении: страницы нет. Отдаёт только числа: войти отсюда в чужой вечер нельзя. */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Server, ServerWebSocket } from "bun";
import type { AdminData, AdminTrack, Song } from "../shared.ts";
import { FIRST, LATER_ARTISTS } from "./first.ts";
import type { Brain } from "./brain.ts";
import { type crew, lies } from "./llm.ts";
import * as gaps from "./gaps.ts";
import * as guests from "./guests.ts";
import { Homes, probe, signs } from "./health.ts";
import { makeIdle } from "./idle.ts";
import { journal } from "./journal.ts";
import { Limit, places } from "./limits.ts";
import type { Links } from "./links.ts";
import { pace, wholeNet } from "./machine.ts";
import { mirrors } from "./mirrors.ts";
import { online } from "./online.ts";
import { type Period, period, songDays } from "./period.ts";
import { DAY, MINUTE, pulse, SPAN } from "./pulse.ts";
import type { Client, Rooms } from "./rooms.ts";
import type { SmsChat } from "./sms.ts";
import { spanOf } from "./span.ts";
import * as studio from "./studio.ts";
import * as viewers from "./viewers.ts";
import type { Voice } from "./voice.ts";
import { stalled } from "./watch.ts";
import { tags } from "./tags.ts";
import { make, PLACES, type Place } from "../tags.ts";

type Census = Awaited<ReturnType<Rooms["census"]>>;

const SHORT = 16; // ключ короче не берём: его подберут
const LIVE = 30 * DAY;
const COOKIE = "admin";
const HEAD = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

/** Сравнение не выдаёт временем, сколько знаков угадали: оба ключа сначала становятся одной длины */
export function same(a: string, b: string) {
  const hash = (x: string) => createHash("sha256").update(x).digest();
  return timingSafeEqual(hash(a), hash(b));
}
const cookieOf = (req: Request) =>
  new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.get("cookie") ?? "")?.[1] ?? "";
/** В cookie лежит не ключ, а подпись со сроком. Сменили ключ: старые подписи умерли */
const sign = (key: string, until: number) => createHmac("sha256", key).update(`вход до ${until}`).digest("base64url");
export const ticket = (key: string, now = Date.now()) => `${now + LIVE}.${sign(key, now + LIVE)}`;
export function valid(key: string, cookie: string, now = Date.now()) {
  const [until = "", mark = ""] = cookie.split(".");
  return /^\d{13}$/.test(until) && Number(until) > now && same(mark, sign(key, Number(until)));
}

/** Открытая страница хозяина: что на ней выбрано и что она уже получила */
export type Owner = { cookie: string; span: string; q: string; level: string; sent: Map<string, string>; log: string };
const OWNERS = 20;
/** Карточки со своим периодом: /admin/ИМЯ и вся лента, /admin/ИМЯ/tape */
const CARDS = { gaps, guests, ways: viewers, studio };
const TICK = 1000;

type World = {
  rooms: Rooms;
  voice: Voice;
  links: Links;
  brain: Brain;
  /** Модели нейросети из настроек */
  models: ReturnType<typeof crew>;
  sms: SmsChat;
  /** Подписи песен */
  songs: Song[];
  page: string;
  started: number;
  crashed: boolean;
};

export class Admin {
  private tries = new Limit(5, 5 / 900);
  private names;

  constructor(
    private key: string | undefined,
    private world: World,
  ) {
    if (key && key.length < SHORT) {
      console.log(`ADMIN_KEY короче ${SHORT} знаков, страница хозяина выключена`);
      this.key = undefined;
    }
    this.names = new Map(world.songs.map((s) => [s.id, s.artist ? `${s.artist} — ${s.title}` : s.title]));
    setInterval(() => this.tries.sweep(), MINUTE).unref();
  }

  async handle(req: Request, url: URL, ip: string): Promise<Response> {
    const { key } = this;
    const path = url.pathname;
    const answer = (status: number, more = {}) => new Response(null, { status, headers: { ...HEAD, ...more } });
    if (!key) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
    if (path === "/admin" && (req.method === "GET" || req.method === "HEAD"))
      return new Response(Bun.file(this.world.page), {
        headers: { ...HEAD, "Content-Type": "text/html; charset=utf-8" },
      });
    const jar = (value: string, age: number) => ({
      "Set-Cookie": `${COOKIE}=${value}; Path=/admin; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`,
    });
    if (req.method === "POST") {
      const origin = req.headers.get("origin");
      if (!origin || !URL.canParse(origin) || new URL(origin).host !== req.headers.get("host")) return answer(403);
      if (path === "/admin/leave") return answer(204, jar("", 0));
      if (path.startsWith("/admin/links")) return valid(key, cookieOf(req)) ? this.links(req, path) : answer(401);
      if (path === "/admin/sms") return valid(key, cookieOf(req)) ? this.sms(req) : answer(401);
      if (path !== "/admin/enter") return answer(404);
      if (!this.tries.ok(ip)) {
        journal.note("warn", "Вход хозяина", "Слишком много попыток с одного адреса");
        return answer(429);
      }
      const said = (await req.text().catch(() => "")).slice(0, 500);
      if (!same(said.trim(), key)) {
        journal.note("warn", "Вход хозяина", "Неверный ключ");
        return answer(401);
      }
      this.tries.forget(ip);
      return answer(204, jar(ticket(key), LIVE / 1000));
    }
    if (req.method !== "GET") return answer(405);
    if (!valid(key, cookieOf(req))) return answer(401);
    if (path === "/admin/data") return Response.json(await this.data(url.searchParams.get("span")), { headers: HEAD });
    if (path === "/admin/music") {
      // Тяжёлый каталог нужен только при открытии списка. Не возим его в ежесекундных обновлениях.
      const id = url.searchParams.get("track");
      if (id === null) {
        const catalog = this.world.songs.map(({ id, artist, title, adult, clip, dull }): AdminTrack => ({
          id,
          artist,
          title,
          adult: !!adult,
          cover: adult ? "" : clip,
          first: FIRST.includes(id),
          delayed: LATER_ARTISTS.has(artist) || !!dull,
        }));
        return Response.json(catalog, { headers: HEAD });
      }
      if (id !== "link" && !this.names.has(id)) return answer(404);
      const { from, to } = spanOf(url.searchParams.get("span"), Date.now());
      const rows = pulse.read(SPAN.day, from, ["song:" + id, "skip:" + id, "lessonSkip:" + id], to);
      return Response.json(songDays(rows, id), { headers: HEAD });
    }
    if (path === "/admin/online") {
      const [step, since] = ["step", "since"].map((x) => Number(url.searchParams.get(x)) || 0) as [number, number];
      const list = online(pulse, step, since, Date.now());
      return list ? Response.json(list, { headers: HEAD }) : answer(400);
    }
    const [, name, whole] = /^\/admin\/(gaps|guests|ways|studio)(\/tape)?$/.exec(path) ?? [];
    if (name) {
      const card = CARDS[name as keyof typeof CARDS][whole ? "tape" : "answer"](url.searchParams, pulse, Date.now());
      return card ? Response.json(card, { headers: HEAD }) : answer(400);
    }
    if (path === "/admin/journal") {
      const q = (url.searchParams.get("q") ?? "").slice(0, 100);
      return Response.json(journal.list({ q, level: url.searchParams.get("level") ?? "" }), { headers: HEAD });
    }
    return answer(404);
  }

  /** Завести ссылку с меткой или убрать её из списка */
  private async links(req: Request, path: string) {
    const answer = (status: number) => new Response(null, { status, headers: HEAD });
    const x = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const word = (key: string) => (typeof x?.[key] === "string" ? x[key].slice(0, 300) : "");
    try {
      if (path === "/admin/links/drop") {
        tags.drop(word("tag"));
        this.done.clear();
        return answer(204);
      }
      const page = word("page");
      if (path !== "/admin/links") return answer(404);
      const tag = Object.hasOwn(PLACES, page) ? make(page as Place, word("from"), word("campaign")) : null;
      if (!tag?.source) return answer(400);
      const saved = tags.save(tag, word("campaign"));
      this.done.clear(); // список ссылок виден и в прошлых сутках
      return answer(saved ? 204 : 409);
    } catch (e) {
      journal.note("warn", "Ссылки", e);
      return answer(503);
    }
  }

  /** Убрать сообщение с экранов, пустить непрошедшее, отметить звёздочкой, написать самому или выключить СМС-чат целиком */
  private async sms(req: Request) {
    const x = (await req.json().catch(() => null)) as Record<
      "drop" | "pass" | "star" | "keep" | "say" | "on",
      unknown
    > | null;
    const { sms } = this.world;
    const answer = (status: number) => new Response(null, { status, headers: HEAD });
    if (typeof x?.say === "string") return answer(sms.say(x.say) ? 204 : 409);
    if (typeof x?.star === "string") return answer(sms.star(x.star, x.keep === true) ? 204 : 409);
    if (typeof x?.pass === "string") return answer(sms.pass(x.pass) ? 204 : 409);
    if (typeof x?.drop === "string") sms.drop(x.drop);
    else if (typeof x?.on === "boolean") sms.turn(x.on);
    else return answer(400);
    return answer(204);
  }

  // Живая связь: раз в секунду страница получает только то, что изменилось

  private owners = new Set<ServerWebSocket<Client>>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** Пускаем с той же cookie, что и к числам, и только со своей страницы */
  connect(req: Request, server: Server<Client>, ip: string): Response | undefined {
    const no = (status: number) => new Response(null, { status, headers: HEAD });
    if (!this.key) return no(404);
    const origin = req.headers.get("origin") ?? "";
    if (!URL.canParse(origin) || new URL(origin).host !== req.headers.get("host")) return no(403);
    const cookie = cookieOf(req);
    if (!valid(this.key, cookie)) return no(401);
    if (this.owners.size >= OWNERS) return no(429);
    const owner: Owner = { cookie, span: "day", q: "", level: "", sent: new Map(), log: "" };
    const id = crypto.randomUUID();
    return server.upgrade(req, { data: { id, me: id, ip, room: "", tv: false, kind: "pc", owner } })
      ? undefined
      : no(400);
  }
  open(ws: ServerWebSocket<Client>) {
    this.owners.add(ws);
    pace.live = true;
    this.timer ??= setTimeout(this.tick, TICK);
  }
  close(ws: ServerWebSocket<Client>) {
    this.owners.delete(ws);
    if (this.owners.size) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    pace.live = false;
  }
  /** Хозяин выбрал другой срок или ищет в журнале */
  hear(ws: ServerWebSocket<Client>, text: string) {
    const { owner } = ws.data;
    if (!owner) return;
    try {
      const m = JSON.parse(text) as Record<string, unknown> | null;
      const word = (key: string) => (typeof m?.[key] === "string" ? m[key].slice(0, 100) : "");
      const span = word("span");
      if (span !== owner.span) owner.sent.clear();
      Object.assign(owner, { span, q: word("q"), level: word("level") });
    } catch {
      return;
    }
    void this.tell([ws]);
  }
  private tick = async () => {
    const since = performance.now();
    await this.tell([...this.owners]);
    // Месяц считать дольше, чем сутки: страница не должна отнимать у эфира больше двадцатой части времени
    if (this.owners.size) this.timer = setTimeout(this.tick, Math.max(TICK, (performance.now() - since) * 20));
    else this.timer = undefined;
  };
  private async tell(list: ServerWebSocket<Client>[]) {
    const ready = new Map<string, [string, string][]>();
    for (const ws of list)
      try {
        const owner = ws.data.owner!;
        if (!valid(this.key!, owner.cookie)) {
          ws.close(4401, "вход устарел");
          continue;
        }
        if (ws.getBufferedAmount() > 1e6) continue; // канал не успевает, подождём
        const { span } = owner;
        if (!ready.has(span))
          ready.set(
            span,
            Object.entries(await this.data(span)).map(([k, v]) => [k, JSON.stringify(v)]),
          );
        if (span !== owner.span || ws.readyState !== WebSocket.OPEN) continue; // пока считали, выбрали другое
        const parts = ready.get(span)!.filter(([k, v]) => owner.sent.get(k) !== v);
        for (const [k, v] of parts) owner.sent.set(k, v);
        const log = JSON.stringify([journal.turn, owner.q, owner.level]);
        if (log !== owner.log) parts.push(["journal", JSON.stringify(journal.list(owner))]);
        owner.log = log;
        parts.push(["span", JSON.stringify(span)]);
        ws.send(`{${parts.map(([k, v]) => `"${k}":${v}`).join()}}`);
      } catch (e) {
        console.log("Страница хозяина не обновилась:", e instanceof Error ? e.message : e);
      }
  }

  /** Вечера, где экран терял связь */
  private rips = new Homes();
  torn(room: string) {
    this.rips.add(room);
  }

  private idle = makeIdle(pulse);
  private vitals(census: Census) {
    const now = Date.now();
    const recent = pulse.read(SPAN.minute, now - 15 * MINUTE);
    const sum = (name: string, minutes: number) =>
      recent.filter((r) => r.name === name && r.at >= now - minutes * MINUTE).reduce((s, r) => s + r.sum, 0);
    const mean = (name: string, minutes: number) => {
      const list = recent.filter((r) => r.name === name && r.at >= now - minutes * MINUTE);
      return (
        list.reduce((s, r) => s + r.sum, 0) /
        Math.max(
          1,
          list.reduce((s, r) => s + r.n, 0),
        )
      );
    };
    const bad = (name: string) => pulse.streak.get(name)?.bad ?? 0;
    const at = (name: string) => pulse.now.get(name) ?? 0;
    return signs({
      rooms: census.taken,
      limit: places(mirrors.share),
      screens: census.tv + census.pc, // обрывы телефонов сюда не входят: у них просто гаснет экран
      refused: sum("full", 10),
      drops: sum("drop:screen", 10),
      torn: this.rips.size,
      broken: sum("broken", 10),
      failed: stalled.size,
      idle: this.idle(this.world.started, journal.version),
      voice: bad("voice"),
      brain: bad("brain"),
      models: this.world.models.map((m) => ({ ...m, down: lies(m.name) })),
      brainLimit: sum("brain:limit", 10),
      clip: bad("clip"),
      robot: this.world.links.robots,
      memory: at("memory"),
      own: at("own:share"),
      disk: at("disk"),
      cpu: mean("cpu", 5),
      lag: at("lag"),
      errors: sum("log:error", 15),
      crashed: this.world.crashed && now - this.world.started < 15 * MINUTE,
      trouble: pulse.trouble,
    });
  }

  /** Прошлые сутки почти не меняются: разве что вчерашний вечер включат сегодня, шаг ляжет на час, когда его открыли.
   *  Поэтому пересчитываем их раз в минуту, а не каждую секунду */
  private done = new Map<string, { at: number; period: Period }>();
  private period(asked: string | null, now: number) {
    const span = spanOf(asked, now);
    const old = this.done.get(span.span);
    if (span.past && old && now - old.at < MINUTE) return old.period;
    const name = (id: string) =>
      id === "link" ? "Песни по ссылкам гостей" : (this.names.get(id) ?? "Песня, которой больше нет");
    const fresh = period(pulse, tags, span, now, name);
    if (this.done.size > 40) this.done.clear();
    if (span.past) this.done.set(span.span, { at: now, period: fresh });
    return fresh;
  }

  async data(span: string | null): Promise<AdminData> {
    const { rooms, voice, links, brain, started } = this.world;
    const now = Date.now();
    const census = await rooms.census();
    const p = this.period(span, now);
    // Сначала те, что в настройках, потом прежние, если в эти дни их ещё спрашивали
    const asked = new Map(p.brain.models.map((m) => [m.name, m]));
    const crew = this.world.models.filter((m) => !p.view.past || asked.has(m.name));
    const none = { ok: 0, bad: 0, ms: null, streak: 0 };
    const models = [
      ...crew.map(({ name, roles }) => ({ ...none, ...asked.get(name), name, roles })),
      ...p.brain.models.filter((m) => !crew.some((x) => x.name === m.name)).map((m) => ({ ...m, roles: [] })),
    ];
    return {
      ...p,
      now,
      started,
      version: journal.version,
      signs: this.vitals(census),
      probe: probe(this.world.songs, now),
      census,
      limit: places(mirrors.share),
      mirrors: mirrors.report(),
      machine: { ...p.machine, whole: wholeNet() },
      voice: { ...p.voice, queue: voice.waiting },
      brain: { ...p.brain, models, awake: brain.awake },
      sms: this.world.sms.report(),
      clip: { ...p.clip, queue: links.busy },
      saved: pulse.saved,
    };
  }
}
