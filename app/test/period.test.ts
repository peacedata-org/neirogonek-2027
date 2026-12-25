import { describe, expect, it } from "vite-plus/test";
import { DAY, dateOf, dayFrom, dayOf, HOUR } from "../day.ts";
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
    read: (span, from, prefix = "", to = Infinity) =>
      rows.filter((r) => r.span === span && r.at >= from && r.at < to && r.name.startsWith(prefix)),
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
    expect([d.landed, d.ways.tv.slice(0, 3)]).toEqual([30, [1, 0, 1]]);
    expect(d.starts).toHaveLength(24);
    expect([d.starts[0], d.starts[23]]).toEqual([msk("2026-12-24T06:00"), msk("2026-12-25T05:00")]);
    expect([d.land[0], d.land[23]]).toEqual([10, 20]);
    expect(d.songs.map((s) => s.name)).toEqual(["a"]);
    expect(d.crowd).toBe(7);
  });

  it("час, когда сервер не работал, это пропуск, а не ноль", () => {
    const d = two().look("2026-12-24");
    expect([d.land[5], d.opened[5], d.peak[5], d.machine.dropBars[5]]).toEqual([null, null, null, null]);
    expect(d.machine.dropBars[0]).toBe(0);
    const week = two().look("week");
    expect(week.land).toEqual([null, null, null, null, 7, 30, 100]);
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

  it("сравнение с накануне: только у прошедших суток, неполные помечены", () => {
    const w = two();
    expect(w.look("2026-12-24").before).toEqual(
      Object.assign({ landed: 7, opened: 1, on: 0, minutes: 0, partial: true }, { people: null }),
    );
    expect(w.look("day").before).toBe(null);
    expect(w.look("2026-12-23").before).toBe(null);
    w.at("2026-12-26T12:00");
    expect(w.look("2026-12-25").before).toMatchObject({ landed: 30, opened: 1, on: 1, partial: false });
  });

  it("первые сутки: видно, с какого часа начали считать", () => {
    const w = two();
    expect(w.look("2026-12-23").view).toMatchObject({ began: msk("2026-12-23T14:00"), first: msk("2026-12-23T06:00") });
    expect(w.look("2026-12-23").land.slice(0, 9)).toEqual([...Array.from({ length: 8 }, () => null), 5]);
  });

  it("до начала статистики данных нет: ни нулей, ни часов", () => {
    const d = two().look("2026-12-22");
    expect(d.view).toMatchObject({ empty: true, first: msk("2026-12-23T06:00") });
    expect([d.starts, d.land, d.before]).toEqual([[], [], null]);
    expect(two().look("0001-01-01").view.empty).toBe(true);
  });

  it("сутки старше сорока дней: итоги есть, часов нет", () => {
    const w = two();
    w.forget(msk("2026-12-24T06:00"));
    w.at("2027-02-10T12:00");
    const d = w.look("2026-12-24");
    expect(d.view.empty).toBe(false);
    expect([d.landed, d.crowd, d.starts, d.land, d.peak]).toEqual([30, 7, [], [], []]);
    expect(d.before?.partial).toBe(true); // с какого часа считали накануне, уже не узнать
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
    expect([links.starts.length, dateOf(links.starts[13]!)]).toEqual([14, "2026-12-24"]);
    expect(links.own[0]).toMatchObject({ name: "Поздняя", at: msk("2026-12-25T12:00"), sum: [0, 0, 0, 0] });
    expect(w.look("day").links.others[0]!.sum[0]).toBe(2);
  });

  it("сегодня: только наступившие часы, текущий час без событий это ноль", () => {
    const w = world("2026-12-25T06:00");
    w.p.count("land:pc");
    w.at("2026-12-25T08:01");
    const d = w.look("day");
    expect(d.view).toMatchObject({ span: "day", past: false, empty: false });
    expect(d.land).toEqual([1, null, 0]);
    expect(d.starts[2]! - d.starts[0]!).toBe(2 * HOUR);
    expect(world("2026-12-25T06:00").look("day").land).toEqual([0]);
  });
});

describe("гости и просмотры", () => {
  /** 24-го считали вкладки, 25-го в 15:00 начали считать гостей */
  function three() {
    const w = world("2026-12-24T12:00");
    w.p.count("land:pc", 50);
    w.at("2026-12-25T10:00");
    w.p.count("land:pc", 8);
    w.at("2026-12-25T15:20");
    w.p.count("who:guest:phone", 4);
    w.p.count("who:fresh", 3);
    w.at("2026-12-26T12:00");
    w.p.count("who:guest:phone", 30);
    w.p.count("who:guest:tv", 10);
    w.p.count("who:fresh", 20);
    w.p.count("who:pult", 7);
    w.p.count("who:pult", -1); // взял пульт, а потом сам сел смотреть
    w.p.count("who:saw", 10);
    w.p.count("who:stayed", 6);
    w.at("2026-12-27T12:00");
    w.p.count("who:guest:phone", 21);
    w.p.count("who:fresh", 5);
    w.p.count("who:saw", 5);
    w.at("2026-12-28T12:00");
    w.p.count("who:guest:phone", 1);
    return w;
  }

  it("сутки: гости это смотрели, пульты и заглянули", () => {
    const d = three().look("2026-12-26");
    expect(d.people).toMatchObject({ stale: false, since: null, days: 1, guests: 40, fresh: 20 });
    expect(d.people.kinds).toEqual({ tv: 10, pc: 0, phone: 30 });
    expect(d.people).toMatchObject({ watched: 10, stayed: 6, pults: 6, looked: 24 });
    expect([d.guests[6], d.watched[6], d.guests[0]]).toEqual([40, 10, null]);
  });

  it("сутки до нового счёта: прежние числа, ложных нулей нет", () => {
    const d = three().look("2026-12-24");
    expect([d.people.stale, d.landed]).toEqual([true, 50]);
    expect(three().look("2026-12-25").before?.people).toBe(null);
  });

  it("сутки, когда счёт сменился: видно, с какого часа", () => {
    const d = three().look("2026-12-25");
    expect(d.people).toMatchObject({ stale: false, guests: 4, since: { at: msk("2026-12-25T15:00") } });
    expect([d.guests[4], d.guests[9]]).toEqual([null, 4]);
    expect(three().look("2026-12-26").before).toMatchObject({ people: { guests: 4 }, partial: true });
    expect(three().look("2026-12-27").before).toMatchObject({ people: { guests: 40, watched: 10 }, partial: false });
  });

  it("7 дней: среднее за полные сутки, и оно тоже сходится", () => {
    const { people, guests } = three().look("week");
    // 26-го и 27-го. 25-е неполное, 28-е ещё идёт
    expect(people).toMatchObject({ days: 2, kinds: { tv: 5, pc: 0, phone: 26 }, fresh: 13 });
    expect(people).toMatchObject({ guests: 31, watched: 8, pults: 3, looked: 20 });
    expect(people.since?.day).toBe(msk("2026-12-25T06:00"));
    expect(guests).toEqual([null, null, null, 4, 40, 21, 1]);
  });

  it("полных суток ещё нет: берём то, что есть. Пустая база это нули нового счёта", () => {
    const w = world("2026-12-25T12:00");
    expect(w.look("day").people).toMatchObject({ stale: false, since: null, guests: 0, looked: 0 });
    w.p.count("who:guest:pc", 6);
    expect(w.look("week").people).toMatchObject({ days: 1, guests: 6 });
  });
});
