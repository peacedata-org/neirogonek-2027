/** Как страница телевизора обходится с зеркалами: когда пробует, когда верит и когда больше не трогает */
import { afterEach, beforeEach, describe, expect, test, vi } from "bun:test";
import type { View } from "../shared.ts";
import { blank, haul, PULSE } from "../web/haul.ts";
import type { Ask } from "../web/stock.ts";

const M1 = "https://m1.example.org";
const M2 = "https://m2.example.org";
type Ahead = typeof import("../web/ahead.ts");
let page: Ahead;
/** Что спрашивали по сети и как на это отвечают */
let asked: string[] = [];
let answer: (url: string, probe: boolean, cut: Promise<never>, range: string) => Response | Promise<Response>;
const piece = () => new Response(new Uint8Array(200_000), { status: 206 });
const given = (host = M1, since = 1, clips = ["a", "b"]): NonNullable<View["mirrors"]> => [{ host, since, clips }];
/** Время идёт, и ответы доходят */
const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const song = (clip: string) => ({ clip, words: false }) as View["song"];

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("location", { origin: "https://show.example.org", pathname: "/tv" });
  asked = [];
  answer = piece;
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    asked.push(url);
    const { signal } = init;
    const cut = new Promise<never>((_, fail) => signal?.addEventListener("abort", () => fail(new Error("прервано"))));
    cut.catch(() => {});
    const range = new Headers(init.headers).get("range") ?? "";
    return Promise.race([answer(url, !!range, cut, range), cut]);
  });
  vi.stubGlobal("Math", Object.assign(Object.create(Math), { random: () => 0.5 }));
  vi.resetModules();
  page = await import("../web/ahead.ts");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("страницу только что открыли: пробует сразу и потом берёт оттуда песню", async () => {
  page.guide(given());
  expect(page.nearest("a")).toBe("/clip/a");
  await pass();
  expect([page.nearest("a"), page.nearest("b"), page.nearest("c")]).toEqual([
    `${M1}/clip/a`,
    `${M1}/clip/b`,
    "/clip/c",
  ]);
  expect(asked).toEqual([`${M1}/clip/a`]);
});

test("экран давно открыт: новое зеркало пробует вразнобой, в течение минуты", async () => {
  await pass(100_000);
  page.guide(given());
  await pass(29_000);
  expect(asked).toEqual([]);
  await pass(1500);
  expect([asked.length, page.nearest("a")]).toEqual([1, `${M1}/clip/a`]);
});

test("подвело только этот экран: не трогает. Пропало и вернулось: пробует снова", async () => {
  page.guide(given());
  await pass(100_000);
  expect(page.leave(`${M1}/clip/a`)).toBe(true);
  page.guide(given());
  await pass(120_000);
  expect([asked.length, page.nearest("a")]).toEqual([1, "/clip/a"]);
  page.guide(undefined);
  page.guide(given(M1, 2));
  await pass(29_000);
  expect(asked.length).toBe(1);
  await pass(1500);
  expect([asked.length, page.nearest("a")]).toEqual([2, `${M1}/clip/a`]);
});

test("проба не прошла: больше не пробует, пока зеркало не вернётся", async () => {
  answer = () => new Response("нет", { status: 404 });
  page.guide(given());
  await pass();
  page.guide(given());
  await pass(120_000);
  expect([asked.length, page.nearest("a")]).toEqual([1, "/clip/a"]);
});

test("зеркало пропало и вернулось, а экрана это не задело: верит сразу. Подведёт теперь: уже не простит", async () => {
  page.guide(given());
  await pass();
  page.guide(undefined);
  expect(page.nearest("a")).toBe("/clip/a");
  page.guide(given(M1, 2));
  expect(page.nearest("a")).toBe(`${M1}/clip/a`);
  page.leave(`${M1}/clip/a`);
  page.guide(given(M1, 2));
  await pass(120_000);
  expect([asked.length, page.nearest("a")]).toEqual([1, "/clip/a"]);
});

test("зеркало убрали раньше, чем до него дошла очередь: не пробует, а вернут, и снова в очередь", async () => {
  await pass(100_000);
  page.guide(given());
  page.guide(undefined);
  await pass(60_000);
  expect(asked).toEqual([]);
  page.guide(given());
  await pass(31_000);
  expect(asked.length).toBe(1);
});

test("зеркал два: у каждого свои песни и своя вина", async () => {
  page.guide([...given(M1, 1, ["a"]), ...given(M2, 1, ["b"])]);
  await pass();
  expect([page.nearest("a"), page.nearest("b")]).toEqual([`${M1}/clip/a`, `${M2}/clip/b`]);
  page.leave(`${M1}/clip/a`);
  expect([page.nearest("a"), page.nearest("b")]).toEqual(["/clip/a", `${M2}/clip/b`]);
});

test("закачка в запас замерла: ждёт срок по размеру клипа, дальше берёт с главного сервера", async () => {
  const size = 5_000_000;
  // Заголовки пришли, а тело не кончится, пока не прервут
  const frozen = (cut: Promise<never>) => {
    const r = new Response(null, { headers: { "Content-Length": String(size) } });
    return Object.assign(r, { blob: () => cut });
  };
  answer = (url, probe, cut) => (probe ? piece() : url.startsWith(M1) ? frozen(cut) : new Response("клип"));
  page.guide(given());
  await pass();
  page.stock(["x"], [song("a")], true);
  await pass(49_000);
  expect(asked).toEqual([`${M1}/clip/a`, `${M1}/clip/a`]);
  await pass(2000);
  // Спросил у главного сервера два байта: отвечает, значит виновато зеркало
  expect(asked.slice(2)).toEqual(["/clip/a"]);
  page.stock(["x"], [song("a")], true);
  await pass();
  expect(asked.slice(3)).toEqual(["/clip/a"]);
  expect(page.ready("a")).toBeDefined();
});

test("главному серверу срока нет: медленная закачка идёт сколько нужно", async () => {
  let done = (_: Response) => {};
  answer = () => new Promise((ok) => (done = ok));
  page.stock(["x"], [song("a")], true);
  await pass(600_000);
  done(new Response("клип"));
  await pass();
  expect([asked, !!page.ready("a")]).toEqual([["/clip/a"], true]);
});

/** Клип с зеркала качается, пока не прервут или не отпустят */
async function loading() {
  let done = (_: Blob) => {};
  const cuts: string[] = [];
  answer = (url, probe, cut) => {
    if (probe) return piece();
    cut.catch(() => cuts.push(url));
    const blob = () => Promise.race([new Promise<Blob>((ok) => (done = ok)), cut]);
    return Object.assign(new Response(null, { headers: { "Content-Length": "5000000" } }), { blob });
  };
  page.guide(given(M1, 1, ["a"]));
  await pass();
  page.stock(["x"], [song("a")], true);
  await pass();
  return { cuts, finish: () => done(new Blob(["клип"])) };
}
test("песню отдали другому зеркалу, а прежнее живо: закачка с него доходит до конца", async () => {
  const { cuts, finish } = await loading();
  page.guide([...given(M2, 1, ["a"]), ...given(M1, 1, [])]);
  await pass();
  expect(cuts).toEqual([]);
  finish();
  await pass();
  expect(page.ready("a")).toBeDefined();
});
test("прежнее зеркало пропало, песню взяло другое: закачку с пропавшего бросает и берёт заново", async () => {
  const { cuts } = await loading();
  page.guide(given(M2, 1, ["a"]));
  await pass();
  expect(cuts).toEqual([`${M1}/clip/a`]);
  page.stock(["x"], [song("a")], true);
  await pass();
  expect(asked.at(-1)).toBe(`${M2}/clip/a`);
});
test("зеркало без песен этого вечера не пробует, пока они не появятся", async () => {
  page.guide(given(M1, 1, []));
  await pass();
  expect(asked).toEqual([]);
  page.guide(given());
  await pass();
  expect(asked).toEqual([`${M1}/clip/a`]);
});

const sung = (clip: string) => ({ clip, words: true }) as View["song"];
test("слова зависли: клип ждёт их десять секунд и встаёт в запас без них, а запас идёт дальше", async () => {
  answer = (url) => (url.startsWith("/words/") ? new Promise(() => {}) : new Response("клип"));
  page.stock(["x"], [sung("a"), song("b")], true);
  await pass(9000);
  expect(page.ready("a")).toBeUndefined();
  await pass(1500);
  expect(page.ready("a")).toMatchObject({ lines: null });
  page.stock(["x"], [sung("a"), song("b")], true);
  await pass();
  expect(page.ready("b")).toMatchObject({ lines: [] });
});
test("слова зависли, а песня уже не нужна: место в очереди свободно сразу", async () => {
  answer = (url) => (url.startsWith("/words/") ? new Promise(() => {}) : new Response("клип"));
  page.stock(["x"], [sung("a")], true);
  await pass(1000);
  page.stock(["x"], [song("b")], true);
  await pass();
  page.stock(["x"], [song("b")], true);
  await pass();
  expect([page.ready("a"), !!page.ready("b")]).toEqual([undefined, true]);
});
test("слова дошли: они в запасе вместе с клипом", async () => {
  const lines = [{ t: 1, text: "ла" }];
  answer = (url) => (url.startsWith("/words/") ? Response.json({ status: "ok", lines }) : new Response("клип"));
  page.stock(["x"], [sung("a")], true);
  await pass();
  expect(page.ready("a")).toMatchObject({ lines });
});

/** Связь оборвалась посреди ответа: запрос удался, а чтение падает. Chrome говорит это теми же словами */
const halved = () =>
  Object.assign(new Response(null), { json: () => Promise.reject(new TypeError("Failed to fetch")) });
describe("слова песни, которая уже идёт", () => {
  const lines = [{ t: 1, text: "ла" }];
  const whole = () => Response.json({ status: "ok", lines });
  const down = () => Promise.reject(new TypeError("Failed to fetch"));
  /** Ответы по очереди, последний повторяется */
  const reply = (...all: (() => Response | Promise<Response>)[]) => {
    answer = () => (all.length > 1 ? all.shift()! : all[0]!)();
  };
  test("ответ оборвался посередине, потом не было связи, потом сервер перезапускался: слова всё равно приходят", async () => {
    reply(halved, down, () => new Response("", { status: 502 }), whole);
    const got = page.karaoke(sung("a"), () => true);
    await pass(13_000);
    expect(asked.length).toBe(3);
    await pass(1000);
    expect(await got).toEqual(lines as never);
  });
  test("слова не доходят совсем: пять попыток, и песня идёт без них, без ошибки в журнале", async () => {
    reply(halved);
    const got = page.karaoke(sung("a"), () => true);
    await pass(300_000);
    expect([await got, asked.length]).toEqual([[], 5]);
  });
  test("песню переключили, пока ждали: больше не просим", async () => {
    reply(halved);
    let on = true;
    const got = page.karaoke(sung("a"), () => on);
    await pass(500);
    on = false;
    await pass(300_000);
    expect([await got, asked.length]).toEqual([[], 1]);
  });
  test("слов у сервера нет: спрашиваем один раз", async () => {
    reply(() => new Response("", { status: 404 }));
    expect([await page.karaoke(sung("a"), () => true), asked.length]).toEqual([[], 1]);
  });
  test("слова оборвались, пока клип ложился в запас: запас помнит, что их ещё нет", async () => {
    answer = (url) => (url.startsWith("/words/") ? halved() : new Response("клип"));
    page.stock(["x"], [sung("a")], true);
    await pass();
    expect(page.ready("a")).toMatchObject({ lines: null });
  });
});

/** Телевизору негде держать клип: он приезжает, а blob() срывается */
const crammed = () =>
  Object.assign(new Response(null), { blob: () => Promise.reject(new TypeError("Failed to fetch")) });
/** Столько секунд страница, как в эфире, раз в секунду просит запас */
async function evening(seconds: number, next = [song("a"), song("b")]) {
  for (let i = 0; i < seconds; i++) {
    page.stock(["x"], next, true);
    await pass(1000);
  }
}
/** at: на какой секунде брали клип, целиком или кусок. Два байта для проверки связи страница просит по тому же адресу */
function fetches(load: (n: number) => Response, probe: () => Response | Promise<Response>) {
  const it = { at: [] as number[] };
  answer = (_, _any, _cut, range) => {
    if (range === "bytes=0-1") return probe();
    const r = load(it.at.push(Date.now() / 1000));
    if (!range) return r;
    // Клип в этих проверках помещается в один кусок
    const blob = r.blob.bind(r);
    const headers = { "Content-Range": "bytes 0-7/8", ETag: "v1" };
    return Object.assign(new Response(null, { status: 206, headers }), { blob });
  };
  return it;
}
/** Паузы между попытками такие. Страница смотрит раз в секунду, отсюда две лишние */
const paused = ({ at }: { at: number[] }, want: number[]) => {
  const gaps = at.slice(1).map((t, i) => t - at[i]!);
  expect(gaps.map((gap, i) => (gap >= want[i]! && gap <= want[i]! + 2 ? want[i] : gap))).toEqual(want);
};
const alive = () => new Response("ок", { status: 206 });
const shelf = async () => {
  const said = page.stocked();
  await pass(1000);
  return said;
};
test("в запас не ложится ни куска, а сервер на связи: ждём всё дольше, но не больше двух минут", async () => {
  const it = fetches(crammed, alive);
  await evening(480);
  paused(it, [5, 5, 5, 30, 60, 120, 120, 120]);
  expect(await shelf()).toBe("stock 0 clips, 0 MB, slipped 9, disk 0 of 0 MB");
});
test("после удачи счёт с нуля", async () => {
  const it = fetches((n) => (n === 5 ? new Response("клип") : crammed()), alive);
  await evening(75);
  // Пятый раз лёг первый клип, дальше очередь второго
  paused(it, [5, 5, 5, 30, 0, 5, 5, 5]);
  expect(!!page.ready("a")).toBe(true);
});
test("новая версия страницы ждёт запаса после пары обрывов, но не вечно", async () => {
  const it = fetches(crammed, alive);
  await evening(100);
  expect([it.at.length, page.enough("a")]).toEqual([5, false]);
  await evening(20);
  expect([it.at.length, page.enough("a")]).toEqual([6, true]);
});
test("пока ждали ответа сервера, очередь сменилась: это не срыв, новый клип берём сразу", async () => {
  let reply = (_: Response) => {};
  const it = fetches(
    (n) => (n === 1 ? crammed() : new Response("клип")),
    () => new Promise((ok) => (reply = ok)),
  );
  await evening(1, [song("a")]);
  page.stock(["a"], [song("b")], true);
  reply(alive());
  await pass();
  await evening(1, [song("b")]);
  expect([it.at.length, !!page.ready("b")]).toEqual([2, true]);
  expect(await shelf()).toMatch(/slipped 0,/);
});
test("пока ждали ответа сервера, страница ушла из эфира: это не срыв", async () => {
  let reply = (_: Response) => {};
  fetches(crammed, () => new Promise((ok) => (reply = ok)));
  await evening(1);
  page.closeStock();
  reply(alive());
  await pass();
  expect(await shelf()).toMatch(/slipped 0,/);
});
test("связь оборвалась посреди клипа: это не срыв, пробуем каждые пять секунд, готовый запас на месте", async () => {
  answer = () => new Response("клип");
  await evening(1, [song("a")]);
  const it = fetches(crammed, () => Promise.reject(new Error("нет связи")));
  await evening(60);
  expect(it.at.length).toBeGreaterThan(8);
  expect(!!page.ready("a")).toBe(true);
  expect(await shelf()).toBe("stock 1 clips, 0 MB, slipped 0, disk 0 of 0 MB");
  answer = () => new Response("клип");
  await evening(7);
  expect(page.ready("b")).toBeDefined();
});
/** Клип из 5 000 000 байт на сервере, который отдаёт и куски. body: что стало с телом ответа. Считает байты, отданные на деле */
const SIZE = 5_000_000;
function clips(body: (from: number, to: number) => number, mark = () => "v1") {
  const it = { asks: [] as string[], sent: 0 };
  answer = (_url, _any, _cut, range) => {
    if (range === "bytes=0-1") return alive();
    const m = /^bytes=(\d+)-(\d+)$/.exec(range);
    const [from, to] = m ? [Number(m[1]), Math.min(Number(m[2]) + 1, SIZE)] : [0, SIZE];
    it.asks.push(m ? `${from / 1e6}` : "весь");
    const headers = {
      "Content-Length": `${to - from}`,
      ETag: mark(),
      "Content-Range": `bytes ${from}-${to - 1}/${SIZE}`,
    };
    const blob = async () => {
      const got = body(from, to);
      it.sent += got;
      if (got < to - from) throw new TypeError("Failed to fetch");
      return new Blob([new Uint8Array(got).fill(from / 1e6)]);
    };
    return Object.assign(new Response(null, { status: m ? 206 : 200, headers }), { blob });
  };
  return it;
}
/** Связь держится три мегабайта, потом рвётся */
function torn() {
  let left = 3e6;
  return (from: number, to: number) => {
    const got = Math.min(left, to - from);
    left = got < to - from ? 3e6 : left - got;
    return got;
  };
}
/** Куски копит страница или воркер, а правила у них одни */
describe.each(["страница", "воркер"])("кусками, %s", (who) => {
  let home: ReturnType<typeof outer> | null = null;
  beforeEach(() => {
    home = who === "воркер" ? outer() : null;
    if (home) page.carry(home.window, "/stock.js");
  });
  test("связь рвётся посреди клипа: дальше качаем кусками с того же места, и клип доезжает целым", async () => {
    const it = clips(torn());
    await evening(12, [song("a")]);
    expect(it.asks).toEqual(["весь", "0", "1", "2", "3", "3", "4"]);
    expect(!!page.ready("a")).toBe(true);
    const blob = (home ? home.hands[1]!.blob : page.bequeath()[0]!.blob)!;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect([blob.type, bytes.length, ...[0, 1, 2, 3, 4].map((n) => bytes[n * 1e6 + 5])]).toEqual([
      "video/mp4",
      SIZE,
      0,
      1,
      2,
      3,
      4,
    ]);
  });
  test("на ровной связи клип берём одним запросом, как и раньше", async () => {
    const it = clips((from, to) => to - from);
    await evening(5);
    expect(it.asks).toEqual(["весь", "весь"]);
  });
  test("диск полон, влезает два мегабайта: по кругу клип не качаем, а освободилось место, докачиваем", async () => {
    let disk = 2e6;
    // Как на Xiaomi: клип срывается не в конце, а когда кончилось место
    const it = clips((from, to) => {
      if (from === 0 && to === SIZE) return 2e6;
      if (disk < to - from) return (to - from) / 2;
      disk -= to - from;
      return to - from;
    });
    await evening(300, [song("a")]);
    expect(page.ready("a")).toBeUndefined();
    // Брали бы каждый раз с нуля, при тех же паузах вышло бы 10 МБ и больше
    expect(it.sent).toBeLessThan(9e6);
    expect(it.asks.slice(0, 5)).toEqual(["весь", "0", "1", "2", "2"]);
    disk = 5e6;
    await evening(130, [song("a")]);
    expect(!!page.ready("a")).toBe(true);
  });
  test("файл заменили посреди закачки: начинаем заново, куски разных файлов не склеиваем", async () => {
    let mark = "v1";
    const it = clips(torn(), () => mark);
    await evening(7, [song("a")]);
    expect(it.asks.at(-1)).toBe("3");
    mark = "v2";
    await evening(20, [song("a")]);
    expect(it.asks.slice(5)).toEqual(["3", "0", "1", "2", "3", "3", "4"]);
    expect(!!page.ready("a")).toBe(true);
  });
  test("метка у каждого ответа новая: начинаем заново один раз, дальше только целиком и всё реже", async () => {
    let n = 0;
    const it = clips(
      (from, to) => Math.min(3e6, to - from),
      () => `v${n++}`,
    );
    await evening(300, [song("a")]);
    expect(it.asks).toEqual(["весь", "0", "1", "0", "1", "весь", "весь", "весь"]);
    expect([page.ready("a"), home ? home.running() : []]).toEqual([undefined, []]);
  });
  test("диск полон, а у файла нет метки: целиком его качаем не чаще, чем раньше", async () => {
    const it = clips(
      () => 0,
      () => "",
    );
    await evening(220, [song("a")]);
    // Второй раз через 10 секунд, дальше через 30, 60 и 120. Один раз спросили кусок
    expect(it.asks).toEqual(["весь", "0", "весь", "весь", "весь"]);
  });
  test("у файла нет метки: чем он был до обрыва, не проверить, и куски не склеиваем", async () => {
    const it = clips(torn(), () => "");
    await evening(40, [song("a")]);
    expect(it.asks.filter((x) => x !== "весь" && x !== "0")).toEqual([]);
    expect(page.ready("a")).toBeUndefined();
  });
  /** Отвечает на куски после первого по-своему, целиком клип всегда рвётся на трёх мегабайтах */
  async function odd(reply: (main: typeof answer, range: string) => typeof answer) {
    const it = clips((from, to) => Math.min(3e6, to - from));
    const main = answer;
    answer = (url, probe, cut, range) => {
      const later = /^bytes=[1-9]/.test(range);
      return (later ? reply(main, range) : main)(url, probe, cut, range);
    };
    await evening(300, [song("a")]);
    return it;
  }
  test.each<[string, Parameters<typeof odd>[0]]>([
    ["опять первый", (main) => (url, probe, cut) => main(url, probe, cut, "bytes=0-999999")],
    ["весь клип", (main) => (url, probe, cut) => main(url, probe, cut, "")],
    ["416", () => () => new Response(null, { status: 416 })],
    [
      "половину обещанного",
      (main) => async (url, probe, cut, range) =>
        Object.assign(await main(url, probe, cut, range), { blob: async () => new Blob([new Uint8Array(5e5)]) }),
    ],
  ])("просим второй кусок, а приходит %s: не склеиваем, дальше только целиком и всё реже", async (_, reply) => {
    const it = await odd(reply);
    expect(page.ready("a")).toBeUndefined();
    // Кусками попробовали один раз
    expect(it.asks.filter((x) => x === "0").length).toBeLessThan(3);
    const tries = it.asks.filter((x) => x === "весь").length;
    expect([tries > 3, tries < 8]).toEqual([true, true]);
  });
  test("после обрыва сервер временно ответил 503: уже скачанные куски не теряем", async () => {
    const it = clips(torn());
    await evening(7, [song("a")]);
    const main = answer;
    answer = () => new Response(null, { status: 503 });
    await evening(1, [song("a")]);
    answer = main;
    await evening(8, [song("a")]);
    expect(it.asks.slice(5)).toEqual(["3", "4"]);
    expect(page.ready("a")).toBeDefined();
  });
  test("после обрыва появилось зеркало и подвело: прежние куски не считаем успехом зеркала", async () => {
    clips(torn());
    await evening(7, [song("a")]);
    const main = answer;
    answer = (url, probe, cut, range) =>
      url.startsWith(M1) ? (probe ? piece() : crammed()) : main(url, probe, cut, range);
    page.guide(given());
    await pass();
    expect(page.nearest("a")).toBe(`${M1}/clip/a`);
    await evening(1, [song("a")]);
    expect(page.nearest("a")).toBe("/clip/a");
    await evening(5, [song("a")]);
    expect(page.ready("a")).toBeDefined();
  });
  test("очередь сменилась посреди закачки: начатый клип забываем", async () => {
    const it = clips(torn());
    await evening(7, [song("a")]);
    expect(it.asks).toEqual(["весь", "0", "1", "2", "3"]);
    page.stock(["x"], [song("b")], false);
    await evening(8, [song("a")]);
    expect(it.asks.slice(5, 7)).toEqual(["0", "1"]);
    expect(!!page.ready("a")).toBe(true);
  });
});

test("песню берёт из сети сам плеер: её же закачку в запас бросаем сразу, чужую не трогаем", async () => {
  const cuts: string[] = [];
  answer = (url, _any, cut) => {
    cut.catch(() => cuts.push(url));
    return new Promise(() => {});
  };
  page.stock(["x"], [song("a")], true);
  await pass();
  page.yieldTo("b");
  await pass();
  expect(cuts).toEqual([]);
  page.yieldTo("a");
  await pass();
  expect(cuts).toEqual(["/clip/a"]);
});

test("место на диске: браузер сказал, не умеет, отказал или молчит", async () => {
  const said = [];
  for (const estimate of [
    async () => ({ usage: 12_400_000, quota: 2_640_000_000 }),
    undefined,
    () => Promise.reject(new Error("нельзя")),
    () => new Promise(() => {}),
  ]) {
    vi.stubGlobal("navigator", { storage: { estimate } });
    said.push((await shelf()).split("slipped 0, ")[1]);
  }
  vi.stubGlobal("navigator", {});
  said.push((await shelf()).split("slipped 0, ")[1]);
  const none = "disk 0 of 0 MB";
  expect(said).toEqual(["disk 12 of 2640 MB", none, none, none, none]);
});

// Воркеры. Окно, которое их заводит, и сами они здесь подставные: настоящие проверяет ahead.e2e.ts

type Hand = { off: boolean; url: string; blob?: Blob };
/** Окно, где живут воркеры. deaf: воркер не запускается, mute: молчит, faint: запустился и замолчал на первой же просьбе */
function outer({ deaf = false, mute = false, faint = false } = {}) {
  const hands: Hand[] = [];
  const it = { hands, deaf, mute, faint, running: () => hands.filter((x) => !x.off).map((x) => x.url) };
  class Worker implements Hand {
    off = false;
    url = "";
    onmessage: ((e: object) => void) | null = null;
    onerror: ((e: object) => void) | null = null;
    stop = new AbortController();
    clip: ReturnType<typeof haul> | undefined;
    part = blank();
    blob: Blob | undefined;
    constructor() {
      hands.push(this);
      if (it.deaf) queueMicrotask(() => this.onerror && this.onerror({ preventDefault() {} }));
    }
    postMessage(ask: Ask) {
      if (it.deaf || it.mute || (it.faint && ask)) return;
      const tell = (data: object) => this.off || this.onmessage!({ data });
      const pulse = setInterval(tell, PULSE, { alive: true });
      void this.answer(ask)
        .catch((e) => ({ why: String(e) }))
        .then((data) => {
          clearInterval(pulse);
          tell(data);
        });
    }
    async answer(ask: Ask) {
      if (!ask) return {};
      if (ask !== true) {
        const grew = () => this.off || this.onmessage!({ data: { alive: true, grew: true } });
        this.clip = haul(ask.url, ask.room, this.stop.signal, ask.pieces ? this.part : undefined, grew);
        return { size: (await this.clip).size };
      }
      this.blob = await (await this.clip!).take();
      return { size: this.blob.size, url: (this.url = `blob:hand-${hands.indexOf(this)}`) };
    }
    terminate() {
      this.off = true;
      this.stop.abort();
    }
  }
  return Object.assign(it, { window: { Worker, Map } as unknown as Window & typeof globalThis });
}
/** Вес бывает и не настоящий, поэтому и ссылку на такой клип даём сами */
class Links extends URL {
  static override createObjectURL = () => "blob:page";
  static override revokeObjectURL = () => {};
}
const weighing = (size: number) =>
  Object.assign(new Response(null, { headers: { "Content-Length": String(size) } }), {
    blob: async () => ({ size }) as Blob,
  });
/** Ещё одна страница: своя память, а окно, где живут воркеры, прежнее */
async function another(random: number) {
  vi.stubGlobal("Math", Object.assign(Object.create(Math), { random: () => random }));
  vi.resetModules();
  return (await import("../web/ahead.ts")) as Ahead;
}

test("воркер: клип у него, играющий цел, пока плеер не ушёл на другой, а потом место свободно сразу", async () => {
  const { window, running } = outer();
  answer = () => weighing(17e6);
  page.carry(window, "/stock.js");
  await evening(3);
  expect([page.ready("a")!.url, page.ready("b")!.url]).toEqual(["blob:hand-0", "blob:hand-1"]);
  expect(await shelf()).toMatch(/^stock 2 clips, 34 MB, slipped 0,/);
  page.stock(["a"], [song("b"), song("c")], true);
  await pass();
  expect(running()).toEqual(["blob:hand-0", "blob:hand-1", "blob:hand-2"]);
  page.stock(["b"], [song("c")], false);
  expect([running(), page.ready("a")]).toEqual([["blob:hand-1", "blob:hand-2"], undefined]);
  page.closeStock();
  expect(running()).toEqual([]);
});
test("воркер: песню сняли с очереди посреди закачки, он выключен сразу, и это не срыв", async () => {
  const { window, hands, running } = outer();
  answer = (url) => (url === "/clip/a" ? new Promise(() => {}) : weighing(17e6));
  page.carry(window, "/stock.js");
  await evening(2, [song("a")]);
  expect(running().length).toBe(1);
  page.stock(["x"], [song("b")], true);
  await pass();
  await evening(1, [song("b")]);
  expect([hands.length, running(), !!page.ready("b")]).toEqual([2, ["blob:hand-1"], true]);
  expect(await shelf()).toMatch(/slipped 0,/);
});
test("воркер: клип оборвался, паузы те же, что и без него, а выключен он каждый раз", async () => {
  const { window, hands, running } = outer();
  page.carry(window, "/stock.js");
  const it = fetches(crammed, alive);
  await evening(220);
  paused(it, [5, 5, 5, 30, 60]);
  expect([hands.length, running()]).toEqual([6, []]);
});
/** Клип оборвался на четвёртом мегабайте, и воркер с тремя ждёт следующей попытки */
async function halfway() {
  const it = outer();
  page.carry(it.window, "/stock.js");
  const net = clips(torn());
  await evening(7, [song("a")]);
  expect([net.asks, it.hands.length, it.running().length]).toEqual([["весь", "0", "1", "2", "3"], 2, 1]);
  return { ...it, it, net };
}
test("воркер с начатым клипом один и тот же, пока клип не доедет, и дальше держит его", async () => {
  const { hands, running, net } = await halfway();
  const main = answer;
  answer = () => Promise.reject(new Error("нет связи"));
  await evening(30, [song("a")]);
  expect([hands.length, running().length]).toEqual([2, 1]);
  answer = main;
  await evening(8, [song("a")]);
  expect(net.asks.slice(5)).toEqual(["3", "4"]);
  expect([page.ready("a")!.url, hands.length, running()]).toEqual(["blob:hand-1", 2, ["blob:hand-1"]]);
  page.closeStock();
  expect(running()).toEqual([]);
});
test.each<[string, () => unknown]>([
  ["песню сняли с очереди", () => page.stock(["x"], [song("b")], false)],
  ["песню уже играет плеер", () => page.stock(["a"], [song("b")], false)],
  ["страница уходит из эфира", () => page.closeStock()],
])("начатый клип больше не нужен, %s: его воркер выключен сразу", async (_, act) => {
  const { running } = await halfway();
  act();
  expect(running()).toEqual([]);
});
test("начатый клип снова качается, и тут его сняли с очереди: воркер выключен, следующий клип у нового", async () => {
  const { hands, running } = await halfway();
  const main = answer;
  answer = (url, ...more) => (url === "/clip/a" ? new Promise(() => {}) : main(url, ...more));
  await evening(2, [song("a")]);
  expect([hands.length, running().length]).toEqual([2, 1]);
  await evening(5, [song("b")]);
  expect([hands.length, running(), page.ready("b")!.url]).toEqual([3, ["blob:hand-2"], "blob:hand-2"]);
});
test("воркер с начатым клипом замолчал: клип с начала берёт страница, и тоже кусками", async () => {
  const { it, hands, running, net } = await halfway();
  it.mute = true;
  await evening(30, [song("a")]);
  expect(net.asks.slice(5, 9)).toEqual(["0", "1", "2", "3"]);
  expect([page.ready("a")!.url.startsWith("blob:hand"), hands.length, running()]).toEqual([false, 2, []]);
});
test("куски от воркера не сошлись: он выключен, и клип целиком берёт новый", async () => {
  const { hands, running, net } = await halfway();
  const main = answer;
  answer = (url, probe, cut, range) =>
    /^bytes=[1-9]/.test(range) ? new Response(null, { status: 416 }) : main(url, probe, cut, range);
  await evening(1, [song("a")]);
  expect(running()).toEqual([]);
  await evening(8, [song("a")]);
  expect([net.asks.at(-1), hands.length]).toEqual(["весь", 3]);
});
for (const [what, how, wait] of [
  ["не запускается", { deaf: true }, 5],
  ["молчит с самого начала", { mute: true }, 30],
  ["запустился и замолчал", { faint: true }, 30],
] as const)
  test(`воркер ${what}: клип берём сами, а после второго раза воркеров больше не заводим`, async () => {
    const { window, hands, running } = outer(how);
    answer = () => weighing(17e6);
    vi.stubGlobal("URL", Links);
    page.carry(window, "/stock.js");
    await evening(wait);
    expect([page.ready("a")?.url, page.ready("b")?.url]).toEqual(["blob:page", "blob:page"]);
    for (const clip of ["c", "d", "e", "f"]) {
      await evening(1, [song(clip)]);
      expect([page.ready(clip)?.url, hands.length, running()]).toEqual(["blob:page", 2, []]);
    }
    expect(await shelf()).toMatch(/slipped 0,/);
  });
test("замолчал воркер, а не зеркало: зеркало не виновато, и клип с него берёт страница", async () => {
  const { window } = outer({ faint: true });
  answer = (_, probe) => (probe ? piece() : weighing(17e6));
  vi.stubGlobal("URL", Links);
  page.carry(window, "/stock.js");
  page.guide(given());
  await pass();
  await evening(12, [song("a")]);
  expect([page.ready("a")?.url, page.nearest("a")]).toEqual(["blob:page", `${M1}/clip/a`]);
});
test("главный сервер отдаёт клип десять минут, а воркер отзывается: закачка доходит до конца", async () => {
  const { window, hands, running } = outer();
  let done = () => {};
  const slow = weighing(17e6);
  answer = () => Object.assign(slow, { blob: () => new Promise((ok) => (done = () => ok({ size: 17e6 }))) });
  page.carry(window, "/stock.js");
  await evening(600, [song("a")]);
  done();
  await pass();
  expect([page.ready("a")?.url, hands.length, running().length]).toEqual(["blob:hand-0", 1, 1]);
});
test("связи не было, и воркер не доехал: виноват не он. Связь вернулась, и клип снова у воркера", async () => {
  const it = outer({ deaf: true });
  answer = () => Promise.reject(new Error("нет связи"));
  page.carry(it.window, "/stock.js");
  await evening(60);
  expect(it.hands.length).toBeGreaterThan(5);
  it.deaf = false;
  answer = () => weighing(17e6);
  await evening(8);
  expect(it.running().length).toBe(2);
});
test("зеркало замерло, пока клип качал воркер: воркер выключен, клип берём с главного сервера", async () => {
  const { window, running } = outer();
  const frozen = () =>
    Object.assign(new Response(null, { headers: { "Content-Length": "5000000" } }), {
      blob: () => new Promise(() => {}),
    });
  answer = (url, probe) => (probe ? piece() : url.startsWith(M1) ? (frozen() as Response) : weighing(17e6));
  page.carry(window, "/stock.js");
  page.guide(given());
  await pass();
  await evening(49, [song("a")]);
  expect([page.ready("a"), running().length]).toEqual([undefined, 1]);
  await evening(4, [song("a")]);
  expect([page.ready("a")!.url, running()]).toEqual(["blob:hand-1", ["blob:hand-1"]]);
  expect(asked.at(-1)).toBe("/clip/a");
});

test("место одно на всех: клип, который играет из запаса, тоже занимает. Доиграл, и следующий влез", async () => {
  const sizes: Record<string, number> = { a: 80e6, b: 30e6, c: 17e6 };
  vi.stubGlobal("URL", Links);
  answer = (url) => weighing(sizes[url.slice(6)]!);
  await evening(3);
  page.stock(["a"], [song("b"), song("c")], true);
  await pass();
  expect([!!page.ready("a"), !!page.ready("b"), !!page.ready("c"), page.enough("c")]).toEqual([
    true,
    true,
    false,
    true,
  ]);
  const { length } = asked;
  for (let i = 0; i < 60; i++) {
    page.stock(["a"], [song("b"), song("c")], true);
    await pass(1000);
  }
  expect(asked.length).toBe(length); // не влезает: больше и не спрашиваем
  page.stock(["b"], [song("c")], true);
  await pass();
  expect([page.ready("a"), !!page.ready("c")]).toEqual([undefined, true]);
});
test("сервер не сказал, сколько клип весит: больше предела не качаем и второй раз не пробуем", async () => {
  let sent = 0;
  let closed = false;
  const chunk = new Uint8Array(10e6);
  const endless = () =>
    new Response(
      new ReadableStream({
        pull: (c) => (sent++, c.enqueue(chunk)),
        cancel: () => void (closed = true),
      }),
    );
  answer = (url) => (url === "/clip/a" ? endless() : new Response("клип"));
  page.stock(["x"], [song("a"), song("b")], true);
  await vi.waitFor(() => expect(closed).toBe(true));
  expect(sent).toBeLessThan(16);
  await evening(20);
  expect([page.ready("a"), !!page.ready("b"), asked]).toEqual([undefined, true, ["/clip/a", "/clip/b"]]);
});
test("веса сервер не сказал, а не влез клип только из-за того, что играет: место освободилось, и он лёг", async () => {
  vi.stubGlobal("URL", Links);
  const parts = () => {
    let left = 5;
    const pull = (c: ReadableStreamDefaultController) => (left-- ? c.enqueue(new Uint8Array(10e6)) : c.close());
    return new Response(new ReadableStream({ pull }));
  };
  for (const way of ["страница", "воркер"]) {
    page = await another(0.5);
    if (way === "воркер") page.carry(outer().window, "/stock.js");
    answer = (url) => (url === "/clip/a" ? weighing(80e6) : parts());
    await evening(1, [song("a")]);
    page.stock(["a"], [song("b")], true);
    await vi.waitFor(() => expect(page.enough("b")).toBe(true));
    const { length } = asked;
    page.stock(["a"], [song("b")], true);
    await pass();
    expect([way, page.ready("b"), asked.length]).toEqual([way, undefined, length]);
    page.stock(["x"], [song("b")], true);
    await vi.waitFor(() => expect([way, !!page.ready("b")]).toEqual([way, true]));
  }
});

/** Прежняя страница с запасом в воркерах и новая рядом с ней */
async function two() {
  const it = outer();
  answer = () => weighing(17e6);
  const old = page;
  old.carry(it.window, "/stock.js");
  await evening(3);
  return { ...it, old, fresh: await another(0.7) };
}
test("новая версия страницы: воркеры переходят к ней, а прежняя, уходя, их не выключает", async () => {
  const { window, running, old, fresh } = await two();
  fresh.carry(window, "/other.js");
  fresh.inherit(structuredClone(old.bequeath()));
  expect([fresh.ready("a")!.url, fresh.ready("b")!.url]).toEqual(["blob:hand-0", "blob:hand-1"]);
  fresh.claim();
  old.closeStock();
  expect(running().length).toBe(2);
  fresh.stock(["b"], [], true);
  expect(running()).toEqual(["blob:hand-1"]);
});
test("новая не вышла: что бы она ни забыла, запас у прежней цел", async () => {
  const { window, running, old, fresh } = await two();
  fresh.carry(window, "/other.js");
  fresh.inherit(structuredClone(old.bequeath()));
  fresh.forget("a");
  expect([running().length, fresh.ready("a"), !!old.ready("a")]).toEqual([2, undefined, true]);
  old.claim();
  old.stock(["a"], [], true);
  expect(running()).toEqual(["blob:hand-0"]);
});
test("откат на страницу без воркеров: чужого запаса она не видит, качает сама, а прежняя выключает своих", async () => {
  const { running, old, fresh } = await two();
  const list = structuredClone(old.bequeath());
  expect(list.some((x) => "blob" in x)).toBe(false);
  fresh.inherit(list);
  expect(fresh.ready("a")).toBeUndefined();
  old.closeStock();
  expect(running()).toEqual([]);
});
test("прежняя страница воркеров не знала: её клипы новая держит у себя, следующие отдаёт воркеру", async () => {
  const { window, running } = outer();
  answer = () => weighing(17e6);
  page.carry(window, "/stock.js");
  page.inherit([{ clip: "a", blob: new Blob(["клип"]), lines: null }, null, { clip: "b", url: "blob:gone" }]);
  expect([page.ready("a")!.url.startsWith("blob:"), page.ready("b")]).toEqual([true, undefined]);
  await evening(1);
  expect([page.ready("b")!.url, running()]).toEqual(["blob:hand-0", ["blob:hand-0"]]);
});

/** Сервер на запрос куска: по адресу со skew=1 тело с нуля, по обычному с того места, которое просили */
const head = new TextEncoder().encode("\0\0\0 ftypisomisomavc1mp41");
const serve = (url: string, range: string) => {
  const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(range)!.map(Number) as [number, number, number];
  return { from, body: head.slice(url.includes("skew=1") ? 0 : from, to + 1) };
};
const healthy: typeof answer = (url, _probe, _cut, range) => new Response(serve(url, range).body, { status: 206 });
/** Как Яндекс Браузер lite: начало куска отсчитывает ещё раз, уже по ответу сервера */
const shifted: typeof answer = (url, _probe, _cut, range) => {
  const { from, body } = serve(url, range);
  if (from > body.length) throw new TypeError("Failed to fetch");
  return new Response(body.slice(from), { status: 206 });
};
const addresses = () => {
  page.note([{ clip: "a", v: "7" }]);
  return [page.address("a"), page.address("opener"), page.address("b", "/tune/b/40"), page.voiceAt("0f")];
};
test("браузер берёт куски не с того места: дальше все клипы по особому адресу, зеркала ему ни к чему", async () => {
  page.guide(given());
  await pass();
  expect(page.nearest("a")).toBe(`${M1}/clip/a`);
  answer = shifted;
  await page.weigh();
  expect(addresses()).toEqual(["/clip/a?v=7&skew=1", "/clip/opener?skew=1", "/tune/b/40?skew=1", "/voice/0f?skew=1"]);
  expect(page.nearest("a")).toBe("/clip/a?v=7&skew=1");
  const site = "https://show.example.org";
  const urls = ["/clip/a?v=7", "/clip/a?v=7&skew=1", "/clip/a?skew=1&again=x", "/tune/a"].map((x) => site + x);
  expect([...urls, `blob:${site}/1`].map(page.bent)).toEqual([true, false, false, false, false]);
});
test("такому браузеру запас кусками не берём, даже когда связь рвётся: сошёлся бы только первый", async () => {
  answer = shifted;
  await page.weigh();
  const it = clips(torn());
  await evening(12, [song("a")]);
  expect(it.asks.length).toBeGreaterThan(1);
  expect(new Set(it.asks)).toEqual(new Set(["весь"]));
});
test("здоровому браузеру обычный адрес, и спрашиваем один раз", async () => {
  answer = healthy;
  await page.weigh();
  await page.weigh();
  expect(asked).toEqual(["/clip/toon.ask"]);
  expect(addresses()).toEqual(["/clip/a?v=7", "/clip/opener", "/tune/b/40", "/voice/0f"]);
  expect(page.bent("https://show.example.org/clip/a")).toBe(false);
});
test("первый ответ потерялся, а браузер здоров: особый адрес не включаем и в другой раз спросим снова", async () => {
  let lost = true;
  answer = (...x) => {
    if (!lost) return healthy(...x);
    lost = false;
    throw new TypeError("Failed to fetch");
  };
  await page.weigh();
  expect([page.address("a"), asked.length]).toEqual(["/clip/a", 2]);
  await page.weigh();
  await page.weigh();
  expect([page.address("a"), asked.length]).toEqual(["/clip/a", 3]);
});
test("сервер молчит: ждём недолго, адреса прежние", async () => {
  answer = (_url, _probe, cut) => cut;
  let done = false;
  void page.weigh().then(() => (done = true));
  await pass(6100);
  expect([done, page.address("a")]).toEqual([true, "/clip/a"]);
});
