import { describe, expect, it } from "vite-plus/test";
import { beat } from "../server/beat.ts";
import { Readers, readers } from "../server/readers.ts";
import { census } from "../server/watch.ts";

const NONE = new Set<string>();
const id = (n: number) => `reader${String(n).padStart(10, "0")}`;
const ROOM = "demo-room-000001";

describe("кто читает лендинг", () => {
  function desk(many?: number) {
    const clock = { now: 1e12 };
    return { clock, r: new Readers(() => clock.now, many) };
  }
  it("напомнил о себе: один и тот же, замолчал: забыли", () => {
    const { clock, r } = desk();
    r.hear(id(1), "phone");
    r.hear(id(2), "tv");
    for (let i = 0; i < 4; i++) {
      clock.now += 45_000;
      r.hear(id(1), "phone");
    }
    expect(r.kinds(NONE)).toEqual(["phone"]);
    clock.now += 90_000; // одна весть потерялась
    expect(r.kinds(NONE)).toEqual(["phone"]);
    clock.now += 11_000;
    expect(r.kinds(NONE)).toEqual([]);
    expect(r.size).toBe(0);
  });
  it("ушёл: сразу нет, вернулся: снова есть", () => {
    const { r } = desk();
    r.hear(id(1), "phone");
    r.hear(id(1), "phone", "", true);
    r.hear(id(9), "phone", "", true); // о таком не слышали
    expect(r.kinds(NONE)).toEqual([]);
    r.hear(id(1), "phone");
    expect(r.kinds(NONE)).toEqual(["phone"]);
  });
  it("проба пошла: считаем её экран, а не человека ещё раз. Кончилась: он снова читает", () => {
    const { r } = desk();
    r.hear(id(1), "pc", ROOM);
    r.hear(id(2), "phone");
    expect(r.kinds(NONE)).toEqual(["pc", "phone"]);
    expect(r.kinds(new Set([ROOM]))).toEqual(["phone"]);
    expect(r.kinds(NONE)).toEqual(["pc", "phone"]);
  });
  it("предел: новых не берём, прежних не теряем, ушедшие место освобождают", () => {
    const { clock, r } = desk(3);
    for (let i = 0; i < 9; i++) r.hear(id(i), "phone");
    expect(r.size).toBe(3);
    clock.now += 60_000;
    r.hear(id(0), "tv");
    clock.now += 60_000;
    r.hear(id(8), "pc");
    expect(r.kinds(NONE).sort()).toEqual(["pc", "tv"]);
  });
  it("чужое не принимает", () => {
    const { r } = desk();
    for (const x of [undefined, 5, "", "коротко", "x".repeat(17), "<script>00000000"])
      expect(r.hear(x, "pc")).toBe(false);
    for (const x of [null, 5, "комната"]) expect(r.hear(id(1), "pc", x)).toBe(false);
    expect(r.size).toBe(0);
  });
  it("в переписи: лендинг, своё устройство и «читают», место не занимают", () => {
    const x = census(
      [
        {
          demo: false,
          doing: "wait",
          screens: ["tv"],
          remotes: ["phone"],
          people: { screens: ["tv"], remotes: ["phone"] },
          heard: false,
        },
        {
          demo: true,
          doing: "wait",
          screens: ["pc"],
          remotes: [],
          people: { screens: ["pc"], remotes: [] },
          heard: false,
        }, // пробу ещё не нажали
        {
          demo: true,
          doing: "clip",
          screens: ["pc"],
          remotes: [],
          people: { screens: ["pc"], remotes: [] },
          heard: true,
        },
      ],
      ["phone", "phone", "tv"],
    );
    expect([x.taken, x.rooms, x.demos, x.tv, x.phone]).toEqual([3, 1, 2, 1, 0]);
    expect(x.people).toEqual({
      all: 7,
      from: { hello: 5, air: 1, pult: 1 },
      kinds: { tv: 2, pc: 2, phone: 3 },
      doing: { read: 4, wait: 1, clip: 1, pult: 1 },
    });
    for (const parts of [x.people.from, x.people.kinds, x.people.doing])
      expect(Object.values(parts).reduce((a, b) => a + b)).toBe(7);
  });
});

describe("кто из подключённых человек", () => {
  const add = (parts: Record<string, number>) => Object.values(parts).reduce((a, b) => a + b, 0);
  it("программы место занимают, а в людей не идут, и деления сходятся", () => {
    const x = census(
      [
        // Вечер, который смотрят человек и программа, вечер одной программы и проба одной программы
        {
          demo: false,
          doing: "clip",
          screens: ["tv", "pc"],
          remotes: ["phone", "pc"],
          heard: true,
          people: { screens: ["tv"], remotes: ["phone"] },
        },
        {
          demo: false,
          doing: "game",
          screens: ["pc"],
          remotes: ["pc"],
          heard: true,
          people: { screens: [], remotes: [] },
        },
        { demo: true, doing: "clip", screens: ["pc"], remotes: [], heard: true, people: { screens: [], remotes: [] } },
      ],
      [],
    );
    expect([x.taken, x.rooms, x.demos, x.tv, x.pc, x.remotes]).toEqual([3, 2, 1, 1, 2, 3]);
    expect(x.doing).toEqual({ clip: 1, game: 1 });
    expect(x.people).toEqual({
      all: 2,
      from: { hello: 0, air: 1, pult: 1 },
      kinds: { tv: 1, pc: 0, phone: 1 },
      doing: { clip: 1, pult: 1 },
    });
    for (const parts of [x.people.from, x.people.kinds, x.people.doing]) expect(add(parts)).toBe(2);
  });
});

describe("«я здесь» на сервере", () => {
  const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1";
  const post = async (query: string, body: unknown, ip: string, agent = PHONE) => {
    const headers = { "User-Agent": agent, Origin: "http://x", Host: "x" };
    return (
      await beat(new Request(`http://x/beat${query}`, { method: "POST", body: JSON.stringify(body), headers }), ip)
    ).status;
  };
  it("берёт человека, не берёт робота, чужой сайт и посторонние вести", async () => {
    expect(await post("?here", { reading: id(1) }, "a")).toBe(204);
    expect(readers.kinds(NONE)).toEqual(["phone"]);
    expect(await post("?here", { reading: id(2) }, "a", "Googlebot/2.1")).toBe(400);
    expect(await post("?here", { here: 0, was: "" }, "a")).toBe(400);
    expect(await post("", { reading: id(3) }, "a")).toBe(400);
    const strange = new Request("http://x/beat?here", { method: "POST", headers: { Origin: "http://y", Host: "x" } });
    expect((await beat(strange, "a")).status).toBe(403);
    expect(readers.size).toBe(1);
    expect(await post("?here", { reading: id(1), gone: true }, "a")).toBe(204);
    expect(readers.size).toBe(0);
  });
  it("у «я здесь» свой предел: район за одним адресом не теряет счёт гостей", async () => {
    const said: number[] = [];
    for (let i = 0; i < 700; i++) said.push(await post("?here", { reading: id(1) }, "район"));
    expect(said.filter((x) => x === 204).length).toBeGreaterThanOrEqual(600);
    expect(said.at(-1)).toBe(429);
    expect(await post("", { here: 0, was: "" }, "район")).toBe(200);
    await post("?here", { reading: id(1), gone: true }, "другой");
  });
});
