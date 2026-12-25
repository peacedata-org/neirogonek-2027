/** Числа страницы хозяина за срок: любые сутки, 7 или 30 дней. Что творится прямо сейчас, добавляет admin.ts */
import { DAY, dateOf, dayFrom, dayOf, HOUR } from "../day.ts";
import type { AdminData, Lines, Named } from "../shared.ts";
import { KEEP, LISTENED, type Pulse, type Row, SPAN, WATCHED } from "./pulse.ts";
import type { Tags } from "./tags.ts";

const KINDS = ["tv", "pc", "phone"] as const;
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

export function period(
  pulse: Pulse,
  tags: Tags,
  { span, from, to, past }: ReturnType<typeof spanOf>,
  now: number,
  name: (song: string) => string,
) {
  const single = past || span === "day";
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
  const first = pulse.first();
  const start = (day: number) => (day === first ? (hourly(day)[0]?.at ?? null) : day);
  const each = (key: string) => KINDS.map((k) => `${key}:${k}`);
  const landed = each("land").reduce((s, key) => s + total(key), 0);

  /** Гостей и просмотры по суткам считаем не с первого дня. Раньше были вкладки лендинга и вечера, открытые в эти сутки */
  const turn = pulse.first("guest:");
  const stale = (end: number) => (turn === null ? landed > 0 : end <= turn);
  /** С какого часа суток turn пошёл новый счёт. Часов уже нет: не знаем, null */
  const turned = () => hourly(turn!).find((r) => r.name.startsWith("guest:"))?.at ?? null;
  const people = (): AdminData["people"] => {
    // 7 и 30 дней: одного гостя в разные дни не узнать, поэтому не сумма, а среднее за полные сутки
    const known = starts.filter((t) => single || (alive.has(t) && t >= (turn ?? 0)));
    const full = known.filter((t) => t > (turn ?? 0) && t < now - DAY);
    const days = single ? null : full.length ? full : known;
    const among = days && new Set(days);
    const mean = (keys: string[]) => {
      const sum = daily.reduce((s, r) => s + (keys.includes(r.name) && (!among || among.has(r.at)) ? r.sum : 0), 0);
      return sum / Math.max(1, days?.length ?? 1);
    };
    const begun = each("seen:1").reduce((s, key) => s + total(key), 0);
    const reached = (n: number) => each(`seen:${n}`).reduce((s, key) => s + total(key), 0) * 2 >= begun;
    return {
      stale: stale(to),
      since: turn !== null && turn >= from && turn < to && turned() !== turn ? { day: turn, at: turned() } : null,
      days: days?.length ?? 1,
      guests: mean(each("guest")),
      kinds: { tv: mean(["guest:tv"]), pc: mean(["guest:pc"]), phone: mean(["guest:phone"]) },
      fresh: each("fresh").reduce((s, key) => s + total(key), 0),
      watched: mean(each("seen:1")),
      back: mean(each("back")),
      stayed: mean(each("seen:5")),
      pults: mean(["pult"]),
      half: begun ? WATCHED.reduce((last, n) => (reached(n) ? n : last), 1) : 0,
    };
  };
  /** Час или сутки до нового счёта: не ноль, а пропуск */
  const later = (line: Lines) => {
    const edge = turn === null ? null : ((single && turn === from ? turned() : turn) ?? turn);
    return line.map((v, i) => (edge !== null && starts[i]! < edge ? null : v));
  };

  /** Сравнивать есть с чем, только когда и те, и другие сутки кончились */
  const compare = (): AdminData["before"] => {
    const was = past ? pulse.read(SPAN.day, from - DAY, "", from) : [];
    const sum = (...keys: string[]) => was.reduce((s, r) => s + (keys.includes(r.name) ? r.sum : 0), 0);
    if (!was.length) return null;
    const old = stale(from);
    return {
      landed: sum(...each("land")),
      opened: sum(...each("way:open")),
      on: sum(...each("way:on")),
      minutes: sum("minutes"),
      // Счёт с тех пор сменился: сравнивать гостей не с чем
      people: old
        ? null
        : {
            guests: sum(...each("guest")),
            watched: sum(...each("seen:1")),
            stayed: sum(...each("seen:5")),
            pults: sum("pult"),
          },
      partial: start(from - DAY) !== from - DAY || (turn === from - DAY && turned() !== turn),
    };
  };

  const [played, ordered, skipped, done] = [top("song:"), top("order:"), top("skip:"), top("done:")];
  const ways = (kind: string) => ["open", "pair", "on", ...LISTENED.map(String)].map((x) => total(`way:${x}:${kind}`));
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
    guests: later(bars(...each("guest"))),
    stayed: later(bars(...each("seen:5"))),
    land: bars(...each("land")),
    opened: bars(...each("way:open")),
    peak: peak("rooms"),
    crowd: most("rooms"),
    evenings: most("evenings"),
    refused: total("full"),
    refusedDemo: total("full:demo"),
    landed,
    ways: { tv: ways("tv"), pc: ways("pc"), phone: ways("phone") },
    minutes: total("minutes"),
    songs: [...new Set([...played.keys(), ...ordered.keys()])].map((id) => ({
      name: name(id),
      played: played.get(id) ?? 0,
      ordered: ordered.get(id) ?? 0,
      skipped: skipped.get(id) ?? 0,
    })),
    broken: down(top("broken:"))
      .slice(0, 10)
      .map(([id, n]): Named => [name(id), n]),
    games: down(top("game:")).map(([id, n]) => ({ id, n, done: done.get(id) ?? 0 })),
    tour: [...top("tour:")],
    asks: total("ask"),
    links: tags.report(from, to),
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
    brain: service("brain"),
    clip: { ...service("clip"), why: down(top("clip:why:")) },
    sms: { sent: total("sms"), refused: total("sms:no") },
  };
}
export type Period = ReturnType<typeof period>;
