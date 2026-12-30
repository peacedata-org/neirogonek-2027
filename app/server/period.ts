/** Числа страницы хозяина за срок: любые сутки, 7 или 30 дней. Что творится прямо сейчас, добавляет admin.ts */
import { DAY } from "../day.ts";
import type { AdminData, Lines, Named, SongDay } from "../shared.ts";
import { HOSTS } from "./geo.ts";
import { gaps } from "./gaps.ts";
import { guests } from "./guests.ts";
import { KEEP, type Pulse, type Row, SPAN } from "./pulse.ts";
import type { View } from "./span.ts";
import { studio } from "./studio.ts";
import type { Tags } from "./tags.ts";
import { viewers } from "./viewers.ts";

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
const GEO = { on: "viewers", min: "minutes", drop: "drops", stall: "stalls" } as const;
const PLACES = 200;
/** Строки таблицы: в имени счётчика geo:ЧТО:ОБЛАСТЬ|ПРОВАЙДЕР */
export function places(rows: Row[]) {
  const map = new Map<string, AdminData["geo"][number]>();
  for (const { name, sum } of rows) {
    const [, what, area, net] = /^geo:(\w+):([^|]*)\|(.*)$/.exec(name) ?? [];
    if (!what || !Object.hasOwn(GEO, what)) continue;
    const key = `${area}|${net}`;
    const none = { area: area!, net: net!, host: net === HOSTS, viewers: 0, minutes: 0, drops: 0, stalls: 0 };
    const line = map.get(key) ?? none;
    line[GEO[what as keyof typeof GEO]] += sum;
    map.set(key, line);
  }
  return [...map.values()]
    .sort((a, b) => b.viewers - a.viewers || b.minutes - a.minutes || b.drops - a.drops || b.stalls - a.stalls)
    .slice(0, PLACES);
}

export function period(pulse: Pulse, tags: Tags, asked: View, now: number, name: (song: string) => string) {
  const card = guests(pulse, asked, now);
  const { step, starts } = card;
  const { from, to, past, first } = card.view;
  const single = step < DAY;
  const daily = pulse.read(SPAN.day, from, "", to);
  // Одни сутки показываем по часам, дальше по дням. Часы живут не вечно: недосчитанных суток не рисуем
  const hourly = (day: number) => (day >= now - KEEP[SPAN.hour] ? pulse.read(SPAN.hour, day, "", day + DAY) : []);
  const rows = single ? hourly(from) : daily;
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
  /** Сколько комнат дошло до этого шага */
  const rooms = (step: string) => [...top(`way:${step}:`).values()].reduce((a, b) => a + b, 0);
  const down = (map: Map<string, number>): Named[] => [...map].sort((a, b) => b[1] - a[1]);

  const [played, ordered, skipped, done] = [top("song:"), top("order:"), top("skip:"), top("done:")];
  const [later, recalled] = [top("later:"), top("recall:")];
  const [firstSkip, early, ended, stayed] = [top("firstSkip:"), top("firstEarly:"), top("firstEnd:"), top("stayed:")];
  const [lessonOrders, lessonSkips, firstLesson] = [top("lessonOrder:"), top("lessonSkip:"), top("firstLesson:")];
  const songIds = new Set(
    [played, ordered, skipped, later, recalled, lessonOrders, lessonSkips].flatMap((m) => [...m.keys()]),
  );
  // Показания «сейчас» к прошлым суткам не относятся
  const last = (key: string) => (past ? null : (pulse.now.get(key) ?? null));
  /** Простой по столбикам: у счётчиков в имени метка страницы, складываем все */
  const idle = (list: Row[]) => {
    const add = (prefix: string) => list.reduce((s, r) => s + (r.name.startsWith(prefix) ? r.sum : 0), 0);
    const minutes = add("halt:min:");
    return minutes ? Math.min(1, add("halt:sec:") / 60 / minutes) : null;
  };
  const halts = Map.groupBy(
    rows.filter((r) => r.name.startsWith("halt:")),
    (r) => r.at,
  );
  const service = (key: string) => ({
    ok: total(`${key}:ok`),
    bad: total(`${key}:bad`),
    ms: last(`${key}:ms`),
    streak: past ? 0 : (pulse.streak.get(key)?.bad ?? 0),
  });

  return {
    ...card,
    view: { ...card.view, empty: past && !daily.length },
    gaps: gaps(pulse, asked, now),
    ways: viewers(pulse, asked, now),
    studio: studio(pulse, asked, now),
    refusedDemo: total("full:demo"),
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
    ad: {
      first: rooms("ad-first"),
      second: rooms("ad-second"),
      skip: rooms("ad-skip"),
      strip: rooms("ad-strip"),
      card: rooms("ad-card"),
      window: rooms("ad-window"),
      link: rooms("ad-link"),
    },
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
      idle: idle(daily),
      stops: [...top("halt:stop:").values()].reduce((a, b) => a + b, 0),
      firsts: [...top("halt:first:").values()].reduce((a, b) => a + b, 0),
      hints: total("halt:hint"),
      idleLine: starts.map((t) => idle(halts.get(t) ?? [])),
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
