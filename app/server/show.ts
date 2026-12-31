import { opening, type Quiz, reaction, type Saved as SavedGame, speech, viewGame } from "./game.ts";
import { FIRST, LATER_ARTISTS } from "./first.ts";
import { previousFrames } from "./frames.ts";
import { previousPotter } from "./potter.ts";
import { entrance, HELLOS, opener } from "./hello.ts";
import { CHOICES, type Country, DEFAULT, lands, newYear } from "./parts/midnight-plan.ts";
import { ADULT, allowed, byDefault, fits, type Phase, phaseAt, rough, SHELVES, type Taste, tuning } from "./taste.ts";
import { GUIDE, PANEL, tileKey } from "../tiles.ts";
import { gameTurn, hhmm, MOSCOW, OWN_MIN } from "../shared.ts";
import { reading } from "../web/pieces.ts";
import type {
  Command,
  Mode,
  MomentKind,
  Report,
  Slide,
  Song,
  State,
  StoryName,
  Tile,
  Tuning,
  View,
} from "../shared.ts";

type Saved = State & {
  prev: Mode;
  i: number;
  order: string[];
  shift: Record<string, number>;
  hist: [string, string][];
  /** Сколько песен прослушано после последней перебивки */
  since: number;
  /** Настройка плейлиста */
  taste: Taste;
  /** Отложенные свайпом: стоят в самом конце очереди */
  later: string[];
  /** Поставленные рукой: стоят, где поставили, даже если настроение другое */
  held: string[];
  /** Для какой части вечера сложена очередь */
  phase: Phase | null;
  game: SavedGame | null;
  /** Передача. slides = null: ещё сочиняется */
  story: { name: StoryName; title: string; slides: Slide[] | null; i: number; back?: Back; fromMenu?: boolean } | null;
  /** Вопросы, которые здесь уже были */
  used: string[];
  own: { id: string; text: string; answer: string }[];
  /** Клипы гостей по ссылке, живут сутки */
  mine: Song[];
  /** Полночь, из которой вышли, и пояс, поправленный с телефона */
  country: Country | null;
  announcedAt: number;
  eveOff: number;
  zoneFix: number | null;
  /** Реклама. from: с какого времени ждём следующего показа, shown: сколько уже было.
   *  now: soon выйдет после этой песни, air идёт сейчас, null ни то ни другое */
  ad: { from: number | null; shown: number; now: "soon" | "air" | null };
  /** Сколько мс реплика say уже в эфире без пауз, когда это посчитали и сколько она может звучать. song: это перебивка.
   *  Лежит в файле: сервер перезапустили на полуслове, и экраны договаривают */
  aloud: { ran: number; at: number; max: number; song: boolean };
};
/** Куда вернуться после «Особого момента» и какую песню включить на «Да» */
type Back = { mode: Mode; story: Saved["story"]; song: string | null };
/** Сколько вопросов помнит комната. Во всех играх вместе их меньше, так что забывать приходится только свои */
const USED = 1500;
/** Песни по обе стороны перебивки */
export type Between = { prev: Song; next: Song };
type Random = () => number;
type Menu = { legacyMenu?: boolean; noCollect?: boolean; noPotter?: boolean; potterLast?: boolean };
/** За сколько миллисекунд ждём второе нажатие стрелки */
const TWICE = 2500;
/** Двое гостей нажали «Дальше» вместе: второе нажатие приходит не позже */
const TOGETHER = 2500;
/** Экран говорит, где песня, раз в пять секунд. Молчит столько миллисекунд: его слово больше не в счёт */
export const SILENT = 12_000;
/** Столько миллисекунд после перемотки ещё может прийти отчёт о прежнем месте */
const PASSED = 5000;
/** На столько секунд отчёт с нового места расходится с часами сервера и без ошибки */
const ROUGH = 0.3;
/** Сколько сердечек помнит один вечер */
const LOVED = 200;
/** Сколько песен вперёд видно. Заказов больше: пульту показываем их все */
export const SHOWN = 40;
/** Столько помним отменённое, если ту же песню следом ещё и смахнули */
const UNDO = 60_000;
/** Реклама: первый раз через час, второй ещё через час, и на этот вечер всё. Ролик один и тот же, чаще он надоест */
export const AD_FIRST = 60 * 60_000;
export const AD_AGAIN = 60 * 60_000;
export const AD_TIMES = 2;
/** Телевизор не выключали до следующего дня: это уже другой вечер */
const AD_FORGET = 12 * 3600_000;
/** Столько до и после полуночи обходимся без рекламы */
const AD_CLEAR = 20 * 60_000;
/** Столько мс сверх своей длины реплика ещё может звучать: перед приветствием идёт кино на 15 секунд, студия выезжает,
 *  запись открывается не сразу. Срок никого не обрывает: по нему снимаем intro и решаем, жива ли реплика из файла */
const LAG = 20_000;
/** Вечер сменился: на столько дальше уходит номер песни. Экран без связи листает их сам и мог уйти вперёд */
const AHEAD = 100;

const MODES: readonly string[] = ["studio", "clip", "rest", "tv", "menu", "game", "story"] satisfies Mode[];
const round = (x: number, digits = 1) => Math.round(x * 10 ** digits) / 10 ** digits;
/** Телевизор присылает что угодно: берём только настоящее время */
const seconds = (x: unknown) => (typeof x === "number" && x > 0 && x < 86_400 ? round(x) : 0);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** Часов на одну песню вместе с разговорами: по ним прикидываем, во сколько она прозвучит */
const SONG = 1 / 12;
/** Сколько ближайших песен не трогаем, когда вечер переходит к танцам */
const SOON = 5;

/** Порядок на вечер: обязательные песни раньше, новогодние размазаны, один исполнитель не идёт подряд.
 *  Те, что все переключают, в самом конце, на каких бы полках ни стояли.
 *  С часом начала песни ещё и берутся с полок этого времени: за столом семейные, после полуночи танцы.
 *  `before`: что прозвучит перед ними, того же исполнителя сразу следом не ставим. */
export function makeOrder(songs: Song[], random: Random = Math.random, hour?: number, before: Song[] = []): string[] {
  const good = songs.filter((s) => !s.dull);
  if (good.length && good.length < songs.length) {
    const first = makeOrder(good, random, hour, before);
    const ahead = [...before, ...first.slice(-4).map((id) => good.find((s) => s.id === id)!)];
    const bad = songs.filter((s) => s.dull);
    return [...first, ...makeOrder(bad, random, hour === undefined ? hour : hour + first.length * SONG, ahead)];
  }
  const back = (song: Song) => (hour !== undefined && (rough(song) || LATER_ARTISTS.has(song.artist)) ? 1 : 0);
  const slots = songs.map((song) => ({ song, at: random() * (song.must ? 0.6 : 1) + back(song) }));
  for (const group of new Set(songs.map((s) => s.group))) {
    const part = slots.filter((x) => x.song.group === group).sort((a, b) => a.at - b.at);
    part.forEach((x, k) => (x.at = 0.35 * x.at + (0.65 * (k + random())) / part.length));
  }
  const all = slots.sort((a, b) => a.at - b.at).map((x) => x.song);
  const out: Song[] = [];
  let phase: Phase | null = null;
  let shelves = [{ share: 1, turn: 0, left: [...all] }];
  while (out.length < all.length) {
    const now = hour === undefined ? null : phaseAt(hour + out.length * SONG);
    if (now && now !== phase) {
      phase = now;
      const gone = new Set(out);
      shelves = SHELVES[now].map(([share]) => ({ share, turn: random() * share, left: [] as Song[] }));
      for (const s of all) if (!gone.has(s)) shelves[SHELVES[now].findIndex(([, is]) => is(s))]!.left.push(s);
    }
    const open = shelves.filter((x) => x.left.length);
    for (const x of open) x.turn += x.share;
    const shelf = open.reduce((a, b) => (b.turn > a.turn ? b : a));
    shelf.turn -= 1;
    const last = new Set([...before, ...out].slice(-4).map((s) => s.artist));
    const k = shelf.left.findIndex((s) => !last.has(s.artist));
    out.push(...shelf.left.splice(Math.max(k, 0), 1));
  }
  return out.map((s) => s.id);
}

/** Состояние эфира. Только логика: без сети, браузера и файлов. */
export class Show {
  readonly songs: Map<string, Song>;
  readonly s: Saved;
  /** Пояс телевизора, в минутах от Гринвича. Сервер может стоять в другой стране */
  zone = MOSCOW;
  suggested?: Country;
  /** Рекламный ролик. null: рекламы нет */
  ad: Song | null = null;
  /** Сколько секунд звучит запись этой реплики. null: записи нет */
  seconds: (text: string) => number | null = () => null;

  constructor(
    songs: Song[],
    private tiles: Tile[],
    saved: Partial<Saved> = {},
    private random: Random = Math.random,
    private quiz: Quiz = () => [],
    /** Чей заказ: код телефона по песне, пока она стоит в заказах или играет.
     *  Лежит отдельно от `s`: всё оттуда рассылается гостям, а коды никому не показываем */
    public owners: Record<string, string> = {},
  ) {
    if (!songs.length) throw new Error("Для эфира нет ни одной песни");
    songs = [...songs, ...(saved.mine ?? [])];
    this.songs = new Map(songs.map((s) => [s.id, s]));
    // Перечислены все поля: незнакомое из файла вечера не берём, иначе его разослали бы гостям
    const fresh: { [K in keyof Required<Saved>]: Saved[K] } = {
      on: false,
      mode: "studio",
      prev: "clip",
      paused: false,
      vol: 60,
      mute: false,
      kar: true,
      sms: true,
      sel: 0,
      card: null,
      qr: false,
      i: 0,
      q: 0,
      n: 1,
      pos: 0,
      dur: 0,
      seek: 0,
      hist: [],
      shift: {},
      talks: true,
      taste: {},
      phase: null,
      game: null,
      story: null,
      used: [],
      own: [],
      mine: [],
      loved: [],
      later: [],
      held: [],
      wide: undefined,
      eve: null,
      country: null,
      announcedAt: 0,
      eveOff: 0,
      zoneFix: null,
      ad: { from: null, shown: 0, now: null },
      since: 1, // первая перебивка уже после первой песни
      sayn: 0,
      again: null,
      panel: null,
      intro: false,
      say: null,
      aloud: { ran: 0, at: 0, max: 0, song: false },
      order: [],
    };
    const { again, panel, intro, say, aloud, order } = fresh;
    const ours = Object.entries(saved).filter(([key]) => Object.hasOwn(fresh, key));
    this.s = { ...fresh, ...Object.fromEntries(ours), again, panel, order };
    // Экраны ещё договаривают: снять реплику значило бы оборвать их. В старых файлах срока нет, там она уже не звучит
    this.wear();
    if (this.s.aloud.ran >= this.s.aloud.max) Object.assign(this.s, { intro, say, aloud });
    // У открытой игры или карточки мог смениться номер в меню.
    const { game, story, mode, card } = this.s;
    if (card !== null && card !== tiles.length) {
      const k = tiles.findIndex((t) => t.action === "orders");
      this.s.card = k < 0 ? null : k;
      if (k >= 0) this.s.sel = k;
    } else if (mode === "game" && game) {
      const k = tiles.findIndex((t) => t.game === game.name);
      if (k >= 0) this.s.sel = k;
    } else if (mode === "story" && story) {
      const k = tiles.findIndex((t) => t.story === story.name);
      if (k >= 0) this.s.sel = k;
    }
    const old = saved.order ?? [];
    const kept = old.filter((id) => this.songs.has(id));
    const known = new Set(kept);
    this.s.order = [
      ...kept,
      ...makeOrder(
        songs.filter((s) => !known.has(s.id)),
        random,
      ),
    ];
    // Клипы гостей живут сутки. Исчез заказанный: заказов меньше. Исчез тот, что играл: вступает следующий, как после «Дальше»
    const { i, q, n } = this.s;
    const left = (from: number, to: number) => old.slice(from, to).filter((id) => known.has(id)).length;
    const orders = left(i + 1, i + 1 + q);
    Object.assign(this.s, { i: Math.min(left(0, i), this.s.order.length - 1), q: orders });
    const gone = old.length > 0 && !known.has(old[i] ?? "");
    // Кого ставили рукой, спрашиваем сразу: settle забудет про ту, что стала текущей
    const held = new Set(this.s.held);
    if (gone) Object.assign(this.s, { q: Math.max(0, orders - 1), n: n + 1, pos: 0, dur: 0 });
    this.zone = this.s.zoneFix ?? this.zone;
    this.s.hist = this.s.hist.filter(([id]) => this.songs.has(id));
    const first = old.length ? undefined : this.opening();
    if (first) this.s.order = [first, ...this.s.order.filter((id) => id !== first)];
    // Песни добавились: очередь складываем заново, иначе новые стояли бы в самом конце
    this.tune(kept.length < this.s.order.length);
    this.turn = this.ordered;
    this.settle();
    // Клип исчез, а следом без заказа стояла запрещённая 18+ или скрытая
    if (gone && !orders && !(held.has(this.cur.id) ? this.allowed : this.free)(this.cur.id)) this.jump();
  }

  /** Относится к дому, а не к компании за столом: переходит и в новый вечер, и обратно. Выбор на полночь и выход из неё
   *  тоже, иначе куранты пропали бы или пробили второй раз. Счётчики только растут: по ним узнаём опоздавшее */
  private get house() {
    const { vol, mute, kar, sms, shift, wide, eve, country, announcedAt, eveOff, zoneFix, n, seek, sayn } = this.s;
    return {
      vol,
      mute,
      kar,
      sms,
      shift: { ...shift },
      wide,
      eve,
      country,
      announcedAt,
      eveOff,
      zoneFix,
      n: n + AHEAD,
      seek,
      sayn,
    };
  }
  /** Новый вечер в том же доме. Из прошлого берём ещё номера показанных кадров и вопросов про Гарри Поттера,
   *  чтобы они не повторялись. Настроение уходит, а с ним и разрешение на песни 18+ */
  afresh() {
    const guests = new Set(this.s.mine.map((x) => x.id));
    const songs = [...this.songs.values()].filter((x) => !guests.has(x.id));
    const { used } = this.s;
    const saved = { ...this.house, used: [...previousFrames(used), ...previousPotter(used)] };
    const next = new Show(songs, this.tiles, saved, this.random, this.quiz);
    next.zone = this.zone;
    next.ad = this.ad;
    next.seconds = this.seconds;
    return next;
  }
  /** Этот вечер вернули вместо другого: идёт с того же места. Экран ещё открывает клип, и его первым отчётам
   *  верим как после перемотки */
  revive(other: Show) {
    Object.assign(this.s, other.house);
    this.zone = other.zone;
    this.giveWay();
    this.sought = { n: this.s.n, at: Date.now(), ran: 0 };
  }

  /** Первая песня нового вечера: случайная из FIRST. Ни одна не подходит: песня этого часа, а не 18+ */
  private opening(): string | undefined {
    const sounds = (id: string) => !this.songs.get(id)!.quietStart;
    const list = FIRST.filter((id) => this.songs.has(id) && sounds(id) && this.fits(id));
    if (list.length) return list[Math.floor(this.random() * list.length)];
    const usual = this.arrange(this.s.order.filter(this.fits));
    return usual.find(sounds) ?? usual[0];
  }
  private hour = () => (Date.now() / 3_600_000 + this.zone / 60) % 24;
  private arrange(ids: string[], before: string[] = []) {
    const [songs, played] = [ids, before].map((list) => list.map((id) => this.songs.get(id)!)) as [Song[], Song[]];
    const all = makeOrder(songs, this.random, byDefault(this.s.taste) ? this.hour() : undefined, played);
    // Сначала любимые, отложенные в самом конце
    const { loved, later } = this.s;
    const rank = (id: string) => (later.includes(id) ? 2 : loved.includes(id) ? 0 : 1);
    return [0, 1, 2].flatMap((r) => all.filter((id) => rank(id) === r));
  }
  /** Скрытая песня, на которой нет сердечка: стоит в самом хвосте и сама не звучит */
  private shy = (id: string) => !!this.songs.get(id)!.hidden && !this.s.loved.includes(id);
  private fits = (id: string) => !this.shy(id) && fits({ ...this.songs.get(id)!, hidden: false }, this.s.taste);
  private allowed = (id: string) => allowed(this.songs.get(id)!, this.s.taste);
  /** Может встать сама, когда подходящих нет: не запрещённая и не скрытая */
  private free = (id: string) => this.allowed(id) && !this.shy(id);
  /** Песня может стоять впереди: подходит по настроению или её поставили рукой. Запрет 18+ и рука не отменяет */
  private stays = (id: string) => this.allowed(id) && (this.s.held.includes(id) || this.fits(id));
  /** Впереди должны стоять подходящие песни. Лишние уходят в конец, остальные своих мест не меняют: гость видит эту очередь.
   *  Подходящие кончились: берём уже сыгранные. */
  private tune(anew = false) {
    const s = this.s;
    const k = s.i + 1 + s.q;
    let soon = 0;
    const phase = phaseAt(this.hour());
    if (phase !== s.phase) {
      // Настало другое время вечера: ближайшие песни гости уже видят, меняем дальше
      if (!anew && s.phase && byDefault(s.taste)) soon = SOON;
      anew ||= byDefault(s.taste);
      s.phase = phase;
    }
    if (!anew && s.order[k] && s.order.slice(k, k + SHOWN).every(this.stays)) return;
    const now = s.order.slice(s.i, k);
    let head = s.order.slice(0, s.i);
    const tail = s.order.slice(k);
    // Под такое настроение песен нет совсем: играет что угодно, кроме запрещённого и скрытого
    const ok = [...tail, ...head].some(this.stays) ? this.stays : this.free;
    let good = tail.filter(ok);
    if (!good.length) {
      anew = true;
      good = head.filter(ok);
      head = head.filter((id) => !ok(id));
    }
    if (!good.length) return;
    if (anew) {
      const stay = good.map((id, n) => n < soon || s.held.includes(id));
      const others = this.arrange(
        good.filter((_, n) => !stay[n]),
        [...now, ...good.slice(0, soon)],
      );
      good = good.map((id, n) => (stay[n] ? id : others.shift()!));
    }
    s.order = [...head, ...now, ...good, ...tail.filter((id) => !ok(id))];
    s.i = head.length;
  }
  /** Гости сменили настроение или перемешали очередь: складываем её заново, поставленных рукой больше нет */
  private retune() {
    this.s.held = [];
    this.tune(true);
  }
  /** Карточки вкусов. Считаем заново, только когда сменились вкусы или песни */
  private cards: { key: string; made: Tuning } | null = null;
  get tuning() {
    const key = `${this.songs.size} ${JSON.stringify(this.s.taste)}`;
    if (this.cards?.key !== key) this.cards = { key, made: tuning(this.songs.values(), this.s.taste) };
    return this.cards.made;
  }

  private at(k: number): Song {
    const { order } = this.s;
    return this.songs.get(order[(k + order.length) % order.length]!)!;
  }

  get cur(): Song {
    return this.advert ? this.ad! : this.here;
  }
  /** Место в очереди. Ролик рекламы в ней не стоит: пока он идёт, здесь ещё песня, после которой он вышел */
  private get here(): Song {
    return this.at(this.s.i);
  }
  /** Идёт реклама */
  private get advert() {
    return !!this.ad && this.s.ad.now === "air";
  }
  /** Доиграет песня, и выйдет реклама. Только поверх клипов: в меню, игре и за столом не мешаем */
  private get adNext() {
    return !!this.ad && this.s.ad.now === "soon" && this.s.mode === "clip" && this.adFits;
  }
  private get adFits() {
    const now = Date.now();
    return Math.abs(newYear(now, this.zone) - now) > AD_CLEAR;
  }
  /** Вступила песня: пора ли поставить после неё рекламу. Решаем заранее, чтобы экран успел её скачать */
  private planAd() {
    const { ad } = this.s;
    if (!this.ad || !this.s.on || ad.now === "soon") return;
    const past = ad.from === null ? 0 : Date.now() - ad.from;
    if (ad.from === null || (ad.shown && past > AD_FORGET)) this.s.ad = { from: Date.now(), shown: 0, now: null };
    else if (ad.shown < AD_TIMES && past >= (ad.shown ? AD_AGAIN : AD_FIRST) && this.adFits) ad.now = "soon";
  }

  /** Что звучит дальше, как это видят на пульте */
  private get up(): Song[] {
    const { i, q, order } = this.s;
    const up = Array.from({ length: Math.min(order.length - 1, Math.max(SHOWN, q)) }, (_, k) => this.at(i + 1 + k));
    // Дальше неподходящих не показываем: до них очередь не дойдёт
    const end = up.findIndex((x, k) => k >= Math.max(1, q) && !this.stays(x.id));
    return end > 0 ? up.slice(0, end) : up;
  }

  view(): Omit<View, "remotes" | "tvs" | "home" | "voice" | "thinking" | "facts" | "opener"> {
    const {
      prev: _p,
      since: _s,
      used: _u,
      own: _o,
      mine: _m,
      taste: _t,
      phase: _h,
      later: _l,
      held: _d,
      country: _country,
      announcedAt: _announced,
      eveOff: _e,
      zoneFix: _z,
      ad: _a,
      aloud: _w,
      game,
      story,
      i: _i,
      order: _r,
      shift,
      hist,
      ...state
    } = this.s;
    const brief = ({ id, artist, title }: Song) => ({ id, artist, title });
    const onAir = (s: Song) => {
      const { clip, gain, words, v } = s;
      return {
        ...brief(s),
        clip,
        v,
        gain,
        words,
        shift: round(s.shift + (shift[clip] ?? 0), 2),
        moved: shift[clip] ?? 0,
      };
    };
    const { up } = this;
    return {
      type: "state",
      ...state,
      ownCount: this.s.own.length,
      game: game && viewGame(game),
      story: story && this.viewStory(),
      song: onAir(this.cur),
      next: [...(this.adNext ? [this.ad!] : []), ...up].slice(0, 4).map(onAir), // столько начал экран берёт заранее, целиком он качает две первые
      up: up.map((s) => s.id),
      hist: hist.slice(-50).reverse(),
    };
  }

  say(text: string, intro = false) {
    const max = 1000 * Math.max(this.seconds(text) ?? 0, reading(text)) + LAG;
    const aloud = { ran: 0, at: Date.now(), max, song: intro };
    Object.assign(this.s, { say: text, sayn: this.s.sayn + 1, intro, aloud });
  }
  /** Время реплики идёт, а на паузе стоит вместе с ней */
  private wear() {
    const { say, paused, aloud } = this.s;
    if (say === null) return;
    const now = Date.now();
    if (!paused) aloud.ran += Math.max(0, now - aloud.at);
    aloud.at = now;
  }
  /** Перебивку должны были уже договорить, а экран пропал и не сказал */
  get overdue() {
    const { intro, aloud } = this.s;
    return intro && aloud.ran >= aloud.max;
  }
  /** Перебивку договорили. Слова ещё лежат, но только для экрана, который отстал: пультам их больше не показываем */
  get told() {
    return this.s.aloud.song && !this.s.intro;
  }

  private quiet() {
    Object.assign(this.s, { say: null, intro: false });
  }

  /** Песня, перебивка, две песни, перебивка. Только поверх клипов: в меню и за столом не мешаем. */
  get between(): Between | null {
    const { on, mode, talks, since, i } = this.s;
    if (this.advert || this.adNext) return null;
    return on && mode === "clip" && talks && since >= 1 ? { prev: this.cur, next: this.at(i + 1) } : null;
  }

  private go(mode: Mode) {
    // Час считаем с включения эфира, в том числе время первой песни.
    if (!this.s.on && this.ad) this.s.ad.from = Date.now();
    Object.assign(this.s, { mode, card: null, say: null, intro: false, on: true, qr: false, again: null, panel: null });
    // Игру или передачу включили посреди рекламы: ролик стихает и уступает песне. Показ не в счёт, выйдет позже ещё раз
    if (this.advert && (mode === "game" || mode === "story")) {
      this.s.ad.now = "soon";
      this.s.pos = 0; // это место ролика, а не песни: в истории она уже есть
      this.jump();
    }
  }

  /** До какого времени место песни уже посчитано */
  private counted = Date.now();
  /** Сколько ещё верим, что эта песня идёт. Ноль: ждём слова экрана */
  private trust = { n: 0, ms: 0 };
  /** Какую песню и когда перемотали, ran: сколько миллисекунд она с тех пор могла идти.
   *  Экран сказал, что он на новом месте: at снова ноль */
  private sought = { n: 0, at: 0, ran: 0 };
  /** Песня стоит, пока экран не скажет, что пошла */
  halt() {
    this.trust.ms = 0;
  }
  /** Вместо песни на экранах отрывок или мультик. Потом клип откроется заново, и экран скажет, с какого места */
  get cutaway() {
    const { mode, game, story } = this.s;
    return mode === "game" ? !!game && !!viewGame(game).media : mode === "story" && story?.name === "guide";
  }
  /** Песня сейчас должна идти, хотя бы фоном */
  get goes() {
    const { on, paused, mode } = this.s;
    return on && !paused && mode !== "tv" && !this.cutaway && !this.moment;
  }
  /** Отчёт разминулся с перемоткой: он ещё о прежнем месте.
   *  Кто перемотал, тот не раньше нового места и ушёл от него не дальше, чем прошло времени. На паузе оно не идёт */
  outdated({ n, pos }: Report) {
    const { sought } = this;
    if (typeof pos !== "number" || n !== sought.n || Date.now() - sought.at >= PASSED) return false;
    const ahead = seconds(pos) - this.s.pos;
    return ahead < -ROUGH || ahead > sought.ran / 1000 + ROUGH;
  }
  /** Между отчётами экрана место песни идёт само: зовут перед каждой переменой и рассылкой. stands: на экранах полночь */
  roll(stands = false) {
    const { s, trust } = this;
    this.wear();
    if (this.cutaway) this.halt();
    const now = Date.now();
    if (stands || !this.goes || trust.n !== s.n || !trust.ms) {
      if (!stands && this.goes) this.sought.ran += now - this.counted;
      this.counted = now;
      return;
    }
    // Считаем целыми десятыми, остаток ждёт следующего раза: иначе при частых нажатиях время бы замерло
    const tenths = Math.max(0, Math.floor(Math.min(now - this.counted, trust.ms) / 100));
    this.counted += tenths * 100;
    trust.ms -= tenths * 100;
    s.pos = round(Math.min(s.dur, s.pos + tenths / 10));
  }

  /** self: песню сменил не гость. Она доиграла или её клип не открылся */
  private jump(back = false, ended = false, self = ended) {
    const s = this.s;
    if (this.advert) {
      s.ad = { from: Date.now(), shown: s.ad.shown + 1, now: null };
      // Песня перед рекламой уже в истории. «Назад» начинает её сначала, если 18+ за это время не выключили
      if (back && this.allowed(this.here.id)) return this.start();
    } else if (ended && !back && this.adNext) {
      this.log();
      this.quiet();
      s.ad.now = "air";
      return this.start();
    } else if (ended || s.pos >= 20) this.log();
    // Песня сменилась сама под голос ведущего: он договаривает уже поверх новой. Сменил гость: замолкает и тот экран,
    // который отстал и ещё не договорил, поэтому смотрим не на intro
    // В приветствии названа первая песня: переключили её — объявление тоже снимаем
    if ((s.aloud.song && !self) || (s.say && s.say === entrance(this.cur))) this.quiet();
    if (back) this.stepBack();
    else {
      s.i = (s.i + 1) % s.order.length;
      s.q = Math.max(0, s.q - 1);
      this.tune();
    }
    this.wake(this.cur.id);
    this.away.delete(this.cur.id);
    this.settle();
    this.planAd();
    this.start();
  }
  /** Экран начинает то, что теперь в эфире, с нуля */
  private start() {
    Object.assign(this.s, { n: this.s.n + 1, pos: 0, dur: 0, paused: false });
  }
  /** Песня прозвучала: в историю. Пролистанное туда не пишем */
  private log() {
    const { s } = this;
    s.since++;
    s.hist = [...s.hist, [this.cur.id, hhmm(this.zone)] as [string, string]].slice(-200);
  }

  /** «Назад»: прерванная песня пойдёт следующей. Есть заказы: она встаёт перед ними, а сами они остаются как были */
  private stepBack() {
    const s = this.s;
    const { id } = this.cur;
    // Перед первой песней стоит последняя. Запрещённые 18+ пропускаем, скрытые тоже, если сегодня не звучали
    const before = Array.from({ length: s.order.length - 1 - s.q }, (_, k) => this.at(s.i - 1 - k).id);
    const last = before.find((x) => this.free(x) || (this.allowed(x) && s.hist.some(([h]) => h === x)));
    // Заказана вся музыка, прошлой песни не осталось: эту просто начинаем сначала
    if (!last) return;
    // Прерванная 18+ при запрете и скрытая были заказом, им и остаются
    if (s.q || this.songs.get(id)!.hidden || !this.allowed(id)) {
      this.remember(id);
      this.turn = [id, ...this.turn.filter((x) => x !== id)];
      s.q++;
    } else this.hold(id);
    // Заказы идут сразу за текущей, поэтому не мы к прошлой, а она к нам
    const order = s.order.filter((x) => x !== last);
    s.i = order.indexOf(id);
    s.order = order.toSpliced(s.i, 0, last);
  }

  /** Ставит песню на место `to` после текущей и возвращает её прежнее расстояние от текущей. */
  private move(id: string, to: number) {
    const s = this.s;
    const k = s.order.indexOf(id);
    const far = k - s.i;
    s.order.splice(k, 1);
    if (far < 0) s.i--;
    s.order.splice(Math.min(s.order.length, s.i + to), 0, id);
    return far;
  }

  /** Песня с таким клипом, если она уже есть в эфире */
  byClip(clip: string) {
    return [...this.songs.values()].find((s) => s.clip === clip);
  }

  /** Клип по ссылке: встаёт в конец заказов. who: чей телефон его прислал */
  addSong(song: Song, who?: string) {
    const s = this.s;
    if (!this.songs.has(song.id)) {
      this.songs.set(song.id, song);
      s.mine = [...s.mine, song];
      s.order.push(song.id);
    }
    this.do({ a: "add", x: song.id }, who);
  }

  /** Песню снова ждут: она больше не отложена */
  private wake(id: string) {
    const { s } = this;
    if (!s.later.includes(id)) return;
    s.later = s.later.filter((k) => k !== id);
    this.away.delete(id);
  }
  /** Песни, которые унесли свайпом, и отменённые заказы: пригодится для «Вернуть» */
  private away = new Map<string, { far: number; ordered: boolean; loved: boolean; owner?: string; at: number }>();

  /** Сердечко: песня встаёт сразу за заказами и прежними любимыми. Место уже сыгранной не меняем */
  private love(id: string) {
    const s = this.s;
    if (s.loved.includes(id)) {
      s.loved = s.loved.filter((k) => k !== id);
    } else {
      this.wake(id);
      let to = s.q + 1;
      while (s.loved.includes(s.order[s.i + to]!)) to++;
      s.loved = [...s.loved, id].slice(-LOVED);
      if (s.order.indexOf(id) - s.i > to && this.fits(id)) this.move(id, to);
    }
    // Скрытую держало впереди одно сердечко. Его сняли или вытеснило новое: уходит
    this.tune();
    return true;
  }

  /** Где песня стояла до заказа: отменят, и она туда вернётся. Сыгранной место в самом конце */
  private place = new Map<string, number>();
  private remember(id: string) {
    const at = this.s.order.indexOf(id);
    this.place.set(id, at > this.s.i ? at : Infinity);
  }

  private queued(id: string) {
    const far = this.s.order.indexOf(id) - this.s.i;
    return far > 0 && far <= this.s.q;
  }
  private get ordered() {
    const { order, i, q } = this.s;
    return order.slice(i + 1, i + 1 + q);
  }
  /** Заказы в том порядке, в каком их делали, вместе с отменёнными. Очередь идёт в нём же, поэтому по нему видно,
   *  куда вернуть отменённый, даже если песни за это время сменились */
  private turn: string[];
  private order(id: string, to: number, who?: string) {
    this.s.q++;
    this.move(id, to);
    if (who) this.owners[id] = who;
  }
  /** Песню перетащили и поставили сразу после `after`. Среди заказов она заказ, ниже них играет сама по себе */
  private put(id: string, after: string, who?: string) {
    const s = this.s;
    // Пульт ставит первую песню сразу за тем, что сейчас в эфире.
    if (this.advert && after === this.cur.id) after = this.here.id;
    const seen = [this.here, ...this.up].map((x) => x.id);
    if (id === after || !seen.includes(after) || !(seen.includes(id) || s.later.includes(id))) return false;
    // Очередь идёт по кругу: после последней песни снова сыгранные
    const { length } = s.order;
    const [from, far] = [id, after].map((x) => (s.order.indexOf(x) - s.i + length) % length) as [number, number];
    const to = from < far ? far : far + 1;
    if (to === from) return false;
    const was = this.queued(id);
    const q = s.q - (was ? 1 : 0);
    // Заказ остаётся им и в конце заказов, а новая песня становится заказом, только если встала перед каким-нибудь
    const ordered = to <= (was ? q + 1 : q);
    if (!ordered && !this.allowed(id)) return false;
    // Ставят за сыгранной: всё до неё снова впереди
    const k = s.order.indexOf(after) + 1;
    if (k <= s.i) Object.assign(s, { order: [...s.order.slice(k), ...s.order.slice(0, k)], i: s.i - k });
    this.wake(id);
    this.away.delete(id);
    if (!was) this.remember(id);
    this.turn = this.turn.filter((x) => x !== id);
    this.move(id, to);
    s.q = q + (ordered ? 1 : 0);
    if (ordered) {
      this.turn.splice(to > 1 ? this.turn.indexOf(this.at(s.i + to - 1).id) + 1 : 0, 0, id);
      if (!was && who) this.owners[id] = who;
    } else this.place.delete(id);
    this.hold(id);
    this.settle();
    return true;
  }
  private hold(id: string) {
    this.s.held = [...this.s.held.filter((x) => x !== id), id];
  }
  /** Сыгранные и отменённые заказы уже ничьи. Тот, что играет, пока чей-то: «Назад» вернёт его в очередь.
   *  Сыгранные, убранные и исчезнувшие рукой больше не поставлены */
  private settle() {
    const { owners } = this;
    this.s.held = this.s.held.filter((id) => id !== this.here.id && !this.away.has(id) && this.songs.has(id));
    const live = [this.here.id, ...this.ordered];
    this.owners = Object.fromEntries(live.flatMap((id) => (owners[id] ? [[id, owners[id]]] : [])));
  }
  /** Песни очереди, которые заказал этот телефон */
  ordersOf = (who: string) => this.ordered.filter((id) => this.owners[id] === who);

  /** Начинает игру или возвращается в недоигранную. */
  private play(name: SavedGame["name"]): boolean {
    const s = this.s;
    if (s.game?.name !== name || s.game.phase === "end") {
      const kind = "Вопрос от своих";
      const list = name === "own" ? s.own.map((q) => ({ ...q, kind })) : this.quiz(name, s.used, this.random);
      if (!list.length) return false;
      s.game = { name, list, i: 0, phase: "rules", score: [0, 0] };
      // Повтор уходит в конец, иначе он снова окажется самым давним
      const ids = new Set(list.map((q) => q.id));
      s.used = [...s.used.filter((id) => !ids.has(id)), ...ids].slice(-USED);
    }
    this.go("game");
    return true;
  }

  private viewStory(): View["story"] {
    const { name, title, slides, i, fromMenu } = this.s.story!;
    const { say: _, ...slide } = slides?.[i] ?? ({} as Slide);
    return { name, title, fromMenu, step: i, total: slides?.length ?? 0, slide: slides?.[i] ? slide : null };
  }

  /** Открывает передачу. Недосмотренную продолжает, для новой комната готовит кадры и зовёт `ready`. */
  private tell(name: StoryName, title: string) {
    if (this.s.story?.name !== name) this.s.story = { name, title, slides: null, i: 0 };
    // Недосмотренный урок можно продолжить уже из меню, даже если начали со стартового экрана.
    if (name === "guide" && this.s.mode !== "story") this.s.story.fromMenu = this.s.mode === "menu";
    this.go("story");
    return true;
  }
  ready(slides: Slide[]) {
    const { story } = this.s;
    if (!story || story.slides) return;
    if (slides.length) story.slides = slides;
    else this.endStory();
  }
  /** Данные передачи поменялись. Если показанные кадры те же, берём свежие, иначе спокойно досматриваем старые. */
  renew(slides: Slide[]) {
    const { story } = this.s;
    if (!story?.slides) return;
    const shown = (list: Slide[]) => JSON.stringify(list.slice(1, story.i + 1).map((x) => x.title));
    if (slides.length > story.i && shown(slides) === shown(story.slides)) {
      const old = this.slide?.say;
      story.slides = slides;
      if (this.slide?.say !== old) this.quiet(); // прежние слова к новому кадру не подходят
    } else if (this.s.mode !== "story") this.s.story = null; // никто не смотрит: в следующий раз начнём заново
  }
  /** «Особый момент» ложится поверх любого режима, а потом возвращает всё как было. */
  begin(slides: Slide[], song: string | null) {
    const { mode, story } = this.s;
    this.s.story = { name: "moment", title: "Особый момент", slides, i: 0, back: { mode, story, song } };
    this.go("story");
    this.s.paused = false;
  }
  get moment() {
    const { story, paused } = this.s;
    const { slide } = this;
    if (!slide || !story?.back) return null;
    const next = (story.slides?.[story.i + 1]?.kind as MomentKind | undefined) ?? null;
    const { say: _, ...seen } = slide;
    return { step: story.i, slide: seen, next, song: !!story.back.song, paused };
  }
  private giveBack({ mode, story, song }: Back) {
    const s = this.s;
    const yes = !this.moment?.next;
    s.story = story;
    s.paused = false;
    const same = mode === "rest" || (yes && ((mode === "game" && !!s.game) || (mode === "story" && !!story)));
    const ours = yes && song && this.songs.has(song) ? song : null;
    this.go(same && !ours ? mode : "clip");
    if (ours === this.cur.id) Object.assign(s, { n: s.n + 1, pos: 0, dur: 0 });
    else if (ours) this.do({ a: "playNow", x: ours });
    s.since = 0; // Аркадий ещё одну песню молчит
    return true;
  }
  private endStory() {
    const back = this.s.story?.back;
    if (back) return this.giveBack(back);
    const music = this.s.story?.name === "guide" && !this.s.story.fromMenu;
    this.s.story = null;
    if (this.s.mode === "story") this.go(music ? "clip" : "menu");
    return true;
  }
  /** Кадр, который сейчас на экране */
  get slide(): Slide | null {
    const { mode, story } = this.s;
    return mode === "story" ? (story?.slides?.[story.i] ?? null) : null;
  }
  private inStory(a: string): boolean {
    const { story } = this.s;
    if (!story || this.s.mode !== "story") return false;
    if (a === "stop") return this.endStory();
    const d = { ok: 1, open: 1, right: 1, left: -1 }[a];
    if (!d || !story.slides || story.i + d < 0) return false;
    this.quiet();
    this.s.paused = false;
    if (story.i + d >= story.slides.length) return this.endStory();
    story.i += d;
    return true;
  }

  private inGame(a: string, x?: string | number): boolean {
    const g = this.s.game;
    if (!g || this.s.mode !== "game") return false;
    // Доиграли: сразу обратно к песне. Бросили на полпути: в меню
    if (a === "stop" || (g.phase === "end" && a === "ok")) {
      this.s.game = null;
      this.go(g.phase === "end" ? "clip" : "menu");
      return true;
    }
    if (g.phase === "end") return false;
    if (g.phase === "rules") {
      if (a === "ok" || a === "open") g.phase = opening(g, g.i);
      else if (a === "left") g.again = (g.again ?? 0) + 1;
      else return false;
      this.quiet();
      return true;
    }
    if (g.phase === "title") {
      if (a !== "ok" && a !== "open" && a !== "right") return false;
      g.phase = "ask";
      this.quiet();
      return true;
    }
    if (g.phase === "ask") {
      if (a !== "ok" && a !== "open") return false;
      g.phase = "answer";
      this.quiet();
      return true;
    }
    if (g.phase === "answer") {
      const team = { left: 0, right: 1, ok: -1, down: -1, up: 2, score: x }[a];
      if (team !== 0 && team !== 1 && team !== -1 && team !== 2) return false;
      if (team === 0 || team === 2) g.score[0]++;
      if (team === 1 || team === 2) g.score[1]++;
      Object.assign(g, { phase: "react", react: reaction(g, team) });
      this.quiet();
      return true;
    }
    // Аркадий высказался об исходе, идём дальше
    if (a !== "ok" && a !== "open" && a !== "right") return false;
    this.quiet();
    if (g.i + 1 < g.list.length) Object.assign(g, { i: g.i + 1, phase: opening(g, g.i + 1) });
    else g.phase = "end";
    return true;
  }

  /** Когда нажали стрелку, которая ждёт второго раза */
  private pressed = 0;
  /** Во время клипа пульт как у плеера. Листаем и уходим вторым нажатием, чтобы не вышло случайно. */
  private player(a: "up" | "down" | "left" | "right"): boolean {
    const s = this.s;
    if (s.panel !== null) return this.inPanel(a);
    if (a === "up") {
      Object.assign(s, { panel: 0, again: null });
      return true;
    }
    const twice = s.again?.a === a && Date.now() - this.pressed < TWICE;
    this.pressed = Date.now();
    if (!twice) {
      s.again = { a, n: (s.again?.n ?? 0) + 1 };
      if (a === "left") this.do({ a: "seek", x: 0 });
      return true;
    }
    s.again = null;
    return this.do({ a: { left: "prev", right: "next", down: "back" }[a] });
  }
  private inPanel(a: "up" | "down" | "left" | "right" | "ok"): boolean {
    const s = this.s;
    const at = s.panel!;
    if (a === "up" && !at) return false;
    if (a === "up" || a === "down") {
      const to = at + (a === "up" ? -1 : 1);
      s.panel = to < PANEL.length ? to : null;
      return true;
    }
    const { key } = PANEL[at]!;
    if (key === "kar" || key === "talks") return this.do({ a: key });
    if (key === "eve") {
      const first = this.suggested ?? "ru";
      const options = ["bells", first, ...lands.filter((c) => c !== first), "tv"];
      const current = s.eve === "show" ? (s.country ?? first) : (s.eve ?? DEFAULT);
      const at = options.indexOf(current) + (a === "left" ? -1 : 1);
      const x = options[(at + options.length) % options.length]!;
      return this.do({ a: x === "bells" || x === "tv" ? "eve" : "country", x });
    }
    if (a === "ok") return false;
    return this.do({ a: a === "right" ? "vp" : "vm" });
  }

  /** Полночь занимает экран: Аркадий замолкает на своём месте, игра и передача ждут. */
  giveWay() {
    this.quiet();
    Object.assign(this.s, { panel: null, again: null, qr: false });
  }
  /** Новый год наступил. Игру и передачу продолжаем с того же места, иначе ставим новогоднюю песню. */
  celebrate(watched = false) {
    const s = this.s;
    s.paused = false;
    if (s.mode === "game" || s.mode === "story") return;
    if (s.mode !== "rest") this.go("clip");
    const ahead = s.order.map((_, k) => this.at(s.i + 1 + k));
    const song =
      (watched && ahead.find((x) => x.clip === "ng-vyuga-77" && this.fits(x.id))) ||
      ahead.find((x) => x.group === "ng" && x.id !== this.cur.id && this.fits(x.id));
    if (song?.id === this.cur.id) this.start();
    else if (song) this.do({ a: "playNow", x: song.id });
    else this.jump();
    s.since = 0;
  }

  /** Что Аркадий должен прочитать в игре прямо сейчас. */
  get script(): string | null {
    const { game, mode } = this.s;
    return this.slide?.say ?? (game && mode === "game" ? speech(game) : null);
  }

  /** Нажатие опоздало: человек видел другую песню или игру уже перелистнули. */
  missed = ({ n, a, turn }: Command) =>
    (n !== undefined && n !== this.s.n) || (turn !== undefined && turn !== gameTurn(a, this.s));
  /** Выключатель. want: чего хотят, 1 или 0, и опоздавшее второе нажатие первого не отменит. Без want переключаем */
  private flip(key: "mute" | "kar" | "sms" | "qr" | "talks" | "paused", want: unknown = this.s[key] ? 0 : 1) {
    if ((want !== 0 && want !== 1) || this.s[key] === !!want) return false;
    this.s[key] = !!want;
    return true;
  }
  /** Кто и когда прервал Аркадия кнопкой «Дальше» */
  private cut = { n: 0, at: 0, who: "" };

  /** У старой страницы может не быть «Что за кадром?» или «Гарри Поттера», а до 29 декабря он стоял последним.
   * Служебные кнопки и сбор вопросов идут сразу за видимыми плитками, но в комнате нумерация общая. */
  private menuLayout({ legacyMenu, noCollect, noPotter, potterLast }: Menu) {
    const count = this.tiles.length;
    let shown = this.tiles.map((_, i) => i);
    if (noPotter || potterLast) {
      const potter = this.tiles.findIndex((t) => t.game === "potter");
      shown = shown.filter((i) => i !== potter);
      if (!noPotter && potter >= 0) shown.push(potter);
    }
    if (legacyMenu) shown.shift();
    const last = shown.length;
    const collect = !legacyMenu && !noCollect;
    const visible = (i: number) => {
      const k = shown.indexOf(i);
      if (i < count) return k >= 0 ? k : i ? last - 1 : 0;
      return last + (i - count) - (!collect && i >= count + 3 ? 3 : 0);
    };
    const current = (i: number) => (i < last ? shown[i]! : count + (i - last));
    return { last, collect, visible, current };
  }

  menuFor(screen: Menu) {
    const { visible, collect } = this.menuLayout(screen);
    const { sel, card } = this.s;
    return {
      sel: visible(sel),
      card: card === null || (!collect && card === this.tiles.length) ? null : visible(card),
    };
  }

  /** Одна команда пульта. true, если что-то поменялось. who: код телефона, с которого она пришла */
  do(c: Command, who = "", screen: Menu = {}): boolean {
    if (this.missed(c)) return false;
    const { a, x, after } = c;
    const s = this.s;
    const other = typeof x === "string" && this.songs.has(x) && x !== this.here.id ? x : null;
    switch (a) {
      case "up":
      case "down":
      case "left":
      case "right": {
        if (s.mode === "game") return this.inGame(a);
        if (s.mode === "story") return this.inStory(a);
        if (s.on && (s.mode === "clip" || s.mode === "rest")) return this.player(a);
        if (s.mode !== "menu") return this.do({ a: "menu" });
        const { last, collect, visible, current } = this.menuLayout(screen);
        const sel = visible(s.sel);
        const flat = a === "left" || a === "right";
        // Служебные кнопки сохраняют номера last…last+2. Над ними — широкая строка вопросов
        // с номерами last+3…last+5: помним, из какой колонки на неё попали.
        const edge = (a === "down" && sel >= last - 3) || (a === "up" && sel < 3);
        if (sel >= last || edge) {
          const col = sel < last ? sel % 3 : (sel - last) % 3;
          const actions = last + col;
          const bottom = last - 1 - ((last - 1 - col) % 3);
          let next;
          if (flat) {
            next = sel + (a === "right" ? 1 : -1);
            if (sel >= last + 3 || next < last || next >= last + 3) return false;
          } else if (sel < last) next = a === "down" && collect ? actions + 3 : actions;
          else if (sel >= last + 3) next = a === "up" ? bottom : actions;
          else next = a === "down" ? col : collect ? actions + 3 : bottom;
          Object.assign(s, { sel: current(next), say: null });
          return true;
        }
        const d = { up: -3, down: 3, left: -1, right: 1 }[a];
        const k = sel + d;
        const sameRow = Math.floor(k / 3) === Math.floor(sel / 3);
        if (k < 0 || k >= last || (Math.abs(d) === 1 && !sameRow)) return false;
        Object.assign(s, { sel: current(k), say: null });
        return true;
      }
      case "menu":
        if (s.mode === "menu") return this.do({ a: "back" });
        if (s.mode !== "story" || !s.story?.fromMenu) s.prev = s.mode === "rest" ? "rest" : "clip";
        this.go("menu");
        return true;
      case "ok": {
        if (!s.on) {
          this.go("clip");
          this.say(opener.ready ? entrance(this.cur) : HELLOS[Math.floor(this.random() * HELLOS.length)]!);
          return true;
        }
        if (s.mode === "game") return this.inGame(a);
        if (s.mode === "story") return this.inStory(a);
        if (s.panel !== null) return this.inPanel(a);
        if (s.mode === "clip" || s.mode === "rest") return this.do({ a: "play", x });
        const { visible, current, collect } = this.menuLayout(screen);
        if (s.mode === "studio" && collect && s.card === this.tiles.length) return this.do({ a: "own" });
        if (s.mode !== "menu") return this.do({ a: "menu" });
        s.sel = current(visible(s.sel));
        const tile = this.tiles[s.sel];
        if (s.sel >= this.tiles.length + 3) return this.do({ a: "collect" });
        if (!tile) return this.do({ a: ["guide", "qr", "wide"][s.sel - this.tiles.length]! });
        if (tile.story) return this.tell(tile.story, tile.name);
        if (tile.game) return this.play(tile.game);
        if (tile.action === "karaoke") {
          s.kar = true;
          this.go("clip");
        } else {
          this.go("studio");
          s.card = s.sel;
        }
        this.say(tile.line);
        return true;
      }
      case "tile": {
        // Пульты, открытые до «Что за кадром?», присылают номер в старом меню.
        const old = ["battle", "orders", "karaoke", "news", "reviews", "art", "movies", "missions", "awards"];
        const name = typeof x === "number" ? old[x] : x;
        if (!name) return false;
        const k = this.tiles.findIndex((t) => tileKey(t) === name);
        if (k < 0) return false;
        if (s.mode !== "menu") this.go("menu");
        s.sel = k;
        return this.do({ a: "ok" });
      }
      case "wide":
        s.wide = (s.wide ?? 0) + 1;
        return true;
      case "guide":
        return this.tell("guide", GUIDE);
      case "collect":
        if (s.mode === "studio" && s.card === this.tiles.length) return false;
        if (s.mode !== "menu") s.prev = s.mode === "rest" ? "rest" : "clip";
        this.go("studio");
        s.card = this.tiles.length;
        if (s.sel < this.tiles.length + 3) s.sel = this.tiles.length + 4;
        return true;
      case "own":
        if (s.own.length < OWN_MIN) return false;
        s.game = null;
        return this.play("own");
      case "open":
      case "score":
      case "stop":
        return s.mode === "story" ? this.inStory(a) : this.inGame(a, x);
      case "back":
        if (s.qr) return this.do({ a: "qr" });
        if (!s.on) return false;
        if (s.panel !== null) return this.do({ a: "panel" });
        if (s.mode === "clip" || s.mode === "game" || s.mode === "story") return this.do({ a: "menu" });
        this.go(s.mode === "menu" ? s.prev : s.card !== null ? "menu" : "clip");
        return true;
      case "go":
        if (typeof x !== "string" || !MODES.includes(x)) return false;
        if ((x === "game" && !s.game) || (x === "story" && !s.story)) return false;
        if (x === "menu") return s.mode !== "menu" && this.do({ a: "menu" });
        this.go(x as Mode);
        return true;
      case "panel":
        if (s.panel === null) return false;
        s.panel = null;
        return true;
      case "vp":
      case "vm":
        s.mute = false;
        s.vol = clamp(s.vol + (a === "vp" ? 5 : -5), 0, 100);
        return true;
      case "vol":
        if (typeof x !== "number" || !Number.isFinite(x)) return false;
        Object.assign(s, { mute: false, vol: clamp(Math.round(x), 0, 100) });
        return true;
      case "mute":
      case "kar":
      case "sms":
      case "qr":
        return this.flip(a, x);
      case "talks":
        if (!this.flip(a, x)) return false;
        if (!s.talks) this.quiet(); // «Аркадий, тихо!»: замолкает на полуслове
        return true;
      case "play":
        return this.flip("paused", typeof x === "number" ? 1 - x : x);
      case "next":
        // Новая песня уже играет под голосом: пропускаем только разговор
        if (s.intro && s.since >= 0) {
          this.quiet();
          this.cut = { n: s.n, at: Date.now(), who };
          return true;
        }
        // Номер песни при этом прежний, и по нему не видно, что второй гость тоже прерывал Аркадия, а не песню
        if (c.n !== undefined && this.cut.n === s.n && this.cut.who !== who && Date.now() - this.cut.at < TOGETHER)
          return false;
        this.jump();
        return true;
      case "prev":
        this.jump(true);
        return true;
      case "seek":
        if (typeof x !== "number" || !Number.isFinite(x) || !s.dur) return false;
        s.pos = round(clamp(x, 0, s.dur - 1));
        this.sought = { n: s.n, at: Date.now(), ran: 0 };
        this.halt();
        s.seek++;
        return true;
      case "shift": {
        if (x !== 0.2 && x !== -0.2) return false;
        const { clip } = this.cur;
        s.shift[clip] = round((s.shift[clip] ?? 0) + x, 2);
        return true;
      }
      case "add":
        if (!other || this.queued(other)) return false;
        this.wake(other);
        this.away.delete(other);
        this.remember(other);
        this.turn = [...this.turn.filter((id) => id !== other), other];
        this.order(other, s.q + 1, who);
        return true;
      case "place":
        return !!other && typeof after === "string" && this.put(other, after, who);
      case "playNow":
        if (!other) return false;
        if (!this.queued(other)) s.q++;
        this.move(other, 1);
        this.jump();
        return true;
      case "song": {
        // По ссылке на песню: вечер начинается сразу с неё, без приветствия. Идёт свой: она вступает в нём, заказы остаются
        const song = typeof x === "string" && [...this.songs.values()].find(({ clip }) => clip === x);
        if (!song) return !s.on && this.do({ a: "ok" });
        if (song.id !== this.cur.id) this.do({ a: "playNow", x: song.id }, who);
        if (!s.on || s.mode !== "clip") this.go("clip");
        s.paused = false;
        return true;
      }
      case "love":
        return typeof x === "string" && this.songs.has(x) && this.love(x);
      case "later": {
        // Свайп: в самый конец очереди. Уже сыгранные там и стоят
        const far = other ? s.order.indexOf(other) - s.i : 0;
        if (!other || far < 1) return false;
        const ordered = this.queued(other);
        const now = Date.now();
        // Только что отменили или уже смахнули с другого телефона: вернуть надо то, что было до этого
        const was = this.away.get(other);
        const old = was && now - was.at < UNDO ? was : { far, ordered, loved: false, owner: this.owners[other] };
        this.away.set(other, { ...old, loved: old.loved || s.loved.includes(other), at: now });
        if (ordered) s.q--;
        s.loved = s.loved.filter((id) => id !== other);
        s.later = [...s.later.filter((id) => id !== other), other];
        this.move(other, s.order.length);
        this.settle();
        this.tune();
        return true;
      }
      case "recall": {
        const was = other ? this.away.get(other) : undefined;
        if (!other || !was || (!was.ordered && !this.allowed(other))) return false;
        this.away.delete(other);
        this.wake(other);
        if (was.loved) s.loved = [...s.loved, other];
        if (was.ordered) {
          const before = this.turn.slice(0, this.turn.indexOf(other)).filter((id) => this.queued(id));
          if (!this.place.has(other)) this.remember(other);
          this.order(other, before.length + 1, was.owner);
        } else {
          this.move(other, Math.max(was.far, s.q + 1));
          this.hold(other);
          this.tune(); // настроение могли сменить: за неподходящими её не видно
        }
        return true;
      }
      case "drop":
        if (!other || !this.queued(other)) return false;
        this.away.set(other, { far: 0, ordered: true, loved: false, owner: this.owners[other], at: Date.now() });
        s.q--;
        // Отменили, значит скоро не ждут, даже если песня и без заказа была бы следующей
        this.move(other, Math.max(s.q + 10, (this.place.get(other) ?? 0) - s.i));
        this.place.delete(other);
        this.settle();
        this.tune();
        return true;
      case "shuffle": {
        // Заказанное и уже сыгранное остаётся на местах
        const k = s.i + 1 + s.q;
        s.order = [...s.order.slice(0, k), ...this.arrange(s.order.slice(k))];
        this.retune();
        return true;
      }
      case "want": {
        if (typeof x !== "string") return false;
        const key = x.slice(1);
        const want = { "+": 1, "-": -1, "0": 0 }[x[0]!];
        if (x === "clear") s.taste = {};
        else if (key === ADULT) {
          s.taste = { ...s.taste, [key]: s.taste[key] ? 0 : 1 };
          this.retune();
          // Выключили, пока такая песня звучит: сразу переходим к следующей
          if (!this.advert && !this.allowed(this.cur.id)) this.jump();
          return true;
        } else if (want === undefined || !this.tuning.pills.some((p) => p.key === key)) return false;
        else if (want) s.taste = { ...s.taste, [key]: want };
        else delete s.taste[key];
        this.retune();
        return true;
      }
      case "country": {
        const country = lands.find((code) => code === x);
        if (!country || (country === s.country && s.eve === "show")) return false;
        s.country = country;
        s.eve = "show";
        return true;
      }
      case "eve": {
        const pick = CHOICES.find((c) => c === x);
        if (!pick || pick === s.eve) return false;
        s.eve = pick;
        return true;
      }
      case "zone":
        if (typeof x !== "number" || !Number.isInteger(x) || Math.abs(x) > 14 * 60) return false;
        s.zoneFix = this.zone = x;
        return true;
      case "hush":
        this.quiet();
        return true;
      case "said":
        // Экран сам договорил перебивку x. Это не приказ: слова оставляем, и сосед, который отстал, доиграет до конца.
        // Старый номер к новой реплике не относится
        if (!s.intro || x !== s.sayn) return false;
        s.intro = false;
        return true;
      default:
        return false;
    }
  }

  /** Телевизор сообщает, где сейчас клип и доиграл ли он. true, если песня сменилась. `line`: готовая перебивка. */
  report(r: Report, line: string | null = null): boolean {
    if (r.n !== this.s.n) return false;
    if (r.ended) {
      const talk = line && !r.broken && !r.alone && this.between;
      this.jump(false, !r.broken, true);
      if (talk) {
        this.say(line, true);
        this.s.since = 0;
      }
      return true;
    }
    if (r.stuck) this.halt();
    // Клип ещё не открылся, места у экрана нет: прежнее не стираем
    if (!seconds(r.dur)) return false;
    if (this.outdated(r)) return false;
    this.sought.at = 0;
    this.counted = Date.now();
    this.trust = { n: r.n, ms: r.stuck ? 0 : SILENT };
    this.s.pos = seconds(r.pos);
    this.s.dur = seconds(r.dur);
    if (!r.near || !line || this.s.intro || !this.between) return false;
    this.say(line, true);
    this.s.since = -1; // эта песня ещё не кончилась
    return true;
  }
}
