/** Страница хозяина. Нет ADMIN_KEY в окружении: страницы нет. Отдаёт только числа: войти отсюда в чужой вечер нельзя. */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Server, ServerWebSocket } from "bun";
import type { AdminData, Bars, Named } from "../shared.ts";
import type { Brain } from "./brain.ts";
import { signs } from "./health.ts";
import { journal } from "./journal.ts";
import { Limit, STUDIO } from "./limits.ts";
import type { Links } from "./links.ts";
import { pace, wholeNet } from "./machine.ts";
import { DAY, dayOf, HOUR, LISTENED, MINUTE, pulse, type Row, SPAN } from "./pulse.ts";
import type { Client, Rooms } from "./rooms.ts";
import type { SmsChat } from "./sms.ts";
import type { Voice } from "./voice.ts";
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
const TICK = 1000;

type World = {
  rooms: Rooms;
  voice: Voice;
  links: Links;
  brain: Brain;
  sms: SmsChat;
  /** Подписи песен */
  songs: { id: string; artist: string; title: string }[];
  page: string;
  started: number;
  crashed: boolean;
  sockets: () => number;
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
        return answer(204);
      }
      const page = word("page");
      if (path !== "/admin/links") return answer(404);
      const tag = Object.hasOwn(PLACES, page) ? make(page as Place, word("from"), word("campaign")) : null;
      if (!tag?.source) return answer(400);
      return answer(tags.save(tag, word("campaign")) ? 204 : 409);
    } catch (e) {
      journal.note("warn", "Ссылки", e);
      return answer(503);
    }
  }

  /** Убрать сообщение с экранов или выключить СМС-чат целиком */
  private async sms(req: Request) {
    const x = (await req.json().catch(() => null)) as { drop?: unknown; on?: unknown } | null;
    if (typeof x?.drop === "string") this.world.sms.drop(x.drop);
    else if (typeof x?.on === "boolean") this.world.sms.turn(x.on);
    else return new Response(null, { status: 400, headers: HEAD });
    return new Response(null, { status: 204, headers: HEAD });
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

  /** Вечера, где экран терял связь, и когда в последний раз */
  private rips = new Map<string, number>();
  torn(room: string) {
    this.rips.set(room, Date.now());
  }

  private vitals(census: Census) {
    const now = Date.now();
    for (const [room, at] of this.rips) if (at < now - 10 * MINUTE) this.rips.delete(room);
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
      limit: STUDIO.evenings,
      screens: census.tv + census.pc, // обрывы телефонов сюда не входят: у них просто гаснет экран
      refused: sum("full", 10),
      drops: sum("drop:screen", 10),
      torn: this.rips.size,
      broken: sum("broken", 10),
      voice: bad("voice"),
      brain: bad("brain"),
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

  async data(span: string | null): Promise<AdminData> {
    const { rooms, voice, links, brain, started } = this.world;
    const now = Date.now();
    const census = await rooms.census();
    const days = span === "month" ? 30 : span === "week" ? 7 : 1;
    const from = dayOf(now) - (days - 1) * DAY;
    // Одни сутки показываем по часам, дальше по дням
    const step = days === 1 ? HOUR : DAY;
    const rows = pulse.read(days === 1 ? SPAN.hour : SPAN.day, from);
    const daily = days === 1 ? pulse.read(SPAN.day, from) : rows;
    const total = (name: string) => daily.filter((r) => r.name === name).reduce((s, r) => s + r.sum, 0);
    const starts = Array.from({ length: Math.floor((now - from) / step) + 1 }, (_, i) => from + i * step);
    const at = new Map<string, Row>(rows.map((r) => [`${r.at} ${r.name}`, r]));
    /** Столбики: сумма за час или день. Пустые места тоже часть картины */
    const bars = (...names: string[]): Bars =>
      starts.map((t) => names.reduce((s, name) => s + (at.get(`${t} ${name}`)?.sum ?? 0), 0));
    /** Пик за час или день, null: сервер тогда не работал */
    const peak = (name: string) => starts.map((t) => at.get(`${t} ${name}`)?.max ?? null);
    const mean = (name: string) =>
      starts.map((t) => {
        const r = at.get(`${t} ${name}`);
        return r ? r.sum / r.n : null;
      });
    const top = (prefix: string) =>
      daily.reduce((map, r) => {
        if (r.name.startsWith(prefix))
          map.set(r.name.slice(prefix.length), (map.get(r.name.slice(prefix.length)) ?? 0) + r.sum);
        return map;
      }, new Map<string, number>());

    const [played, ordered, skipped, broken] = [top("song:"), top("order:"), top("skip:"), top("broken:")];
    const name = (id: string) =>
      id === "link" ? "Клипы гостей по ссылке" : (this.names.get(id) ?? "Песня, которой больше нет");
    const songs = [...new Set([...played.keys(), ...ordered.keys()])].map((id): AdminData["songs"][number] => ({
      name: name(id),
      played: played.get(id) ?? 0,
      ordered: ordered.get(id) ?? 0,
      skipped: skipped.get(id) ?? 0,
    }));
    const [games, done] = [top("game:"), top("done:")];
    const ways = (kind: string) =>
      ["open", "pair", "on", ...LISTENED.map(String)].map((x) => total(`way:${x}:${kind}`));
    const at0 = (key: string) => pulse.now.get(key) ?? null;
    const service = (key: string) => ({
      ok: total(`${key}:ok`),
      bad: total(`${key}:bad`),
      ms: at0(`${key}:ms`),
      streak: pulse.streak.get(key)?.bad ?? 0,
    });
    const why: Named[] = [...top("clip:why:")].sort((a, b) => b[1] - a[1]);
    const tours = [...top("tour:")];
    return {
      now,
      started,
      version: journal.version,
      signs: this.vitals(census),
      census,
      limit: STUDIO.evenings,
      sockets: this.world.sockets(),
      step,
      starts,
      land: bars("land:tv", "land:pc", "land:phone"),
      opened: bars("way:open:tv", "way:open:pc", "way:open:phone"),
      peak: peak("rooms"),
      evenings: Math.max(0, ...peak("evenings").map((x) => x ?? 0)),
      refused: total("full"),
      refusedDemo: total("full:demo"),
      landed: total("land:tv") + total("land:pc") + total("land:phone"),
      ways: { tv: ways("tv"), pc: ways("pc"), phone: ways("phone") },
      minutes: total("minutes"),
      songs,
      broken: [...broken]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([id, n]) => [name(id), n]),
      games: [...games].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ id, n, done: done.get(id) ?? 0 })),
      tour: tours.map(([key, n]) => [key, n]),
      asks: total("ask"),
      links: tags.report(from),
      machine: {
        cpu: at0("cpu"),
        memory: at0("memory"),
        own: at0("own"),
        disk: at0("disk"),
        free: at0("disk:free"),
        rate: at0("sent:rate"),
        lag: at0("lag"),
        answer: at0("answer"),
        whole: wholeNet(),
        sent: total("sent"),
        drops: total("drop:screen"),
        dropsRemote: total("drop:remote"),
        cpuLine: mean("cpu"),
        memoryLine: peak("memory"),
        rateLine: mean("sent:rate"),
        answerLine: mean("answer"),
        dropBars: bars("drop:screen"),
      },
      voice: { ...service("voice"), queue: voice.waiting },
      brain: { ...service("brain"), awake: brain.awake },
      sms: { ...this.world.sms.report(), sent: total("sms"), refused: total("sms:no") },
      clip: { ...service("clip"), queue: links.busy, why },
      saved: pulse.saved,
    };
  }
}
