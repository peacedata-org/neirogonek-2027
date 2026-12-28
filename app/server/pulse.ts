/** Пульс сервиса: счётчики в памяти, раз в минуту уходят в базу пачкой. Сбой здесь никогда не доходит до эфира. */
import { createHash } from "node:crypto";
import { DAY, dayOf, HOUR, LIVES, MINUTE } from "../day.ts";
import type { Kind } from "./device.ts";
import type { Place } from "./geo.ts";

export { DAY, dayOf, HOUR, MINUTE };

/** Как мелко храним число: по минутам, по часам, по дням */
export const SPAN = { minute: 0, hour: 1, day: 2 } as const;
export type Span = (typeof SPAN)[keyof typeof SPAN];
/** Сколько живут минуты, часы и дни */
export const KEEP = { [SPAN.minute]: LIVES.minute, [SPAN.hour]: LIVES.hour, [SPAN.day]: LIVES.day } as const;
/** Верхней границы нет */
const EVER = Number.MAX_SAFE_INTEGER;
/** Число: сумма, сколько раз записано, наибольшее */
export type Cell = { sum: number; n: number; max: number };
export type Row = Cell & { span: Span; at: number; name: string };
/** Вечер помним, только чтобы не посчитать его дважды */
export type Mark = {
  id: string;
  at: number;
  seen: number;
  kind: Kind;
  steps: string;
  minutes: number;
  tag?: string;
  firstSong?: string;
  firstAt?: number;
  firstN?: number;
};
/** Эти шаги считаем и по метке ссылки */
const TAGGED = ["open", "on", "pair"];
/** Так помечены шаги, которые вечер прошёл ещё в прошлые сутки */
const WAS = "was:";
export type Store = {
  add(rows: Row[], marks: Mark[]): void;
  mark(id: string): Mark | null;
  /** С from и до to, само to уже не входит. prefix: начало имени или несколько начал, тогда база пройдена один раз */
  read(span: Span, from: number, prefix?: string | string[], to?: number): Row[];
  /** Начало первых суток, о которых есть числа. prefix: только такие. span и from: первая минута или час не раньше from */
  first(prefix?: string, span?: Span, from?: number): number | null;
};

/** Номер комнаты открывает вечер, поэтому наружу и в базу уходит только необратимый отпечаток */
export const shortRoom = (room: string) => createHash("sha256").update(`комната ${room}`).digest("hex").slice(0, 8);

/** Сколько минут слушали */
export const LISTENED = [5, 30, 60];
const NAMES = 5000; // разных чисел за минуту: дальше кто-то балуется
/** Сколько последних страниц помним. На каждую бывает до полусотни имён (gaps.ts, idle.ts), и все вместе они в NAMES помещаются */
const PAGES = 20;
/** Страница себя не назвала или назвала незнакомо */
export const NONE = "none";
/** last: когда сервер начал отдавать её в последний раз. Откатились: позже, чем since */
type Page = { version: string; since: number; last: number };
const guard =
  <A extends unknown[]>(work: (...a: A) => void) =>
  (...a: A) => {
    try {
      work(...a);
    } catch (e) {
      console.log("Счётчик споткнулся:", e instanceof Error ? e.message : e);
    }
  };

export class Pulse {
  private cells = new Map<string, Row>();
  private marks = new Map<string, Mark>();
  private dirty = new Set<string>();
  private firsts = new Map<string, number>();
  private store: Store | null = null;
  /** Почему база не пишется. Пусто: всё хорошо */
  trouble = "";
  saved = 0;
  /** До этого времени минуты не целы: база не писалась, и они не поместились в памяти */
  lost = 0;
  /** Сколько отказов подряд у голоса, нейросети и клипов, и когда был последний успех */
  readonly streak = new Map<string, { bad: number; good: number }>();
  /** Последние показания, чтобы не ждать конца минуты */
  readonly now = new Map<string, number>();

  constructor(private clock: () => number = Date.now) {}

  open(store: Store) {
    this.store = store;
    this.named = null;
    this.saved = this.clock();
  }

  private put(span: Span, at: number, name: string, cell: Cell) {
    const key = `${span} ${at} ${name}`;
    const old = this.cells.get(key);
    if (old) {
      old.sum += cell.sum;
      old.n += cell.n;
      old.max = Math.max(old.max, cell.max);
    } else if (this.cells.size < NAMES) this.cells.set(key, { span, at, name, ...cell });
  }
  private spread(name: string, cell: Cell, at: number, spans: Span[]) {
    for (const span of spans)
      this.put(span, span === SPAN.day ? dayOf(at) : at - (at % (span === SPAN.hour ? HOUR : MINUTE)), name, cell);
  }

  /** Событие */
  count = guard((name: string, n: number = 1) =>
    this.spread(name, { sum: n, n: 1, max: n }, this.clock(), [SPAN.minute, SPAN.hour, SPAN.day]),
  );
  /** Мелочь, которая нужна только сейчас: в часы и сутки не идёт */
  brief = guard((name: string, n: number) => this.spread(name, { sum: n, n: 1, max: n }, this.clock(), [SPAN.minute]));
  /** Событие, у которого много имён (песни, шаги туториала): только по дням */
  tally = guard((name: string, at: number = this.clock()) =>
    this.spread(name, { sum: 1, n: 1, max: 1 }, at, [SPAN.day]),
  );
  /** Откуда экран: только область и провайдер. Имена взяты из чужой базы, наши разделители из них вырезаем */
  placed = guard((what: "on" | "min" | "drop" | "stall", place: Place | null | undefined, at?: number) => {
    if (!place) return;
    const [area, net] = [place.area, place.net].map((x) => x.replace(/[|:]/g, ""));
    this.tally(`geo:${what}:${area}|${net}`, at);
  });
  /** Показание: сколько комнат, памяти, миллисекунд */
  gauge = guard((name: string, value: number) => {
    if (!Number.isFinite(value)) return;
    this.now.set(name, value);
    this.spread(name, { sum: value, n: 1, max: value }, this.clock(), [SPAN.minute, SPAN.hour, SPAN.day]);
  });
  private named: Map<string, Page> | null = null;
  /** Страницы, которые отдавал этот сервер, по меткам (mark.ts): какая выкладка принесла и когда. Других меток не бывает,
   *  сколько бы их ни прислали. Помним последние, этого хватает и открытым с прошлых выкладок, и откату */
  pages(): ReadonlyMap<string, Page> {
    if (this.named) return this.named;
    const all = new Map<string, Page>();
    for (const r of this.read(SPAN.day, 0, "page:")) {
      const [mark, version, again] = r.name.slice(5).split("|") as [string, string, string?];
      const old = all.get(mark) ?? { version, since: r.max, last: 0 };
      // Откат записан отдельно: принесла её всё равно первая выкладка
      if (!again && r.max < old.since) Object.assign(old, { version, since: r.max });
      all.set(mark, { ...old, last: Math.max(old.last, r.max) });
    }
    return (this.named = new Map([...all].sort(([, a], [, b]) => b.last - a.last).slice(0, PAGES)));
  }
  /** Метка, под которой считаем этот экран. Метку присылает браузер, и прислать он может что угодно: в базу идут только
   *  метки страниц, которые мы сами отдавали. Не назвалась или незнакома: NONE */
  own = (mark?: string) => (mark && this.pages().has(mark) ? mark : NONE);
  /** Сервер запущен и отдаёт эту страницу. Перезапуск с той же страницей ничего не пишет */
  page = guard((mark: string, version: string) => {
    if (!mark) return;
    const [latest] = this.pages();
    if (latest?.[0] === mark) return;
    const old = this.pages().get(mark);
    const at = this.clock();
    const name = old ? `page:${mark}|${old.version}|again` : `page:${mark}|${version}`;
    this.spread(name, { sum: at, n: 1, max: at }, at, [SPAN.day]);
    this.named = null; // эта теперь последняя, а самую старую забываем
  });
  /** Чужая служба ответила или нет, и за сколько */
  service = guard((name: string, ok: boolean, ms?: number) => {
    this.count(`${name}:${ok ? "ok" : "bad"}`);
    if (ok && ms !== undefined) this.gauge(`${name}:ms`, ms);
    const was = this.streak.get(name) ?? { bad: 0, good: 0 };
    this.streak.set(name, ok ? { bad: 0, good: this.clock() } : { ...was, bad: was.bad + 1 });
  });

  private known(id: string) {
    const old = this.marks.get(id) ?? this.store?.mark(id);
    if (old) this.marks.set(id, old);
    return old ?? null;
  }
  /** Шаг вечера. Каждый считаем один раз за сутки и пишем на час, когда вечер открыли */
  step = guard((room: string, step: string, kind: Kind = "tv", place?: Place | null) => {
    const id = shortRoom(room);
    const at = this.clock();
    const mark = this.known(id) ?? { id, at, seen: at, kind, steps: "", minutes: 0 };
    this.marks.set(id, mark);
    mark.seen = at;
    this.dirty.add(id);
    const has = (x: string) => ` ${mark.steps} `.includes(` ${x} `);
    // Экран помнит свою комнату. Открыли её в другие сутки: это вечер тех суток, а эфир в нём уже включён
    if (step === "open" && has("open") && dayOf(at) > dayOf(mark.at)) {
      const was = TAGGED.map((x) => (has(x) || has(WAS + x) ? WAS + x : ""));
      Object.assign(mark, { steps: [...was, has("on") ? "on" : ""].filter(Boolean).join(" "), minutes: 0 });
    }
    if (has(step)) return;
    // Телефон вернулся в старый вечер раньше экрана: его шаги ждут, пока экран откроется, иначе пультов выйдет больше, чем вечеров
    if (step === "open") Object.assign(mark, { at, kind });
    mark.steps = `${mark.steps} ${step}`.trim();
    const steps = mark.steps.split(" ");
    if (!steps.includes("open")) return;
    for (const x of step === "open" ? steps : [step]) {
      if (x.startsWith(WAS) && x !== `${WAS}on`) continue;
      // Эфир здесь уже включали в другие сутки: вернулись
      const name = x.startsWith(WAS) ? "back" : x;
      this.spread(`way:${name}:${mark.kind}`, { sum: 1, n: 1, max: 1 }, mark.at, [SPAN.hour, SPAN.day]);
      this.credit(mark, x);
      // Место после общего счёта: ячеек не хватит, пропадёт только оно
      if (x === "on") this.placed("on", place, mark.at);
    }
  });
  private credit(mark: Mark, step: string) {
    // Ссылка привела сюда один раз: за вернувшихся она второй раз не считается
    if (mark.tag && TAGGED.includes(step) && !mark.steps.split(" ").includes(WAS + step))
      this.spread(`tag:${step}:${mark.tag}`, { sum: 1, n: 1, max: 1 }, mark.at, [SPAN.day]);
  }
  /** Вечер включили после перехода по ссылке. Метка одна, первая. since: когда по ней пришли;
   *  вечер был открыт раньше, значит ссылка ни при чём */
  tagged = guard((room: string, tag: string, since: number) => {
    const mark = this.known(shortRoom(room));
    if (!mark || mark.tag || mark.steps.includes(WAS) || since > mark.at + 5000) return;
    mark.tag = tag;
    this.dirty.add(mark.id);
    const steps = mark.steps.split(" ");
    if (steps.includes("open")) for (const x of steps) this.credit(mark, x);
  });
  /** Первая песня и её исходы идут на день включения, даже если вечер перешёл через шесть утра. */
  started = guard((room: string, song: string, n: number, at: number = this.clock()) => {
    const mark = this.known(shortRoom(room));
    if (!mark || mark.firstSong) return;
    Object.assign(mark, { firstSong: song, firstN: n, firstAt: at });
    this.dirty.add(mark.id);
    this.tally(`first:${song}`, at);
  });
  /** null — экран сообщил о конце клипа; число — позиция, на которой его пропустили. */
  songLeft = guard((room: string, song: string, n: number, pos: number | null | "lesson", at?: number) => {
    const mark = this.known(shortRoom(room));
    const first = mark?.firstN === n && mark.firstSong === song;
    if (pos !== null) this.tally(`${pos === "lesson" ? "lessonSkip" : "skip"}:${song}`, first ? mark.firstAt : at);
    if (!first) return;
    if (pos === null) this.tally(`firstEnd:${song}`, mark.firstAt);
    else if (pos === "lesson") this.tally(`firstLesson:${song}`, mark.firstAt);
    else {
      this.tally(`firstSkip:${song}`, mark.firstAt);
      if (pos < 30) this.tally(`firstEarly:${song}`, mark.firstAt);
    }
    mark.firstN = 0;
    this.dirty.add(mark.id);
  });
  /** Ещё минуту слушали этот вечер */
  listened = guard((room: string, place?: Place | null) => {
    const mark = this.known(shortRoom(room));
    if (!mark) return;
    mark.minutes++;
    mark.seen = this.clock(); // эфир идёт сутками без обрывов: отпечаток не должен устареть
    this.count("minutes");
    this.placed("min", place);
    // Вечер продолжили в другие сутки: первая песня была не в них
    if (mark.minutes === 5 && mark.firstSong && dayOf(mark.firstAt!) === dayOf(mark.at))
      this.tally(`stayed:${mark.firstSong}`, mark.firstAt);
    this.dirty.add(mark.id);
    if (LISTENED.includes(mark.minutes)) this.step(room, String(mark.minutes));
  });

  /** Отдаёт базе всё накопленное. Не вышло: числа остаются в памяти до следующего раза */
  flush = () => {
    if (!this.store) return;
    const rows = [...this.cells.values()];
    const marks = [...this.dirty].flatMap((id) => this.marks.get(id) ?? []);
    try {
      this.store.add(rows, marks);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      if (!this.trouble) console.log("Статистика не пишется:", why);
      this.trouble = why;
      // Минуты уже не так важны, а память не резиновая
      if (this.cells.size > NAMES * 0.8) {
        for (const [key, row] of this.cells) if (row.span === SPAN.minute) this.cells.delete(key);
        this.lost = this.clock();
      }
      return;
    }
    this.trouble = "";
    this.saved = this.clock();
    this.cells.clear();
    this.dirty.clear();
    for (const [id, m] of this.marks) if (this.clock() - m.seen > HOUR && m.steps) this.marks.delete(id);
  };

  /** Начало первых суток, о которых есть числа. null: чисел ещё нет. span и from: первая минута или час не раньше from */
  first(prefix = "", span: Span = SPAN.day, from = 0) {
    const old = span === SPAN.day && !from ? this.firsts.get(prefix) : undefined;
    if (old !== undefined) return old;
    let first: number | null = null;
    try {
      first = this.store?.first(prefix, span, from) ?? null;
    } catch (e) {
      this.trouble = e instanceof Error ? e.message : String(e);
    }
    for (const r of this.cells.values())
      if (r.span === span && r.at >= from && r.at < (first ?? EVER) && r.name.startsWith(prefix)) first = r.at;
    // Искать по именам долго, а начало счёта уже не сдвинется
    if (prefix && first !== null && span === SPAN.day && !from) this.firsts.set(prefix, first);
    return first;
  }
  /** Числа за срок вместе с теми, что ещё не в базе. Само to в срок уже не входит */
  read(span: Span, from: number, prefix: string | string[] = "", to = EVER) {
    let rows: Row[] = [];
    try {
      rows = this.store?.read(span, from, prefix, to) ?? [];
    } catch (e) {
      this.trouble = e instanceof Error ? e.message : String(e);
    }
    const starts = [prefix].flat();
    const fresh = [...this.cells.values()].filter(
      (r) => r.span === span && r.at >= from && r.at < to && starts.some((x) => r.name.startsWith(x)),
    );
    if (!fresh.length) return rows;
    // Не в базе только последние минуты: складываем с ними, остальные тысячи строк не трогаем
    const edge = fresh.reduce((a, r) => Math.min(a, r.at), EVER);
    const old = rows.filter((r) => r.at < edge);
    const late = new Map(rows.filter((r) => r.at >= edge).map((r) => [`${r.at} ${r.name}`, { ...r }]));
    for (const r of fresh) {
      const key = `${r.at} ${r.name}`;
      const was = late.get(key);
      if (was) Object.assign(was, { sum: was.sum + r.sum, n: was.n + r.n, max: Math.max(was.max, r.max) });
      else late.set(key, { ...r });
    }
    return [...old, ...[...late.values()].sort((a, b) => a.at - b.at)];
  }
}

/** Один на весь сервер. Пока базу не открыли, просто считает в памяти: так живут проверки */
export const pulse = new Pulse();
