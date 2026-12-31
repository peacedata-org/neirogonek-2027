/** Зеркала: ещё машины с теми же клипами, на случай когда гостей больше, чем тянет канал главного сервера.
 *  Уходят туда только клипы: комнаты, страницы и голос остаются здесь. Кому откуда качать, экран узнаёт из состояния вечера.
 *  Список лежит в data/mirrors.json, пишет его deploy/mirror.sh. Нет файла: зеркал нет, всё как без них. */
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import type { AdminData, View } from "../shared.ts";
import { journal } from "./journal.ts";

/** host: имя или адрес машины. mbit: сколько ей можно отдавать. on: хозяин не выключил */
export type Machine = { name: string; host: string; mbit: number; on: boolean };
/** from: с какого числа вечеров делим клипы. 0: всегда, для репетиции. Меньше CALM от него: снова всё отдаёт главный сервер */
export type Plan = { from: number; list: Machine[] };

const FROM = 100;
/** Около порога гости приходят и уходят. С одним числом экраны прыгали бы туда-сюда каждые пять секунд */
const CALM = 0.8;
const NONE: Plan = { from: FROM, list: [] };
/** Канал главного сервера, замер 24 декабря: 260–300 Мбит/с. По нему его доля */
const OWN = Number(process.env.SHOW_MBIT ?? 260);
/** Столько отказов подряд, и зеркало не у дел. Столько удач, и оно снова в строю */
const FALLS = 2;
const RISES = 3;
const EVERY = 5000;
const WAIT = 4000;
/** Как часто берём перечень: пока туда докладывают песни и когда всё уже лежит */
const LISTS = [10_000, 60_000] as const;

/** Испорченный список хуже прежнего: null, и работаем с тем, что было */
export function readPlan(text: string): Plan | null {
  try {
    const { from = FROM, list } = JSON.parse(text) as Partial<Plan>;
    const sane = (m: Machine) =>
      /^[\w-]{1,20}$/.test(m.name) &&
      // Второе для проверок на этом компьютере
      (/^([a-z\d-]+\.)+[a-z\d-]+$/i.test(m.host) || /^http:\/\/127\.0\.0\.1:\d+$/.test(m.host)) &&
      Number.isFinite(m.mbit) &&
      m.mbit > 0 &&
      typeof m.on === "boolean";
    if (!Number.isInteger(from) || from < 0 || !Array.isArray(list) || !list.every(sane)) return null;
    if (new Set(list.map((m) => m.host)).size < list.length) return null;
    return { from, list: list.map(({ name, host, mbit, on }) => ({ name, host, mbit, on })) };
  } catch {
    return null;
  }
}

/** Очередь машин для вечера, первая лучше всех. Вес это канал, у пустого host это главный сервер. Песню берём с первой, где она есть.
 *  Поэтому новая машина, хоть и полупустая, соседям нагрузки не прибавит: забирает только то, что на ней лежит.
 *  У вечера очередь всегда одна и та же, а уйдёт машина, переедут только её песни */
export function queue<T extends { host: string; mbit: number }>(room: string, machines: T[]): T[] {
  const score = (m: T) => {
    const luck = (createHash("sha256").update(`${room} ${m.host}`).digest().readUInt32BE(0) + 1) / 2 ** 32;
    return -Math.log(luck) / m.mbit;
  };
  return machines
    .map((m) => ({ m, score: score(m) }))
    .sort((a, b) => a.score - b.score)
    .map((x) => x.m);
}

/** Перечень, который отдаёт Caddy: имя, размер и дата. Версию собираем так же, как version в files.ts */
export function readList(json: unknown): Map<string, string> {
  const found = new Map<string, string>();
  for (const x of Array.isArray(json) ? (json as Record<string, unknown>[]) : []) {
    const clip = /^([\w-]{11})\.mp4$/.exec(String(x.name))?.[1];
    // Дата с точностью до миллиардных: в число такая не влезает
    const [, second, rest = ""] = /^(\S+T\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(String(x.mod_time)) ?? [];
    if (!clip || !second || typeof x.size !== "number") continue;
    const at = BigInt(Date.parse(`${second}Z`)) * 1_000_000n + BigInt(rest.padEnd(9, "0"));
    found.set(clip, `${at.toString(36)}-${x.size.toString(36)}`);
  }
  return found;
}

/** Что знаем о машине. run: сколько удач подряд, с минусом отказов. since: когда признали годной в последний раз.
 *  clips: какие наши песни на ней лежат той же версии. list: весь её перечень, в нём есть и отрывки из фильмов.
 *  sent: сколько байт отдала с запуска, rate: сколько отдаёт в секунду */
type Seen = {
  ok: boolean;
  run: number;
  since: number;
  clips: Set<string>;
  list: Map<string, string>;
  listed: number;
  sent: [n: number, at: number];
  rate: number;
};
type Ask = (url: string, init: RequestInit) => Promise<Response>;
const base = (m: Machine) => (m.host.includes("://") ? m.host : `https://${m.host}`);

export class Mirrors {
  private plan = NONE;
  private seen = new Map<string, Seen>();
  private songs = new Map<string, string>();
  /** Сколько вечеров занимает места. Пересчитываем вместе со здоровьем: каждый раз было бы дорого */
  private crowd = 0;
  /** Гостей хватает, чтобы делить клипы */
  private busy = false;

  constructor(
    private ask: Ask = fetch,
    private clock: () => number = Date.now,
  ) {}

  /** Следит за списком и здоровьем. taken: сколько мест занято, changed: пора сказать экранам */
  watch(file: string, songs: { clip: string; v?: string }[], taken: () => number, changed: () => void) {
    this.know(songs);
    let at = 0;
    let was = this.live;
    const turn = async () => {
      try {
        const fresh = statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
        if (fresh !== at) this.load(fresh ? readFileSync(file, "utf8") : null);
        at = fresh;
        this.evenings = taken();
        await this.look();
        if (this.live !== was) changed();
        was = this.live;
      } catch (e) {
        journal.note("error", "Зеркала", e);
      }
      setTimeout(turn, EVERY).unref();
    };
    void turn();
  }

  know(songs: { clip: string; v?: string }[]) {
    this.songs = new Map(songs.flatMap((s) => (s.v ? [[s.clip, s.v]] : [])));
  }
  /** null: файла нет, зеркал тоже */
  load(text: string | null) {
    const plan = text === null ? NONE : readPlan(text);
    if (!plan) return journal.note("warn", "Зеркала", "Список mirrors.json испорчен, работаем с прежним");
    // Порог сменили: прежний запас от прыжков к нему не относится
    if (plan.from !== this.plan.from) this.busy = false;
    this.plan = plan;
    this.evenings = this.crowd;
    for (const host of this.seen.keys()) if (!plan.list.some((m) => m.on && m.host === host)) this.seen.delete(host);
  }
  /** Сколько вечеров идёт */
  set evenings(n: number) {
    this.crowd = n;
    this.busy = n >= this.plan.from * (this.busy ? CALM : 1);
  }

  /** Раз в пять секунд. Спрашиваем всех разом: медленная машина соседей не держит */
  look = async () => void (await Promise.all(this.plan.list.filter((m) => m.on).map((m) => this.check(m))));

  private async get(m: Machine, path: string, headers: Record<string, string> = {}) {
    // Каждый раз новая связь: старая могла бы жить и у машины, куда уже не войти
    const init = { headers, signal: AbortSignal.timeout(WAIT), redirect: "error", keepalive: false } as const;
    return this.ask(base(m) + path, init).catch(() => null);
  }
  private async check(m: Machine) {
    const old = this.seen.get(m.host);
    const none = { clips: new Set<string>(), list: new Map<string, string>(), listed: -Infinity };
    const s: Seen = old ?? { ok: false, run: 0, since: 0, ...none, sent: [0, 0], rate: 0 };
    this.seen.set(m.host, s);
    if (this.clock() - s.listed >= LISTS[s.clips.size < this.songs.size ? 0 : 1]) {
      const r = await this.get(m, "/clip/", { Accept: "application/json" });
      const list = r?.ok ? readList(await r.json().catch(() => null)) : null;
      // Не ответила: прежний перечень ещё верен, а жива ли машина, решит следующий вопрос
      if (list) {
        s.list = list;
        s.clips = new Set([...this.songs].filter(([clip, v]) => list.get(clip) === v).map(([clip]) => clip));
        s.listed = this.clock();
      }
    }
    const all = [...s.clips];
    const clip = all[Math.floor(Math.random() * all.length)];
    const good = !!clip && (await this.alive(m, clip));
    s.run = good ? Math.max(1, s.run + 1) : Math.min(-1, s.run - 1);
    const ok = s.ok ? s.run > -FALLS : s.run >= RISES;
    // Пока спрашивали, машину могли убрать из списка
    if (this.seen.get(m.host) !== s) return;
    if (ok !== s.ok) {
      const text = ok ? `${m.name}: отдаёт клипы` : `${m.name}: не отвечает, клипы отдаёт главный сервер`;
      journal.note(ok ? "info" : "warn", "Зеркала", text);
      if (ok) s.since = this.clock();
    }
    s.ok = ok;
    const count = good ? Number(await (await this.get(m, "/sent"))?.text().catch(() => "")) : 0;
    const now = this.clock();
    const [n, at] = s.sent;
    // Счётчик обнуляется с перезагрузкой машины
    s.rate = count > n && at ? ((count - n) * 1000) / Math.max(1, now - at) : 0;
    s.sent = [count || 0, count ? now : 0];
  }
  /** Два байта того же клипа той же версии: в ETag у Caddy и дата, и размер */
  private async alive(m: Machine, clip: string) {
    const r = await this.get(m, `/clip/${clip}`, { Range: "bytes=0-1" });
    const body = r?.status === 206 ? await r.arrayBuffer().catch(() => null) : null;
    return body?.byteLength === 2 && r!.headers.get("etag") === `"${this.songs.get(clip)}"`;
  }

  private get ready() {
    return this.plan.list.filter((m) => m.on && this.seen.get(m.host)?.ok);
  }
  /** Кто сейчас в деле. Сменилось: экранам пора узнать */
  get live() {
    return this.busy ? this.ready.map((m) => m.host).join() : "";
  }
  /** Какая доля клипов осталась главному серверу. Две машины с одними и теми же песнями помогают меньше, чем с разными,
   *  поэтому считаем по каждой песне. Пока зеркала ждут гостей, всё отдаёт он: from бывает и больше, чем он пускает */
  get share() {
    if (!this.live || !this.songs.size) return 1;
    const list = this.ready.map((m) => ({ mbit: m.mbit, clips: this.seen.get(m.host)!.clips }));
    let sum = 0;
    for (const clip of this.songs.keys())
      sum += OWN / list.reduce((all, m) => all + (m.clips.has(clip) ? m.mbit : 0), OWN);
    return sum / this.songs.size;
  }

  /** Откуда этому вечеру брать клипы. Чего в ответе нет, отдаёт главный сервер. undefined: он отдаёт всё.
   *  Называем все зеркала в деле, и те, что этому вечеру сейчас не нужны: по ним страница видит, что они живы.
   *  songs: песни вечера. reels: ролики викторины, среди них бывают отрывки из фильмов, их сверяем по версии из вопроса.
   *  В share они не входят: места считаем по песням */
  give(room: string, songs: string[], reels: { clip: string; v?: string }[] = []): View["mirrors"] {
    if (!this.live) return undefined;
    const clips = [...new Set([...songs, ...reels.map((x) => x.clip)])];
    const cut = new Map(reels.map((x) => [x.clip, x.v]));
    const holds = ({ clips, list }: Seen, x: string) => clips.has(x) || (!!cut.get(x) && list.get(x) === cut.get(x));
    const own: Machine = { name: "", host: "", mbit: OWN, on: true };
    const line = queue(room, [own, ...this.ready]);
    const from = clips.map((x) => line.find((m) => m === own || holds(this.seen.get(m.host)!, x)));
    return line
      .filter((m) => m !== own)
      .map((m) => ({
        host: base(m),
        since: this.seen.get(m.host)!.since,
        clips: clips.filter((_, i) => from[i] === m),
      }));
  }

  /** Для страницы хозяина */
  report(): AdminData["mirrors"] {
    return this.plan.list.map((m) => {
      const s = this.seen.get(m.host);
      const state = !m.on ? "off" : s?.ok ? (this.live ? "on" : "wait") : "bad";
      return {
        name: m.name,
        state,
        clips: s?.clips.size ?? 0,
        songs: this.songs.size,
        rate: s?.rate ?? 0,
        from: this.plan.from,
      };
    });
  }
}

/** Одни на весь сервер */
export const mirrors = new Mirrors();
