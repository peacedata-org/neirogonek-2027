/** Числа страницы хозяина за срок: любые сутки, 7 или 30 дней. Что творится прямо сейчас, добавляет admin.ts */
import { DAY, dateOf, dayFrom, dayOf, HOUR } from "../day.ts";
import type { AdminData, Lines, Named, SongDay } from "../shared.ts";
import { HOSTS } from "./geo.ts";
import { KEEP, LISTENED, type Pulse, type Row, SPAN } from "./pulse.ts";
import type { Tags } from "./tags.ts";

const KINDS = ["tv", "pc", "phone"] as const;
/** С этих суток видно, кто вернулся. Раньше вечер на другой день просто не считали */
const RETURNS = dayFrom("2026-12-28")!;
const LONG: Record<string, number | undefined> = { week: 7, month: 30 };

/** Что просит страница: day, week, month или дата прошлых суток. Непонятное и будущее это сегодня */
export function spanOf(asked: string | null, now: number) {
  const today = dayOf(now);
  const long = Object.hasOwn(LONG, asked ?? "") ? LONG[asked!] : undefined;
  const day = dayFrom(asked ?? "") ?? today;
  const past = !long && day < today;
  const from = long ? today - (long - 1) * DAY : past ? day : today;
  return { span: long ? asked! : past ? dateOf(day) : "day", from, to: past ? day + DAY : today + DAY, past };
}

/** Общий график и разбивка одного клипа. Нет записей за весь день — оставляем пробел. */
export function songDays(rows: Row[], id?: string): SongDay[] {
  const days = new Map<number, SongDay>();
  for (const { at, name, sum } of rows) {
    let d = days.get(at);
    if (!d) {
      d = { at, played: 0, skipped: 0, lessonSkips: 0 };
      days.set(at, d);
    }
    if (id !== undefined && name.slice(name.indexOf(":") + 1) !== id) continue;
    if (name.startsWith("song:")) d.played += sum;
    if (name.startsWith("skip:")) d.skipped += sum;
    if (name.startsWith("lessonSkip:")) d.lessonSkips += sum;
  }
  return [...days.values()];
}

/** Имя счётчика и число в строке «Откуда смотрят» */
const GEO = { open: "evenings", min: "minutes", drop: "drops", stall: "stalls" } as const;
const PLACES = 200;
/** Строки таблицы: в имени счётчика geo:ЧТО:ОБЛАСТЬ|ПРОВАЙДЕР */
export function places(rows: Row[]) {
  const map = new Map<string, AdminData["geo"][number]>();
  for (const { name, sum } of rows) {
    const [, what, area, net] = /^geo:(\w+):([^|]*)\|(.*)$/.exec(name) ?? [];
    if (!what || !Object.hasOwn(GEO, what)) continue;
    const key = `${area}|${net}`;
    const none = { area: area!, net: net!, host: net === HOSTS, evenings: 0, minutes: 0, drops: 0, stalls: 0 };
    const line = map.get(key) ?? none;
    line[GEO[what as keyof typeof GEO]] += sum;
    map.set(key, line);
  }
  return [...map.values()]
    .sort((a, b) => b.evenings - a.evenings || b.minutes - a.minutes || b.drops - a.drops || b.stalls - a.stalls)
    .slice(0, PLACES);
}

export function period(
  pulse: Pulse,
  tags: Tags,
  { span, from: asked, to, past }: ReturnType<typeof spanOf>,
  now: number,
  name: (song: string) => string,
) {
  const single = past || span === "day";
  /** Самые первые сутки, о которых есть числа. 7 и 30 дней раньше них не начинаем: там было бы пусто */
  const first = pulse.first();
  const from = single ? asked : Math.max(asked, Math.min(first ?? to, to - DAY));
  const daily = pulse.read(SPAN.day, from, "", to);
  // Одни сутки показываем по часам, дальше по дням. Часы живут не вечно: недосчитанных суток не рисуем
  const hourly = (day: number) => (day >= now - KEEP[SPAN.hour] ? pulse.read(SPAN.hour, day, "", day + DAY) : []);
  const rows = single ? hourly(from) : daily;
  const step = single ? HOUR : DAY;
  const count = past && !rows.length ? 0 : Math.floor((Math.min(now, to - 1) - from) / step) + 1;
  const starts = Array.from({ length: count }, (_, i) => from + i * step);
  const at = new Map<string, Row>(rows.map((r) => [`${r.at} ${r.name}`, r]));
  /** Когда сервер работал. Только что начавшийся час тоже считается */
  const alive = new Set(rows.map((r) => r.at));
  if (!past) alive.add(starts.at(-1)!);

  const total = (key: string) => daily.reduce((s, r) => s + (r.name === key ? r.sum : 0), 0);
  /** Столбики: сумма за час или день. Сервер не работал: не ноль, а пропуск */
  const bars = (...names: string[]): Lines =>
    starts.map((t) => (alive.has(t) ? names.reduce((s, x) => s + (at.get(`${t} ${x}`)?.sum ?? 0), 0) : null));
  const peak = (key: string): Lines => starts.map((t) => at.get(`${t} ${key}`)?.max ?? null);
  const mean = (key: string): Lines =>
    starts.map((t) => {
      const r = at.get(`${t} ${key}`);
      return r ? r.sum / r.n : null;
    });
  const most = (key: string) => daily.reduce((max, r) => (r.name === key ? Math.max(max, r.max) : max), 0);
  const range = (key: string): [number, number] | null => {
    const r = daily.find((x) => x.name === key);
    return r ? [r.sum / r.n, r.max] : null;
  };
  const top = (prefix: string) => {
    const map = new Map<string, number>();
    for (const r of daily)
      if (r.name.startsWith(prefix)) {
        const id = r.name.slice(prefix.length);
        map.set(id, (map.get(id) ?? 0) + r.sum);
      }
    return map;
  };
  const down = (map: Map<string, number>): Named[] => [...map].sort((a, b) => b[1] - a[1]);

  /** Самые первые сутки начали считать не с утра: с какого часа. Часов уже нет: не знаем, null */
  const start = (day: number) => (day === first ? (hourly(day)[0]?.at ?? null) : day);
  const each = (key: string) => KINDS.map((k) => `${key}:${k}`);

  // Гостей считали трижды: вкладки лендинга (land), 25 декабря в 16:22 разные браузеры (guest), в 16:43 они же,
  // но каждый на одном месте (who). Складываем всё в один ряд здесь, при чтении, сами числа в базе не трогаем
  const turn = pulse.first("who:");
  const turning = turn === null ? [] : hourly(turn);
  /** С какого часа считаем разные браузеры. Часов уже нет: с каких суток */
  const edge = turning.find((r) => /^(guest|who):/.test(r.name))?.at ?? turn;
  const table = (list: Row[]) => {
    const map = new Map<number, Map<string, number>>();
    for (const r of list) map.set(r.at, (map.get(r.at) ?? new Map<string, number>()).set(r.name, r.sum));
    return map;
  };
  /** Кто был за час или сутки t. known: о скольких знаем, впервые ли они и держали ли пульт */
  const cell = (t: number, of?: Map<string, number>) => {
    const get = (...names: string[]) => names.reduce((s, x) => s + (of?.get(x) ?? 0), 0);
    const rough = get(...each("land"));
    // Счётчики сменяли друг друга и разом не работали, поэтому гостей можно сложить даже внутри одного часа.
    // Вечера же считают до сих пор: в час, когда счёт сменился, берём большее из двух, а не сумму
    const either = (old: string, ...fresh: string[]) => {
      const was = get(...each(old));
      if (edge === null || t < edge) return was;
      return t === edge && rough ? Math.max(was, get(...fresh)) : get(...fresh);
    };
    return {
      kinds: KINDS.map((k) => get(`land:${k}`, `guest:${k}`, `who:guest:${k}`)),
      rough,
      known: get(...each("guest"), ...each("who:guest")),
      fresh: get(...each("fresh"), "who:fresh"),
      watched: either("way:on", ...each("seen:1"), "who:saw"),
      stayed: either("way:5", ...each("seen:5"), "who:stayed"),
      pults: get("pult", "who:pult"),
    };
  };
  type Who = ReturnType<typeof cell>;
  const all = (x: { kinds: number[] }) => x.kinds.reduce((a, b) => a + b, 0);
  const merge = (list: Who[]) =>
    list.reduce(
      (a, b) => ({
        kinds: a.kinds.map((n, i) => n + b.kinds[i]!),
        rough: a.rough + b.rough,
        known: a.known + b.known,
        fresh: a.fresh + b.fresh,
        watched: a.watched + b.watched,
        stayed: a.stayed + b.stayed,
        pults: a.pults + b.pults,
      }),
      cell(0),
    );
  /** Целые сутки. Те, когда счёт сменился, складываем по часам. Прежний счёт грубее, поэтому держим числа в берегах:
   *  смотрели и пульты вместе не больше гостей, тогда «заглянули» это остаток и всё сходится */
  const whole = (t: number, of?: Map<string, number>) => {
    const x =
      t === turn && turning.length ? merge([...table(turning)].map(([at, hour]) => cell(at, hour))) : cell(t, of);
    const watched = Math.min(x.watched, all(x));
    const pults = Math.max(0, Math.min(x.pults, all(x) - watched));
    return { ...x, watched, pults, stayed: Math.min(x.stayed, watched), fresh: Math.min(x.fresh, x.known) };
  };
  const cells = table(rows);
  /** Столбики. Сервер не работал: не ноль, а пропуск */
  const who = starts.map((t) => (alive.has(t) ? (single ? cell : whole)(t, cells.get(t)) : null));
  const people = (): AdminData["people"] => {
    // 7 и 30 дней это сумма столбиков: одного гостя в разные дни не узнать, он считается в каждый
    const there = who.filter((x) => x !== null);
    const x = single ? whole(from, table(daily).get(from)) : merge(there);
    const [tv, pc, phone] = x.kinds as [number, number, number];
    const since = edge !== null && x.rough && x.known && (turning.length || !single) ? edge : null;
    return {
      days: single ? 1 : there.length,
      guests: all(x),
      kinds: { tv, pc, phone },
      known: x.known,
      since,
      fresh: x.fresh,
      watched: x.watched,
      stayed: x.stayed,
      pults: x.pults,
      looked: all(x) - x.watched - x.pults,
    };
  };

  /** Накануне: сколько было гостей и с какого часа, если считали не с утра */
  const compare = (): AdminData["before"] => {
    const day = from - DAY;
    const was = single ? pulse.read(SPAN.day, day, "", from) : [];
    if (!was.length) return null;
    const began = start(day);
    return { guests: all(whole(day, table(was).get(day))), began: began === day ? null : began };
  };

  const [played, ordered, skipped, done] = [top("song:"), top("order:"), top("skip:"), top("done:")];
  const [later, recalled] = [top("later:"), top("recall:")];
  const [firstSkip, early, ended, stayed] = [top("firstSkip:"), top("firstEarly:"), top("firstEnd:"), top("stayed:")];
  const [lessonOrders, lessonSkips, firstLesson] = [top("lessonOrder:"), top("lessonSkip:"), top("firstLesson:")];
  const songIds = new Set(
    [played, ordered, skipped, later, recalled, lessonOrders, lessonSkips].flatMap((m) => [...m.keys()]),
  );
  const ways = (kind: string) =>
    ["open", "pair", "on", ...LISTENED.map(String), "back"].map((x) => total(`way:${x}:${kind}`));
  // Показания «сейчас» к прошлым суткам не относятся
  const last = (key: string) => (past ? null : (pulse.now.get(key) ?? null));
  const service = (key: string) => ({
    ok: total(`${key}:ok`),
    bad: total(`${key}:bad`),
    ms: last(`${key}:ms`),
    streak: past ? 0 : (pulse.streak.get(key)?.bad ?? 0),
  });

  const began = single ? start(from) : from;
  return {
    view: { span, from, to, past, empty: past && !daily.length, first, began: began === from ? null : began },
    before: compare(),
    step,
    starts,
    people: people(),
    guests: who.map((x) => x && all(x)),
    watched: who.map((x) => x && x.watched),
    rough: who.map((x) => !!x?.rough),
    peak: peak("rooms"),
    crowd: most("rooms"),
    evenings: most("evenings"),
    refused: total("full"),
    refusedDemo: total("full:demo"),
    ways: { tv: ways("tv"), pc: ways("pc"), phone: ways("phone") },
    returns: from >= RETURNS ? from : to > RETURNS ? RETURNS : null,
    minutes: total("minutes"),
    geo: places(daily),
    songDays: songDays(daily),
    songs: [...songIds].map((id) => ({
      name: name(id),
      played: played.get(id) ?? 0,
      ordered: ordered.get(id) ?? 0,
      skipped: skipped.get(id) ?? 0,
      later: later.get(id) ?? 0,
      recalled: recalled.get(id) ?? 0,
      lessonOrders: lessonOrders.get(id) ?? 0,
      lessonSkips: lessonSkips.get(id) ?? 0,
    })),
    openings: down(top("first:")).map(([id, played]) => ({
      name: name(id),
      played,
      skipped: firstSkip.get(id) ?? 0,
      early: early.get(id) ?? 0,
      ended: ended.get(id) ?? 0,
      stayed: stayed.get(id) ?? 0,
      lessonSkips: firstLesson.get(id) ?? 0,
    })),
    broken: down(top("broken:")).map(([id, n]): Named => [name(id), n]),
    games: down(top("game:")).map(([id, n]) => ({ id, n, done: done.get(id) ?? 0 })),
    tour: [...top("tour:")],
    asks: total("ask"),
    links: tags.report(from, to, first),
    machine: {
      cpu: last("cpu"),
      memory: last("memory"),
      own: last("own"),
      disk: last("disk"),
      free: last("disk:free"),
      rate: last("sent:rate"),
      lag: last("lag"),
      answer: last("answer"),
      sent: total("sent"),
      drops: total("drop:screen"),
      dropsRemote: total("drop:remote"),
      cpuLine: mean("cpu"),
      memoryLine: peak("memory"),
      rateLine: mean("sent:rate"),
      answerLine: mean("answer"),
      dropBars: bars("drop:screen"),
      day: past
        ? {
            cpu: range("cpu"),
            memory: range("memory"),
            rate: range("sent:rate"),
            answer: range("answer"),
            disk: range("disk"),
          }
        : null,
    },
    voice: service("voice"),
    brain: {
      ...service("brain"),
      models: [...new Set([...top("llm:").keys()].map((x) => x.replace(/:\w+$/, "")))].map((name) => ({
        name,
        ...service(`llm:${name}`),
      })),
    },
    clip: { ...service("clip"), why: down(top("clip:why:")) },
  };
}
export type Period = ReturnType<typeof period>;
