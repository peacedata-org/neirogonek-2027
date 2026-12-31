/** Комнаты: один телевизор, свой эфир, свои пульты. Живут в памяти, пока кто-то подключён, и в файлах трое суток. */
import { createHmac } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { ServerWebSocket } from "bun";
import {
  type Command,
  hhmm,
  OWN_MAX,
  type Asked,
  type Fact,
  type FromServer,
  type PartName,
  type Report,
  type Song,
  type ToServer,
  type View,
} from "../shared.ts";
import { clipFrom, linkIn } from "../sites.ts";
import { TILES, tileKey } from "../tiles.ts";
import { reading } from "../web/pieces.ts";
import type { Kind } from "./device.ts";
import { type Brain, called, plain, type Trivium, type Turn } from "./brain.ts";
import { previousPotter } from "./potter.ts";
import { previousFrames } from "./frames.ts";
import { opening, type Quiz, reaction, speech } from "./game.ts";
import { readJson, writeJson } from "./files.ts";
import { Fail, type Kind as Why, SAY } from "./errors.ts";
import type { Owner } from "./admin.ts";
import type { Place } from "./geo.ts";
import { hear } from "./gaps.ts";
import { journal, placeOf } from "./journal.ts";
import { linkId, type Links, readLink, type Stage, youtubeId } from "./links.ts";
import { letter, postman } from "./letters.ts";
import { type Door, holds, LIMITS, places, seats, SOCKETS, STUDIO } from "./limits.ts";
import { mirrors } from "./mirrors.ts";
import { type Aid, brief, chosen, doing, pickTopics } from "./help.ts";
import type { Midnight } from "./midnight.ts";
import { ownComment } from "./own-comment.ts";
import { makeParts, OWNER } from "./parts/index.ts";
import type { Air } from "./parts/moment.ts";
import {
  BEFORE,
  CHEER,
  type Choice,
  type Country,
  announcement,
  noAddress,
  reminder,
  DEFAULT,
  type Eve,
  eveNear,
  HORIZON,
  HUSH,
  newYear,
  plan,
  type Said,
  sceneAt,
  SPEECH,
  yearOf,
} from "./parts/midnight-plan.ts";
import type { Part } from "./parts/part.ts";
import { pulse } from "./pulse.ts";
import { entrance, opener, TIRED } from "./hello.ts";
import { Show, SHOWN, SILENT } from "./show.ts";
import type { SmsChat } from "./sms.ts";
import { Soon } from "./soon.ts";
import { Stalls } from "./stalls.ts";
import type { Trivia } from "./trivia.ts";
import { readable, type Voice } from "./voice.ts";
import { readers } from "./readers.ts";
import { census, type Glance, Watch } from "./watch.ts";
import { compare, WEAK, Weak } from "./weak.ts";

/** me: постоянный код телефона, чтобы тайная миссия осталась за своим хозяином */
export type Client = {
  id: string;
  me: string;
  ip: string;
  room: string;
  tv: boolean;
  /** Предыдущий вечер этого телевизора, только при явном начале нового. */
  previous?: string;
  /** На телевизоре до обновления нет первой плитки «Что за кадром?». */
  legacyMenu?: boolean;
  /** Телевизор не знает широкой строки «Вопросы от своих». */
  noCollect?: boolean;
  /** На странице телевизора или пульта ещё нет плитки «Гарри Поттер». */
  noPotter?: boolean;
  /** Или «Гарри Поттер» там ещё последний, а не второй. */
  potterLast?: boolean;
  /** Страница открыта до «Рекламной паузы»: ролик она поставит поверх ответа, ей хватит картинки */
  noAds?: boolean;
  zone?: number;
  home?: string;
  demo?: boolean;
  /** Номер экрана. Страница на нём меняется на новую (web/swap.ts), и пока это длится, связей с ним две */
  screen?: string;
  /** Развёрнут ли экран. Поля нет: браузер не умеет */
  full?: boolean;
  /** Умеет показывать СМС-чат */
  sms?: boolean;
  /** Для счёта: телевизор, компьютер или телефон */
  kind: Kind;
  /** Страница /m: эфир и пульт в одном телефоне */
  solo?: boolean;
  /** Пульт, нарисованный на лендинге рядом с пробой: это тот же человек */
  inside?: boolean;
  /** Экран пробы на лендинге, который сам говорит «я здесь» (readers.ts). Страница, открытая до обновления, этого не умеет */
  told?: boolean;
  /** Страницу открыла программа */
  robot?: boolean;
  /** Область и провайдер экрана, для счёта. У проб, программ и пультов пусто */
  place?: Place | null;
  /** Метка ссылки и сколько секунд назад по ней пришли */
  tag?: { raw: string; ago: number };
  /** Метка страницы: по ней видно, какая выкладка её принесла */
  mark?: string;
  /** Отказ «Студия полна» уже посчитан */
  refused?: boolean;
  /** Это не гость, а страница хозяина */
  owner?: Owner;
  last?: Word;
};
/** Что экран последний раз сказал о песне. at: когда, moved: когда её место последний раз сдвинулось, stuck: клип стоит, broken: и сам не пойдёт */
type Word = { n: number; pos: number; at: number; moved: number; stuck: boolean; broken: boolean };
type Socket = ServerWebSocket<Client>;

const KEEP = 3 * 24 * 3600_000;
const MAX = 2000;
const FACTS = 40;
const MINE = 20; // своих клипов на комнату
const ASKED = 12; // готовых и не вышедших ссылок, которые помним
const LEAD = 75; // за сколько секунд до конца песни готовим перебивку
const WHISPER = 200; // знаков в одном секрете на ухо
const STANDS = 3000; // за столько миллисекунд место песни не может не сдвинуться
const BLINK = 300; // а столько оно может стоять и у здорового клипа
const APART = 1.5; // на столько секунд экраны расходятся и без беды. Больше: экран отстал
const REFUSED = 3; // столько песен подряд не открылось: дальше сами не листаем
const FAR = 10; // за столько секунд до конца экран без связи мог уже и доиграть песню
const NEAR = 10 * 60_000; // за столько до полуночи новый вечер уже не начинаем
const LATE = 500; // команда, которая пришла так скоро после смены вечера, ещё о прежнем
const VOLUME = ["vp", "vm", "vol", "mute"];
const ASKS = Number(process.env.SHOW_ASKS ?? 800); // вопросов Аркадию на комнату, пока она живёт в памяти
/** Что видит гость, пока клип готовится */
/** Порядок плиток до 29 декабря: «Гарри Поттер» последний. Им пронумерованы старые файлы вечеров */
const OLD_MENU = [...TILES.filter((t) => t.game !== "potter").map(tileKey), "potter"];
/** Где «Гарри Поттер» на странице: на своём месте, ещё нет или пока последний */
const potterAt = (x: Client) => (x.noPotter ? 1 : x.potterLast ? 2 : 0);

const STAGES: Record<Stage, string> = {
  queue: "В очереди: сначала докачаю предыдущий клип",
  look: "Смотрю, что за ролик",
  load: "Скачиваю, обычно до минуты",
  long: "Видео длинное, качаю. Это несколько минут, эфир идёт дальше",
  prep: "Готовлю для телевизора",
  slow: "Площадка отвечает медленно, жду ещё",
};

/** Ссылка гостя. by: с каких телефонов её прислали, stop: отменить загрузку */
type Guest = Asked & { by: Set<string>; stop: AbortController };

/** В очереди только ссылка на вопрос. Ответ гостя не нужен ни автору подводки, ни голосу. */
type Comment = {
  id: string;
  n: number;
  sayn?: number;
  line?: string;
  spoken?: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

function shortly(work: Promise<string | null>, ms: number) {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<null>((done) => {
    timer = setTimeout(done, ms, null);
  });
  return Promise.race([work, timeout])
    .catch(() => null)
    .finally(() => clearTimeout(timer));
}

/** Память передач, чьи заказы и когда подсказывали о слабой связи. Незнакомое здесь прежняя версия сервера никому не
 *  показывает: откат не раскроет коды */
type Parts = Partial<Record<PartName, unknown>> & { owners?: Record<string, string>; tale?: string; weak?: number[] };

/** Всё, что относится к компании за столом. Новый вечер в той же комнате меняет это целиком, а прежнее ждёт: вдруг вернут */
type Evening = {
  show: Show;
  facts: Fact[];
  parts: ReturnType<typeof makeParts>;
  /** Под этим именем помним, какие истории о песнях Аркадий уже рассказал (trivia.ts) */
  tale: string;
  asked: Guest[];
  talk: Turn[];
  lines: string[];
  breaks: number;
  /** Когда этой компании подсказывали о слабой связи: у новой свой счёт */
  weak: Weak;
};

/** Что помним о вечере, пока жив его файл. who: отпечаток адреса, сам адрес не храним */
type Known = {
  code: string;
  pin: string;
  who: string;
  at: number;
  on: boolean;
  tvs: number;
  /** Идёт на лендинге для показа. В остальном вечер как вечер, но в счёт не идёт и сам никому не предлагается */
  demo: boolean;
};

/** Беда в одной комнате не должна ронять эфир остальным: пишем в журнал и живём дальше */
function safely(where: string, work: () => void) {
  try {
    work();
  } catch (e) {
    journal.note("error", where, e, placeOf(e));
  }
}

/** Тайная добавка живёт в своём файле рядом с вечерами */
function saltOf(file: string) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    const salt = crypto.randomUUID() + crypto.randomUUID();
    safely("Соль", () => writeFileSync(file, salt, { mode: 0o600 }));
    return salt;
  }
}

export class Rooms {
  private known = new Map<string, Known>();
  private rooms = new Map<string, Promise<Room>>();
  private live = new Map<string, Room>();
  /** Кто и когда открыл комнату: брошенные до эфира места не занимают */
  private doors = new Map<string, { who: string; at: number }>();
  private salt: string;
  /** Отпечаток адреса. Всех адресов в мире немного, поэтому без тайной добавки его можно было бы раскрыть перебором */
  private print = (ip: string) => createHmac("sha256", this.salt).update(ip).digest("base64url").slice(0, 16);

  constructor(
    private songs: Song[],
    private quiz: Quiz,
    private dir: string,
    private brain: Brain,
    private voice: Voice,
    private links: Links,
    private trivia: Trivia,
    private midnight: Midnight,
    private sms: SmsChat,
  ) {
    mkdirSync(dir, { recursive: true });
    this.salt = saltOf(`${dir}/../salt`);
    this.sweep();
    for (const f of readdirSync(dir)) {
      try {
        const { code, pin, who = "", on, demo } = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as Partial<Known>;
        const at = statSync(`${dir}/${f}`).mtimeMs;
        if (code && pin)
          this.known.set(f.replace(/\.json$/, ""), { code, pin, who, at, on: !!on, tvs: 0, demo: !!demo });
      } catch {
        // битый файл не мешает остальным вечерам
      }
    }
    setInterval(() => this.sweep(), 3600_000);
    setInterval(() => {
      safely("Слабая связь", this.compare);
      for (const room of this.rooms.values())
        room.then(
          (r) => safely("Полночь", () => r.tick()),
          () => {},
        );
    }, 1000);
  }

  private sweep() {
    for (const f of readdirSync(this.dir))
      if (Date.now() - statSync(`${this.dir}/${f}`).mtimeMs > KEEP) {
        rmSync(`${this.dir}/${f}`);
        this.known.delete(f.replace(/\.json$/, ""));
      }
  }

  /** Рекламный ролик для всех вечеров, кроме проб на лендинге */
  ad: Song | null = null;

  /** Вечер по коду и паролю */
  find = (code: string, pin: string) => {
    for (const [id, k] of this.known) if (k.code === code && k.pin === pin) return id;
    return null;
  };
  has = (id: string) => this.known.has(id);
  /** Дома продолжаем последний вечер, если его экран закрыт. Комнаты, где уже идёт эфир на другом экране, не трогаем */
  latest() {
    const free = [...this.known].filter(([, k]) => k.on && !k.tvs && !k.demo);
    return free.sort((a, b) => b[1].at - a[1].at)[0]?.[0] ?? null;
  }
  /** С этого адреса сегодня уже был эфир. За одним адресом бывают разные семьи, поэтому сам вечер не выдаём */
  seen(ip: string) {
    const who = this.print(ip);
    return [...this.known.values()].some((k) => k.who === who && k.on && !k.demo && Date.now() - k.at < 24 * 3600_000);
  }
  private remember(id: string, ip: string, demo: boolean) {
    const old = this.known.get(id);
    if (old) return old;
    const digits = (n: number) => String(crypto.getRandomValues(new Uint32Array(1))[0]! % 10 ** n).padStart(n, "0");
    const taken = new Set([...this.known.values()].map((k) => k.code));
    let code = digits(6);
    while (taken.has(code)) code = digits(6);
    const fresh = { code, pin: digits(4), who: this.print(ip), at: Date.now(), on: false, tvs: 0, demo };
    this.known.set(id, fresh);
    return fresh;
  }

  private async load({ room: id, tv, ip, demo, previous }: Client) {
    const file = `${this.dir}/${id}.json`;
    const saved = await readJson<{
      facts?: Fact[];
      parts?: Parts;
      used?: string[];
      eveRussia2027?: boolean;
      menuSize?: number;
      menu?: (string | undefined)[];
      sel?: number;
      card?: number | null;
    }>(file);
    if (!saved && !(tv && (demo ? LIMITS.demos : LIMITS.rooms).ok(ip))) return null;
    // Плитки с тех пор могли переставить. Сохраняем выбранную, кнопку под ними и открытый сбор вопросов.
    // Без списка: до «Гарри Поттера» было 10 плиток, потом он стоял последним.
    const { facts = [], parts, menuSize = 10, menu = OLD_MENU.slice(0, menuSize), ...state } = saved ?? {};
    if (state.card === menu.length) state.card = TILES.length;
    const { sel } = state;
    if (sel !== undefined)
      state.sel =
        sel < menu.length
          ? Math.max(
              0,
              TILES.findIndex((t) => tileKey(t) === menu[sel]),
            )
          : sel + TILES.length - menu.length;
    const { mine = [] } = state as { mine?: Song[] };
    const alive = { ...state, mine: mine.filter((s) => this.links.file(s.clip, "ready.mp4")) };
    // У продолжающегося вечера своя история. В новый берём только номера кадров и вопросов про Гарри Поттера,
    // без счёта, личных вопросов и остальных данных предыдущей комнаты.
    if (!saved && previous && this.known.get(previous)?.demo === false) {
      const old =
        this.live.get(previous) ??
        (await readJson<{ used?: string[] }>(`${this.dir}/${previous}.json`).catch(() => null));
      if (Array.isArray(old?.used)) alive.used = [...previousFrames(old.used), ...previousPotter(old.used)];
    }
    const known = this.remember(id, ip, !!demo);
    const show = new Show(this.songs, TILES, alive, Math.random, this.quiz, parts?.owners);
    // Один раз возвращаем старые комнаты к российскому обращению. Выбор после обновления сохраняем.
    if (saved && !saved.eveRussia2027) Object.assign(show.s, { eve: null, country: null, announcedAt: 0, eveOff: 0 });
    if (!known.demo) show.ad = this.ad;
    const watch = new Watch(id, known.demo);
    return new Room(
      id,
      show,
      facts,
      file,
      this.brain,
      this.voice,
      this.links,
      this.trivia,
      parts,
      known,
      this.has,
      watch,
      this.midnight,
      this.sms,
      this.compare,
    );
  }

  private compare = () => {
    const watching: Stalls[] = [];
    for (const { watching: s } of this.live.values()) if (s) watching.push(s);
    const common = compare(watching);
    if (common.size) for (const room of this.live.values()) room.ours(common);
    return common;
  };

  private seating = () => [...this.doors].map(([id, d]): Door => ({ ...d, on: !!this.live.get(id)?.lit }));
  /** Есть ли место ещё одному экрану. Вечер, который уже шёл, после обрыва связи возвращается без очереди */
  private fits({ room, tv, demo, ip }: Client) {
    if (this.rooms.size >= MAX) return false;
    if (!tv || (!demo && this.known.get(room)?.on)) return true;
    const { taken, unlit } = seats(this.seating(), ip);
    const limit = places(mirrors.share);
    return taken < (demo ? Math.floor(limit * STUDIO.demos) : limit) && (demo || unlit < STUDIO.unlit);
  }
  /** Сколько мест занято */
  taken = () => seats(this.seating(), "").taken;
  /** Зеркало клипов появилось или пропало: экраны должны узнать сразу, а не со следующей песней */
  remind = () => this.live.forEach((r) => r.remind());

  /** Кто сейчас в эфире, для страницы хозяина */
  async census() {
    /** Комнаты, где экран посчитан */
    const shown = new Set<string>();
    const all = await Promise.all(
      [...this.rooms].map(async ([id, x]) => {
        const room = await x.catch(() => null);
        const door = this.doors.get(id);
        if (!room || !door || !holds({ ...door, on: room.lit })) return [];
        const look = room.glance();
        if (look.people.screens.length) shown.add(id);
        return [look];
      }),
    );
    return census(all.flat(), readers.kinds(shown));
  }
  /** Раз в минуту: кто слушал эфир */
  async minute() {
    for (const x of this.rooms.values()) (await x.catch(() => null))?.minute();
  }

  /** Комнату заводит телевизор, пульт может только войти в готовую. */
  async open(ws: Socket) {
    const { room: id, tv } = ws.data;
    let room = this.rooms.get(id);
    if (!room) {
      const found = this.fits(ws.data) ? this.load(ws.data) : Promise.resolve(null);
      room = found.then((r) => r ?? Promise.reject(new Error("нет комнаты")));
      this.rooms.set(id, room);
      this.doors.set(id, { who: ws.data.ip, at: Date.now() });
    }
    try {
      const found = await room;
      this.live.set(id, found);
      // Столько гостей в одном вечере не бывает: это шум
      if (found.size >= SOCKETS.perRoom) return ws.close(1013, "тесно");
      found.join(ws);
    } catch {
      if (this.rooms.get(id) === room) {
        this.rooms.delete(id);
        this.doors.delete(id);
      }
      ws.send(JSON.stringify({ type: tv ? "full" : "gone" } satisfies FromServer));
      if (tv && !ws.data.refused) pulse.count(ws.data.demo ? "full:demo" : "full");
      ws.data.refused = true;
      // Телевизор ждёт у дверей: освободится место, эфир начнётся сам
      if (tv)
        setTimeout(
          () => ws.readyState === WebSocket.OPEN && void this.open(ws),
          STUDIO.retry * (1 + Math.random() / 2),
        );
    }
  }

  async close(ws: Socket) {
    const { room: id } = ws.data;
    const promise = this.rooms.get(id);
    const room = await promise?.catch(() => null);
    if (!room) return;
    room.leave(ws);
    const check = () => {
      if (!room.empty || this.rooms.get(id) !== promise) return;
      // Клип ещё качается: гость вернётся за ним, а вечер, открытый из файла, о нём не узнал бы
      if (room.busy) return void setTimeout(check, STUDIO.linger);
      room.close();
      this.rooms.delete(id);
      this.live.delete(id);
      this.doors.delete(id);
    };
    setTimeout(check, STUDIO.linger);
  }

  /** Сервер выключается: дописываем отложенное */
  finish = () => this.live.forEach((r) => r.finish());

  async message(ws: Socket, text: string) {
    const room = await this.rooms.get(ws.data.room)?.catch(() => null);
    safely("Сообщение", () => room?.receive(ws, text));
  }
}

/** Ролик закрыт, удалён или слишком длинный: это не наша беда. Остальное хозяину стоит видеть */
const OURS: ReadonlySet<string> = new Set<Why>(["bot", "slow", "queue", "busy", "full", "other"]);
function countFail(link: string, e: unknown) {
  const kind = e instanceof Fail ? e.kind : "other";
  const ours = OURS.has(kind);
  pulse.count(`clip:why:${kind}`);
  if (ours) pulse.service("clip", false);
  const site = URL.canParse(link) ? new URL(link).hostname.replace(/^www\./, "") : "";
  journal.note(ours ? "warn" : "info", "Клипы гостей", e instanceof Fail ? `${kind}: ${e.detail}` : e, site);
}

class Room {
  private clients = new Set<Socket>();
  private talk: Turn[] = [];
  private asks = 0;
  private thinking = false;
  /** Перебивка для конкретной пары песен, сочиняем заранее */
  private line: { pair: string; text: string; facts: Trivium; news?: string } = { pair: "", text: "", facts: {} };
  /** Сколько перебивок уже прозвучало: по счёту решаем, где вставить новость */
  private breaks = 0;
  /** Телевизор, по которому идут часы эфира. Остальные экраны подстраиваются под него */
  private lead: Socket | null = null;
  /** Докуда ведущие довели эту песню. at: когда о ней сказали первое слово */
  private peak = { n: 0, pos: 0, at: 0 };
  private stalls;
  private weak;
  private lines: string[] = [];
  private prepared = 0;
  /** Ссылки, которые качаются, не вышли или только что встали в очередь */
  private asked: Guest[] = [];
  private parts: Evening["parts"];
  private noParts: () => Evening["parts"];
  private tale: string;
  private preparing = false;
  private turn: {
    key: string;
    timer?: ReturnType<typeof setTimeout>;
    reaction?: { id: number; playing: Set<Socket>; waiting: boolean };
  } = { key: "" };

  constructor(
    private id: string,
    private show: Show,
    private facts: Fact[],
    private file: string,
    private brain: Brain,
    private voice: Voice,
    private links: Links,
    private trivia: Trivia,
    saved: Parts | undefined,
    private known: Known,
    private has: (id: string) => boolean,
    private watch: Watch,
    private midnight: Midnight,
    private sms: SmsChat,
    private compare: () => Set<Stalls>,
  ) {
    this.stalls = new Stalls(id);
    this.weak = new Weak(saved?.weak);
    show.seconds = (text) => this.voice.seconds(text);
    // Сервер перезапустили посреди реплики о вопросе: её договорят, и следующая встанет за ней
    const { s } = show;
    if (s.say && s.talks && s.mode === "studio" && s.card === TILES.length)
      this.comments = [{ id: "", n: 0, sayn: s.sayn, line: s.say, spoken: true }];
    const write = async (task: string, max = 400) =>
      this.asks++ < ASKS && this.allowed() ? this.brain.write(task, this.facts, max, hhmm(this.show.zone)) : null;
    const air: Air = {
      ready: () => {
        const { on, mode } = this.show.s;
        const tv = this.tvs.length > 0;
        return this.show.moment || this.eveOn ? "busy" : !tv ? "away" : !on ? "off" : mode === "tv" ? "quiet" : "ok";
      },
      begin: (slides, song) => this.show.begin(slides, song),
      now: () => this.show.moment,
      act: (c) => this.show.do(c),
      warm: (lines) => lines.forEach((x) => void this.voice.say(x)),
    };
    const ctx = { random: Math.random, write };
    this.parts = makeParts(ctx, air, saved);
    this.noParts = () => makeParts(ctx, air);
    this.tale = saved?.tale ?? id;
    // Ведущего ещё нет или его открыла программа: берём любой экран с местом
    this.watch.place = () => [this.lead, ...this.clients].find((x) => x?.data.place)?.data.place;
  }

  /** Можно ли ещё тратить на эту комнату ответы модели. Нет: Аркадий обходится заготовками */
  private allowed() {
    const host = this.tvs[0] ?? [...this.clients][0];
    return !!host && LIMITS.lines.ok(host.data.ip);
  }

  get size() {
    return this.clients.size;
  }
  /** Экраны. Две связи с одним это один экран, и говорим мы с той, что пришла последней */
  private get tvs() {
    const list = new Map<unknown, Socket>();
    for (const c of this.clients) if (c.data.tv) list.set(c.data.screen ?? c, c);
    return [...list.values()];
  }
  get used() {
    return this.show.s.used;
  }
  /** Эфир включили */
  get lit() {
    return this.show.s.on;
  }
  get empty() {
    return !this.clients.size;
  }
  /** Кто-то ждёт клип по ссылке */
  get busy() {
    return this.asked.some((x) => x.state === "wait");
  }

  glance(): Glance {
    const { on, mode, paused } = this.show.s;
    const all = [...this.clients].map((c) => c.data);
    const { demo } = this.known;
    const tvs = this.tvs.map((c) => c.data);
    const doing = !on ? "wait" : paused ? "pause" : mode;
    // На /m и на лендинге пульт там же, где эфир: вторым устройством его не считаем
    const pults = all.filter((c) => !c.tv && !c.solo && !c.inside);
    const kinds = (list: Client[]) => list.map((c) => c.kind);
    // Программа не человек. Экран пробы, которую не нажали, тоже: лендинг сам скажет, смотрят на него или свернули
    const people = {
      screens: kinds(tvs.filter((c) => !c.robot && !(demo && !on && c.told))),
      remotes: kinds(pults.filter((c) => !c.robot)),
    };
    return { demo, doing, screens: kinds(tvs), remotes: kinds(pults), people, heard: on && !paused };
  }
  /** Раз в минуту: слушают ли сейчас */
  minute() {
    const { heard, screens } = this.glance();
    if (heard && screens.length) this.watch.minute(this.watch.place());
    this.viewed();
  }
  /** Сколько ещё смотрели клипы */
  private viewed() {
    this.watched();
    for (const { mark, minutes } of this.stalls.minutes()) this.watch.viewed(minutes, mark);
  }
  /** Страница экрана, который ведёт вечер. Помним её и после того, как экран закрыли */
  private page: string | undefined;

  /** Телефон, который ведёт «Особый момент», на связи */
  private get led() {
    return [...this.clients].some((c) => !c.data.tv && this.parts.moment.leads(c.data.me));
  }

  join(ws: Socket) {
    // Второй экран может стоять в другом городе: полночь у вечера одна, по первому
    const { tvs } = this;
    if (!tvs.length && this.show.s.zoneFix === null) this.show.zone = ws.data.zone ?? this.show.zone;
    if (ws.readyState !== WebSocket.OPEN) return;
    this.roll();
    this.clients.add(ws);
    this.watched();
    this.stalls.join(ws.data);
    this.count();
    const { tv, kind, solo, robot, tag, demo, place } = ws.data;
    // Пробу продолжили на своём телевизоре: теперь это настоящий вечер
    if (tv && !demo) this.known.demo = this.watch.demo = false;
    // Новая страница на том же экране: вечер открыли не сейчас
    const same = !!ws.data.screen && tvs.some((c) => c.data.screen === ws.data.screen);
    if (tv && !same) this.watch.opened(kind, robot, place);
    else if (!tv && !solo) this.watch.paired(robot);
    if (tag && !robot) this.watch.tagged(tag.raw, tag.ago);
    if (!ws.data.tv) this.show.s.qr = false; // пульт нашёлся, код больше не нужен
    this.expire(); // пока никого не было, сказать, что он договорил, было некому
    this.publish();
    this.save();
    void this.compose();
  }

  leave(ws: Socket) {
    this.roll();
    this.stalls.leave(ws.data);
    if (this.clients.delete(ws)) {
      this.spoke(ws);
      if (ws === this.lead) this.lead = this.near(this.show.s.pos) ?? null;
      // Играть больше некому: песня ждёт на том месте, где экран закрыли
      if (!this.lead) this.show.halt();
      this.publish();
    }
    this.watched();
    this.count();
  }

  /** На экране смотрят клип: не меню, не игра, не передача, не «Мы едим», не «На ТВ», не пауза, не полночь и не «Особый момент» */
  private get clip() {
    const { on, paused, mode } = this.show.s;
    return on && !paused && mode === "clip" && !this.show.moment && !this.eveOn;
  }
  /** Только живые зрители клипа участвуют в сравнении вечеров. */
  get watching() {
    if (this.clip) for (const { data } of this.clients) if (data.tv && !data.demo && !data.robot) return this.stalls;
    return undefined;
  }
  /** Часы, по которым считаем простой и просмотр: идут, пока на экране смотрят клип */
  private watched() {
    const { tvs } = this;
    if (tvs.length) this.page = (this.lead ?? tvs[0])!.data.mark;
    this.stalls.tick(this.clip && tvs.length > 0, this.page);
  }
  /** Экран долго ждёт сеть: пора ли сказать об этом зрителю */
  private hint({ data }: Socket) {
    if (!this.stalls.thirsty(data, WEAK.window, WEAK.enough)) return;
    if (!this.clip || eveNear(this.eve(), Date.now())) return;
    if (this.compare().has(this.stalls) || !this.weak.offer(data)) return;
    this.publish();
    this.save();
  }
  /** Встало сразу у многих: дело в нас, и совет, который ещё на экране, убираем */
  ours(common: Set<Stalls>) {
    if (common.has(this.stalls) && this.weak.over(true)) this.publish();
  }
  /** Место песни сейчас. В полночь она стоит */
  private roll() {
    this.watched();
    this.show.roll(this.eveOn);
    // Клип убрали с экранов: прежние слова о нём ничего не значат
    if (this.show.cutaway) for (const { data } of this.clients) if (data.last) data.last.n = 0;
  }
  /** Экраны, которые играют эту песню. not: кроме этого */
  private playing(not?: Socket) {
    return [...this.clients].filter((x) => x !== not && this.word(x)?.stuck === false);
  }
  /** Играет и не отстал от места pos */
  private near = (pos: number, not?: Socket) => this.playing(not).find((x) => this.place(x) > pos - APART);
  /** Где у экрана песня. Ничего о ней не говорил: нигде */
  private place(ws: Socket) {
    const its = this.word(ws);
    return its ? its.pos + (its.stuck ? 0 : (Date.now() - its.at) / 1000) : NaN;
  }

  /** Слово экрана об этой песне, если оно свежее. О прошлой песне уже не в счёт */
  private word({ data: { last } }: Socket) {
    return last && last.n === this.show.s.n && Date.now() - last.at < SILENT ? last : undefined;
  }
  /** Экран рассказал о песне. true: он ведущий, по нему идут часы эфира.
   *  Ведёт тот, кто первым сказал об этой песне. Завис или замолчал: его место займёт другой, а очнувшийся назад не заберёт */
  private leads(ws: Socket, r: Report) {
    const { s } = this.show;
    const now = Date.now();
    const was = this.word(ws);
    const pos = typeof r.pos === "number" ? r.pos : (was?.pos ?? 0);
    const moved = was?.pos === pos && was.moved <= now ? was.moved : now;
    // Страница, открытая до обновления, про зависание не скажет, но место песни у неё не движется
    const stuck = r.stuck === true || r.broken === true || now - moved > STANDS;
    // Сломан, пока не заиграет: между пробами экран говорит просто, что стоит
    const broken = r.broken === true || (stuck && !!was?.broken);
    ws.data.last = { n: r.n, pos, at: now, moved, stuck, broken };
    if (r.n !== s.n) return false;
    if (!stuck && pos > 0 && r.dur) this.refused.times = 0;
    if (this.peak.n !== s.n) this.peak = { n: s.n, pos: 0, at: now };

    const lead = this.lead && this.lead !== ws && this.clients.has(this.lead) ? this.word(this.lead) : undefined;
    if (lead && (stuck || !lead.stuck)) return false;
    // Место то же, но рано говорить, что завис: назад к нему никого не зовём
    if (!stuck && was && now - moved > BLINK) return false;
    // Завис или отстал, а другой играет: роль сразу его, иначе очнувшийся потянет того назад
    const other = stuck || pos < s.pos - APART ? this.near(Math.max(pos, s.pos), ws) : undefined;
    // Клип сломан только здесь: пусть ведёт любой, кто играет
    const next = other ?? (r.broken ? this.playing(ws)[0] : undefined);
    // Кто-то ещё стоит там, докуда комната дошла: назад не идём, отставший пусть сначала догонит
    const { peak } = this;
    const kept = [...this.clients].some((x) => x !== ws && this.place(x) > peak.pos - APART);
    const behind = kept && !stuck && pos < peak.pos - APART;
    if (behind && !next) ws.send(this.time);
    if (!behind) peak.pos = kept || next ? Math.max(peak.pos, pos) : pos;
    if (next || !behind) this.lead = next ?? ws;
    return !next && !behind;
  }

  /** Есть экран, у которого эта песня идёт или вот-вот пойдёт: о клипе он ещё молчит или только что завис */
  private hope(not: Socket) {
    return [...this.clients].some((x) => {
      if (!x.data.tv || x === not) return false;
      const its = this.word(x);
      if (its && (its.broken || !its.stuck)) return !its.broken;
      return Date.now() - (its?.moved ?? this.peak.at) < STANDS;
    });
  }

  /** Сколько экранов ждёт клип. Когда песня и не должна идти, никто не ждёт */
  private get lag(): Pick<View, "still" | "late"> {
    if (!this.show.goes || this.eveOn) return {};
    const words = [...this.clients].flatMap((ws) => this.word(ws) ?? []);
    const late = words.filter((x) => x.stuck).length;
    return !late ? {} : late === words.length ? { still: true } : { late };
  }
  private lagSeen = "{}";
  /** Экран завис, очнулся или замолчал: говорим всем, но только о перемене */
  private relag() {
    if (JSON.stringify(this.lag) !== this.lagSeen) this.publish();
  }

  private count() {
    this.known.tvs = this.tvs.length;
  }

  receive(ws: Socket, text: string) {
    let m: ToServer;
    try {
      m = JSON.parse(text) as ToServer;
    } catch {
      return;
    }
    if (typeof m !== "object" || m === null) return;
    this.roll();
    // Связь пропадала или вопрос долго висел на экране, а вечер тем временем сменили с другого телефона
    const late = m.era !== undefined && m.era !== this.era;
    if ("do" in m && m.do) {
      if (!late) this.press(ws, m.do);
      return this.did(ws, m.id);
    } else if (late && !("sms" in m)) {
      return;
    } else if ("full" in m && typeof m.full === "boolean") {
      if (!ws.data.tv || ws.data.full === undefined || ws.data.full === m.full) return;
      ws.data.full = m.full;
      return this.publish();
    } else if ("ad" in m && !ws.data.tv) {
      return this.watch.ad(m.ad, ws.data.robot);
    } else if ("reaction" in m && ws.data.tv) {
      const r = this.turn.reaction;
      if (!r || r.id !== m.reaction) return;
      if (m.speaking === true) r.playing.add(ws);
      else if (m.speaking === false) this.spoke(ws);
      return;
    } else if ("tv" in m && m.tv && ws.data.tv) {
      this.reported(ws, m.tv);
      this.watched(); // вести мог начать другой экран, и страница у него бывает другая
      return this.relag();
    } else if ("ask" in m && typeof m.ask === "string") {
      if (this.show.moment || this.eveOn || !LIMITS.asks.ok(ws.data.ip)) return;
      pulse.count("ask");
      void this.ask(m.ask.trim().slice(0, 300), ws.data.me, m.solo === true);
      return;
    } else if ("sms" in m && m.sms) {
      if (!ws.data.tv) void this.texted(ws, m.sms);
      return;
    } else if ("whisper" in m && typeof m.whisper === "string") {
      if (!this.remember([m.whisper.replace(/\s+/g, " ").trim().slice(0, WHISPER)])) return;
      this.publish();
    } else if ("link" in m && typeof m.link === "string") {
      return void this.fetch(m.link, ws.data.ip, ws.data.me);
    } else if ("own" in m && m.own) {
      const clean = (x: unknown, max: number) =>
        typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "";
      const text = clean(m.own.text, 220);
      const answer = clean(m.own.answer, 90);
      if (!text || !answer || this.show.s.own.length >= OWN_MAX) return;
      const id = crypto.randomUUID();
      this.show.s.own = [...this.show.s.own, { id, text, answer }];
      if (this.collecting()) this.comments.push({ id, n: this.show.s.own.length });
      this.publish();
    } else if ("move" in m && typeof m.move === "string") {
      // Новый экран переезжает в прошлый вечер вместе с телефоном, который его помнит
      if (this.show.s.on || !this.has(m.move)) return;
      for (const c of this.clients)
        if (c.data.tv || c === ws) c.send(JSON.stringify({ type: "move", room: m.move } satisfies FromServer));
      return;
    } else if ("evening" in m) {
      // Двое нажали вместе: второму предлагали уже не то, и его нажатие ничего не меняет
      if (m.evening && m.evening === this.offer) this.turnOver(m.evening);
      return;
    } else if ("drop" in m && typeof m.drop === "string") {
      const count = this.show.s.own.length;
      this.show.s.own = this.show.s.own.filter((q) => q.id !== m.drop);
      this.discardComments(m.drop);
      this.dismiss(m.drop, ws.data.me);
      this.publish(this.show.s.own.length === count ? this.phones : undefined);
    } else if ("part" in m && typeof m.part === "string" && Object.hasOwn(this.parts, m.part)) {
      const before = this.show.script;
      const had = this.show.moment;
      if (!this.parts[m.part].receive(m.data, ws.data.me)) return;
      this.renew();
      // Пока момент не начался, другие не получают даже пустого сообщения
      this.publish(m.part === "moment" && !had && !this.show.moment ? ws.data.me : undefined);
      void this.compose();
      if (this.show.script !== before) void this.read();
    } else if ("forget" in m && typeof m.forget === "string") {
      this.facts = m.forget === "all" ? [] : this.facts.filter((f) => f.id !== m.forget);
      this.talk = []; // иначе он вспомнит забытое из разговора
      this.publish();
    } else return;
    this.save();
  }

  /** Нажали кнопку на пульте */
  private press(ws: Socket, c: Command) {
    if (this.show.missed(c) || (Date.now() - this.turned < LATE && !VOLUME.includes(c.a))) return;
    if ((this.eveOn || c.a === "drill" || c.x === "off") && this.eveDo(c)) return;
    const before = this.show.script;
    const { me, tv } = ws.data;
    const command = this.show.moment ? this.parts.moment.guard(c, me, tv, this.led) : c;
    const { on: wasOn, paused, seek } = this.show.s;
    // Стрелки на телефоне двигают выделение на телевизоре.
    const screen = tv ? ws : this.show.s.mode === "menu" ? this.tvs[0] : undefined;
    if (!command || !this.show.do(command, me, screen?.data)) return;
    if (command.a === "hush") this.discardComments();
    if (this.show.s.seek !== seek || this.show.s.paused !== paused) this.moved(this.show.s.paused !== paused);
    this.watch.did(command);
    this.publish(undefined, command.lesson === true ? "lesson" : undefined);
    void this.compose();
    this.rehearse();
    if (!wasOn) void this.introduce();
    if (this.show.script !== before) void this.read();
    this.save();
  }
  // Новый вечер в той же комнате

  /** Прошлый вечер, пока его ещё можно вернуть */
  private past: (Evening & { till: number }) | null = null;
  /** Когда вечер сменился */
  private turned = 0;
  private offered: View["evening"];
  /** Какой это вечер в комнате. Живёт в файле вместе с tale: переживает и перезапуск */
  private get era() {
    return Number(this.tale.slice(this.id.length + 1));
  }
  /** Что можно с вечером сейчас. Новый стоит и ждёт «Поехали», поэтому перед самой полуночью не начинаем: дом остался бы
   *  без курантов. Вернуть прошлый можно и тогда: он уже идёт. Посреди полуночи и «Особого момента» не трогаем ничего */
  private get offer(): View["evening"] {
    if (this.known.demo || this.eveOn || this.show.moment) return;
    if (this.past && Date.now() < this.past.till) return "back";
    const eve = this.eve();
    const now = Date.now();
    return now > eve.at - NEAR && now < (plan(eve)?.to ?? eve.at) ? undefined : "new";
  }
  /** Комната, код, пульты и экраны прежние, меняется только вечер. Страницу телевизора не перезагружаем: после этого
   *  браузер не даёт звук, пока не нажмут на пульте самого телевизора */
  private turnOver(to: "new" | "back") {
    const { show, facts, parts, tale, asked, talk, lines, breaks, weak, past } = this;
    const now = Date.now();
    this.discardComments();
    // Клип доехал бы уже в другой вечер
    for (const x of asked) {
      if (x.state !== "wait") continue;
      x.stop.abort();
      Object.assign(x, { state: "fail", note: "Не успел скачаться. Пришлите ссылку ещё раз" });
    }
    let next: Evening;
    if (to === "back") {
      next = past!;
      next.show.revive(show);
      this.past = null;
    } else {
      this.past = { show, facts, parts, tale, asked, talk, lines, breaks, weak, till: now + STUDIO.regret };
      const blank = { facts: [], asked: [], talk: [], lines: [], breaks: 0, weak: new Weak() };
      next = { ...blank, show: show.afresh(), parts: this.noParts(), tale: `${this.id}:${now}` };
    }
    ({
      show: this.show,
      facts: this.facts,
      parts: this.parts,
      tale: this.tale,
      asked: this.asked,
      talk: this.talk,
      lines: this.lines,
      breaks: this.breaks,
      weak: this.weak,
    } = next);
    this.stalls.forget(); // секунды, что прождала прежняя компания, новой не в счёт
    this.line = { pair: "", text: "", facts: {} };
    this.thinking = false;
    this.drill = 0;
    this.turned = now;
    this.watch.anew();
    this.publish();
    this.save();
    this.disk.finish(); // сервер могут выключить сейчас же, а в файле ещё прежний вечер
    void this.compose();
    void this.read();
  }
  /** Перемотали, поставили или сняли паузу: экраны теперь на месте комнаты. Кто ждал клип до паузы, расскажет заново */
  private moved(rested: boolean) {
    const { n, pos } = this.show.s;
    const now = Date.now();
    this.peak.pos = pos;
    for (const { data } of this.clients)
      if (data.last?.n === n)
        // Первый же отчёт отсюда это не «место то же», поэтому moved ещё впереди
        data.last = { ...data.last, n: rested && data.last.stuck ? 0 : n, pos, at: now, moved: Infinity };
  }
  /** Ответы нажавшим, которые ждут рассылку */
  private answers: (() => void)[] = [];
  /** Нажатие разобрали */
  private did(ws: Socket, id: unknown) {
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 0) return;
    this.reply(ws, { type: "did", id });
  }
  /** Новое состояние этому пульту ещё только уйдёт: отвечаем следом за ним, иначе сразу */
  private reply(ws: Socket, m: FromServer) {
    const answer = () => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
    };
    if (this.mail.waiting && this.gets(ws)) this.answers.push(answer);
    else answer();
  }

  /** Сколько раз подряд песню сменили из-за сломанного клипа, и какая после этого идёт.
   *  Заиграла или гость сменил её сам: считаем заново. Экраны считают врозь, поэтому последнее слово здесь */
  private refused = { n: 0, times: 0 };

  /** Экран говорит, как идёт песня */
  private reported(ws: Socket, r: Report) {
    if (r.gap) hear(ws.data, r.gap);
    const { facts, news } = this.line;
    const before = this.show.s.intro;
    this.stalls.hear(ws.data, r, this.show.s.n, before);
    this.hint(ws);
    if (r.ended && !r.broken) {
      // Второй экран сам ничего не решает, только сообщает, что песня кончилась.
      // Решил, что связи нет, и ушёл вперёд один, а другой ещё в середине: ничего не кончилось
      const end = this.show.s.dur - FAR;
      if (r.alone && this.playing(ws).some((x) => this.place(x) < end)) return;
    } else {
      if (this.show.outdated(r)) {
        // Часы ждут того, кто уже перемотал: ведущему, который ещё нет, роль не держим
        if (this.lead === ws) this.lead = null;
        return;
      }
      const leads = this.leads(ws, r);
      // Клип сломан и здесь, и у ведущего: песню меняет тот, кто сказал об этом последним
      const last = r.broken && r.n === this.show.s.n && !this.hope(ws);
      if (!leads && !last) return;
    }
    if (r.broken) {
      this.show.halt();
      // Вечер ещё не включили: первые песни берегут для гостей
      if (!this.show.s.on) return;
      this.watch.fail(this.show);
      if (!r.ended) return; // экран ждёт и пробует сам, песня та же
      if (this.hope(ws)) return;
      const { n, times } = this.refused;
      const past = n === r.n ? times : 0;
      if (past + 1 >= REFUSED) return;
      this.refused = { n: r.n + 1, times: past + 1 };
    }
    const stuck = !!ws.data.last?.stuck;
    if (this.show.report({ ...r, pos: this.peak.pos, stuck }, this.upcoming)) {
      // Перебивка пошла в эфир: эти факты и новости комната услышала
      if (this.show.s.intro && !before) {
        this.breaks++;
        if (news) this.parts.news.aired(news, hhmm(this.show.zone));
        for (const [song, fact] of Object.entries(facts)) if (fact) this.trivia.told(this.tale, song, fact);
      }
      this.publish(undefined, r.ended ? "ended" : undefined);
    } else {
      this.progress();
      void this.prepare();
    }
    this.save();
  }

  // Полночь

  private born = Date.now();
  /** Репетиция: какая «полночь» назначена. 0: репетиции нет */
  private drill = 0;
  private eveOn = false;
  private eveSeen: string | undefined;
  /** Пока полночь идёт, её расписание не меняется, даже если голос или запись пришли только что */
  private frozen: Eve | null = null;
  /** Запись, которую успели узнать до начала */
  private recIn = "";
  private hushed = 0;
  private announcementCountry?: Country;

  private eve(): Eve {
    const now = Date.now();
    if (this.frozen) {
      const e = this.frozen;
      e.canSkip = now >= e.at && sceneAt(plan(e), now) === "film";
      return e;
    }
    const { s, zone } = this.show;
    const country = s.country ?? "ru";
    const { drill } = this;
    const at = drill || newYear(now, zone);
    const choice: Choice = s.eve ?? DEFAULT;
    const said = (text: string): Said => ({
      text,
      voice: this.voice.ready(text),
      seconds: Math.round((this.voice.seconds(text) ?? 1.5 + text.length / 14) * 10) / 10,
    });
    const make = (rec: Eve["rec"]): Eve => ({
      choice: drill && choice === "tv" ? "bells" : choice,
      country,
      confirmed: !!s.country,
      picked: s.eve !== null,
      at,
      rec,
      // Слова нужны только ближе к делу, весь вечер их не пересылаем
      speech:
        at - now < HORIZON
          ? [...SPEECH, choice === "show" && rec ? BEFORE.show : BEFORE.bells].map((x) => said(x))
          : [],
      cheer: said(CHEER),
      drill: !!drill,
      off: s.eveOff === at,
    });
    // В этом году в эфир берём только российское обращение. Репетировать можно с любым местным файлом.
    const rec = drill ? this.midnight.any(country) : country === "ru" ? this.midnight.real(yearOf(at, zone)) : null;
    let eve = make(rec);
    if (rec && !drill) {
      // Не врываемся на полуслове, если запись появилась слишком поздно.
      const start = plan({ ...eve, choice: "show", off: false })!.from;
      if (now < start || now - this.born < 60_000) this.recIn = rec.id;
      if (this.recIn !== rec.id) eve = make(null);
    }
    if (!sceneAt(plan(eve), now)) eve.reminder = reminder(eve, now);
    return eve;
  }

  /** Экран пропал и не сказал, что договорил перебивку. Говорим за него: иначе «Дальше» прерывало бы тишину */
  private expire() {
    if (!this.show.overdue) return;
    this.show.do({ a: "said", x: this.show.s.sayn });
    this.publish();
    this.save();
  }

  /** Раз в секунду: пора ли начинать, кончилось ли, не появилась ли запись. */
  tick() {
    if (this.empty) return;
    this.roll();
    this.relag();
    this.expire();
    if (this.weak.over()) this.publish();
    const now = Date.now();
    if (this.past && now >= this.past.till) this.past = null;
    if (this.offer !== this.offered) this.publish();
    const { show } = this;
    const { on, mode } = show.s;
    const eve = this.eve();
    const until = eve.at - now;
    if (!this.eveOn && noAddress(eve) && until < HORIZON && until > 29 * 60_000 && show.s.announcedAt !== eve.at) {
      const country = eve.country!;
      const text = announcement(country);
      if (this.announcementCountry !== country) {
        this.announcementCountry = country;
        void this.voice.say(text);
      }
      if (until <= 30 * 60_000 && on && mode !== "tv" && !show.moment && this.tvs.length) {
        show.s.announcedAt = eve.at;
        const seconds = this.voice.seconds(text) ?? 1.5 + text.length / 14;
        eve.announcement = { from: now + 1500, said: { text, seconds, voice: this.voice.ready(text) } };
      }
    }
    const p = plan(eve);
    if (eve.choice === "tv" && !eve.off && on && !show.moment && now >= eve.at - HUSH && now < eve.at)
      if (this.hushed !== eve.at) {
        this.hushed = eve.at;
        if (mode !== "tv") show.do({ a: "go", x: "tv" });
        this.publish();
        this.save();
        return;
      }
    const active = on && mode !== "tv" && !show.moment && sceneAt(p, now) !== "";
    if (active !== this.eveOn) {
      this.eveOn = active;
      this.frozen = active ? eve : null;
      if (active) show.giveWay();
      else {
        if (now >= eve.at && !eve.off) show.celebrate(p?.film != null && eve.skippedAt === undefined);
        this.drill = 0;
      }
      this.publish();
      this.save();
      if (!active) {
        void this.compose();
        void this.read();
      }
    } else if (this.drill && (!p || now >= p.to)) {
      this.drill = 0; // репетицию назначили, а показать не вышло
      this.publish();
    } else if (JSON.stringify(this.eve()) !== this.eveSeen) {
      for (const x of [...eve.speech, eve.cheer]) if (!x.voice && eve.speech.length) void this.voice.say(x.text);
      this.publish();
    }
  }

  /** Команды полуночи. true: дальше команду не пускаем */
  private eveDo({ a, x }: Command): boolean {
    if (this.frozen?.announcement && (a === "country" || a === "eve")) {
      if (!(a === "eve" && x === "off") && !this.show.do({ a, x })) return true;
      // Выход из объявления не отменяет настоящую полночь.
      this.frozen = null;
      this.tick();
      return true;
    }
    if (a === "drill") {
      const { on, mode } = this.show.s;
      const now = Date.now();
      const soon = newYear(now, this.show.zone) - now;
      if (this.eveOn || !on || mode === "tv" || this.show.moment || (soon < 30 * 60_000 && soon > -5 * 60_000))
        return true;
      this.drill = now + 60_000;
      const p = plan({ ...this.eve(), off: false })!;
      this.drill = x === "short" ? now + 40_000 : now + 6000 + this.drill - p.from;
      for (const { said } of p.lines) if (!said.voice) void this.voice.say(said.text);
      this.publish();
      return true;
    }
    if ((a === "next" || a === "right") && this.frozen) {
      const now = Date.now();
      if (now >= this.frozen.at && sceneAt(plan(this.frozen), now) === "film") {
        // После поздравления не возвращаемся в ещё идущую запись, даже после перезапуска.
        if (!this.frozen.drill) this.show.s.eveOff = this.frozen.at;
        this.frozen.skippedAt = now;
        this.save();
        this.publish();
      }
      return true;
    }
    if (a === "eve" && x === "off") {
      if (!this.eveOn) return true;
      if (this.drill) this.drill = 0;
      else this.show.s.eveOff = this.frozen!.at;
      this.frozen = null;
      this.tick();
      return true;
    }
    return !VOLUME.includes(a);
  }

  /** Сообщение в СМС-чат. Ответ модератора видит только тот, кто писал, паузу после сообщения все пульты вечера */
  private async texted(ws: Socket, { name, text }: { name: unknown; text: unknown }) {
    const answer = await this.sms.send(name, text, ws.data, () => this.publish(this.phones));
    this.reply(ws, answer);
    if (!answer.id) return;
    const mine = JSON.stringify({ type: "mine", id: answer.id } satisfies FromServer);
    for (const c of this.clients) if (c.data.tv) c.send(mine);
  }

  /** Клип по ссылке: показываем на пульте, как идут дела, и ставим в очередь. */
  private async fetch(raw: string, ip: string, me: string) {
    const read = readLink(raw);
    const id = `link:${"link" in read ? linkId(read.link) : crypto.randomUUID()}`;
    const waits = this.asked.filter((x) => x.state === "wait");
    const same = waits.find((x) => x.id === id);
    if (same) {
      same.by.add(me);
      return this.publish(me);
    }
    const site = linkIn(raw)?.site;
    const title = site ? clipFrom(site) : "Клип по ссылке";
    const stop = new AbortController();
    const clip: Guest = { id, artist: "", title, state: "wait", by: new Set([me]), stop };
    const fail = (note: string) => this.hold(Object.assign(clip, { state: "fail", note }));
    const refuse = (note: string) => {
      fail(note);
      this.publish(me); // остальные об этой ссылке и не знали
    };
    if ("why" in read) return refuse(SAY[read.why]);
    const { link } = read;
    const ready = (song: Song) => {
      const { id, artist, title } = song;
      this.hold(Object.assign(clip, { id, artist, title, state: "ready", note: undefined }));
      this.show.addSong(song, [...clip.by][0]);
      this.publish();
      this.save();
    };
    // Этот самый ролик уже есть среди песен эфира: качать нечего
    const ours = youtubeId(link);
    const known = ours && this.show.byClip(ours);
    if (known) return ready(known);
    if (this.show.s.mine.length + waits.length >= MINE) return refuse(`В одном эфире помещается ${MINE} своих клипов`);
    if (!LIMITS.links.ok(ip)) return refuse("Слишком много ссылок подряд, передохните полчаса");
    const step = (stage: Stage, title = clip.title) => {
      if (stop.signal.aborted) return;
      Object.assign(clip, { title, note: STAGES[stage] });
      this.publish(this.phones);
    };
    this.hold(clip);
    step("queue");
    try {
      const song = await this.links.add(link, step, stop.signal);
      pulse.service("clip", true);
      if (!stop.signal.aborted) ready(song);
    } catch (e) {
      if (stop.signal.aborted) return;
      console.log("Клип не скачался:", link, e instanceof Fail ? `${e.kind}: ${e.detail}` : e);
      countFail(link, e);
      fail(e instanceof Fail ? e.message : SAY.other);
      this.publish(this.phones);
    }
  }
  /** Держит строку в списке. Те, что ещё качаются, на виду всегда, из остальных только последние */
  private hold(clip: Guest) {
    const rest = this.asked.filter((x) => x !== clip && x.id !== clip.id);
    const old = new Set(rest.filter((x) => x.state !== "wait").slice(0, -ASKED));
    this.asked = [...rest.filter((x) => !old.has(x)), clip];
  }
  /** Гость передумал или прочитал отказ. Тот же ролик мог прислать и другой телефон, тогда он остаётся */
  private dismiss(id: string, me: string) {
    const clip = this.asked.find((x) => x.id === id);
    if (!clip?.by.delete(me) || clip.by.size) return;
    this.asked = this.asked.filter((x) => x !== clip);
    clip.stop.abort();
  }
  /** Клипы гостей глазами одного телефона: чужих отказов он не видит, про свои знает, что они его */
  private clipsFor(me: string): Asked[] {
    const seen = this.asked
      .filter((x) => x.state !== "fail" || x.by.has(me))
      .map(({ by, stop: _, ...x }): Asked => ({ ...x, ...(by.has(me) && { mine: true }) }));
    const known = new Set(seen.filter((x) => x.state === "ready").map((x) => x.id));
    const rest = this.show.s.mine.filter((x) => !known.has(x.id));
    return [...rest.map(({ id, artist, title }) => ({ id, artist, title, state: "ready" as const })), ...seen];
  }

  /** Готовит кадры открытой передачи. */
  private async compose() {
    const { story } = this.show.s;
    if (!story || story.slides || this.preparing) return;
    this.preparing = true;
    const slides = await (this.parts[OWNER[story.name]] as Part).slides(story.name).catch((e: unknown) => {
      console.log("Передача не собралась:", e instanceof Error ? e.message : e);
      journal.note("error", "Передачи", e, placeOf(e));
      return [];
    });
    this.preparing = false;
    if (this.show.s.story !== story) return void this.compose();
    const first = slides.find((x) => x.say)?.say;
    if (first) await this.voice.say(first);
    if (this.show.s.story !== story) return void this.compose();
    this.show.ready(slides);
    this.renew(); // пока готовился голос, гости могли что-то поменять
    this.publish();
    this.save();
    void this.read();
  }

  private renew() {
    const { story } = this.show.s;
    const slides = story && (this.parts[OWNER[story.name]] as Part).fresh?.(story.name);
    if (slides) this.show.renew(slides);
  }

  /** Кадр держим, пока Аркадий не договорит и его не успеют прочитать, потом листаем сами. */
  private arm() {
    const { slide, script } = this.show;
    const { story, game, mode, paused, on, say, sayn } = this.show.s;
    const reacting = mode === "game" && game?.phase === "react";
    const place = slide
      ? `${story!.name}${story!.i}`
      : mode === "game" && game && ["react", "title", "end"].includes(game.phase)
        ? `${game.phase}${game.i}${reacting ? ":" + sayn : ""}`
        : "";
    // Слова есть, но ещё не звучат: ждём, пока подготовится голос
    const wait = this.empty || paused || this.eveOn || !on || (script && !say && this.turn.key !== place);
    const key = wait ? "" : place;
    if (key === this.turn.key) return;
    clearTimeout(this.turn.timer);
    this.turn = { key };
    if (!key || slide?.stay === 0) return;
    // На телевизоре реплика начинается чуть позже, и после неё нужна пауза
    const duration = script ? this.voice.seconds(script) : null;
    if (reacting && duration) {
      this.turn.reaction = { id: sayn, playing: new Set(), waiting: false };
    }
    // После паузы и перезапуска сервера он не начинает заново, а продолжает
    const gone = script && say === readable(script) ? this.show.s.aloud.ran / 1000 : 0;
    const talk = script ? Math.max(0, (duration ?? 3 + script.length / 15) + 2.6 - gone) : 0;
    const read = slide ? Math.max(6, 4 + `${slide.title}${slide.text ?? ""}`.length / 14) : 0;
    this.turnAfter(key, Math.max(talk, slide?.stay ?? read, game?.phase === "end" ? 10 : 0));
  }
  private spoke(ws: Socket) {
    const r = this.turn.reaction;
    if (!r?.playing.delete(ws) || !r.waiting || r.playing.size) return;
    clearTimeout(this.turn.timer);
    this.turnAfter(this.turn.key, 0);
  }
  private turnAfter(key: string, seconds: number) {
    this.turn.timer = setTimeout(() => {
      this.roll();
      if (this.turn.key !== key || this.eveOn) return;
      // На медленных экранах звук может отстать. Ждём окончания, но не навсегда,
      // если браузер завис или потерял связь. Явное «Дальше» обходит таймер.
      const r = this.turn.reaction;
      if (r && r.playing.size && !r.waiting) {
        r.waiting = true;
        return this.turnAfter(key, 12);
      }
      if (!this.show.do({ a: "ok" })) return;
      this.publish();
      this.save();
      void this.compose(); // после «Особого момента» могла вернуться несобранная передача
      void this.read();
    }, seconds * 1000);
  }

  // Сбор «Вопросов от своих». Два телефона могут прислать вопросы почти одновременно.
  private comments: Comment[] = [];
  private voiceRetry = 0;

  private collecting() {
    const { on, mode, card, talks } = this.show.s;
    return on && mode === "studio" && card === TILES.length && talks && !this.eveOn && !this.closed && !this.empty;
  }

  private discardComments(id?: string) {
    const first = this.comments[0];
    if (!first) return;
    this.comments = id === undefined ? [] : this.comments.filter((c) => c.id !== id);
    if (this.comments[0] === first) return;
    clearTimeout(first.timer);
    // У другой реплики (например, правил) уже свой номер. Её не трогаем.
    if (first.spoken && first.sayn === this.show.s.sayn && this.show.s.say) this.show.do({ a: "hush" });
  }

  /** Только голова очереди может занять микрофон. Смена кадра или чужая реплика отменяет ожидание. */
  private comment() {
    const first = this.comments[0]!;
    const { sayn, paused } = this.show.s;
    if (!this.collecting() || (first.sayn !== undefined && first.sayn !== sayn)) return this.discardComments();
    if (paused) {
      clearTimeout(first.timer);
      first.timer = undefined;
      return;
    }
    if (first.sayn === undefined) {
      first.sayn = sayn;
      void this.prepareComment(first);
      return;
    }
    if (!first.line || first.timer) return;
    if (!first.spoken) {
      this.show.say(first.line);
      first.sayn = this.show.s.sayn;
      first.spoken = true;
      this.save();
    }
    // Оставляем время на рассылку, появление Аркадия (450 мс) и паузу после слов (600 мс).
    // Уже прозвучавшее не в счёт: после паузы и перезапуска сервера он продолжает
    const seconds = this.voice.seconds(first.line) ?? reading(first.line);
    first.timer = setTimeout(
      () => {
        this.discardComments(first.id);
        this.publish();
      },
      seconds * 1000 + 1200 + this.gap() - this.show.s.aloud.ran,
    );
  }

  private async prepareComment(first: Comment) {
    const { text, answer } = this.show.s.own.find((q) => q.id === first.id)!;
    const { line, fallback } = await ownComment(
      text,
      first.n,
      (task, max) =>
        Date.now() >= this.voiceRetry && this.asks++ < ASKS && this.allowed()
          ? shortly(this.brain.write(task, [], max, hhmm(this.show.zone)), 1800)
          : null,
      answer,
    );
    if (this.comments[0] !== first) return;
    let voice = this.voice.ready(line);
    if (!voice && Date.now() >= this.voiceRetry) {
      voice = await shortly(this.voice.say(line), 1800);
      if (this.comments[0] !== first) return;
      if (!voice) this.voiceRetry = Date.now() + 15_000;
    }
    // Для заготовки deliver() заберёт голос из кэша, а без него останутся субтитры.
    first.line = readable(voice ? line : fallback);
    this.publish();
  }

  /** Читает вопрос или ответ. Пока голос готовился, могли уйти дальше: тогда молчит. */
  private async read() {
    const text = this.show.script;
    const { story } = this.show.s;
    if (!text) return;
    await this.voice.say(text);
    if (this.show.script !== text || this.eveOn) return;
    if (story?.name === "news") this.parts.news.aired(text, hhmm(this.show.zone));
    this.show.say(readable(text));
    this.publish();
    this.save();
    // Следующую реплику готовим заранее
    if (this.show.slide) {
      const after = story?.slides?.[story.i + 1]?.say;
      if (after) void this.voice.say(after);
      return;
    }
  }

  /** Озвучивает заранее всё, что в игре может прозвучать следующим. */
  private rehearse() {
    const { game: g, mode } = this.show.s;
    if (!g || mode !== "game" || g.phase === "end") return;
    const { phase, i } = g;
    const lines =
      phase === "answer"
        ? ([-1, 0, 1, 2] as const).map((team) => reaction(g, team))
        : phase === "ask"
          ? [speech(g, i, "answer")]
          : phase === "react" && i + 1 === g.list.length
            ? [speech(g, i, "end")]
            : [phase === "react" ? i + 1 : i].flatMap((k) => [speech(g, k, "title"), speech(g, k, "ask")]);
    for (const x of lines) if (x) void this.voice.say(x);
  }

  /** Реплика, которая в игре точно прозвучит следующей: экран возьмёт её запись заранее. Кто угадал, ещё неизвестно,
   *  поэтому после ответа не называем ничего */
  private get following() {
    const { game: g, mode } = this.show.s;
    if (!g || mode !== "game") return null;
    const { phase, i } = g;
    if (phase === "title") return speech(g, i, "ask");
    if (phase === "ask") return speech(g, i, "answer");
    if (phase === "rules") return speech(g, i, opening(g, i));
    if (phase !== "react") return null;
    if (i + 1 === g.list.length) return speech(g, i, "end");
    return speech(g, i + 1, opening(g, i + 1));
  }

  private get pair() {
    const b = this.show.between;
    return b ? `${b.prev.id}\n${b.next.id}` : "";
  }
  /** Готовая перебивка. null: её нет, или она уже не к месту, потому что сменились очередь или новости */
  private get upcoming() {
    const { pair, text, news } = this.line;
    return text && pair === this.pair && (!news || this.parts.news.holds(news)) ? text : null;
  }

  /** Ближе к концу песни сочиняет и озвучивает перебивку. Сменилась очередь: сочиняет заново. */
  private async prepare() {
    const { between, s } = this.show;
    const { pair } = this;
    if (!between || !s.dur || s.dur - s.pos > LEAD || pair === this.line.pair) return;
    // Поддельный телевизор мог бы «доигрывать» песни пачками и сжечь дневной запас ответов
    if (Date.now() - this.prepared < 30_000) return;
    this.prepared = Date.now();
    const facts: Trivium = {};
    for (const s of [between.prev, between.next]) facts[s.id] = this.trivia.pick(this.tale, s.id);
    this.line = { pair, text: "", facts };
    const news = await this.parts.news.between(this.breaks);
    // Письмо на бис не читаем. Модель молчит: тоже выручает почта
    const mail = this.trivia.fresh(this.tale, between.next.id, letter(between.next.id));
    const own =
      news || (mail && postman(this.breaks)) || !this.allowed()
        ? null
        : await this.brain.between(between, this.lines, this.facts, facts, hhmm(this.show.zone));
    const spoken = news
      ? `Новости между песнями! ${news} А дальше ${called(between.next)}!`
      : (own ?? mail ?? plain(between));
    if (news && this.line.pair === pair) this.line.news = news;
    // Прозвучит не факт, а письмо: его и запомним
    if (!own && this.line.pair === pair) this.line.facts = mail && !news ? { [between.next.id]: mail } : {};
    await this.voice.say(spoken);
    const text = readable(spoken);
    if (this.line.pair !== pair) return;
    this.line.text = text;
    this.lines = [...this.lines, text].slice(-5);
    if (this.voice.ready(text)) this.publish(); // экраны возьмут запись заранее
  }

  /** Пока идёт опенинг, озвучивает приветствие с первой песней. */
  private async introduce() {
    const text = entrance(this.show.cur);
    if (this.show.s.say !== text || this.voice.ready(text)) return;
    if ((await this.voice.say(text)) && this.show.s.say === text) this.publish();
  }

  private remember(list: string[]) {
    const fresh = list.filter((x) => x && !this.facts.some((f) => f.text === x));
    this.facts = [...this.facts, ...fresh.map((x) => ({ id: crypto.randomUUID(), text: x }))].slice(-FACTS);
    return fresh.length > 0;
  }

  /** О чём была прошлая подсказка: «не получилось» относится к ней */
  private helped: { id: string; me: string; at: number } | null = null;
  private aid(text: string, me: string, solo: boolean): Aid | undefined {
    const { helped, show } = this;
    const fresh = helped?.me === me && Date.now() - helped.at < 5 * 60_000 ? helped.id : undefined;
    const topics = pickTopics(text, fresh);
    if (!topics.length) return;
    const { on, mode, paused, mute } = show.s;
    const tvs = this.tvs.length;
    return { topics, now: { on, mode, paused, mute, doing: doing(show.s), solo, tvs } };
  }
  /** Под ответом на телефоне спросившего появятся точные шаги и кнопка справки */
  private guide(aid: Aid, chose: string | null | undefined, me: string) {
    const t = chosen(aid, chose);
    if (!t) return;
    this.helped = { id: t.id, me, at: Date.now() };
    const { id, q: title, show } = t;
    const card: FromServer = { type: "help", id, title, text: brief(t, aid.now), show };
    for (const c of this.clients) if (!c.data.tv && c.data.me === me) c.send(JSON.stringify(card));
  }

  /** Молчать в ответ невежливо: гость решит, что всё сломалось */
  private async tired() {
    const line = TIRED[this.asks % TIRED.length]!;
    const { show } = this;
    await this.voice.say(line);
    if (this.show !== show || this.show.moment || this.eveOn) return;
    this.show.say(line);
    this.publish();
  }

  private async ask(text: string, me: string, solo: boolean) {
    if (!text || this.thinking) return;
    this.discardComments();
    if (this.asks++ >= ASKS) return this.tired();
    this.thinking = true;
    this.publish();
    const aid = this.aid(text, me, solo);
    const { show } = this;
    const {
      say: said,
      remember,
      help,
    } = await this.brain.answer(
      text,
      this.talk,
      this.show.cur,
      [...this.facts, ...this.parts.news.memory().map((x) => ({ id: "", text: x }))],
      hhmm(this.show.zone),
      aid,
    );
    if (this.show !== show) return; // спрашивала прошлая компания
    // Подсказка приходит сразу, пока голос ещё готовится
    if (aid) this.guide(aid, help, me);
    await this.voice.say(said);
    if (this.show !== show) return;
    this.talk = [...this.talk, { role: "user", content: text }, { role: "assistant", content: said } as Turn].slice(
      -12,
    ) as Turn[];
    this.remember(remember);
    this.thinking = false;
    if (!this.show.moment && !this.eveOn) this.show.say(readable(said));
    this.publish();
    this.save();
  }

  /** Пишем не чаще трёх раз в секунду: громкость на пульте крутят быстро, а диск один на всех */
  private disk = new Soon(
    () => this.write(),
    () => 300,
  );
  private save() {
    if (this.closed) return;
    Object.assign(this.known, { at: Date.now(), on: this.show.s.on });
    this.disk.ask();
  }
  finish() {
    // Саму реплику не снимаем: сервер перезапускают, а экраны её договаривают
    clearTimeout(this.comments[0]?.timer);
    this.disk.finish();
  }
  remind = () => this.publish();
  /** Вечер ушёл из памяти. Его могли уже открыть заново из файла, поэтому сюда больше не пишем */
  private closed = false;
  close() {
    this.finish();
    this.viewed(); // закрыли раньше, чем прошла минута: простой уже сложен, без минут он весил бы больше
    this.closed = true;
  }
  private write() {
    const { known } = this;
    // Кончилось место на диске: эфир идёт дальше, просто без записи
    safely("Файл вечера", () =>
      writeJson(this.file, {
        ...this.show.s,
        eveRussia2027: true,
        menuSize: TILES.length,
        menu: TILES.map(tileKey),
        code: known.code,
        pin: known.pin,
        who: known.who,
        demo: known.demo,
        facts: this.facts,
        parts: { ...this.saved(), owners: this.show.owners, tale: this.tale, weak: this.weak.told } satisfies Parts,
      }),
    );
  }

  private saved() {
    return Object.fromEntries(Object.entries(this.parts).map(([k, p]) => [k, p.save()]));
  }

  /** Чем больше экранов и пультов, тем реже рассылка: шумная комната не должна тормозить соседей */
  private gap = () => Math.max(60, this.clients.size * 6);

  private get time() {
    this.roll();
    const { n, pos, dur } = this.show.s;
    return JSON.stringify({ type: "progress", n, pos, dur } satisfies FromServer);
  }
  private ticks = new Soon(() => {
    const text = this.time;
    for (const ws of this.clients) if (ws !== this.lead) ws.send(text);
  }, this.gap);
  private progress() {
    this.watch.see(this.show);
    this.ticks.ask();
  }

  /** Кому отправить: всем или только телефонам с этими кодами */
  private to: "all" | Set<string> = new Set();
  private mail = new Soon(() => {
    safely("Рассылка", () => this.deliver());
    const { answers } = this;
    this.answers = [];
    for (const answer of answers) answer();
  }, this.gap);
  private gets = ({ data: { tv, me } }: Socket, to = this.to) => to === "all" || (!tv && to.has(me));

  private get phones() {
    return [...this.clients].flatMap(({ data }) => (data.tv ? [] : [data.me]));
  }
  /** only: коды телефонов, если остальных новость не касается */
  private publish(only?: string | string[], cause?: "ended" | "lesson") {
    if (this.comments.length) this.comment();
    this.watch.see(this.show, cause);
    this.arm();
    if (only === undefined) this.to = "all";
    else if (this.to !== "all") for (const me of [only].flat()) this.to.add(me);
    this.mail.ask();
  }
  private deliver() {
    const { to } = this;
    this.to = new Set();
    this.roll();
    const { zone } = this.show;
    const tvs = this.tvs.length;
    const remotes = [...this.clients].filter((ws) => !ws.data.tv).length;
    const sizes = [...this.clients].map((ws) => ws.data.full).filter((x) => x !== undefined);
    const full = sizes.length ? sizes.includes(true) : undefined;
    const { say } = this.show.s;
    const voice = say ? this.voice.ready(say) : null;
    const midnight = this.eve();
    this.eveSeen = JSON.stringify(midnight);
    const { lag } = this;
    const { offer } = this;
    if (to === "all") {
      this.lagSeen = JSON.stringify(lag);
      this.offered = offer;
    }
    const view = {
      ...this.show.view(),
      ...lag,
      remotes,
      tvs,
      full,
      voice,
      thinking: this.thinking,
      midnight,
      evening: offer,
      era: this.era,
      opener: opener.ready,
    };
    if (view.story && this.show.moment) view.story.help = !this.led;
    const state = { ...view, zone, code: this.known.code, pin: this.known.pin };
    // Общее для всех собираем один раз, своё у телефона только клипы, заказы и «parts»
    const screens: string[] = [];
    const phones: string[] = [];
    const smsWait = this.sms.wait(this.id);
    const next = this.upcoming ?? this.following;
    const soon = (next && this.voice.ready(next)) || undefined;
    for (const ws of this.clients) {
      const { tv, me, home } = ws.data;
      if (!this.gets(ws, to)) continue;
      if (tv) {
        const layout = (ws.data.legacyMenu ? 0 : ws.data.noCollect ? 1 : 2) + potterAt(ws.data) * 3;
        const plain = !!ws.data.noAds && state.game?.name === "frame";
        const text = (screens[layout + (home ? 9 : 0) + (plain ? 18 : 0)] ??= JSON.stringify({
          ...state,
          ...(plain && { game: { ...state.game!, media: null } }),
          ...this.show.menuFor(ws.data),
          up: state.up.slice(0, SHOWN),
          soon,
          told: this.show.told,
          home,
          mirrors: ws.data.legacyMenu
            ? undefined
            : mirrors.give(
                this.id,
                [state.song, ...state.next].map((x) => x.clip),
                state.mode === "game" && state.game?.media ? [state.game.media] : [],
              ),
        } satisfies FromServer));
        const weak = this.clip && this.weak.words(ws.data);
        ws.send(weak ? `${text.slice(0, -1)},${JSON.stringify({ weak } satisfies Partial<View>).slice(1)}` : text);
        continue;
      }
      const phone = (phones[potterAt(ws.data)] ??= JSON.stringify({
        ...state,
        ...(this.show.told && { say: null }),
        ...this.show.menuFor(ws.data),
        facts: this.facts,
        own: this.show.s.own.map(({ id, text }) => ({ id, text })),
        tuning: this.show.tuning,
        ...(smsWait && { smsWait }),
      } satisfies FromServer).slice(0, -1));
      const parts = Object.fromEntries(Object.entries(this.parts).map(([k, p]) => [k, p.view(me)]));
      const own = { asked: this.clipsFor(me), orders: this.show.ordersOf(me), parts } satisfies Partial<View>;
      ws.send(`${phone},${JSON.stringify(own).slice(1)}`);
    }
  }
}
