import { describe, expect, it } from "vite-plus/test";
import { DAY, dateOf, dayFrom, dayOf, HOUR } from "../day.ts";
import { HOSTS } from "../server/geo.ts";
import { period, spanOf } from "../server/period.ts";
import { Pulse, type Row, SPAN } from "../server/pulse.ts";
import { Tags } from "../server/tags.ts";
import { parse } from "../tags.ts";

const msk = (text: string) => Date.parse(`${text}:00+03:00`);

/** Сервер, который живёт по нашим часам. forget: часы этих суток уже удалены */
function world(start: string) {
  let now = msk(start);
  const rows: Row[] = [];
  const p = new Pulse(() => now);
  p.open({
    add: (more) => void rows.push(...more.map((r) => ({ ...r }))),
    mark: () => null,
    read: (span, from, prefix: string | string[] = "", to = Infinity) =>
      rows.filter(
        (r) => r.span === span && r.at >= from && r.at < to && [prefix].flat().some((x) => r.name.startsWith(x)),
      ),
    first: (prefix = "") =>
      rows
        .filter((r) => r.span === SPAN.day && r.name.startsWith(prefix))
        .reduce<number | null>((a, r) => Math.min(a ?? r.at, r.at), null),
  });
  const tags = new Tags(p, () => now);
  return {
    p,
    tags,
    rows,
    at: (text: string) => (now = msk(text)),
    look: (span: string | null) => period(p, tags, spanOf(span, now), now, (id) => id),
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
    expect([d.people.guests, d.ways.tv.slice(0, 3)]).toEqual([30, [1, 0, 1]]);
    expect(d.starts).toHaveLength(24);
    expect([d.starts[0], d.starts[23]]).toEqual([msk("2026-12-24T06:00"), msk("2026-12-25T05:00")]);
    expect([d.guests[0], d.guests[23]]).toEqual([10, 20]);
    expect(d.songs.map((s) => s.name)).toEqual(["a"]);
    expect(d.crowd).toBe(7);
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
    expect([d.guests[5], d.watched[5], d.peak[5], d.machine.dropBars[5]]).toEqual([null, null, null, null]);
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
    expect([d.people.guests, d.crowd, d.starts, d.guests, d.peak]).toEqual([30, 7, [], [], []]);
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
    expect(w.look("2026-12-24").ways.tv.slice(0, 3)).toEqual([1, 0, 1]);
    expect(w.look("day").ways.tv.slice(0, 3)).toEqual([0, 0, 0]);
  });

  it("вернулись: за старые дни не знаем, в смешанном сроке видно, с какого числа считаем", () => {
    const w = world("2026-12-27T20:00");
    w.p.step("дом", "open", "tv");
    w.p.step("дом", "on");
    w.at("2026-12-28T20:00");
    w.p.step("дом", "open", "tv");
    w.at("2026-12-29T12:00");
    const got = (span: string) => (({ ways, returns }) => [ways.tv[2], ways.tv[6], returns])(w.look(span));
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
    const line = (x: object, viewers: number, minutes = 0, drops = 0, stalls = 0) => {
      return { ...x, viewers, minutes, drops, stalls };
    };
    const first = [line(tver, 2, 90), line(msk1, 1, 0, 3), line(rent, 1, 0, 0, 1)];
    expect(w.look("2026-12-28").geo).toEqual(first);
    expect(w.look("day").geo).toEqual([line(msk2, 1), line(msk1, 0, 0, 1)]);
    const week = w.look("week");
    expect(week.geo).toEqual([line(tver, 2, 90), line(msk1, 1, 0, 4), line(rent, 1, 0, 0, 1), line(msk2, 1)]);
    const all = Object.values(week.ways).reduce((s, x) => s + x[2]!, 0);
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
