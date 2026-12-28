import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterAll, describe, expect, test } from "vite-plus/test";
import { version } from "../server/files.ts";
import { places, STUDIO } from "../server/limits.ts";
import { Mirrors, queue, readList, readPlan } from "../server/mirrors.ts";

const m = (name: string, mbit = 500, on = true) => ({ name, host: `${name}.example.org`, mbit, on });
const plan = (list = [m("m1")], from = 0) => JSON.stringify({ from, list });
const rooms = Array.from({ length: 4000 }, (_, i) => `room${i}`);
const share = (list: { host: string; mbit: number }[], host: string) =>
  rooms.filter((r) => queue(r, list)[0]!.host === host).length / rooms.length;

describe("список зеркал", () => {
  test("читается, лишнее отбрасывает, порог по умолчанию 100", () => {
    const text = JSON.stringify({ list: [{ ...m("m1"), host: "192.0.2.10", ssh: "192.0.2.10:22" }] });
    expect(readPlan(text)).toEqual({ from: 100, list: [{ ...m("m1"), host: "192.0.2.10" }] });
    expect(readPlan(plan([], 0))).toEqual({ from: 0, list: [] });
  });
  test("испорченный не годится", () => {
    const bad = [{ host: "example.org/x" }, { host: "https://a.example.org" }, { mbit: 0 }, { mbit: "500" }, { on: 1 }];
    for (const x of bad) expect(readPlan(JSON.stringify({ from: 0, list: [{ ...m("m1"), ...x }] }))).toBeNull();
    for (const x of ["", "{", "[]", "null", '{"list":3}', '{"from":-1,"list":[]}']) expect(readPlan(x)).toBeNull();
    expect(readPlan(plan([m("m1"), m("m1")]))).toBeNull();
  });
});

describe("кому достался вечер", () => {
  const [a, b, own] = [m("a", 600), m("b", 300), { host: "", mbit: 300 }];
  test("доли по каналу", () => {
    expect(share([own, a, b], a.host)).toBeCloseTo(0.5, 1);
    expect(share([own, a, b], b.host)).toBeCloseTo(0.25, 1);
  });
  test("у вечера очередь одна и та же, в каком бы порядке машины ни назвали", () => {
    for (const r of rooms.slice(0, 200)) expect(queue(r, [own, a, b])).toEqual(queue(r, [b, own, a]));
  });
  test("машина ушла: остальные в очереди на прежних местах", () => {
    for (const r of rooms) expect(queue(r, [own, a])).toEqual(queue(r, [own, a, b]).filter((x) => x !== b));
  });
});

const dir = mkdtempSync(`${tmpdir()}/mirrors-`);
afterAll(() => rmSync(dir, { recursive: true }));
test("версия из перечня Caddy та же, что у файла", () => {
  const file = `${dir}/AAAAAAAAAAA.mp4`;
  writeFileSync(file, "клип");
  utimesSync(file, 1766458965, 1766458965.25);
  const { size } = statSync(file);
  const list = [
    { name: "AAAAAAAAAAA.mp4", size, mod_time: "2025-12-23T03:02:45.25Z" },
    { name: ".AAAAAAAAAAB.mp4", size, mod_time: "2025-12-23T03:02:45Z" },
    { name: "AAAAAAAAAAC.mp4", size },
  ];
  expect([...readList(list)]).toEqual([["AAAAAAAAAAA", version(file)]]);
  expect(readList({ нет: "списка" }).size).toBe(0);
});

/** Подставные машины: что лежит, живы ли */
function lab(hosts: Record<string, { up: boolean; clips: Record<string, string> }>) {
  let now = 0;
  const asked: string[] = [];
  const stamp = (v: string) => {
    const [at, size] = v.split("-").map((x) => parseInt(x, 36)) as [number, number];
    return { size, mod_time: new Date(Math.round(at / 1e6)).toISOString() };
  };
  const ask = async (url: string) => {
    asked.push(url);
    const { hostname, pathname } = new URL(url);
    const host = hosts[hostname.split(".")[0]!]!;
    if (!host.up) throw new Error("нет связи");
    if (pathname === "/clip/")
      return Response.json(Object.entries(host.clips).map(([clip, v]) => ({ name: `${clip}.mp4`, ...stamp(v) })));
    if (pathname === "/sent") return new Response(String(now * 1000));
    const v = host.clips[pathname.slice(6)];
    return new Response(v ? "ab" : null, { status: v ? 206 : 404, headers: { ETag: `"${v}"` } });
  };
  const it = new Mirrors(ask, () => now);
  it.evenings = 150;
  const look = async (times = 1) => {
    for (let i = 0; i < times; i++) {
      await it.look();
      now += 5000;
    }
  };
  return { it, look, asked };
}
const v = (ms: number, size: number) => `${(BigInt(ms) * 1_000_000n).toString(36)}-${size.toString(36)}`;
const SONGS = ["AAAAAAAAAAA", "BBBBBBBBBBB", "CCCCCCCCCCC", "DDDDDDDDDDD"].map((clip, i) => ({
  clip,
  v: v(1_700_000_000_000 + i * 1000, 1000 + i),
}));
const [A, B, C] = SONGS.map((s) => s.clip) as [string, string, string];
const whole = Object.fromEntries(SONGS.map((s) => [s.clip, s.v]));
/** Вечер, который достаётся зеркалу, а не главному серверу */
const lucky = (it: Mirrors) => rooms.find((r) => it.give(r, [A]))!;

describe("здоровье", () => {
  test("три удачи: в деле. Одна неудача прощается, две подряд: вон, и снова три удачи", async () => {
    const hosts = { m1: { up: true, clips: whole } };
    const { it, look } = lab(hosts);
    it.know(SONGS);
    it.load(plan());
    await look(2);
    expect(it.live).toBe("");
    await look();
    expect(it.live).toBe("m1.example.org");
    hosts.m1.up = false;
    await look();
    expect(it.live).not.toBe("");
    await look();
    expect(it.live).toBe("");
    expect(it.report()[0]!.state).toBe("bad");
    hosts.m1.up = true;
    await look(2);
    expect(it.live).toBe("");
    await look();
    expect(it.live).not.toBe("");
  });
  test("пропадало и вернулось: у него новое время, по нему экраны пробуют его снова", async () => {
    const hosts = { m1: { up: true, clips: whole } };
    const { it, look } = lab(hosts);
    it.know(SONGS);
    it.load(plan());
    await look(3);
    const { since } = it.give(lucky(it), [A])![0]!;
    const room = lucky(it);
    hosts.m1.up = false;
    await look(); // одну неудачу прощаем, для экранов ничего не случилось
    hosts.m1.up = true;
    await look(5);
    expect(it.give(room, [A])![0]!.since).toBe(since);
    hosts.m1.up = false;
    await look(2);
    expect(it.give(room, [A])).toBeUndefined();
    hosts.m1.up = true;
    await look(3);
    expect(it.give(room, [A])![0]!.since).toBeGreaterThan(since);
  });
  test("песню, которой там нет или версия другая, с зеркала не просим", async () => {
    const { it, look } = lab({ m1: { up: true, clips: { [A]: whole[A]!, [B]: v(1, 5) } } });
    it.know(SONGS);
    it.load(plan());
    await look(3);
    expect(it.give(lucky(it), [A, B, C])).toMatchObject([{ host: "https://m1.example.org", clips: [A] }]);
    expect(it.give(lucky(it), [B, C])).toBeUndefined();
  });
  test("песни докладывают на ходу: через десять секунд их видно", async () => {
    const clips: Record<string, string> = { [A]: whole[A]! };
    const { it, look } = lab({ m1: { up: true, clips } });
    it.know(SONGS);
    it.load(plan([m("m1", 400)]));
    await look(3);
    expect(it.extra).toBe(100);
    clips[B] = whole[B]!;
    await look(3);
    expect(it.give(lucky(it), [A, B])![0]!.clips).toEqual([A, B]);
    expect(it.extra).toBe(200);
  });
  test("машина пустая: здоровой не считаем", async () => {
    const { it, look } = lab({ m1: { up: true, clips: {} } });
    it.know(SONGS);
    it.load(plan());
    await look(5);
    expect([it.live, it.extra]).toEqual(["", 0]);
  });
  test("сколько отдаёт: разница счётчика за прошедшее время", async () => {
    const { it, look } = lab({ m1: { up: true, clips: whole } });
    it.know(SONGS);
    it.load(plan());
    await look(4);
    expect(it.report()[0]!.rate).toBe(1_000_000);
  });
});

describe("раздача", () => {
  test("вторая машина, хоть и полупустая, главному серверу нагрузки не прибавит: 700 вечеров", async () => {
    const songs = Array.from({ length: 200 }, (_, i) => ({
      clip: `song${String(i).padStart(7, "0")}`,
      v: v(1_700_000_000_000 + i * 1000, 1000 + i),
    }));
    const clips = (part: number) => Object.fromEntries(songs.slice(0, songs.length * part).map((s) => [s.clip, s.v]));
    const all = songs.map((s) => s.clip);
    const evenings = rooms.slice(0, 700);
    /** Кто что качает с главного сервера, и сколько это мегабит: вечеру нужно 0,72 */
    const main = async (list: ReturnType<typeof m>[], part = 0) => {
      const { it, look } = lab({ m1: { up: true, clips: clips(1) }, m2: { up: true, clips: clips(part) } });
      it.know(songs);
      it.load(plan(list));
      await look(4);
      const left = new Set<string>();
      for (const r of evenings) {
        const away = new Set((it.give(r, all) ?? []).flatMap((x) => x.clips));
        for (const c of all) if (!away.has(c)) left.add(`${r} ${c}`);
      }
      return { left, mbit: (left.size / songs.length) * 0.72 };
    };
    const one = await main([m("m1")]);
    expect(Math.abs(one.mbit - 172)).toBeLessThan(15);
    for (const [part, mbit] of [
      [0, 172],
      [0.05, 169],
      [0.5, 138],
      [1, 104],
    ] as const) {
      const two = await main([m("m1"), m("m2")], part);
      expect([...two.left].filter((x) => !one.left.has(x))).toEqual([]);
      expect(Math.abs(two.mbit - mbit)).toBeLessThan(15);
    }
  });
  test("песню отдаёт первая в очереди вечера машина, где она есть, а клип назван один раз", async () => {
    const { it, look } = lab({ m1: { up: true, clips: whole }, m2: { up: true, clips: { [B]: whole[B]! } } });
    it.know(SONGS);
    it.load(plan([m("m1", 1e6), m("m2", 1e6)]));
    await look(4);
    const both = rooms.map((r) => it.give(r, [A, B])).find((x) => x?.length === 2)!;
    expect(both.map((x) => [x.host, x.clips])).toEqual([
      ["https://m2.example.org", [B]],
      ["https://m1.example.org", [A]],
    ]);
  });
  test("у порога экраны не прыгают: включаем от 100 вечеров, выключаем меньше чем на 80", async () => {
    const { it, look } = lab({ m1: { up: true, clips: whole } });
    it.know(SONGS);
    it.load(plan([m("m1")], 100));
    await look(3);
    it.evenings = 0;
    const seen = [99, 100, 99, 101, 80, 79, 99, 100].map((n) => ((it.evenings = n), !!it.live));
    expect(seen).toEqual([false, true, true, true, true, false, false, true]);
  });
  test("порог сменили на ходу: новый действует сразу и точно", async () => {
    const { it, look } = lab({ m1: { up: true, clips: whole } });
    it.know(SONGS);
    it.load(plan([m("m1")], 100));
    await look(3);
    expect(it.live).not.toBe("");
    it.load(plan([m("m1")], 151));
    expect(it.live).toBe("");
    it.load(plan([m("m1")], 150));
    expect(it.live).not.toBe("");
  });
  test("пока зеркало ждёт гостей, мест не прибавляет: порог бывает и выше числа мест", async () => {
    const { it, look } = lab({ m1: { up: true, clips: whole } });
    it.know(SONGS);
    it.load(plan([m("m1")], 400));
    await look(3);
    it.evenings = STUDIO.evenings;
    expect([it.live, it.extra, places(it.extra)]).toEqual(["", 0, STUDIO.evenings]);
    it.evenings = 400;
    expect(it.extra).toBe(500);
  });
  test("до порога всё отдаёт главный сервер", async () => {
    const { it, look } = lab({ m1: { up: true, clips: whole } });
    it.know(SONGS);
    it.load(plan([m("m1")], 151));
    await look(3);
    expect(rooms.some((r) => it.give(r, [A]))).toBe(false);
    expect(it.report()[0]!.state).toBe("wait");
    it.evenings = 151;
    expect(it.give(lucky(it), [A])).toBeDefined();
  });
  test("часть вечеров остаётся на главном", async () => {
    const { it, look } = lab({ m1: { up: true, clips: whole } });
    it.know(SONGS);
    it.load(plan([m("m1", 260)]));
    await look(3);
    expect(rooms.filter((r) => it.give(r, [A])).length / rooms.length).toBeCloseTo(0.5, 1);
  });
  test("выключили или убрали: на зеркало никого, вопросов ему тоже", async () => {
    const { it, look, asked } = lab({ m1: { up: true, clips: whole } });
    it.know(SONGS);
    it.load(plan());
    await look(3);
    for (const text of [plan([m("m1", 500, false)]), null]) {
      it.load(text);
      asked.length = 0;
      await look();
      expect([it.live, it.extra, asked.length]).toEqual(["", 0, 0]);
      expect(rooms.some((r) => it.give(r, [A]))).toBe(false);
    }
  });
  test("испорченный список: работаем с прежним", async () => {
    const { it, look } = lab({ m1: { up: true, clips: whole } });
    it.know(SONGS);
    it.load(plan());
    await look(3);
    it.load("{ не то");
    expect(it.live).toBe("m1.example.org");
  });
  test("зеркал нет: ничего не спрашиваем и не меняем", async () => {
    const { it, look, asked } = lab({});
    it.know(SONGS);
    it.load(null);
    await look();
    expect([it.live, it.extra, asked.length, it.report().length]).toEqual(["", 0, 0, 0]);
    expect(it.give("room1", [A])).toBeUndefined();
  });
});

test("мест больше на столько, сколько тянет зеркало, но не выше потолка", () => {
  expect(places(0)).toBe(STUDIO.evenings);
  expect(places(150)).toBe(STUDIO.evenings + 150);
  expect(places(5000)).toBe(STUDIO.top);
  expect(places(-10)).toBe(STUDIO.evenings);
});
