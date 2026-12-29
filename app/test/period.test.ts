import { describe, expect, it } from "bun:test";
import { barsOf, DAY, dateOf, dayFrom, dayOf, HOUR, MINUTE } from "../day.ts";
import { HOSTS } from "../server/geo.ts";
import { answer, tape } from "../server/guests.ts";
import { period } from "../server/period.ts";
import { Pulse, type Row, SPAN, type Span } from "../server/pulse.ts";
import { spanOf } from "../server/span.ts";
import * as studio from "../server/studio.ts";
import { Tags } from "../server/tags.ts";
import * as viewers from "../server/viewers.ts";
import { parse } from "../tags.ts";

const msk = (text: string) => Date.parse(`${text}:00+03:00`);

/** Сервер, который живёт по нашим часам. forget: часы этих суток уже удалены */
function world(start: string) {
  let now = msk(start);
  const rows: Row[] = [];
  let full = false;
  const p = new Pulse(() => now);
  p.open({
    add: (more) => {
      if (full) throw new Error("database or disk is full");
      rows.push(...more.map((r) => ({ ...r })));
    },
    mark: () => null,
    read: (span, from, prefix: string | string[] = "", to = Infinity) =>
      rows.filter(
        (r) => r.span === span && r.at >= from && r.at < to && [prefix].flat().some((x) => r.name.startsWith(x)),
      ),
    first: (prefix = "", span = SPAN.day, from = 0) =>
      rows
        .filter((r) => r.span === span && r.at >= from && r.name.startsWith(prefix))
        .reduce<number | null>((a, r) => Math.min(a ?? r.at, r.at), null),
  });
  const tags = new Tags(p, () => now);
  return {
    p,
    tags,
    rows,
    at: (text: string) => (now = msk(text)),
    look: (span: string | null) => period(p, tags, spanOf(span, now), now, (id) => id),
    /** Что ответит /admin/guests */
    ask: (query: string) => answer(new URLSearchParams(query), p, now),
    /** Что ответит /admin/guests/tape */
    tape: (step: number | string) => tape(new URLSearchParams({ step: String(step) }), p, now),
    /** То же у «Зрителей» и «Студии» */
    ways: (query: string) => viewers.answer(new URLSearchParams(query), p, now),
    studio: (query: string) => studio.answer(new URLSearchParams(query), p, now),
    waysTape: (step: number) => viewers.tape(new URLSearchParams({ step: String(step) }), p, now),
    studioTape: (step: number) => studio.tape(new URLSearchParams({ step: String(step) }), p, now),
    /** Места в базе не осталось: она не пишется */
    fill: (on: boolean) => (full = on),
    /** Базе не хватило места, и она выбросила старую половину, как sweep в store.ts */
    halve: (span: Span) => {
      p.flush();
      const at = rows.filter((r) => r.span === span).map((r) => r.at);
      const edge = at.reduce((a, b) => Math.min(a, b), Infinity) / 2 + Math.max(...at) / 2;
      for (let i = rows.length; i--;) if (rows[i]!.span === span && rows[i]!.at < edge) rows.splice(i, 1);
      return edge;
    },
    forget: (from: number) => {
      p.flush();
      for (let i = rows.length; i--;)
        if (rows[i]!.span === SPAN.hour && rows[i]!.at >= from && rows[i]!.at < from + DAY) rows.splice(i, 1);
    },
  };
}

describe("срок", () => {
  const now = msk("2026-12-25T12:00");
  const today = msk("2026-12-25T06:00");

  it("дата это начало суток, 6:00 по Москве, и обратно", () => {
    expect(dayFrom("2026-12-24")).toBe(msk("2026-12-24T06:00"));
    expect(dateOf(dayOf(msk("2026-12-25T05:59")))).toBe("2026-12-24");
    expect(dateOf(dayOf(msk("2026-12-25T06:00")))).toBe("2026-12-25");
    expect(dateOf(dayOf(msk("2027-01-01T03:00")))).toBe("2026-12-31");
    for (const x of ["", "2026-02-31", "2026-13-01", "2026-1-1", " 2026-12-24", "2026-12-24T00:00", "вчера"])
      expect(dayFrom(x)).toBe(null);
  });

  it("в 5:59 «сегодня» это ещё прошлая дата, в 6:00 уже новая", () => {
    expect(spanOf("day", msk("2026-12-25T05:59"))).toMatchObject({ span: "day", from: today - DAY, to: today });
    expect(spanOf("day", today)).toMatchObject({ span: "day", from: today, to: today + DAY });
    // Та же дата: до шести утра она идёт, после уже прошла
    expect(spanOf("2026-12-24", msk("2026-12-25T05:59"))).toMatchObject({ span: "day", past: false });
    expect(spanOf("2026-12-24", today)).toMatchObject({ span: "2026-12-24", past: true, from: today - DAY, to: today });
  });

  it("7 и 30 дней вместе с сегодняшним", () => {
    expect(spanOf("week", now)).toEqual({ span: "week", from: today - 6 * DAY, to: today + DAY, past: false });
    expect(spanOf("month", now)).toEqual({ span: "month", from: today - 29 * DAY, to: today + DAY, past: false });
  });

  it("непонятное, сегодняшнее и будущее это обычные сутки", () => {
    for (const x of [
      null,
      "",
      "day",
      "yesterday",
      "constructor",
      "__proto__",
      "toString",
      "week ",
      "2026-12-25",
      "2026-12-26",
      "9999-12-31",
      "2026-02-31",
      "2026-12-24' OR 1=1",
      "1e9",
      "-1",
    ])
      expect(spanOf(x, now)).toEqual({ span: "day", from: today, to: today + DAY, past: false });
  });
});

describe("простой", () => {
  it("доля времени просмотра по часам и за весь срок, метки страниц складываем", () => {
    const w = world("2026-12-24T19:30");
    const watch = (minutes: number, stood: number, mark: string) => {
      w.p.count(`halt:min:${mark}`, minutes);
      if (stood) w.p.count(`halt:sec:${mark}`, stood);
    };
    watch(60, 0, "none");
    w.at("2026-12-24T20:10");
    watch(80, 240, "aaaaaaaaaaaa");
    watch(20, 60, "none");
    w.p.count("halt:stop:none", 3);
    w.p.count("halt:first:aaaaaaaaaaaa");
    w.p.count("halt:hint");
    w.at("2026-12-24T21:40");
    const { machine, starts } = w.look("day");
    expect([machine.idle, machine.stops, machine.firsts, machine.hints]).toEqual([5 / 160, 3, 1, 1]);
    const at = (hour: string) => machine.idleLine[starts.indexOf(msk(`2026-12-24T${hour}:00`))];
    expect([at("19"), at("20"), at("21")]).toEqual([0, 0.05, null]); // в девять никто не смотрел
    expect(w.look("week").machine.idleLine.at(-1)).toBe(5 / 160);
  });
  it("прежние сутки без этих счётчиков: числа нет, а не ноль", () => {
    const w = world("2026-12-24T19:30");
    w.p.count("minutes", 500);
    const { idle, stops, idleLine } = w.look("day").machine;
    expect([idle, stops, new Set(idleLine)]).toEqual([null, 0, new Set([null])]);
  });
});

describe("прошлые сутки", () => {
  /** 23-го сервер впервые включили в 14:00, 24-го он работал весь день */
  function two() {
    const w = world("2026-12-23T14:10");
    w.p.count("land:pc", 5);
    w.p.step("первый", "open", "tv");
    w.at("2026-12-24T05:59");
    w.p.count("land:pc", 2);
    w.at("2026-12-24T06:00");
    w.p.count("land:pc", 10);
    w.p.gauge("rooms", 3);
    w.p.gauge("cpu", 0.2);
    w.p.step("второй", "open", "tv");
    w.p.step("второй", "on");
    w.p.tally("song:a");
    w.at("2026-12-25T05:59");
    w.p.count("land:phone", 20);
    w.p.gauge("rooms", 7);
    w.p.gauge("cpu", 0.6);
    w.at("2026-12-25T06:00");
    w.p.count("land:pc", 100);
    w.p.gauge("cpu", 0.9);
    w.p.tally("song:b");
    w.at("2026-12-25T12:30");
    return w;
  }

  it("с 6:00 до 5:59 следующего дня, ровно 24 часа, соседние сутки не попали", () => {
    const d = two().look("2026-12-24");
    expect(d.view).toMatchObject({ span: "2026-12-24", past: true, empty: false, began: null });
    expect([d.people.guests, d.ways.kinds.tv.slice(0, 3)]).toEqual([30, [1, 0, 1]]);
    expect(d.starts).toHaveLength(24);
    expect([d.starts[0], d.starts[23]]).toEqual([msk("2026-12-24T06:00"), msk("2026-12-25T05:00")]);
    expect([d.guests[0], d.guests[23]]).toEqual([10, 20]);
    expect(d.songs.map((s) => s.name)).toEqual(["a"]);
    expect(d.studio.crowd).toBe(7);
  });

  it("пропуск песни, начатой до шести утра, не теряется, и список «не открылись» не обрезан", () => {
    const w = two();
    w.p.tally("skip:a");
    for (let i = 0; i < 12; i++) w.p.tally(`broken:${i}`);
    const d = w.look("day");
    expect(d.songs).toEqual([
      { name: "b", played: 1, ordered: 0, skipped: 0, later: 0, recalled: 0, lessonOrders: 0, lessonSkips: 0 },
      { name: "a", played: 0, ordered: 0, skipped: 1, later: 0, recalled: 0, lessonOrders: 0, lessonSkips: 0 },
    ]);
    expect(d.broken).toHaveLength(12);
  });

  it("первую пропустили и остались: оба события относятся к суткам старта, повтор той же песни не в счёт", () => {
    const w = world("2026-12-25T05:59");
    const p = w.p;
    p.step("room", "open");
    p.started("room", "a", 1);
    w.at("2026-12-25T06:01");
    p.songLeft("room", "a", 1, 29);
    p.songLeft("room", "a", 3, 5);
    for (let i = 0; i < 6; i++) p.listened("room");
    expect(w.look("day").openings).toEqual([]);
    expect(w.look("2026-12-24").openings).toEqual([
      { name: "a", played: 1, skipped: 1, early: 1, ended: 0, stayed: 1, lessonSkips: 0 },
    ]);
    expect(w.look("week").songs[0]?.skipped).toBe(2);
  });

  it("час, когда сервер не работал, это пропуск, а не ноль", () => {
    const d = two().look("2026-12-24");
    expect([d.guests[5], d.watched[5], d.studio.peak[5], d.machine.dropBars[5]]).toEqual([null, null, null, null]);
    expect(d.machine.dropBars[0]).toBe(0);
    const week = two().look("week");
    expect(week.guests).toEqual([7, 30, 100]);
  });

  it("показаний «сейчас» нет, вместо них среднее и пик за те сутки", () => {
    const w = two();
    for (let i = 0; i < 4; i++) w.p.service("voice", false);
    const d = w.look("2026-12-24");
    expect([d.machine.cpu, d.voice.streak, d.voice.bad]).toEqual([null, 0, 0]);
    expect(d.machine.day!.cpu![0]).toBeCloseTo(0.4);
    expect([d.machine.day!.cpu![1], d.machine.day!.disk]).toEqual([0.6, null]);
    const live = w.look("day");
    expect([live.machine.cpu, live.machine.day, live.voice.streak]).toEqual([0.9, null, 4]);
  });

  it("первые сутки: видно, с какого часа начали считать", () => {
    const w = two();
    expect(w.look("2026-12-23").view).toMatchObject({ began: msk("2026-12-23T14:00"), first: msk("2026-12-23T06:00") });
    expect(w.look("2026-12-23").guests.slice(0, 9)).toEqual([...Array.from({ length: 8 }, () => null), 5]);
  });

  it("до начала статистики данных нет: ни нулей, ни часов", () => {
    const d = two().look("2026-12-22");
    expect(d.view).toMatchObject({ empty: true, first: msk("2026-12-23T06:00") });
    expect([d.starts, d.guests, d.before]).toEqual([[], [], null]);
    expect(two().look("0001-01-01").view.empty).toBe(true);
  });

  it("сутки старше сорока дней: итоги есть, часов нет", () => {
    const w = two();
    w.forget(msk("2026-12-24T06:00"));
    w.at("2027-02-10T12:00");
    const d = w.look("2026-12-24");
    expect(d.view.empty).toBe(false);
    expect([d.people.guests, d.studio.crowd, d.starts, d.guests, d.studio.peak]).toEqual([30, 7, [], [], []]);
    expect(d.before).toEqual({ guests: 7, began: null }); // с какого часа считали накануне, уже не узнать
  });

  it("часы удалены наполовину: графика тоже нет, итоги целы", () => {
    const w = two();
    w.at("2027-02-02T12:00"); // 40 дней назад это полдень 24 декабря: утро уже ушло, вечер ещё лежит
    expect(w.look("2026-12-24").starts).toEqual([]);
    expect(w.look("2026-12-25").starts).toHaveLength(24);
  });

  it("вечер открыли вчера, а включили сегодня: шаг у вчерашних суток", () => {
    const w = world("2026-12-24T23:00");
    w.p.step("дом", "open", "tv");
    w.at("2026-12-25T07:00");
    w.p.step("дом", "on");
    expect(w.look("2026-12-24").ways.kinds.tv.slice(0, 3)).toEqual([1, 0, 1]);
    expect(w.look("day").ways.kinds.tv.slice(0, 3)).toEqual([0, 0, 0]);
  });

  it("вернулись: за старые дни не знаем, в смешанном сроке видно, с какого числа считаем", () => {
    const w = world("2026-12-27T20:00");
    w.p.step("дом", "open", "tv");
    w.p.step("дом", "on");
    w.at("2026-12-28T20:00");
    w.p.step("дом", "open", "tv");
    w.at("2026-12-29T12:00");
    const got = (span: string) => (({ ways: { kinds, returns } }) => [kinds.tv[2], kinds.tv[6], returns])(w.look(span));
    const since = msk("2026-12-28T06:00");
    expect(got("2026-12-27")).toEqual([1, 0, null]);
    expect(got("2026-12-28")).toEqual([1, 1, since]);
    expect(got("week")).toEqual([2, 1, since]);
    expect(got("day")).toEqual([0, 0, msk("2026-12-29T06:00")]);
  });

  it("ссылки: сумма за сутки, линия кончается ими же", () => {
    const w = world("2026-12-24T12:00");
    const TAG = "hello|vk||";
    w.p.tally(`tag:come:${TAG}`);
    w.at("2026-12-25T12:00");
    w.p.tally(`tag:come:${TAG}`);
    w.p.tally(`tag:come:${TAG}`);
    w.tags.save(parse("hello|telegram")!, "Поздняя");
    const { links } = w.look("2026-12-24");
    expect(links.others[0]!.sum[0]).toBe(1);
    expect(links.starts.map(dateOf)).toEqual(["2026-12-24"]); // раньше чисел не было
    expect(links.own[0]).toMatchObject({ name: "Поздняя", at: msk("2026-12-25T12:00"), sum: [0, 0, 0, 0] });
    expect(w.look("day").links.others[0]!.sum[0]).toBe(2);
  });

  it("сегодня: только наступившие часы, текущий час без событий это ноль", () => {
    const w = world("2026-12-25T06:00");
    w.p.count("land:pc");
    w.at("2026-12-25T08:01");
    const d = w.look("day");
    expect(d.view).toMatchObject({ span: "day", past: false, empty: false });
    expect(d.guests).toEqual([1, null, 0]);
    expect(d.starts[2]! - d.starts[0]!).toBe(2 * HOUR);
    expect(world("2026-12-25T06:00").look("day").guests).toEqual([0]);
  });
});

describe("откуда смотрят", () => {
  const at = (area: string, net: string) => ({ area, net, host: net === HOSTS });
  const [msk1, msk2, tver, rent] = [at("Москва", "Билайн"), at("Москва", "МТС"), at("Тверь", "МТС"), at("США", HOSTS)];

  it("строка на область и провайдера, частые сверху, зрителей не больше, чем на всей странице", () => {
    const w = world("2026-12-28T12:00");
    for (const [i, x] of [msk1, tver, tver, rent, null].entries()) {
      w.p.step(`вечер ${i}`, "open", "tv", x);
      w.p.step(`вечер ${i}`, "on", "tv", x);
    }
    w.p.step("только открыли", "open", "tv", msk1);
    for (let i = 0; i < 90; i++) w.p.listened("вечер 1", tver);
    for (let i = 0; i < 3; i++) w.p.placed("drop", msk1);
    w.p.placed("stall", rent);
    w.at("2026-12-29T12:00");
    w.p.step("вечер 0", "open", "tv", msk2);
    w.p.placed("drop", msk1);
    const line = <T extends object>(x: T, viewers: number, minutes = 0, drops = 0, stalls = 0) => {
      return { ...x, viewers, minutes, drops, stalls };
    };
    const first = [line(tver, 2, 90), line(msk1, 1, 0, 3), line(rent, 1, 0, 0, 1)];
    expect(w.look("2026-12-28").geo).toEqual(first);
    expect(w.look("day").geo).toEqual([line(msk2, 1), line(msk1, 0, 0, 1)]);
    const week = w.look("week");
    expect(week.geo).toEqual([line(tver, 2, 90), line(msk1, 1, 0, 4), line(rent, 1, 0, 0, 1), line(msk2, 1)]);
    const all = Object.values(week.ways.kinds).reduce((s, x) => s + x[2]!, 0);
    expect([week.geo.reduce((s, x) => s + x.viewers, 0), all]).toEqual([5, 6]);
    expect(w.look("2026-12-27").geo).toEqual([]);
  });

  it("строк не больше двухсот, чужие и испорченные имена не мешают", () => {
    const w = world("2026-12-28T12:00");
    for (let i = 0; i < 250; i++) for (let k = 0; k <= i; k++) w.p.placed("on", at("Москва", `Сеть ${i}`));
    for (const x of ["geo:on:без черты", "geo:нет:Москва|МТС", "geo:constructor:Москва|МТС", "geo:"]) w.p.tally(x);
    const { geo } = w.look("day");
    expect([geo.length, geo[0]!.net, geo[0]!.viewers, geo.at(-1)!.viewers]).toEqual([200, "Сеть 249", 250, 51]);
  });
});

describe("гости и просмотры", () => {
  const add = (list: (number | null)[]) => list.reduce<number>((a, b) => a + (b ?? 0), 0);
  type Look = ReturnType<ReturnType<typeof world>["look"]>;
  /** Что должно быть верно в любых сутках и за любой срок */
  const agrees = ({ people: p, guests, watched, starts }: Look) => {
    expect(p.watched + p.pults + p.looked).toBe(p.guests);
    expect(p.kinds.tv + p.kinds.pc + p.kinds.phone).toBe(p.guests);
    expect([p.looked, p.pults, p.watched, p.known - p.fresh, p.guests - p.known].every((n) => n >= 0)).toBe(true);
    expect(p.stayed).toBeLessThanOrEqual(p.watched);
    if (starts.length) expect([add(guests), add(watched)]).toEqual([p.guests, p.watched]);
  };
  /** Вечера: открыли, включили, смотрели пять минут */
  const evenings = (w: ReturnType<typeof world>, name: string, on: number, stayed = 0) => {
    for (let i = 0; i < on; i++) {
      w.p.step(`${name}${i}`, "open", "tv");
      w.p.step(`${name}${i}`, "on");
      if (i < stayed) w.p.step(`${name}${i}`, "5");
    }
  };

  /** Как было на самом деле: 24-го вкладки, 25-го до 16:22 тоже, до 16:43 браузеры, потом браузеры на своих местах.
   *  Вечера считают всё это время. 26-го и 27-го уже только новый счёт */
  function three() {
    const w = world("2026-12-24T12:00");
    w.p.count("land:pc", 50);
    evenings(w, "а", 7, 3);
    w.at("2026-12-25T10:00");
    w.p.count("land:pc", 20);
    evenings(w, "б", 5, 2);
    w.at("2026-12-25T16:09");
    w.p.count("land:phone", 4);
    evenings(w, "в", 7, 1);
    w.at("2026-12-25T16:30");
    w.p.count("guest:phone", 7);
    w.p.count("guest:pc", 4);
    w.p.count("fresh:phone", 8);
    w.p.count("pult", 1);
    w.p.count("seen:1:tv", 3);
    w.at("2026-12-25T16:50");
    w.p.count("who:guest:pc", 3);
    w.p.count("who:fresh", 1);
    w.p.count("who:saw", 2);
    w.at("2026-12-25T19:00");
    w.p.count("who:guest:tv", 6);
    w.p.count("who:pult", 1);
    w.p.count("who:saw", 3);
    w.p.count("who:stayed", 2);
    evenings(w, "г", 9, 9); // те же люди уже посчитаны в who:saw
    w.at("2026-12-26T12:00");
    w.p.count("who:guest:phone", 30);
    w.p.count("who:guest:tv", 10);
    w.p.count("who:fresh", 20);
    w.p.count("who:pult", 7);
    w.p.count("who:pult", -1); // взял пульт, а потом сам сел смотреть
    w.p.count("who:saw", 10);
    w.p.count("who:stayed", 6);
    evenings(w, "д", 25);
    w.at("2026-12-27T12:00");
    w.p.count("who:guest:phone", 21);
    w.p.count("who:fresh", 5);
    w.p.count("who:saw", 5);
    return w;
  }

  it("новый счёт: гости это смотрели, пульты и заглянули", () => {
    const d = three().look("2026-12-26");
    expect(d.people).toEqual({
      days: 1,
      guests: 40,
      kinds: { tv: 10, pc: 0, phone: 30 },
      known: 40,
      since: null,
      fresh: 20,
      watched: 10,
      stayed: 6,
      pults: 6,
      looked: 24,
    });
    expect([d.guests[6], d.watched[6], d.guests[0], d.rough[6]]).toEqual([40, 10, null, false]);
    agrees(d);
  });

  it("сутки по вкладкам: гости есть, а о пультах и новичках ничего не придумано", () => {
    const d = three().look("2026-12-24");
    expect(d.people).toMatchObject({ guests: 50, watched: 7, stayed: 3, looked: 43, known: 0, fresh: 0, pults: 0 });
    expect([d.people.since, d.guests[6], d.watched[6], d.rough[6]]).toEqual([null, 50, 7, true]);
    agrees(d);
  });

  it("три счёта за одни сутки и в один час: видно с утра, дважды никто не посчитан", () => {
    const d = three().look("2026-12-25");
    // 10:00, час перехода 16:00 и 19:00. В 16:00 вечеров 7, а «смотрели» 3 + 2: берём большее, не сумму
    expect([d.guests[4], d.guests[10], d.guests[13]]).toEqual([20, 4 + 11 + 3, 6]);
    expect([d.watched[4], d.watched[10], d.watched[13]]).toEqual([5, 7, 3]);
    expect([d.rough[4], d.rough[10], d.rough[13]]).toEqual([true, true, false]);
    expect(d.people).toMatchObject({ guests: 44, watched: 15, stayed: 2 + 1 + 2, pults: 2, known: 20, fresh: 9 });
    expect(d.people.since).toBe(msk("2026-12-25T16:00"));
    agrees(d);
  });

  it("7 и 30 дней это сумма столбиков, и начинаются они с первых суток", () => {
    for (const span of ["week", "month"]) {
      const d = three().look(span);
      expect(d.guests).toEqual([50, 44, 40, 21]);
      expect(d.watched).toEqual([7, 15, 10, 5]);
      expect(d.rough).toEqual([true, true, false, false]);
      expect(d.view.from).toBe(msk("2026-12-24T06:00"));
      expect(d.people).toMatchObject({ days: 4, guests: 155, watched: 37, known: 81, fresh: 34 });
      expect(d.people.since).toBe(msk("2026-12-25T16:00"));
      agrees(d);
    }
    // Прошло время: неделя снова семь дней, первых суток в ней уже нет
    const w = three();
    w.at("2027-01-05T12:00");
    expect(w.look("week").starts).toHaveLength(7);
    expect(w.look("month").starts).toHaveLength(13);
  });

  it("накануне: есть и у старых суток, и у сегодняшних. Считали не с утра: видно, с какого часа", () => {
    const w = three();
    expect(w.look("2026-12-24").before).toBe(null);
    expect(w.look("2026-12-25").before).toEqual({ guests: 50, began: msk("2026-12-24T12:00") });
    expect(w.look("2026-12-26").before).toEqual({ guests: 44, began: null });
    expect(w.look("day").before).toEqual({ guests: 40, began: null });
    expect(w.look("week").before).toBe(null);
  });

  it("часы старых суток удалены: итоги похожи, повторов нет", () => {
    const w = three();
    w.forget(msk("2026-12-25T06:00"));
    w.at("2027-02-10T12:00");
    const d = w.look("2026-12-25");
    // Гости те же. Вечеров за сутки 21, по новому счёту 8: по часам уже не разделить, берём большее
    expect(d.people).toMatchObject({ guests: 44, watched: 21, pults: 2, looked: 21, since: null });
    agrees(d);
  });

  it("включили больше, чем пришло: «смотрели» не больше гостей", () => {
    const w = world("2026-12-24T12:00");
    w.p.count("land:pc", 2);
    evenings(w, "а", 5, 4);
    expect(w.look("day").people).toMatchObject({ guests: 2, watched: 2, stayed: 2, looked: 0 });
  });

  it("пустая база и база без старого счёта", () => {
    const w = world("2026-12-25T12:00");
    expect(w.look("day").people).toMatchObject({ guests: 0, looked: 0, since: null });
    expect(w.look("month").starts).toHaveLength(1);
    w.p.count("who:guest:pc", 6);
    evenings(w, "а", 3); // включили, но минуты ещё не прошло
    expect(w.look("day").people).toMatchObject({ guests: 6, known: 6, watched: 0, since: null });
    expect(w.look("week").people).toMatchObject({ days: 1, guests: 6 });
  });
});

describe("свой период у «Гостей»", () => {
  const FOUR = 4 * HOUR;
  const QUARTER = 15 * MINUTE;
  type Card = NonNullable<ReturnType<ReturnType<typeof world>["ask"]>>;
  const add = (list: (number | null)[]) => list.reduce<number>((a, b) => a + (b ?? 0), 0);
  /** Верно за любой период и при любом делении */
  const agrees = (d: Card) => {
    const { people: p } = d;
    expect(add(d.guests)).toBe(p.guests);
    expect(p.watched + p.pults + p.looked).toBe(p.guests);
    expect(p.kinds.tv + p.kinds.pc + p.kinds.phone).toBe(p.guests);
    for (const n of [p.watched, p.pults, p.looked, p.stayed, p.watched - p.stayed, p.fresh, p.known - p.fresh])
      expect(n).toBeGreaterThanOrEqual(0);
    expect(d.steps).toContain(d.step);
    for (const list of [d.guests, d.watched, d.rough]) expect(list).toHaveLength(d.starts.length);
  };
  const span = (from: string, to: string) => `from=${msk(from)}&to=${msk(to)}`;
  const now = (w: ReturnType<typeof world>) => w.tape(HOUR)!.view.to;
  /** Четверо суток подряд. Каждый час в 07 и 37 минут приходят люди, их столько, какой это час по Москве, плюс один */
  function steady(till = "2026-12-28T09:20") {
    const w = world("2026-12-25T06:00");
    for (let at = msk("2026-12-25T06:00"); at < msk(till); at += HOUR) {
      const hour = new Date(at + 3 * HOUR).getUTCHours();
      for (const min of [7, 37]) {
        if (at + min * MINUTE > msk(till)) continue;
        w.at(new Date(at + min * MINUTE + 3 * HOUR).toISOString().slice(0, 16));
        w.p.count("who:guest:phone", min === 7 ? hour : 1);
        w.p.count("who:fresh", 1);
        if (min === 7 && hour) w.p.count("who:saw", 1);
      }
      w.p.gauge("rooms", 1);
    }
    w.at(till);
    return w;
  }
  const hour = (h: number) => h + 1;
  const hours = (a: number, b: number) => barsOf(a, b, 1).reduce((s, h) => s + hour(((h % 24) + 24) % 24), 0);

  it("последние 20 часов через шесть утра: двадцать столбиков, последний ещё идёт", () => {
    const d = steady().ask("last=20")!;
    expect(d.view).toMatchObject({
      span: "own",
      past: false,
      from: msk("2026-12-27T14:00"),
      to: msk("2026-12-28T10:00"),
    });
    expect([d.step, d.starts.length, d.starts.at(-1)]).toEqual([HOUR, 20, msk("2026-12-28T09:00")]);
    // Идущий час: в 09:07 пришли девять, вторых ещё ждём
    expect([d.guests[0], d.guests.at(-1)]).toEqual([hour(14), 9]);
    expect(d.people.guests).toBe(hours(14, 24) + hours(0, 9) + 9);
    expect(d.before).toBeNull();
    agrees(d);
  });

  it("деления 4ч и 1д стоят от шести утра, крайние обрезаны, сумма та же", () => {
    const w = steady();
    const total = w.ask("last=20")!.people.guests;
    const four = w.ask(`last=20&step=${FOUR}`)!;
    expect(four.starts.map((t) => new Date(t + 3 * HOUR).toISOString().slice(8, 13))).toEqual([
      "27T14",
      "27T18",
      "27T22",
      "28T02",
      "28T06",
    ]);
    expect(four.guests[0]).toBe(hours(14, 18));
    const cut = w.ask(`last=15&step=${FOUR}`)!; // с 19:00: первый столбик на три часа, 19–22
    expect([cut.starts[0], cut.starts[1]]).toEqual([msk("2026-12-27T19:00"), msk("2026-12-27T22:00")]);
    expect(cut.guests[0]).toBe(hours(19, 22));
    const days = w.ask(`last=20&step=${DAY}`)!;
    expect(days.starts).toEqual([msk("2026-12-27T14:00"), msk("2026-12-28T06:00")]);
    expect(days.guests).toEqual([hours(14, 24) + hours(0, 6), hours(6, 9) + 9]);
    for (const d of [four, days]) expect(d.people.guests).toBe(total);
    for (const d of [four, cut, days]) agrees(d);
  });

  it("15 минут: числа из минут складываются в то же число", () => {
    const d = steady().ask("last=6")!;
    expect([d.step, d.starts.length]).toEqual([QUARTER, 22]); // шестой час ещё не кончился: 09:20
    expect(d.guests.slice(0, 5)).toEqual([4, null, 1, null, 5]);
    agrees(d);
  });

  it("минуты выбросили раньше срока: 15 минут не предлагаем, рисуем часы", () => {
    const w = steady();
    w.p.flush();
    for (let i = w.rows.length; i--;)
      if (w.rows[i]!.span === SPAN.minute && w.rows[i]!.at < msk("2026-12-28T06:00")) w.rows.splice(i, 1);
    const d = w.ask("last=6")!;
    expect([d.step, d.steps.includes(QUARTER)]).toEqual([HOUR, false]);
    agrees(d);
  });

  it("базе не хватило места, и старая половина часов пропала: столбики всегда сходятся с числом", () => {
    const w = steady();
    const before = { week: w.look("week").people.guests, day: w.look("2026-12-26").people.guests };
    w.halve(SPAN.minute);
    const edge = w.halve(SPAN.hour);
    expect(dateOf(dayOf(edge))).toBe("2026-12-26"); // из этих суток уцелел вечер
    for (const query of [
      "span=day",
      "span=week",
      "span=month",
      "span=2026-12-27",
      "last=6",
      "last=20",
      "last=72",
      "last=960",
    ])
      for (const step of [null, QUARTER, HOUR, FOUR, DAY]) agrees(w.ask(step ? `${query}&step=${step}` : query)!);
    // Число у недели прежнее, но по часам её уже не разбить
    const week = w.ask(`span=week&step=${HOUR}`)!;
    expect([week.people.guests, week.step, week.steps]).toEqual([before.week, DAY, [DAY]]);
    // Обрезанные сутки: итог есть, а половины графика нет
    expect([w.look("2026-12-26").people.guests, w.look("2026-12-26").starts]).toEqual([before.day, []]);
    // Период задел пропавшие часы: целые сутки. Не задел: как был
    expect(w.ask(span("2026-12-26T12:00", "2026-12-27T12:00"))!.view.from).toBe(msk("2026-12-26T06:00"));
    expect(w.ask(span("2026-12-26T22:00", "2026-12-27T12:00"))!.view.from).toBe(msk("2026-12-26T22:00"));
    // Прогноз обрезанные сутки не считает: осталась одна целая прошлая
    expect(w.look("day").forecast).toBeNull();
    // Лента отвечает тем делением, о котором спросили, и начинается с целого столбика
    for (const step of [QUARTER, HOUR, FOUR, DAY]) {
      const d = w.tape(step)!;
      expect(d.step).toBe(step);
      if (step < DAY) expect(d.starts[0]).toBeGreaterThanOrEqual(step === QUARTER ? now(w) - 2 * DAY : edge);
      agrees(d);
    }
  });

  it("пропали утренние часы сегодняшних суток: один столбик, и он равен числу", () => {
    const w = world("2026-12-28T06:00");
    for (let h = 6; h < 18; h++) {
      w.at(`2026-12-28T${String(h).padStart(2, "0")}:30`);
      w.p.count("who:guest:pc", 2);
    }
    expect(w.look("day").guests).toHaveLength(12);
    w.halve(SPAN.minute);
    w.halve(SPAN.hour);
    const d = w.look("day");
    expect([d.people.guests, d.step, d.guests, d.steps]).toEqual([24, DAY, [24], [DAY]]);
    expect(d.studio.peak).toHaveLength(1);
    expect(w.ask(`last=3&step=${HOUR}`)!.guests).toEqual([2, 2, 2]);
    expect(w.ask("last=12")!.people.guests).toBe(24);
    for (const step of [QUARTER, HOUR, FOUR, DAY]) agrees(w.tape(step)!);
  });

  it("база не писалась, и минуты в памяти не поместились: 15 минут не предлагаем, пока они не наберутся", () => {
    const w = steady();
    w.p.flush();
    w.at("2026-12-28T09:25");
    w.p.count("who:guest:pc", 3);
    w.fill(true);
    for (let i = 0; i < 4500; i++) w.p.tally(`song:${i}`);
    w.p.flush();
    w.fill(false);
    w.p.flush();
    const d = w.ask("last=6")!;
    expect([d.step, d.steps.includes(QUARTER)]).toEqual([HOUR, false]);
    agrees(d);
    w.at("2026-12-28T12:10");
    w.p.count("who:guest:pc");
    expect(w.ask("last=2")!.step).toBe(QUARTER);
    agrees(w.ask("last=2")!);
  });

  it("деление подбираем по длине, а недоступных не предлагаем", () => {
    const w = steady();
    const got = (query: string) => (({ step, steps }) => [step, ...steps].map((x) => x / HOUR))(w.ask(query)!);
    expect(got("last=1")).toEqual([0.25, 0.25]);
    expect(got("last=6")[0]).toBe(0.25);
    expect(got("last=7")).toEqual([1, 0.25, 1, 4, 24]);
    expect(got("last=48")).toEqual([1, 0.25, 1, 4, 24]);
    expect(got("last=49")).toEqual([1, 1, 4, 24]); // минуты живут двое суток
    expect(got("last=72")[0]).toBe(1);
    expect(got("last=73")[0]).toBe(4);
    // Шесть часов позавчера: минут уже нет. Один старый час: столбик один, но он есть
    expect(got(span("2026-12-25T10:00", "2026-12-25T16:00"))).toEqual([1, 1, 4]);
    expect(got(span("2026-12-25T10:00", "2026-12-25T11:00"))).toEqual([1, 1]);
    // Деление, которого этому сроку не положено: обычное
    expect(got(`last=72&step=${QUARTER}`)[0]).toBe(1);
    expect(got("span=week")).toEqual([24, 1, 4, 24]);
    expect(got(`span=week&step=${FOUR}`)[0]).toBe(4);
    expect(got("span=day")).toEqual([1, 0.25, 1, 4]);
    expect(got("span=2026-12-26")).toEqual([1, 1, 4]);
  });

  it("столбиков не больше двухсот", () => {
    const w = world("2026-12-01T06:00");
    w.p.count("who:guest:pc");
    w.at("2026-12-28T12:00");
    w.p.count("who:guest:pc");
    for (const query of ["last=960", "last=300", "last=200", "span=month"])
      for (const step of [HOUR, FOUR, DAY]) {
        const d = w.ask(`${query}&step=${step}`)!;
        expect(d.starts.length).toBeLessThanOrEqual(200);
        agrees(d);
      }
    expect(w.ask("last=200")!.steps).toEqual([HOUR, FOUR, DAY]);
    expect(w.ask("last=201")!.steps).toEqual([FOUR, DAY]);
    expect(w.ask("last=250")!.step).toBe(DAY);
  });

  it("раньше четырёхсот суток не начинаем, даже когда чисел нет совсем", () => {
    const empty = world("2026-12-28T10:20");
    const oldest = msk("2026-12-28T06:00") - 399 * DAY;
    for (const query of ["from=0", `from=0&to=${msk("2027-01-05T00:00")}`, `from=0&step=${QUARTER}`]) {
      const d = empty.ask(query)!;
      expect([d.step, d.starts.length, d.starts[0]]).toEqual([DAY, 400, oldest]);
    }
    expect(empty.ask("from=0&to=1000")).toBeNull();
    for (const step of [QUARTER, HOUR, FOUR, DAY]) expect(empty.tape(step)!.starts.length).toBeLessThanOrEqual(4);
    // База старше предела: вся история в столбиках по суткам, но не больше
    const w = world("2025-01-01T12:00");
    w.p.count("who:guest:pc", 5);
    w.at("2026-12-28T10:20");
    w.p.count("who:guest:pc", 2);
    expect([w.ask("from=0")!.starts.length, w.ask("from=0")!.people.guests]).toEqual([400, 2]);
    expect(w.tape(DAY)!.starts).toHaveLength(400);
  });

  it("свои «с» и «по»: до часа наружу, будущее и время до первых чисел отрезаны", () => {
    const w = steady();
    const d = w.ask(span("2026-12-26T19:20", "2026-12-26T21:10"))!;
    expect(d.view).toMatchObject({ from: msk("2026-12-26T19:00"), to: msk("2026-12-26T22:00"), past: true });
    expect([d.people.guests, d.forecast]).toEqual([hours(19, 22), null]);
    const wide = w.ask(span("2026-12-01T00:00", "2027-01-05T00:00"))!;
    expect(wide.view).toMatchObject({ from: msk("2026-12-25T06:00"), to: msk("2026-12-28T10:00"), past: false });
    expect(wide.people.guests).toBe(w.look("month").people.guests);
    agrees(wide);
  });

  it("тот же срок даёт те же числа, как его ни выбери", () => {
    const w = steady();
    const own = w.ask(span("2026-12-26T06:00", "2026-12-27T06:00"))!;
    const day = w.look("2026-12-26");
    expect([own.people, own.guests, own.watched]).toEqual([day.people, day.guests, day.watched]);
    for (const step of [HOUR, FOUR, DAY])
      expect(w.ask(`span=week&step=${step}`)!.people).toEqual(w.look("week").people);
    const { view, before, people, guests } = w.look("day");
    expect(w.ask("span=day")).toMatchObject({ view, before, people, guests });
    expect(w.ask(`span=day&step=${FOUR}`)!.people).toEqual(people);
  });

  it("пришли раньше, а досмотрели и сели с пультом сейчас: ни минусов, ни смотревших больше гостей", () => {
    const w = world("2026-12-27T21:30");
    w.p.count("who:guest:tv", 9);
    w.p.count("who:pult", 3);
    w.at("2026-12-27T22:30");
    w.p.count("who:guest:phone", 2);
    w.p.count("who:pult", -1);
    w.p.count("who:saw", 5);
    w.p.count("who:stayed", 4);
    const d = w.ask("last=1")!;
    expect(d.people).toMatchObject({ guests: 2, watched: 2, stayed: 2, pults: 0, looked: 0 });
    agrees(d);
    // Минус прежних суток чужого пульта не съедает
    w.at("2026-12-28T07:00");
    w.p.count("who:guest:phone", 4);
    w.p.count("who:pult", 1);
    const both = w.ask("last=10")!;
    expect(both.people).toMatchObject({ guests: 6, watched: 2, pults: 1, looked: 3 });
    agrees(both);
  });

  it("период внутри суток, когда счёт сменился: вкладки и браузеры вместе", () => {
    const w = world("2026-12-25T10:00");
    w.p.count("land:pc", 20);
    w.at("2026-12-25T16:10");
    w.p.count("land:pc", 4);
    w.at("2026-12-25T16:50");
    w.p.count("who:guest:pc", 3);
    w.p.count("who:pult", 1);
    w.at("2026-12-25T18:00");
    const d = w.ask("last=9")!;
    expect(d.people).toMatchObject({ guests: 27, known: 3, pults: 1, since: msk("2026-12-25T16:00") });
    expect(d.rough.slice(0, 7)).toEqual([true, false, false, false, false, false, true]);
    agrees(d);
    expect(w.ask("last=2")!.people).toMatchObject({ guests: 0, since: null });
  });

  it("час без сервера это пропуск, а не ноль", () => {
    const w = world("2026-12-28T10:00");
    w.p.count("who:guest:pc", 2);
    w.at("2026-12-28T13:30");
    const d = w.ask(`last=4&step=${HOUR}`)!;
    expect(d.guests).toEqual([2, null, null, 0]);
    agrees(d);
  });

  it("старше сорока суток: целые сутки, период округлён до них", () => {
    const w = steady();
    w.p.flush();
    w.at("2027-02-10T12:00");
    const d = w.ask(span("2026-12-26T19:00", "2026-12-27T08:00"))!;
    expect(d.view).toMatchObject({ from: msk("2026-12-26T06:00"), to: msk("2026-12-28T06:00") });
    expect([d.step, d.steps, d.guests]).toEqual([DAY, [DAY], [hours(0, 24), hours(0, 24)]]);
    agrees(d);
    const one = w.ask(span("2026-12-26T19:00", "2026-12-26T20:00"))!;
    expect([one.starts, one.guests]).toEqual([[msk("2026-12-26T06:00")], [hours(0, 24)]]);
    agrees(one);
    expect(w.ask("last=960")!.view.from).toBe(msk("2027-01-01T13:00")); // ровно сорок суток ещё живы
  });

  it("мусор и время без чисел: ответа нет", () => {
    const w = steady();
    const now = msk("2026-12-28T09:20");
    for (const query of [
      "",
      "last=",
      "last=0",
      "last=961",
      "last=-5",
      "last=2.5",
      "last=1e2",
      "last=двадцать",
      "last=20&span=day",
      `last=20&from=${now - DAY}&to=${now}`,
      `to=${now}`,
      `from=${now}&to=${now - DAY}`,
      `from=${now}&to=${now}`,
      "from=вчера&to=сегодня",
      `from=${now + DAY}&to=${now + 2 * DAY}`,
      span("2020-01-01T00:00", "2020-01-02T00:00"),
      "span=",
      "span=constructor",
      "span=2026-02-31",
      "last=20&step=0",
      "last=20&step=",
      "last=20&step=60000",
      "last=20&step=36e5",
      "last=20&step=3600000.0",
      "last=20&step=%203600000",
      "last=20&step=час",
      "from=99999999999999999999&to=999999999999999999999",
    ])
      expect(w.ask(query), query).toBeNull();
    expect(world("2026-12-28T09:20").ask("last=20")!.people.guests).toBe(0);
  });

  it("прогноз: каким кончится идущий столбик и что будет до шести утра", () => {
    const w = steady();
    const day = w.look("day").forecast!;
    // Все сутки одинаковые: к шести утра выйдет столько же, сколько всегда
    expect(hours(0, 24)).toBe(300);
    expect(day.guests[0]).toBeGreaterThanOrEqual(290);
    expect(day.guests[0]).toBeLessThanOrEqual(310);
    expect([day.guests[1] < day.guests[0], day.guests[0] < day.guests[2]]).toEqual([true, true]);
    expect(day.bars).toHaveLength(24 - 3);
    expect(day.bars[1]).toEqual([hour(10), 1]);
    const four = w.ask(`span=day&step=${FOUR}`)!.forecast!;
    expect(four.bars).toHaveLength(6);
    expect(four.bars[1]![0]).toBe(hours(10, 14));
    expect(w.look("week").forecast!.bars).toEqual([[day.guests[0], expect.any(Number)]]);
    // Свой период знает о том же: будущее видно, если потянуть график. 15 минут: ни одного. Кончился: прогноза нет
    expect(w.ask("last=20")!.forecast).toEqual(day);
    expect(w.ask("last=6")!.forecast).toEqual({ guests: day.guests, bars: [] });
    expect(w.look("2026-12-27").forecast).toBeNull();
    // В сумму он не попал
    agrees(w.ask("last=20")!);
  });

  it("прогноз: первые неполные сутки не в счёт, «смотрели» не больше гостей", () => {
    const w = world("2026-12-25T15:00");
    w.p.count("who:guest:pc", 50);
    for (const x of ["2026-12-26T12:00", "2026-12-27T12:00"]) {
      expect(w.look("day").forecast).toBeNull();
      w.at(x);
      w.p.count("who:guest:pc", 4);
      w.p.count("who:saw", 9); // вчерашние гости досматривают
    }
    w.at("2026-12-28T06:30");
    const { bars, guests } = w.look("day").forecast!;
    expect(guests[0]).toBe(4);
    expect(bars.every(([come, saw]) => saw <= come)).toBe(true);
    expect(bars[6]).toEqual([4, 4]);
  });

  it("без «по»: с этого часа и по сейчас, время идёт дальше", () => {
    const w = steady();
    const from = `from=${msk("2026-12-27T14:00")}`;
    expect(w.ask(from)).toEqual(w.ask("last=20"));
    w.at("2026-12-28T11:30");
    expect(w.ask(from)!.view).toMatchObject({
      from: msk("2026-12-27T14:00"),
      to: msk("2026-12-28T12:00"),
      past: false,
    });
  });

  it("лента: все столбики деления, пока их числа живы, а сумма та же, что у периодов", () => {
    const w = steady();
    const all = w.ask("last=960")!.people.guests;
    for (const step of [HOUR, FOUR, DAY]) {
      const d = w.tape(step)!;
      expect([d.step, d.starts[0], d.starts.at(-1)! + step > d.view.to - 1]).toEqual([
        step,
        msk("2026-12-25T06:00"),
        true,
      ]);
      expect(d.people.guests).toBe(all);
      agrees(d);
    }
    // Столбики у ленты и у периода одни и те же
    const [tape, own] = [w.tape(HOUR)!, w.ask("last=20")!];
    expect(tape.guests.slice(-20)).toEqual(own.guests);
    expect(tape.forecast).toEqual(own.forecast);
    expect(w.tape(QUARTER)!.view.from).toBe(msk("2026-12-26T10:00")); // минуты живут двое суток
    agrees(w.tape(QUARTER)!);
    for (const step of ["", "0", "60000", "час", "-3600000"]) expect(w.tape(step)).toBeNull();
    w.at("2027-01-20T12:00");
    w.p.count("who:guest:pc");
    expect(w.tape(HOUR)!.starts.length).toBeGreaterThan(600);
    expect(world("2026-12-28T09:20").tape(HOUR)!.guests.at(-1)).toBe(0);
  });

  it("прогноз занятых мест: пик каждого часа до шести утра, за 7 дней наибольший за сутки", () => {
    const w = world("2026-12-25T06:00");
    expect(w.look("day").studio.forecast).toBeNull();
    for (let at = msk("2026-12-25T06:00"); at < msk("2026-12-28T09:20"); at += HOUR) {
      w.at(new Date(at + 3 * HOUR).toISOString().slice(0, 16));
      w.p.gauge("rooms", new Date(at + 3 * HOUR).getUTCHours() + 1);
    }
    w.at("2026-12-28T09:20");
    const day = w.look("day").studio.forecast!;
    expect(day.bars).toEqual([...barsOf(9, 24, 1), ...barsOf(0, 6, 1)].map((h) => h + 1));
    expect(w.look("week").studio.forecast).toEqual({ most: 24, bars: [24] });
    expect(day.most).toBe(24);
    w.p.gauge("rooms", 70); // уже больше, чем ждали
    expect([w.look("day"), w.look("week")].map((d) => d.studio.forecast!.bars[0])).toEqual([70, 70]);
    expect(w.look("2026-12-27").studio.forecast).toBeNull();
  });
});

describe("свой период у «Зрителей» и «Студии»", () => {
  const FOUR = 4 * HOUR;
  const QUARTER = 15 * MINUTE;
  type World = ReturnType<typeof world>;
  type Ways = NonNullable<ReturnType<World["ways"]>>;
  type Studio = NonNullable<ReturnType<World["studio"]>>;
  const add = (list: (number | null)[]) => list.reduce<number>((a, b) => a + (b ?? 0), 0);
  const top = (list: (number | null)[]) => Math.max(0, ...list.map((x) => x ?? 0));
  const span = (from: string, to: string) => `from=${msk(from)}&to=${msk(to)}`;
  const [PAIR, ON, BACK] = [1, 2, 6];
  const all = ({ kinds }: Ways, i: number) => add([kinds.tv[i]!, kinds.pc[i]!, kinds.phone[i]!]);
  /** Верно за любой период и при любом делении: столбики дают числа сверху */
  const agrees = (ways: Ways, studio: Studio) => {
    expect([add(ways.on), add(ways.pair)]).toEqual([all(ways, ON), all(ways, PAIR)]);
    expect(top(studio.peak)).toBe(studio.crowd);
    for (const d of [ways, studio]) if (d.starts.length) expect(d.steps).toContain(d.step);
    for (const list of [ways.on, ways.pair]) expect(list).toHaveLength(ways.starts.length);
    expect(studio.peak).toHaveLength(studio.starts.length);
  };
  /** Час по Москве */
  const clock = (at: number) => new Date(at + 3 * HOUR).getUTCHours();
  /** Четверо суток с хвостом. Каждый час включают столько экранов, какой это час, каждый третий вечер с пультом, а мест занято
   *  вдвое больше: в начале часа чуть меньше, чем в половине */
  function busy(till = "2026-12-28T09:40") {
    const w = world("2026-12-25T06:00");
    for (let at = msk("2026-12-25T06:00"); at < msk(till); at += HOUR) {
      const go = (min: number) => w.at(new Date(at + min * MINUTE + 3 * HOUR).toISOString().slice(0, 16));
      const h = clock(at);
      go(5);
      w.p.gauge("rooms", 2 * h);
      w.p.gauge("evenings", h);
      w.p.count("who:guest:pc", 3);
      for (let i = 0; i < h; i++) {
        const [room, kind] = [`${at} ${i}`, (["tv", "pc", "phone"] as const)[i % 3]!];
        w.p.step(room, "open", kind);
        if (!(i % 3)) w.p.step(room, "pair");
        w.p.step(room, "on");
      }
      go(35);
      w.p.gauge("rooms", 2 * h + 1);
      w.p.count("minutes", h);
      if (h === 23) w.p.count("full", 2);
    }
    w.at(till);
    return w;
  }
  const QUERIES = ["span=day", "span=week", "span=month", "span=2026-12-26", "last=1", "last=6", "last=20", "last=72"];

  it("столбики сходятся с числами сверху при каждом делении", () => {
    const w = busy();
    for (const query of [...QUERIES, span("2026-12-26T09:00", "2026-12-27T14:00")]) {
      const [ways, studio] = [w.ways(query)!, w.studio(query)!];
      agrees(ways, studio);
      expect(all(ways, ON)).toBeGreaterThan(0);
      for (const step of [HOUR, FOUR, DAY]) {
        const [a, b] = [w.ways(`${query}&step=${step}`)!, w.studio(`${query}&step=${step}`)!];
        agrees(a, b);
        // Число от деления не зависит
        expect(a.kinds).toEqual(ways.kinds);
        expect([b.crowd, b.evenings, b.refused, b.minutes]).toEqual([
          studio.crowd,
          studio.evenings,
          studio.refused,
          studio.minutes,
        ]);
      }
    }
  });

  it("крупный столбик мест это наибольшее из мелких, а не сумма", () => {
    const w = busy();
    // С 19:00 вчера: 19–22, 22–02, 02–06, 06–10
    const four = w.studio(`last=15&step=${FOUR}`)!;
    expect(four.peak).toEqual([43, 47, 11, 19]);
    expect([four.crowd, four.evenings, four.refused]).toEqual([47, 23, 2]);
    expect(four.minutes).toBe(add([19, 20, 21, 22, 23, ...barsOf(0, 10, 1)]));
    const quarters = w.studio(`last=2&step=${QUARTER}`)!;
    expect([quarters.step, quarters.peak]).toEqual([QUARTER, [16, null, 17, null, 18, null, 19]]);
  });

  it("одни сутки одинаковы, как их ни выбери, и у всей страницы те же", () => {
    const w = busy();
    const day = w.look("2026-12-26");
    const own = span("2026-12-26T06:00", "2026-12-27T06:00");
    const { view: _a, ...ways } = w.ways(own)!;
    const { view: _b, ...studio } = w.studio(own)!;
    expect(day.ways).toMatchObject(ways);
    expect(day.studio).toMatchObject(studio);
    expect([all(day.ways, ON), day.studio.crowd]).toEqual([276, 47]);
    for (const s of ["day", "week", "month", "2026-12-26"]) {
      const d = w.look(s);
      expect([w.ways(`span=${s}`), w.studio(`span=${s}`)]).toEqual([d.ways, d.studio]);
      // Срок и столбики у всех карточек страницы одни
      for (const x of [d.ways, d.studio]) expect([x.step, x.starts, x.view]).toEqual([d.step, d.starts, d.view]);
    }
  });

  it("минут у зрителей нет: 15 минут не бывает, 6 часов сами по часу", () => {
    const w = busy();
    expect([w.ways(`last=6&step=${QUARTER}`), w.waysTape(QUARTER)]).toEqual([null, null]);
    for (const query of QUERIES) expect(w.ways(query)!.steps.every((x) => x >= HOUR)).toBe(true);
    expect([w.ways("last=6")!.step, w.ways("last=6")!.on]).toEqual([HOUR, [4, 5, 6, 7, 8, 9]]);
    expect(w.ways("last=1")).toMatchObject({ step: HOUR, steps: [HOUR], on: [9] });
    expect(w.studio("last=6")!.step).toBe(QUARTER);
    for (const query of ["", "last=0", "last=961", "last=20&step=5", "last=20&span=day", "from=5&to=4", "span=вчера"])
      expect([w.ways(query), w.studio(query)], query).toEqual([null, null]);
  });

  it("вернулись: в своём периоде то же правило, до 28 декабря не знаем", () => {
    const w = world("2026-12-27T20:00");
    const turn = () => (w.p.step("дом", "open", "tv"), w.p.step("дом", "on"));
    turn();
    w.at("2026-12-28T20:00");
    turn();
    const since = msk("2026-12-28T06:00");
    const got = (query: string) => (({ kinds, returns }) => [kinds.tv[ON], kinds.tv[BACK], returns])(w.ways(query)!);
    expect(got("last=1")).toEqual([1, 1, msk("2026-12-28T20:00")]);
    expect(got("last=30")).toEqual([2, 1, since]);
    expect(got(span("2026-12-27T19:00", "2026-12-28T06:00"))).toEqual([1, 0, null]);
  });

  it("прогноз зрителей: сколько включат к шести утра, пультов не больше, чем включили", () => {
    const w = busy();
    const { on, bars } = w.look("day").ways.forecast!;
    // Все сутки одинаковые: к шести утра выйдет столько же, сколько всегда
    expect(on[0]).toBeGreaterThanOrEqual(270);
    expect(on[0]).toBeLessThanOrEqual(290);
    expect([on[1] < on[0], on[0] < on[2]]).toEqual([true, true]);
    expect([bars.length, bars[1], bars[13]]).toEqual([24 - 3, [10, 4], [22, 8]]);
    expect(w.ways(`last=20&step=${FOUR}`)!.forecast!.bars[1]).toEqual([add([10, 11, 12, 13]), 4 + 4 + 4 + 5]);
    expect(w.ways("last=20")!.forecast!.on).toEqual(on);
    expect([
      w.look("2026-12-26").ways.forecast,
      w.ways(span("2026-12-27T06:00", "2026-12-28T06:00"))!.forecast,
    ]).toEqual([null, null]);
    // Телефон подключали и к вечерам, которые так и не включили
    const odd = world("2026-12-25T06:00");
    for (const day of ["25", "26", "27", "28"])
      for (const hour of ["06", "12"]) {
        if (day + hour === "2812") break;
        odd.at(`2026-12-${day}T${hour}:10`);
        odd.p.gauge("rooms", 1);
        for (let i = 0; i < 5; i++) {
          odd.p.step(`${day} ${hour} ${i}`, "open", "pc");
          odd.p.step(`${day} ${hour} ${i}`, "pair");
          if (i < 2) odd.p.step(`${day} ${hour} ${i}`, "on");
        }
      }
    const next = odd.look("day").ways.forecast!.bars;
    expect(next[0]![1]).toBeGreaterThanOrEqual(5); // эти уже есть
    expect(next.slice(1).every(([come, hold]) => hold <= come)).toBe(true);
    expect(next[6]).toEqual([2, 2]);
  });

  it("прогноз мест: по часу, четырём и суткам, на 15 минутах столбиков нет, а пик к утру известен", () => {
    const w = busy();
    const day = w.look("day").studio.forecast!;
    expect([day.most, day.bars.length, day.bars[1]]).toEqual([47, 21, 21]);
    expect(w.studio(`span=day&step=${FOUR}`)!.forecast).toEqual({ most: 47, bars: [19, 27, 35, 43, 47, 11] });
    expect(w.studio(`last=30&step=${DAY}`)!.forecast).toEqual({ most: 47, bars: [47] });
    expect(w.studio("last=6")!.forecast).toEqual({ most: 47, bars: [] });
    expect(w.look("2026-12-26").studio.forecast).toBeNull();
  });

  it("лента сходится с периодом", () => {
    const w = busy();
    for (const step of [HOUR, FOUR, DAY]) {
      const [ways, studio] = [w.waysTape(step)!, w.studioTape(step)!];
      agrees(ways, studio);
      for (const d of [ways, studio]) expect([d.step, d.starts[0]]).toEqual([step, msk("2026-12-25T06:00")]);
    }
    expect(w.waysTape(HOUR)!.on.slice(-20)).toEqual(w.ways("last=20")!.on);
    expect(w.studioTape(HOUR)!.peak.slice(-20)).toEqual(w.studio("last=20")!.peak);
    agrees(w.waysTape(HOUR)!, w.studioTape(QUARTER)!);
  });

  it("час без сервера это пропуск, пустые часы это нули, а время без чисел не ответ", () => {
    const w = world("2026-12-28T10:00");
    w.p.gauge("rooms", 0);
    w.at("2026-12-28T13:30");
    const [ways, studio] = [w.ways("last=4")!, w.studio(`last=4&step=${HOUR}`)!];
    expect([ways.on, studio.peak]).toEqual([
      [0, null, null, 0],
      [0, null, null, null], // в этом часу мест ещё не считали
    ]);
    agrees(ways, studio);
    expect(all(ways, ON)).toBe(0);
    const old = span("2020-01-01T00:00", "2020-01-02T00:00");
    expect([w.ways(old), w.studio(old)]).toEqual([null, null]);
    const early = world("2026-12-29T06:05"); // шесть утра, базы ещё нет
    expect([early.ways("span=day")!.on, early.studio("span=day")!.peak]).toEqual([[0], [null]]);
  });

  it("базе не хватило места: итоги прежние, столбики сходятся, а карточки спорить не начинают", () => {
    const w = busy();
    const was = [w.look("2026-12-26"), w.look("week")].map((d) => [d.ways.kinds, d.studio.crowd, d.studio.minutes]);
    w.halve(SPAN.minute);
    w.halve(SPAN.hour);
    expect([w.look("2026-12-26"), w.look("week")].map((d) => [d.ways.kinds, d.studio.crowd, d.studio.minutes])).toEqual(
      was,
    );
    expect(w.look("2026-12-26").studio.starts).toEqual([]);
    for (const query of QUERIES.filter((x) => x !== "span=2026-12-26"))
      for (const step of [null, HOUR, FOUR, DAY])
        agrees(...([w.ways, w.studio].map((of) => of(step ? `${query}&step=${step}` : query)!) as [Ways, Studio]));
    for (const step of [HOUR, FOUR, DAY]) agrees(w.waysTape(step)!, w.studioTape(step)!);
    const own = span("2026-12-26T12:00", "2026-12-27T12:00"); // задел пропавшие часы: целые сутки
    expect([w.ways(own), w.studio(own), w.ask(own)].map((d) => d!.view.from)).toEqual(
      Array.from({ length: 3 }, () => msk("2026-12-26T06:00")),
    );
  });
});
