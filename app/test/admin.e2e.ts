/** Страница хозяина от замка до чисел: настоящий вечер попадает в счёт, чужого не видно, перезапуск ничего не теряет.
 *  Запуск: bun run test admin, или одна часть: bun run test admin-look.
 *  flow: вход, счёт, перезапуск. look: вид с выдуманным месяцем в базе, days: прошлые сутки, bare: почти пустая страница. */
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Locator, type Page } from "playwright-core";
import { dateOf, DAY, dayOf, HOUR, MINUTE, PLACE } from "../day.ts";
import type { AdminData, GuestCard, StudioCard, WayCard } from "../shared.ts";
import { ASN, CITY } from "./mmdb.ts";
import { PORT } from "./port.ts";

const part = process.argv[2] ?? "flow";
const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const shots = process.argv[3] ?? "/tmp/shots/admin";
mkdirSync(shots, { recursive: true });
const data = mkdtempSync(`${tmpdir()}/admin-`);
for (const f of ["clips", "karaoke", "covers"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));
const KEY = crypto.randomUUID();
// Голос понарошку: иначе страница честно жаловалась бы, что он молчит
const voice = Bun.serve({ port: 0, fetch: () => new Response(new Uint8Array(8000)) });
const base = `http://localhost:${PORT}`;
let log = "";
async function serve(more: Record<string, string> = {}) {
  const env = {
    ...process.env,
    SHOW_DATA: data,
    SHOW_PORT: String(PORT),
    VOICE_URL: `http://127.0.0.1:${voice.port}`,
    ...more,
  };
  const p = Bun.spawn(["bun", "server/index.ts"], {
    cwd: `${import.meta.dir}/..`,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  for (const s of [p.stdout, p.stderr])
    void (async () => {
      for await (const x of s) log += new TextDecoder().decode(x);
    })();
  for (let i = 0; i < 100 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(100);
  return p;
}

let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Спрашиваем, пока ответ не станет таким, как нужно. Не стал: проверка упала, а дальше идём с последним ответом */
async function reach<T>(what: string, ask: () => T | Promise<T>, right: (x: T) => boolean, ms = 10_000) {
  const end = Date.now() + ms;
  let x = await ask();
  let ok = right(x);
  while (!ok && Date.now() < end) {
    await wait(100);
    x = await ask();
    ok = right(x);
  }
  if (!ok) check(`не дождались за ${ms / 1000} с: ${what}`, false);
  return x;
}
/** Часы страницы ушли вперёд, сроки запросов сверяются с ними. page.clock подменил бы и таймеры с кадрами, а на них
 *  держатся живая связь и графики. Обновление страницы возвращает часы на место */
const skip = (page: Page, ms: number) =>
  page.evaluate((ms) => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + ms;
  }, ms);
/** Все дела разом, но не больше стольких одновременно: браузер один на всех */
async function crew(most: number, jobs: (() => Promise<unknown>)[]) {
  const queue = [...jobs];
  const hand = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await job();
  };
  await Promise.all(Array.from({ length: most }, hand));
}
const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"];
// Программу страница узнаёт сама и в счёт не берёт, поэтому гость здесь прикидывается живым
const human = [
  "--disable-blink-features=AutomationControlled",
  "--user-agent=Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
];
// LANGUAGE: поле даты в русском виде, как у хозяина
const browser = await chromium.launch({
  channel: "chrome",
  args: [...args, ...human],
  env: { ...(process.env as Record<string, string>), LANGUAGE: "ru" },
});
/** Чеки на странице: под каждым числом слагаемые, и вместе они дают ровно его. «Из них» в сумму не идёт.
 *  В «Сейчас» их четыре: три деления одного числа людей и отдельно места */
const bills = (page: Page, block: string) =>
  page.locator(block).evaluate((box) => {
    const n = (e: Element | null) => Number((e?.textContent ?? "").replace(/\D/g, ""));
    const total = (e: Element) => n(e.closest(".sum")?.querySelector(":scope > b") ?? box.querySelector(".total b"));
    return [...box.querySelectorAll(".parts")].map((e) => ({
      total: total(e),
      parts: [...e.querySelectorAll("li:not(.under) b")].map(n),
    }));
  });
/** Столбики «Гостей» и «Смотрели»: складываем все числа графика, без прогноза */
const columns = (page: Page) =>
  page.locator("#guests-plot .aloud table").evaluate((t) => {
    const sums = [0, 0];
    for (const row of [...t.querySelectorAll("tr:not(.ahead)")].slice(1))
      sums.forEach((_, i) => (sums[i]! += Number(row.children[i + 1]!.textContent!.split("→")[0]!.replace(/\D/g, ""))));
    return sums.join();
  });
/** Ширина графика без шкалы справа */
const field = (plot: Locator) =>
  plot.evaluate((e) => e.clientWidth - e.querySelector("tr td:last-child canvas")!.clientWidth);
/** Числа сверху графика, как их видит хозяин: время и подписанные числа, прочерк это null */
const readout = (page: Page, chart: string) =>
  page.locator(`${chart} .readout`).evaluate((e) => ({
    time: e.querySelector("time")!.textContent!,
    nums: [...e.querySelectorAll("b")].map((b) => b.textContent!),
  }));
/** Строки таблицы для чтения вслух: новые сверху */
const aloud = (page: Page, chart: string) =>
  page
    .locator(`${chart} .aloud tr`)
    .evaluateAll((all) => all.slice(1).map((tr) => [...tr.children].map((td) => td.textContent!)));
/** Сколько точек холста закрашено ровно этим цветом страницы */
const ink = (page: Page, chart: string, name: string) =>
  page.locator(chart).evaluate((e, name) => {
    const hex = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    let n = 0;
    for (const c of e.querySelectorAll("canvas")) {
      if (!c.width || !c.height) continue;
      const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < data.length; i += 4)
        if (data[i] === r && data[i + 1] === g && data[i + 2] === b && data[i + 3] === 255) n++;
    }
    return n;
  }, name);
/** Закрашенные столбики слева направо: края на экране и имя их строки в таблице. Место берём с холста, а не считаем */
async function posts(page: Page, chart: string, names = ["--dim", "--s3"]) {
  await page.mouse.move(0, 0);
  const plot = page.locator(`${chart} .plot`);
  await plot.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(100);
  const found = await plot.evaluate((e, names) => {
    const style = getComputedStyle(document.documentElement);
    const want = names.map((x) => {
      const hex = style.getPropertyValue(x).trim();
      return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    });
    // Первый холст поля с самим рисунком, второй под указатель
    const c = e.querySelector<HTMLCanvasElement>("tr td:nth-child(2) canvas")!;
    const { left, width } = c.getBoundingClientRect();
    const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    const has = (x: number, color: number[]) => {
      for (let o = x * 4; o < data.length; o += c.width * 4)
        if (data[o + 3]! > 100 && color.every((v, i) => Math.abs(data[o + i]! - v) < 4)) return true;
      return false;
    };
    // Столбик начинается с первого цвета. Дырка в точку-две это сетка под светлым столбиком
    const list: { left: number; right: number }[] = [];
    let last = -9;
    for (let x = 0; x < c.width; x++) {
      const [one, two] = want.map((color) => has(x, color));
      if (one && x - last > 3) list.push({ left: left + (x * width) / c.width, right: 0 });
      if (one) last = x;
      if ((one || two) && list.length) list.at(-1)!.right = left + ((x + 1) * width) / c.width;
    }
    return list;
  }, names);
  const { x: edge, y, height } = (await plot.boundingBox())!;
  const rows = (await aloud(page, chart)).reverse();
  const lit = rows.flatMap(([time, n], i) => (/^[^→≈]*[1-9]/.test(n!) ? [{ time: time!, i }] : []));
  // Правее последнего настоящего столбика стоят контуры прогноза
  const end = edge + (((lit.at(-1)?.i ?? -1) + 1) * (await field(plot))) / rows.length;
  const real = found.filter((x) => x.left < end - 1);
  return { rows: rows.length, same: lit.length === real.length, list: lit.map((x, k) => ({ ...x, ...real[k]!, y: y + height / 2 })) }; // prettier-ignore
}
/** Указатель у левого и правого края каждого столбика показывает числа именно его */
async function edges(page: Page, chart: string, title: string, names?: string[]) {
  const { rows, same, list } = await posts(page, chart, names);
  const bad: string[] = [];
  for (const x of same ? list : [])
    for (const at of [x.left + 0.5, x.right - 0.5]) {
      await page.mouse.move(at, x.y);
      const read = async () => (await readout(page, chart)).time.split(", ещё")[0]!.split(", прим")[0]!;
      // Под мышью как раз подъехала лента: библиотека ставит график на место только со следующим кадром
      let time = await read();
      for (let i = 0; i < 20 && time !== x.time; i++) {
        await page.waitForTimeout(100);
        time = await read();
      }
      if (time !== x.time) bad.push(`${x.time}: ${time}`);
    }
  await page.mouse.move(0, 0);
  check(
    `${title}, ${page.viewportSize()!.width}: столбиков ${list.length} из ${rows}, у каждого края свои числа ${bad.slice(0, 3).join("; ")}`,
    // В первый час суток столбик и правда один
    same && list.length >= Math.min(2, rows) && !bad.length,
  );
  return list;
}
/** Палец коснулся и сразу повёл через эти точки. Первый шаг уходит вместе с касанием, не дожидаясь ответа, и должен быть
 *  длиннее 15 px: короче Chrome считает дрожью. Простоял палец 240 мс, и для графика это уже долгое нажатие: он водит
 *  указатель, а страница и срок стоят на месте */
async function finger(page: Page, [from, first, ...rest]: { x: number; y: number }[]) {
  const wire = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }) =>
    wire.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
  await Promise.all([touch("touchStart", from), touch("touchMove", first)]);
  for (const at of rest) {
    await page.waitForTimeout(16);
    await touch("touchMove", at);
  }
  await page.waitForTimeout(16);
  await touch("touchEnd");
  await wire.detach();
}
/** Пальцем по странице вверх, начиная с середины графика. Насколько он уехал по экрану: scrollY не годится, его браузер
 *  правит сам, когда вверху страницы появилась или пропала плашка вроде «Сервер опаздывает» */
async function swipe(page: Page, plot: Locator) {
  await plot.evaluate((e) => e.scrollIntoView({ block: "center" }));
  const { x, y, width, height } = (await plot.boundingBox())!;
  const ups = [0, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180];
  await finger(
    page,
    ups.map((up) => ({ x: x + width / 3, y: y + height / 2 - up })),
  );
  // Двадцать кадров подряд на одном месте: докатилась
  const top = await plot.evaluate(async (e) => {
    let at = NaN;
    for (let still = 0; still < 20;) {
      await new Promise(requestAnimationFrame);
      const now = e.getBoundingClientRect().top;
      still = now === at ? still + 1 : 0;
      at = now;
    }
    return at;
  });
  return y - top;
}
/** of: сколько чеков должно быть */
const adds = (list: { total: number; parts: number[] }[], of = 3) =>
  list.length === of && list.every((x) => x.total === x.parts.reduce((a, b) => a + b, 0));
/** Раскрываем всё, что раскрывается. С числом внутри строки, и вместе они дают его, с нулём не раскрывается */
async function unfolded(page: Page, name: string) {
  const list = await page.evaluate(async () => {
    const heads = "#scope details.card > summary, #scope .part > summary, #scope .flat";
    for (const e of document.querySelectorAll<HTMLElement>(heads))
      if (!e.closest("details")?.open || e.matches(".flat, .nil > *")) e.click();
    await new Promise((ok) => setTimeout(ok, 100));
    const n = (e: Element) => Number(e.textContent!.replace(/ из .*/, "").replace(/\D/g, ""));
    const parts = [...document.querySelectorAll<HTMLElement>("#scope .part")].filter((e) => e.checkVisibility());
    const cards = [...document.querySelectorAll<HTMLDetailsElement>("#scope details.card")];
    return [
      ...parts.map((e) => {
        const [title, total] = e.querySelectorAll("summary *, .flat *");
        // «Графики» без числа: внутри хотя бы один график
        if (!title) return { name: "Графики", good: !!e.querySelector("#machine-plots > :not([hidden])"), nil: false };
        const lines = [...e.querySelectorAll(".rows b, .places .one:first-child b")].map(n);
        const sum = lines.reduce((a, b) => a + b, 0);
        const good = n(total!)
          ? e.matches("[open]") && lines.every(Boolean) && sum === n(total!)
          : !e.matches("details");
        return { name: `${title.textContent} ${n(total!)}`, good, nil: !n(total!) };
      }),
      ...cards.map((e) => {
        const nil = e.matches(".nil");
        const inside = [...e.children].slice(1).some((x) => (x as HTMLElement).innerText.trim());
        return { name: e.querySelector("h2")!.textContent!, good: nil ? !e.open : e.open && inside, nil };
      }),
    ];
  });
  const bad = list.filter((x) => !x.good).map((x) => x.name);
  const nil = list.filter((x) => x.nil).map((x) => x.name);
  check(`${name}: ${list.length} разделов, пустых нет, строки дают число сверху ${bad.join("; ")}`, !bad.length);
  return nil.join();
}
const enter = (key: string, ip = "5.5.5.5", origin = base) =>
  fetch(`${base}/admin/enter`, { method: "POST", body: key, headers: { Origin: origin, "X-Forwarded-For": ip } });

/** Столько минут назад сервер на десять минут пропадал: на графике там дыра */
const HOLE = [70, 60] as const;
/** Место, доля вечеров и обрывов на вечер */
const PLACES = (
  [
    ["Москва", "Ростелеком", 0.14, 0.05],
    ["Москва", "МТС", 0.12, 0.4],
    ["Санкт-Петербург", "Ростелеком", 0.08, 0.05],
    ["Калининградская область", "Билайн", 0.06, 0.7],
    ["Карачаево-Черкесия", "Ростелеком", 0.05, 0.2],
    ["Ханты-Мансийский АО", "Nizhnevolzhskie Telecommunication Networ", 0.04, 0.1],
    ["Нижегородская область", "Дом.ру", 0.04, 0.1],
    ["Россия", "Датацентр или VPN", 0.03, 0.9],
    ["Нидерланды", "Датацентр или VPN", 0.03, 0.8],
    ["Соединенные Штаты", "Датацентр или VPN", 0.01, 0.8],
  ] as [string, string, number, number][]
).concat(Array.from({ length: 20 }, (_, i) => ["Самарская область", `Сеть ${i + 1}`, 0.013, (i % 5) / 10]));
/** Выдуманная неделя: вечером людно, ночью пусто */
function invent() {
  const db = new Database(`${data}/show.db`);
  db.run("BEGIN"); // одной записью, иначе диск ждём минутами
  const put = db.query("INSERT OR REPLACE INTO pulse_cells VALUES (?, ?, ?, ?, ?, ?)");
  const now = Date.now();
  const crowd = (at: number) => {
    const h = (new Date(at).getUTCHours() + 3) % 24;
    return Math.exp(-(((h < 6 ? h + 24 : h) - 21) ** 2) / 14) * (0.75 + 0.25 * Math.sin(at / 7e6));
  };
  /** Люди: всего, лендинг, эфир, пульты */
  const crew = (c: number) => {
    const [hello, air, pult] = [Math.round(44 * c), Math.round(130 * c), Math.round(76 * c)];
    return [
      ["all", hello + air + pult] as const,
      ["hello", hello] as const,
      ["air", air] as const,
      ["pult", pult] as const,
    ];
  };
  const minute = now - (now % MINUTE);
  for (let ago = 2 * 24 * 60 - 1; ago > 1; ago--) {
    if (ago <= HOLE[0] && ago > HOLE[1]) continue;
    const at = minute - ago * MINUTE;
    const c = 0.1 + crowd(at) * (0.9 + 0.1 * Math.sin(ago / 3));
    for (const [k, n] of crew(c)) put.run(0, at, `now:${k}`, n * 6, 6, n);
  }
  const total: Record<string, Record<number, number>> = {};
  /** Минуты живут двое суток. Гости часа приходят четырьмя кучками, поэтому из минут выходит то же, что из часов */
  const spread = (at: number, name: string, n: number) => {
    const free = [3, 18, 33, 48].filter((m) => {
      const ago = (minute - at) / MINUTE - m;
      return ago > 1 && !(ago <= HOLE[0] && ago > HOLE[1]);
    });
    const spots = free.length ? free : [0];
    for (const [i, m] of spots.entries())
      put.run(0, at + m * MINUTE, name, Math.floor(n / spots.length) + (i ? 0 : n % spots.length), 1, 1);
  };
  const add = (at: number, name: string, n: number) => {
    put.run(1, at, name, n, 1, n);
    if (name.startsWith("who:") && at > now - 2 * DAY) spread(at, name, n);
    const day = (total[name] ??= {});
    day[dayOf(at)] = (day[dayOf(at)] ?? 0) + n;
  };
  const gauges: Record<string, { sum: number; n: number; max: number }> = {};
  const gauge = (at: number, name: string, avg: number, max: number) => {
    put.run(1, at, name, avg * 360, 360, max);
    // Места в минутах те же, что в часах: наибольшее из мелких равно крупному
    if (["rooms", "evenings"].includes(name) && at > now - 2 * DAY)
      for (let m = 0; m < 60; m++) {
        const ago = (minute - at) / MINUTE - m;
        // Начало часа тоже бывает внутри дыры. А у идущего часа оно нужно, даже когда он только начался
        const hole = ago <= HOLE[0] && ago > HOLE[1];
        if (!hole && (!m || ago > 1)) put.run(0, at + m * MINUTE, name, max * 6, 6, max);
      }
    const day = (gauges[`${dayOf(at)} ${name}`] ??= { sum: 0, n: 0, max: 0 });
    Object.assign(day, { sum: day.sum + avg * 360, n: day.n + 360, max: Math.max(day.max, max) });
  };
  /** Паузы между клипами: сколько раз и каждая по столько секунд. Число это не сумма, поэтому рядом с add своё */
  const wait = (at: number, name: string, n: number, s: number) => {
    if (!n) return;
    put.run(1, at, name, n * s, n, s);
    if (at > now - 2 * DAY) put.run(0, at + 3 * MINUTE, name, n * s, n, s);
    const day = (waits[`${dayOf(at)} ${name}`] ??= { sum: 0, n: 0, max: s });
    Object.assign(day, { sum: day.sum + n * s, n: day.n + n });
  };
  const waits: Record<string, { sum: number; n: number; max: number }> = {};
  /** Страницу сменили трое суток назад: пауз по семь секунд стало меньше, а клипов из запаса больше */
  const RELEASES = [
    ["0123456789ab", "a1b2c3d 2026-12-20", dayOf(now) - 25 * DAY, 0.3],
    ["ba9876543210", "d4e5f6a 2026-12-27", dayOf(now) - 3 * DAY + 14 * HOUR, 0.06],
  ] as const;
  const first = dayOf(now) - 29 * DAY;
  const turn = dayOf(now) - 20 * DAY + 8 * HOUR;
  for (let at = first; at <= now; at += HOUR) {
    const grow = 0.25 + (0.75 * (at - first)) / (30 * DAY);
    // Для проверки краёв после изменения ширины нужны два непустых часа, если второй уже начался.
    const c = at === dayOf(now) || at === dayOf(now) + HOUR ? 0.1 : crowd(at) * grow;
    const r = (n: number) => Math.round(n * c);
    for (const [k, n] of [
      ["phone", 210],
      ["pc", 120],
      ["tv", 14],
    ] as const) {
      // Счёт сменился дважды за одни сутки, двадцать дней назад: в 14:00 вкладки на браузеры, в 16:00 на браузеры с местом.
      // В час перехода работали оба, один после другого
      if (at <= turn) add(at, `land:${k}`, r(n));
      if (at >= turn && at <= turn + 2 * HOUR) {
        add(at, `guest:${k}`, r(n));
        add(at, `fresh:${k}`, r(n * 0.7));
      }
      if (at >= turn + 2 * HOUR) {
        add(at, `who:guest:${k}`, r(n));
      }
    }
    for (const [k, n] of [
      ["tv", 42],
      ["pc", 31],
      ["phone", 58],
    ] as const)
      ["open", "pair", "on", "5", "30", "60", "back"].forEach((s, i) =>
        add(at, `way:${s}:${k}`, r(n * [1, 0.81, 0.74, 0.61, 0.38, 0.22, 0.2][i]!)),
      );
    if (at >= turn && at <= turn + 2 * HOUR) {
      add(at, "seen:1:tv", r(126));
      add(at, "seen:5:tv", r(82));
      add(at, "pult", r(150));
    }
    if (at >= turn + 2 * HOUR) {
      add(at, "who:saw", r(126));
      add(at, "who:fresh", r(240));
      add(at, "who:stayed", r(82));
      add(at, "who:pult", r(150));
    }
    const [mark, , since, bad] = RELEASES[at < RELEASES[1][2] ? 0 : 1];
    if (at >= since) {
      const songs = r(900);
      for (const [from, s, share] of [
        [0, 0.35, 0.55 - bad],
        [1, 1.3, 0.35],
        [5, 6.4, bad],
        [15, 21, bad / 2],
      ] as const) {
        wait(at, `gap:all:${from}:${mark}`, Math.round(songs * share), s);
        wait(at, `gap:wait:${from === 1 ? 0 : from}:${mark}`, Math.round(songs * share), from === 1 ? 0.2 : s);
      }
      wait(at, `gap:first:2:${mark}`, r(126), 2.4);
      add(at, `gap:kept:${mark}`, Math.round(songs * (0.9 - bad)));
      add(at, `gap:head:${mark}`, Math.round(songs * 0.05));
      add(at, `gap:lost:${mark}`, Math.round(songs * 0.01));
      add(at, `gap:talk:${mark}`, Math.round(songs * 0.03));
      add(at, `halt:min:${mark}`, r(3400));
      add(at, `halt:sec:${mark}`, r(3400) * 60 * bad * 0.2);
      add(at, `halt:stop:${mark}`, Math.round(r(3400) * bad * 0.4));
      add(at, `halt:first:${mark}`, r(9));
    }
    add(at, "minutes", r(3400));
    add(at, "ask", r(60));
    add(at, "drop:screen", r(5));
    add(at, "drop:remote", r(26));
    add(at, "sent", r(42e9));
    add(at, "voice:ok", r(240));
    add(at, "brain:ok", r(120));
    add(at, "brain:bad", r(2));
    gauge(at, "rooms", 118 * c, Math.round(141 * c));
    gauge(at, "evenings", 84 * c, Math.round(97 * c));
    // Людей считаем третьи сутки, раньше только комнаты
    if (at > now - 2 * DAY) for (const [k, n] of crew(c)) gauge(at, `now:${k}`, n * 0.8, n);
    gauge(at, "disk", 0.41, 0.42);
    gauge(at, "cpu", 0.06 + 0.42 * c, 0.1 + 0.5 * c);
    gauge(at, "memory", 0.38 + 0.2 * c, 0.41 + 0.22 * c);
    gauge(at, "sent:rate", 11.5e6 * c, 15e6 * c);
    gauge(at, "answer", 0.6 + 3 * c, 9 * c + 1);
  }
  // Пустой раздел не раскрывается: для проверки запоминания нужны показы за сегодня.
  add(now, "way:ad-first:tv", 1248);
  add(now, "way:ad-second:tv", 386);
  add(now, "way:ad-skip:tv", 94);
  add(now, "way:ad-strip:tv", 2025);
  add(now, "way:ad-card:tv", 364);
  add(now, "way:ad-window:tv", 233);
  add(now, "way:ad-link:tv", 107);
  for (const name in total)
    for (const day in total[name]) put.run(2, Number(day), name, total[name]![Number(day)]!, 1, 0);
  // Откуда смотрят: у каждого места своя доля зрителей, вместе не больше, чем включили. Имена бывают и очень длинные
  for (const [i, [area, net, share, bad]] of PLACES.entries())
    for (const day in total["way:on:tv"]) {
      const all = ["tv", "pc", "phone"].reduce((s, k) => s + (total[`way:on:${k}`]![Number(day)] ?? 0), 0);
      const n = Math.floor(all * share);
      for (const [what, x] of [
        ["on", n],
        ["min", n * (20 + ((i * 7) % 50))],
        ["drop", Math.round(n * bad)],
        ["stall", Math.round(n * bad * 1.7)],
      ] as const)
        if (x) put.run(2, Number(day), `geo:${what}:${area}|${net}`, x, x, 1);
    }
  for (const all of [gauges, waits])
    for (const key in all) {
      const [day, name] = key.split(" ");
      put.run(2, Number(day), name!, all[key]!.sum, all[key]!.n, all[key]!.max);
    }
  for (const [mark, version, since] of RELEASES) put.run(2, dayOf(since), `page:${mark}|${version}`, since, 1, since);
  // Ссылки: у каждой площадки своя доля включивших и свой день, когда вышел пост
  const link = db.query("INSERT OR REPLACE INTO pulse_links VALUES (?, ?, ?)");
  for (const [i, [tag, name, n, ago, live, rate]] of (
    [
      ["hello|telegram|social|predprazdnichnyy_post", "Предпраздничный пост", 420, 5, 0.55, 0.31],
      ["hello|telegram|social|napominanie", "Напоминание", 190, 2, 0.6, 0.36],
      ["hello|vk|social|gruppa_doma", "Группа дома", 260, 11, 0.72, 0.22],
      ["hello|youtube|video|rolik_pro_arkadiya", "Ролик про Аркадия", 340, 17, 0.86, 0.14],
      ["m|tiktok|video|usy", "Усы", 510, 8, 0.66, 0.07],
      ["hello|threads|social|", "", 45, 6, 0.5, 0.18],
      ["tv|paper|qr|podezd", "Объявление в подъезде", 6, 13, 0.97, 0.7],
      ["pc|chat_kolleg|link|", "", 0, 1, 0.5, 0],
      ["hello|yandex|cpc|", null, 24, 20, 0.95, 0.2],
      ["hello|chatgpt.com||", null, 3, 25, 1, 0.3],
    ] as const
  ).entries()) {
    if (name !== null) link.run(tag, name, now - i);
    for (let k = 0; k <= ago; k++) {
      const day = dayOf(now) - (ago - k) * DAY;
      const come = Math.round(n * live ** k * (0.85 + 0.3 * Math.abs(Math.sin(k * 5 + i))) * (k === ago ? 0.7 : 1));
      const open2 = Math.round(come * Math.min(1, rate * 1.35));
      const on = Math.round(come * rate);
      for (const [s, v] of [
        ["come", come],
        ["open", open2],
        ["on", on],
        ["pair", Math.round(on * (tag.startsWith("m|") ? 0.12 : 0.83))],
      ] as const)
        if (v) put.run(2, day, `tag:${s}:${tag}`, v, v, 1);
    }
  }
  db.run("COMMIT");
  // СМС-чат: свежее, отходившее своё, убранное и не прошедшее
  const texts = ["С Новым годом, мои хорошие!", "Мама, оливье без горошка это не оливье", "Привет Самаре от Тольятти"];
  const line = (i: number, ago: number, why: string | null) => ({
    id: `sms-${i}`,
    name: ["Лена", "Дядя Коля", "Гость"][i % 3],
    text: `${texts[i % 3]} ${i}`,
    key: String(i),
    at: Date.now() - ago,
    why,
  });
  const list = Array.from({ length: 24 }, (_, i) =>
    line(i, (24 - i) * 40 * MINUTE, i === 20 ? "убрано хозяином" : i % 6 === 3 ? "mean" : null),
  );
  // Один и тот же отказ трижды, вперемешку с чужими, и сорок пять разных позавчера: в окно все не влезут
  for (const i of [50, 51, 52])
    list.push({
      ...line(i, (53 - i) * 70 * MINUTE, "private"),
      ...{ name: "Рита Киров", text: "Привет коту", key: "ритакиров:приветкоту" },
    });
  for (let i = 100; i < 145; i++) list.push(line(i, (48 * 60 - i) * MINUTE, "link"));
  list.sort((a, b) => a.at - b.at);
  writeFileSync(`${data}/sms.json`, JSON.stringify({ on: true, list }));
  const ids = (JSON.parse(readFileSync(`${import.meta.dir}/../../tools/playlist/playlist.json`, "utf8")) as unknown[])
    .length;
  return { db, put, now, ids };
}

const servers: { kill: (s?: number) => void; exited: Promise<number> }[] = [];
async function flow() {
  // Без ключа страницы нет
  let server = await serve({ ADMIN_KEY: "" });
  servers.push(server);
  const closed = await Promise.all(["/admin", "/admin/data", "/admin/journal"].map((p) => fetch(base + p)));
  check("без ключа страницы нет: 404", closed.every((r) => r.status === 404) && (await enter("")).status === 404);
  server.kill();
  await server.exited;

  // Базы свежие, поэтому сервер ничего не качает
  mkdirSync(`${data}/geo`);
  writeFileSync(`${data}/geo/city.mmdb`, CITY);
  writeFileSync(`${data}/geo/asn.mmdb`, ASN);
  server = await serve({ ADMIN_KEY: KEY, GEO: "1" });
  servers.push(server);
  const front = await fetch(`${base}/admin`);
  const head = (k: string) => front.headers.get(k) ?? "";
  check(
    "страница закрыта от поиска и чужих рамок",
    head("x-robots-tag").includes("noindex") && head("content-security-policy").includes("frame-ancestors 'none'"),
  );
  check(
    "числа без входа не отдаёт",
    (await fetch(`${base}/admin/data`)).status === 401 &&
      (await fetch(`${base}/admin/music`)).status === 401 &&
      (
        await Promise.all(
          ["gaps", "guests", "ways", "studio"]
            .flatMap((x) => [`${x}?last=20`, `${x}/tape?step=${HOUR}`])
            .map((x) => fetch(`${base}/admin/${x}`)),
        )
      ).every((r) => r.status === 401) &&
      (await fetch(`${base}/admin/journal`)).status === 401,
  );
  const knock = (headers: Record<string, string>) =>
    fetch(`${base}/admin/live`, { headers: { Upgrade: "websocket", Connection: "Upgrade", ...headers } });
  check(
    "живая связь без входа и с чужого сайта закрыта",
    (await knock({ Origin: base })).status === 401 && (await knock({ Origin: "https://example.com" })).status === 403,
  );
  check("вход с чужого сайта закрыт", (await enter(KEY, "5.5.5.6", "https://example.com")).status === 403);
  const tries = [];
  for (let i = 0; i < 7; i++) tries.push((await enter(`мимо ${i}`)).status);
  check(`подбор ключа упирается в предел: ${tries.join(" ")}`, tries.join() === "401,401,401,401,401,429,429");
  check("после предела не пускает и с верным ключом", (await enter(KEY)).status === 429);
  const good = await enter(KEY, "5.5.5.7");
  const cookie = good.headers.get("set-cookie") ?? "";
  check(
    "cookie закрыта: HttpOnly, Secure, SameSite=Strict",
    ["HttpOnly", "Secure", "SameSite=Strict", "Path=/admin"].every((x) => cookie.includes(x)),
  );
  check("ключа в cookie нет", !cookie.includes(KEY));
  const own = { headers: { Cookie: cookie.split(";")[0]! } };
  const numbers = async (span = "day") =>
    (await (await fetch(`${base}/admin/data?span=${span}`, own)).json()) as AdminData;

  // Настоящий вечер
  const guest = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  /** Страница представилась серверу, и он ответил */
  const told = () =>
    guest.waitForResponse((r) => r.url() === `${base}/beat` && (r.request().postData() ?? "").includes('"here"'), {
      timeout: 10_000,
    });
  await Promise.all([told(), guest.goto(`${base}/`)]);
  await guest.waitForTimeout(300); // ответ она ещё должна запомнить
  await Promise.all([told(), guest.reload()]);
  await reach("проба на лендинге", numbers, (x) => x.census.demos === 1);
  await guest.waitForTimeout(300);
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto(`${base}/pc?new`);
  const room = await opened(tv);
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await phone.goto(`${base}/remote#${room}`);
  await tv.locator("#hello.ready").waitFor({ timeout: 10_000 });
  await reach("пульт на связи", numbers, (x) => x.census.remotes === 1);
  await tv.keyboard.press("Enter");
  await reach("первая песня", numbers, (x) => x.songs.length === 1, 12_000);
  // Пока клип не пошёл, стрелка значит другое
  await reach(
    "клип на экране пошёл",
    () =>
      tv.evaluate(() =>
        [...document.querySelectorAll("video")].some((v) => !v.paused && v.readyState > 2 && v.currentTime > 0),
      ),
    Boolean,
    20_000,
  );
  await phone.locator("#lesson button:visible").last().click(); // «Пропустить туториал»
  const body = `setTimeout(() => { throw new Error("Проверка: «Мама печёт пирог» https://example.com/x") })`;
  await phone.route("**/assets/boom.js", (r) => r.fulfill({ body, contentType: "text/javascript; charset=utf-8" }));
  await phone.addScriptTag({ url: "/assets/boom.js" });
  await tv.keyboard.press("ArrowRight");
  await tv.waitForTimeout(300);
  await tv.keyboard.press("ArrowRight");
  await reach("вторая песня", numbers, (x) => x.songs.length === 2);
  await tv.waitForTimeout(500); // третьей быть не должно
  const ws = new WebSocket(`ws://localhost:${PORT}/live?room=${room}`);
  await new Promise((ok) => (ws.onopen = ok));
  ws.send(JSON.stringify({ do: { a: "tile", x: "reviews" } }));
  ws.send(JSON.stringify({ whisper: "СЕКРЕТ-НА-УХО" }));
  await wait(500);
  let d = await numbers();
  check("три браузера это три гостя, хотя страницу обновили", d.people.guests === 3 && d.people.kinds.pc === 3);
  check(
    "вечер компьютера: открыли, пульт, включили",
    d.ways.kinds.pc.slice(0, 3).join() === "1,1,1" && !d.ways.kinds.tv[0],
  );
  check("все впервые, пульт один", d.people.fresh === 3 && d.people.pults === 1 && d.people.known === 3);
  check(
    "проба на лендинге в вечера не попала, занято два места",
    d.census.rooms === 1 && d.census.demos === 1 && d.census.taken === 2,
  );
  check("видно, чем заняты: игра", d.census.doing.game === 1 && d.games.some((g) => g.id === "reviews" && g.n === 1));
  check("песни звучали, одну пропустили", d.songs.length === 2 && d.songs.filter((s) => s.skipped === 1).length === 1);
  check(
    "первую пропустили до 30 секунд",
    d.openings.length === 1 && d.openings[0]?.early === 1 && d.openings[0]?.played === 1,
  );
  check(
    "туториал: начат и брошен",
    d.tour.some(([k]) => k.endsWith(":start")) && d.tour.some(([k]) => /^\d+:\d+$/.test(k)),
  );
  const entries = await (await fetch(`${base}/admin/journal`, own)).text();
  check(
    "ошибка со страницы в журнале, чужих слов в ней нет",
    !entries.includes("Проверка") &&
      entries.includes("boom.js:1") &&
      !entries.includes("пирог") &&
      !entries.includes("example.com"),
  );
  const pass = JSON.parse(readFileSync(`${data}/rooms/${room}.json`, "utf8")) as { code: string; pin: string };
  const text = JSON.stringify(d) + entries;
  check(
    "ни номера комнаты, ни кода, ни секретов на странице",
    ![room, pass.code, "СЕКРЕТ", KEY].some((x) => text.includes(x)),
  );
  await Promise.all([guest, tv, phone].map((p) => p.context().close()));
  ws.close();

  await marks(own.headers.Cookie, numbers);
  await whence(own.headers.Cookie, numbers);
  d = await numbers();
  const [kept, came] = [d.links, JSON.stringify(d.people)];

  // Перезапуск: числа на месте, внезапная смерть замечена
  server.kill(15);
  await server.exited;
  const raw =
    readFileSync(`${data}/show.db`).toString("latin1") +
    ((await Bun.file(`${data}/show.db-wal`).exists()) ? readFileSync(`${data}/show.db-wal`).toString("latin1") : "");
  const db = new Database(`${data}/show.db`);
  const tables = JSON.stringify("cells marks log".split(" ").map((t) => db.query(`SELECT * FROM pulse_${t}`).all()));
  db.close();
  check(
    "в таблицах счёта нет номера комнаты, кода, адреса и секретов",
    ![room, pass.code, "СЕКРЕТ", "5.5.5.7", KEY].some((x) => tables.includes(x)) && !raw.includes(KEY),
  );
  check("в журнале сервера нет ключа", !log.includes(KEY));
  // Клипы, караоке и обложки здесь ссылками на настоящие. Обход папок в Bun в ссылки заходит, поэтому идём сами
  const within = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
      f.isDirectory() ? within(`${dir}/${f.name}`) : f.isFile() ? [`${dir}/${f.name}`] : [],
    );
  const files = within(data);
  const traces = files.filter((f) => OUTSIDE.test(readFileSync(f, "latin1")));
  check(
    `адреса зрителей не остались ни в одном из ${files.length} файлов и в журнале сервера ${traces.join()}`,
    files.includes(`${data}/show.db`) && !traces.length && !OUTSIDE.test(log),
  );
  server = await serve({ ADMIN_KEY: KEY, GEO: "1" });
  servers.push(server);
  d = await numbers();
  check(
    "после выкладки числа на месте, вход тоже",
    JSON.stringify(d.people) === came && d.ways.kinds.pc[2] === 2 && !d.signs.some((s) => s.what.includes("внезапно")),
  );
  check("ссылки и их числа пережили выкладку", JSON.stringify(d.links) === JSON.stringify(kept));
  server.kill(9);
  await server.exited;
  server = await serve({ ADMIN_KEY: KEY, GEO: "1" });
  servers.push(server);
  d = await numbers();
  check(
    "внезапная смерть видна сверху",
    d.signs.some((s) => s.what.includes("внезапно")),
  );
}

/** Экран открылся, и сервер завёл ему комнату: код на экране приходит от него */
async function opened(page: Page) {
  await page.waitForFunction(
    () => !!localStorage.getItem("room") && !!document.querySelector(".codes")?.textContent,
    null,
    { timeout: 10_000 },
  );
  return (await page.evaluate(() => localStorage.getItem("room")))!;
}
/** Начала адресов из документации, с которых приходят гости в whence() */
const OUTSIDE = /192\.0\.2\.|198\.51\.100\.|203\.0\.113\.|2001:db8/i;
/** Откуда смотрят: место узнаём при подключении, а сам адрес дальше не идёт */
async function whence(Cookie: string, numbers: () => Promise<AdminData>) {
  const agent = "Mozilla/5.0 (Linux; Android 9; MiTV) Chrome/138.0 Safari/537.36";
  const [MOSCOW, PITER, ALTAI, RENTED] = ["192.0.2.10", "192.0.2.200", "2001:db8:1:2:3:4:5:6", "198.51.100.7"];
  const join = async (room: string, ip: string, more = "&as=tv") => {
    const s = new WebSocket(`ws://localhost:${PORT}/live?room=${room}${more}`, {
      headers: { "User-Agent": agent, "X-Forwarded-For": ip },
    } as unknown as string[]) as WebSocket & { terminate(): void };
    let n = 0;
    s.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { type: string; n?: number };
      if (m.type === "state") n = m.n!;
    };
    await new Promise((ok) => (s.onopen = ok));
    await wait(150);
    return Object.assign(s, { say: (m: object) => s.send(JSON.stringify({ tv: { n, pos: 5, dur: 200, ...m } })) });
  };
  const table = async () =>
    (await numbers()).geo.map((x) => [x.area, x.net, x.viewers, x.drops, x.stalls].join(" ")).sort();
  check("из домашней сети места не узнать", (await table()).length === 0);
  const before = (await numbers()).ways.kinds.tv[2]!;
  const first = await join("whence0000000001", MOSCOW);
  const second = await join("whence0000000001", PITER);
  const altai = await join("whence0000000002", ALTAI);
  const rented = await join("whence0000000003", RENTED);
  const others = [
    await join("whence0000000004", PITER, "&as=tv&demo"),
    await join("whence0000000005", PITER, "&as=tv&robot"),
    await join("whence0000000001", PITER, ""),
  ];
  check("открыли, но не включили: ещё не зрители", (await table()).length === 0);
  for (const s of [first, altai, rented]) s.send(JSON.stringify({ do: { a: "ok" } }));
  await wait(200);
  let list = await table();
  const three = ["Алтайский край Сеть  дома 1 0 0", "Москва Билайн 1 0 0", "Россия Датацентр или VPN 1 0 0"];
  check(
    `два экрана это один зритель, проба, программа и пульт не в счёт: ${list.join("; ")}`,
    list.join() === three.join(),
  );
  check("зрителей столько же, сколько на всей странице", (await numbers()).ways.kinds.tv[2] === before + 3);
  second.say({ stuck: true });
  await wait(50);
  second.say({ pos: 6 });
  await wait(50);
  for (const s of [second, ...others]) s.terminate(); // связь пропала
  first.close(); // а здесь страницу закрыли
  await wait(300);
  list = await table();
  check(
    `остановка и обрыв на месте своего экрана: ${list.join("; ")}`,
    list.join() === [...three, "Санкт-Петербург Ростелеком 0 1 1"].join(),
  );
  // Ошибка со страницы: видно, что из датацентра, а чьего и где, нет
  for (const [ip, fail] of [
    [RENTED, "far away"],
    [MOSCOW, "near home"],
  ] as const)
    await fetch(`${base}/beat`, {
      method: "POST",
      body: JSON.stringify({ fail, page: "screen" }),
      headers: { Origin: base, "User-Agent": agent, "X-Forwarded-For": ip },
    });
  const journal = await (await fetch(`${base}/admin/journal`, { headers: { Cookie } })).text();
  const at = (text: string) =>
    (JSON.parse(journal) as { text: string; place: string }[]).find((x) => x.text === text)?.place;
  check(
    `в журнале помечен только датацентр: ${at("far away")}`,
    at("far away") === "Chrome 138, телевизор, датацентр или VPN" && at("near home") === "Chrome 138, телевизор",
  );
  check("в журнале нет ни области, ни провайдера", !/Москва|Билайн|Selectel/.test(journal));
  check("адресов нет ни в числах, ни в журнале", !OUTSIDE.test(journal + JSON.stringify(await numbers())));
  altai.close();
  rented.close();
}

/** Ссылки с метками: от списка хозяина до включённого эфира */
async function marks(Cookie: string, numbers: () => Promise<AdminData>) {
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(base + path, { method: "POST", body: JSON.stringify(body), headers: { Origin: base, Cookie, ...headers } });
  const ask = { page: "hello", from: "Телеграм", campaign: "Новый год <b>" };
  check(
    "ссылку заводит только хозяин и только со своей страницы",
    (await post("/admin/links", ask, { Cookie: "" })).status === 401 &&
      (await post("/admin/links", ask, { Origin: "https://example.com" })).status === 403,
  );
  check(
    "без площадки и на чужую страницу ссылку не делает",
    (await post("/admin/links", { ...ask, from: "!!!" })).status === 400 &&
      (await post("/admin/links", { ...ask, page: "constructor" })).status === 400,
  );
  await post("/admin/links", ask);
  await post("/admin/links", { page: "tv", from: "QR на бумаге", campaign: "" });
  const own = async (tag: string) => (await numbers()).links.own.find((x) => x.tag === tag)?.sum.join();
  const [TG, PAPER] = ["hello|telegram|social|novyy_god_b", "tv|paper|qr|"];
  /** Ждём, пока числа ссылки станут такими, и ещё чуть-чуть: лишнее тоже должно успеть прийти */
  const counts = async (tag: string, sum: string) => {
    await reach(
      `${tag}: ${sum}`,
      () => own(tag),
      (x) => x === sum,
    );
    await wait(300);
  };
  check("обе ссылки в списке, по нулям", (await own(TG)) === "0,0,0,0" && (await own(PAPER)) === "0,0,0,0");

  const utm = "utm_source=telegram&utm_medium=social&utm_campaign=novyy_god_b";
  for (const path of ["/", "/tv", "/pc", "/m", "/help"]) {
    const [plain, tagged] = await Promise.all([fetch(base + path), fetch(`${base}${path}?${utm}`)]);
    const same2 =
      (await plain.text()) === (await tagged.text()) &&
      ["cache-control", "x-robots-tag", "content-type"].every((h) => plain.headers.get(h) === tagged.headers.get(h));
    check(`${path} с метками отдаётся так же`, tagged.status === 200 && same2);
  }

  // Лендинг, обновление, кнопка «Открыть эфир», включили, телефон
  // Гости снаружи: дома новый экран сам продолжил бы прошлый вечер
  const away = { extraHTTPHeaders: { "X-Forwarded-For": "5.5.6.1" } };
  const size = { ...away, viewport: { width: 1280, height: 720 } };
  const page = await (await browser.newContext(size)).newPage();
  await page.goto(`${base}/?${utm}`);
  await counts(TG, "1,0,0,0");
  await page.reload();
  await page.waitForTimeout(400);
  check(
    "канонический адрес без меток",
    (await page.locator("link[rel=canonical]").getAttribute("href")) === "https://neirogonek.dorblustudio.ru/",
  );
  await page.locator('a[href="/pc"]').last().click();
  await page.waitForURL("**/pc");
  await counts(TG, "1,1,0,0");
  check("переход один, метка дошла до эфира", (await own(TG)) === "1,1,0,0");
  const room = await opened(page);
  const pult = await (await browser.newContext(away)).newPage();
  await pult.goto(`${base}/remote#${room}`);
  await page.locator("#hello.ready").waitFor({ timeout: 8000 });
  await page.keyboard.press("Enter");
  // Экран рисует доску с заставкой, первое нажатие может подождать
  for (let i = 0; i < 20 && (await own(TG)) !== "1,1,1,1"; i++) await wait(250);
  check("включили и подключили телефон", (await own(TG)) === "1,1,1,1");
  await page.reload();
  await page.waitForTimeout(1000);
  check("обновили экран: ничего не прибавилось", (await own(TG)) === "1,1,1,1");

  // Ссылку открыли на телефоне, а эфир на телевизоре. Телефон стал пультом
  const phone = await (await browser.newContext(away)).newPage();
  await phone.goto(`${base}/?${utm}`);
  await counts(TG, "2,1,1,1");
  const tv = await (await browser.newContext(size)).newPage();
  await tv.goto(`${base}/tv`);
  const second = await opened(tv);
  const since = Date.now();
  await phone.goto(`${base}/remote#${second}`);
  await counts(TG, "2,2,1,2");
  check("телефон принёс метку вечеру на телевизоре", (await own(TG)) === "2,2,1,2");
  await pult.goto(`${base}/tv?utm_source=paper&utm_medium=qr`);
  await counts(PAPER, "1,1,0,0");
  check(
    "у /tv метка из адреса убрана, переход посчитан",
    pult.url() === `${base}/tv` && (await own(PAPER)) === "1,1,0,0",
  );

  // Весь вечер на одном телефоне: пульт в нём же, второго телефона нет
  const was = await numbers();
  const solo = await (
    await browser.newContext({ ...away, viewport: { width: 390, height: 844 }, hasTouch: true })
  ).newPage();
  await solo.goto(`${base}/m?utm_source=vk&utm_medium=social#play`);
  await solo.waitForTimeout(3000);
  const now = await numbers();
  check(
    "/m: один телефон с эфиром, пультов не прибавилось",
    now.census.phone === was.census.phone + 1 && now.census.remotes === was.census.remotes,
  );
  check("/m: метка без «подключили телефон»", now.links.others.find((x) => x.tag === "m|vk|social|")?.sum[3] === 0);

  // Программы: наши проверки и чужие роботы
  const machine = await chromium.launch({ channel: "chrome", args });
  const bot = await (await machine.newContext(size)).newPage();
  await bot.goto(`${base}/?utm_source=robot`);
  await bot.waitForTimeout(300);
  await bot.goto(`${base}/pc`);
  await bot.waitForTimeout(800);
  await bot.goto(`${base}/m#play`);
  await bot.waitForTimeout(2500);
  const after = await numbers();
  check(
    "открыла программа: ни гостя, ни вечера, ни песен, ни человека в «Сейчас», а место занято",
    after.census.people.all === now.census.people.all &&
      after.census.taken > now.census.taken &&
      after.people.guests === now.people.guests &&
      JSON.stringify(after.ways) === JSON.stringify(now.ways) &&
      after.songs.reduce((s, x) => s + x.played, 0) === now.songs.reduce((s, x) => s + x.played, 0) &&
      !JSON.stringify(after.links).includes("robot"),
  );
  await machine.close();

  // Вечер уже шёл, когда открыли ссылку: она ни при чём. Пять секунд сервер прощает, поэтому вечер берём давний
  const late = await (await browser.newContext(away)).newPage();
  await wait(Math.max(0, 6500 - (Date.now() - since)));
  await late.goto(`${base}/help?utm_source=late`);
  await late.waitForTimeout(300);
  await late.goto(`${base}/remote#${second}`);
  await late.waitForTimeout(800);
  const strange = (await numbers()).links.others.find((x) => x.tag === "help|late||");
  check("старый вечер новой ссылке не приписан", strange?.sum.join() === "1,0,0,0");

  // Метки от шутников
  const beat = (tag: unknown) =>
    fetch(`${base}/beat`, {
      method: "POST",
      body: JSON.stringify({ tag }),
      headers: { Origin: base, "User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/143.0" },
    });
  check("не метка: отказ", (await beat("нет|vk")).status === 400 && (await beat("hello|<>|")).status === 400);
  await beat(`hello|<img src=x onerror=alert(1)>|"${"я".repeat(300)}|a|b`);
  for (let i = 0; i < 60; i++) await beat(`hello|junk${i}||`);
  await beat(TG);
  const { others, hidden } = (await numbers()).links;
  const names = others.map((x) => x.tag);
  check(
    `чужих меток не больше тридцати, лишние одной строкой: ${names.length + hidden}`,
    names.length + hidden === 31 && names.includes("other"),
  );
  check(
    "в чужих метках только буквы и цифры, и они короткие",
    names.every((x) => /^[a-zа-яё0-9._|-]*$/.test(x) && x.length < 140),
  );
  check("метка из списка считается и после предела", (await own(TG))!.startsWith("3,"));
  await post("/admin/links/drop", { tag: PAPER });
  const left = (await numbers()).links;
  check("убрали из списка, числа не пропали", left.own.length === 1 && left.others.length + left.hidden === 32);
  await Promise.all([page, pult, phone, tv, late, solo].map((p) => p.context().close()));
}

/** Раскрыть раздел, если он свёрнут: на телефоне они свёрнуты сначала */
async function unfold(page: Page, name: string) {
  const fold = page.locator(`#f-${name}`);
  if ((await fold.getAttribute("open")) === null) await fold.locator("> summary").click();
}
/** Сколько раз живая связь принесла странице новые числа: с ними страница и рисует всё заново. Одно время не в счёт */
const news = new WeakMap<Page, number>();
const hearken = (page: Page) =>
  page.on("websocket", (ws) => {
    if (!ws.url().endsWith("/admin/live")) return;
    ws.on("framereceived", ({ payload }) => {
      const keys = Object.keys(JSON.parse(String(payload)) as object);
      if (keys.some((k) => !["now", "span", "journal"].includes(k))) news.set(page, (news.get(page) ?? 0) + 1);
    });
  });
/** Прошло не меньше стольких миллисекунд, и новые числа за это время точно пришли: под нагрузкой сервер шлёт реже */
async function renewed(page: Page, ms: number) {
  const was = news.get(page) ?? 0;
  await page.waitForTimeout(ms);
  await reach(
    "обновление по живой связи",
    () => news.get(page) ?? 0,
    (n) => n > was,
    15_000,
  );
  await page.waitForTimeout(200); // странице ещё рисовать
}
/** Откуда смотрят: двенадцать строк, остальные по кнопке, датацентры отдельно, на телефоне ничего не срезано.
 *  keep: ждём обновления и смотрим, что раскрытое оно не свернуло. От ширины это не зависит, хватает одного раза */
async function origins(page: Page, scheme: string, keep = false) {
  const size = page.viewportSize()!.width;
  const card = page.locator("#f-geo");
  await card.scrollIntoViewIfNeeded();
  if ((await card.getAttribute("open")) === null)
    check(
      `${size}: на свёрнутой самое частое место`,
      (await card.locator(".key").innerText()) === "Москва, Ростелеком",
    );
  await unfold(page, "geo");
  const [homes, hosts] = [card.locator("table").first(), card.locator("table").last()];
  const lines = (t: Locator) =>
    t.locator("tr").evaluateAll((all) => all.slice(1).map((e) => (e as HTMLElement).innerText.replace(/\s+/g, " ")));
  const few = await lines(homes);
  await card.screenshot({ path: `${shots}/geo-${size}-${scheme}.png` });
  check(
    `${size}: строк ${few.length}, первая ${few[0]}, датацентры отдельно`,
    few.length === 12 && few[0]!.startsWith("Москва Ростелеком ") && (await lines(hosts)).length === 3,
  );
  const more = card.locator("button");
  check(`${size}: ${await more.innerText()}`, (await more.innerText()) === "Ещё 15" && (await more.count()) === 1);
  await more.click();
  await homes.locator("tr").nth(27).waitFor();
  if (keep) await renewed(page, 2300);
  check(
    `${size}: ${keep ? "раскрыли, и обновление не свернуло" : "раскрыли все строки"}`,
    (await lines(homes)).length === 27 && !(await more.count()),
  );
  const [seen, all] = await Promise.all([
    card
      .locator("tr td:nth-child(3)")
      .evaluateAll((x) => x.reduce((s, e) => s + Number(e.textContent!.replace(/\D/g, "")), 0)),
    page
      .locator("#ways-sum td:nth-child(2)")
      .first()
      .evaluate((e) => Number(e.textContent!.replace(/\D/g, ""))),
  ]);
  check(`${size}: вечеров в таблице ${seen}, на странице ${all}`, seen > 0 && seen <= all);
  const cut = await card.evaluate((box) => {
    const right = box.getBoundingClientRect().right;
    /** Ширина самого текста, а не ячейки: слово, которое вылезло, рамку не сдвигает */
    const wide = (e: Element) => {
      const range = document.createRange();
      range.selectNodeContents(e);
      return range.getBoundingClientRect();
    };
    const cells = [...box.querySelectorAll("th, td")].filter((e) => e.checkVisibility() && e.textContent);
    return cells
      .filter((e) => {
        const [text, cell] = [wide(e), e.getBoundingClientRect()];
        return text.left < cell.left - 1 || text.right > cell.right + 1 || text.right > right;
      })
      .map((e) => e.textContent);
  });
  check(`${size}: слова не вылезают из своих колонок ${cut.join("; ")}`, !cut.length);
  check(
    `${size}: ссылка на базу стоит`,
    await card
      .locator('a[href="https://db-ip.com"]')
      .evaluate((e) => (e as HTMLElement).innerText === "IP Geolocation by DB-IP"),
  );
  await card.screenshot({ path: `${shots}/geo-${size}-${scheme}-all.png` });
}
/** Собрать ссылку руками, скопировать, скачать карточку, раскрыть дни, убрать. keep: как у origins */
async function maker(page: Page, keep = false) {
  const size = page.viewportSize()!.width;
  const links = page.locator("#links");
  await unfold(page, "links");
  const card = page.locator("#f-links");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await card.screenshot({ path: `${shots}/links-${size}.png` });
  await page.getByText("Новая ссылка").click();
  await page.locator("#sources").getByText("YouTube").click();
  await page.locator("#campaign").fill(`Ролик ${size}`);
  await page.getByRole("button", { name: "Сделать ссылку" }).click();
  await page.locator("#ready .poster").waitFor();
  const url = `https://neirogonek.dorblustudio.ru/?utm_source=youtube&utm_medium=video&utm_campaign=rolik_${size}`;
  check(`${size}: ссылка готова, адрес настоящий`, (await page.locator("#ready input").inputValue()) === url);
  await page.getByRole("button", { name: "Скопировать" }).click();
  await page.getByText("Скопировано").waitFor();
  check(`${size}: ссылка в буфере`, (await page.evaluate(() => navigator.clipboard.readText())) === url);
  check(
    `${size}: новая ссылка в списке подсвечена`,
    (await links.locator(".chosen").innerText()).includes(`Ролик ${size}`),
  );
  for (const name of ["Праздничный", "Мандарин", "Для печати"]) {
    await page.locator(".looks").getByText(name).click();
    for (const kind of ["PNG", "SVG"]) {
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: new RegExp(`^${kind}`) }).click(),
      ]);
      const path = `${shots}/qr-${size}-${name}.${kind.toLowerCase()}`;
      await file.saveAs(path);
      if (kind === "SVG") continue;
      const wide = new DataView(await Bun.file(path).arrayBuffer()).getUint32(16);
      const read = Bun.spawnSync(["zbarimg", "-q", "--raw", path]).stdout.toString().trim();
      check(`${size}: «${name}», PNG ${wide} точек, код читается`, wide >= 1500 && read === url);
    }
  }
  await page.locator(".looks").getByText("Праздничный").click();
  await page.locator("#maker").scrollIntoViewIfNeeded();
  await page.locator("#ready").screenshot({ path: `${shots}/ready-${size}.png` });
  await page.locator(".looks").getByText("Мандарин").click();
  await page.locator("#ready").screenshot({ path: `${shots}/ready-cream-${size}.png` });
  await links.getByRole("button", { name: /^Подробнее: Телеграм, Напоминание/ }).click();
  await links.locator("div.more table").first().waitFor();
  if (keep) await renewed(page, 2600);
  check(
    `${size}: ${keep ? "раскрытые дни обновление не захлопнуло" : "дни раскрылись"}`,
    (await links.locator("div.more table").count()) === 1,
  );
  if (size > 1000) {
    await links.locator(".days").nth(1).hover();
    check(`${size}: подсказка над маленькой линией`, (await page.locator("#spark").innerText()).includes("перешли"));
  }
  await card.screenshot({ path: `${shots}/links-open-${size}.png` });
  // Ни в одном положении прокрутки ничто не лежит поверх полей, кода и кнопок
  const covered = await page.evaluate(async () => {
    const bad: string[] = [];
    for (let y = 0; y < document.documentElement.scrollHeight; y += Math.round(innerHeight / 3)) {
      scrollTo(0, y);
      await new Promise((ok) => requestAnimationFrame(ok));
      for (const e of document.querySelectorAll("#desk button, #desk input, #desk select, .poster")) {
        const r = e.getBoundingClientRect();
        const list = e.closest(".talk ol")?.getBoundingClientRect(); // в окне чата своя прокрутка
        if (
          !e.checkVisibility() ||
          !r.width ||
          r.top < 0 ||
          r.bottom > innerHeight ||
          (list && (r.top < list.top || r.bottom > list.bottom))
        )
          continue;
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!top || !(e.contains(top) || top.contains(e))) bad.push(`${e.className || e.id || e.textContent}`);
      }
    }
    return bad;
  });
  check(`${size}: ничто не перекрывает кнопки и код при прокрутке ${covered.join()}`, !covered.length);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(`${size}: раздел ссылок вбок не едет`, over <= 0);
  await links.getByRole("button", { name: `Подробнее: YouTube, Ролик ${size}` }).click();
  const drop = links.getByRole("button", { name: `Убрать из списка: YouTube, Ролик ${size}` });
  await drop.click();
  check(`${size}: перед удалением переспрашивает`, (await drop.innerText()) === "Точно убрать");
  await drop.click();
  await links.getByText(`Ролик ${size}`).waitFor({ state: "detached" });
  check(`${size}: убрали со второго нажатия, код тоже спрятан`, !(await page.locator("#ready").isVisible()));
}

/** Страница и всё, что она может подгрузить */
async function weigh(path: string) {
  const seen = new Set<string>();
  const list = [path];
  let all = "";
  for (let x = list.pop(); x; x = list.pop()) {
    if (seen.has(x)) continue;
    seen.add(x);
    const text = await (await fetch(base + x)).text();
    all += text;
    for (const [, name] of text.matchAll(/["'(/]([\w-]+\.js)\b/g)) list.push(`/assets/${name}`);
  }
  return { files: seen.size, chart: /lightweight.charts/i.test(all) };
}

/** Почти пустая страница: первый день, одна ссылка, три гостя */
async function bare() {
  const server = await serve({ ADMIN_KEY: KEY, SHOW_IDLE: "2500" });
  servers.push(server);
  const own = await weigh("/admin");
  check("библиотека графиков есть на /admin", own.chart && own.files > 2);
  for (const path of ["/", "/tv", "/pc", "/m", "/remote", "/help"]) {
    const x = await weigh(path);
    check(`${path}: файлов ${x.files}, библиотеки графиков нет`, !x.chart && x.files > 1);
  }
  const cookie = (await enter(KEY)).headers.get("set-cookie")!.split(";")[0]!;
  const agent = "Mozilla/5.0 (Windows NT 10.0) Chrome/143.0";
  const post = (path: string, body: unknown) =>
    fetch(base + path, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { Origin: base, Cookie: cookie, "User-Agent": agent },
    });
  const see = async (name: string, guests: number) => {
    const view = async (width: number, colorScheme: "light" | "dark") => {
      const page = await (await browser.newContext({ viewport: { width, height: 900 }, colorScheme })).newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${base}/admin`);
      await page.locator("#key").fill(KEY);
      await page.keyboard.press("Enter");
      await page.locator("#desk").waitFor();
      await page.waitForTimeout(900);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      check(`${name} ${width}: без ошибок и сдвига ${errors.join()}`, over <= 0 && !errors.length);
      const [now, who] = await Promise.all([bills(page, "#now"), bills(page, "#guests-sum")]);
      check(`${name} ${width}: гостей ${guests}, всё сходится`, adds(now, 4) && adds(who) && who[0]!.total === guests);
      await page.screenshot({ path: `${shots}/${name}-${width}.png`, fullPage: true });
      const nil = await unfolded(page, `${name} ${width}`);
      check(`${name} ${width}: с нулём не раскрываются ${nil}`, nil === "Песни,Игры и передачи,Реклама,Туториал");
      // На телефоне этой линии нет
      if (guests && width > 500) {
        const days = page.locator("#links .days").first();
        const dot = await days.locator("circle").boundingBox();
        check(`${name} ${width}: первые сутки ссылки видны точкой`, !!dot && dot.width > 4 && dot.height > 4);
      }
      await page.context().close();
    };
    // Обе только читают
    await Promise.all([view(1440, "light"), view(390, "dark")]);
  };
  await see("empty", 0);
  await post("/admin/links", { page: "hello", from: "Телеграм", campaign: "Первый пост" });
  for (const here of [PLACE.stayed, PLACE.pult, PLACE.looked]) await post("/beat", { here, was: "" });
  for (let i = 0; i < 2; i++) await post("/beat", { tag: "hello|telegram|social|pervyy_post" });
  await see("almost-empty", 3);

  // Открыли и не включают: пока место держат, их видно, потом нет ни вечера, ни его экрана
  const join = (room: string, more = "") =>
    new Promise<WebSocket>((ok) => {
      const s = new WebSocket(`ws://localhost:${PORT}/live?room=${room}${more}`, {
        headers: { "User-Agent": agent, "X-Forwarded-For": "10.4.0.1" },
      } as unknown as string[]);
      s.onopen = () => ok(s);
    });
  const census = async () => {
    const d = (await (await fetch(`${base}/admin/data`, { headers: { Cookie: cookie } })).json()) as AdminData;
    return d.census;
  };
  const screen = await join("evening000000001", "&as=tv");
  const lit = await join("evening000000002", "&as=tv");
  for (const [i, more] of ["", "&demo", "&demo"].entries()) await join(`waiting00000000${i}`, `&as=tv${more}`);
  await join("evening000000001");
  for (const s of [screen, lit]) s.send(JSON.stringify({ do: { a: "ok" } }));
  await wait(300);
  const early = await census();
  check(
    "открыли пять комнат: три вечера и две пробы, занято пять",
    early.taken === 5 && early.rooms === 3 && early.demos === 2 && early.doing.wait === 1 && early.pc === 3,
  );
  screen.close();
  await wait(2700);
  const late = await census();
  check(
    `не включили вовремя: осталось два вечера, у одного закрыт экран ${JSON.stringify(late.doing)}`,
    late.taken === 2 &&
      late.rooms === 2 &&
      late.demos === 0 &&
      late.pc === 1 &&
      late.remotes === 1 &&
      late.doing.off === 1,
  );
  await reading(census, cookie);
  await torn(cookie);
}

/** Слабая связь у хозяина: заголовки дошли, а числа застряли до срока. Страница это переживает и спрашивает снова */
async function torn(cookie: string) {
  let hits = 0;
  const stuck = Bun.serve({
    port: 0,
    idleTimeout: 0,
    fetch() {
      hits++;
      const body = new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{"now":')) });
      return new Response(body, { headers: { "Content-Type": "application/json" } });
    },
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const [name, value] = cookie.split("=") as [string, string];
  await context.addCookies([{ name, value, url: `${base}/admin` }]);
  // Девять секунд срока здесь одна
  await context.addInitScript(() => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = (ms) => real(ms / 9);
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${e.name}: ${e.message}`));
  const jam = () =>
    page.route("**/admin/data?*", (r) => r.continue({ url: `http://localhost:${stuck.port}/` }), { times: 1 });
  const shown = (selector: string) =>
    page
      .locator(selector)
      .waitFor({ timeout: 15_000 })
      .then(
        () => true,
        () => false,
      );
  await jam();
  await page.goto(`${base}/admin`);
  const told = await shown('#wrong:text("Сервер не отвечает")');
  check(`числа застряли при входе: страница говорит об этом ${errors.join()}`, told && hits === 1 && !errors.length);

  errors.length = 0;
  await page.reload();
  check("обновили: числа пришли, живая связь есть", await shown("#fresh.live"));
  const look = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await look(true);
  await shown("#fresh:not(.live)");
  await jam();
  await look(false);
  await reach(
    "застрявший ответ",
    () => hits,
    (x) => x === 2,
  );
  const back = await shown("#fresh.live");
  check(`вернулись на вкладку, числа застряли: спросила снова ${errors.join()}`, back && !errors.length);
  await context.close();
  await stuck.stop(true);
}

/** Люди на лендинге: телефон без пробы, компьютер с пробой. Каждый всё время один */
async function reading(census: () => Promise<AdminData["census"]>, Cookie: string) {
  const start = await census();
  /** Насколько стало больше */
  const more = async () => {
    const { people: p, taken } = await census();
    const was = start.people;
    const parts = [p.from, p.kinds, p.doing].map((x) => Object.values(x).reduce((a, b) => a + b, 0));
    return {
      all: p.all - was.all,
      hello: p.from.hello - was.from.hello,
      air: p.from.air - was.from.air,
      phone: p.kinds.phone - was.kinds.phone,
      pc: p.kinds.pc - was.kinds.pc,
      read: (p.doing.read ?? 0) - (was.doing.read ?? 0),
      taken: taken - start.taken,
      even: parts.every((x) => x === p.all),
    };
  };
  type More = Awaited<ReturnType<typeof more>>;
  /** Ждём, пока станет так, и смотрим, чтобы по дороге никого не посчитали дважды */
  const until = async (what: string, right: (x: More) => boolean, ms = 6000) => {
    let x = await more();
    let top = x.all;
    let even = x.even;
    for (const end = Date.now() + ms; !right(x) && Date.now() < end; await wait(60)) {
      x = await more();
      top = Math.max(top, x.all);
      even &&= x.even;
    }
    check(`${what}: ${JSON.stringify(x)}`, right(x) && top <= 1 && even);
  };
  const phone = await (
    await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
    })
  ).newPage();
  const said: string[] = [];
  phone.on("request", (r) => r.url().endsWith("/beat?here") && said.push(r.postData() ?? ""));
  await phone.goto(`${base}/`);
  const reads = (x: More) => x.all === 1 && x.hello === 1 && x.phone === 1 && x.read === 1 && !x.taken;
  await until("телефон открыл лендинг, места не занял", reads);
  await phone.waitForTimeout(1500);
  check(`пока читает, сказал один раз: ${said.length}`, said.length === 1);
  const id = (JSON.parse(said[0]!) as { reading: string }).reading;
  const kept = await phone.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]),
  );
  const seen = await Promise.all(
    ["data", "journal"].map(async (x) => (await fetch(`${base}/admin/${x}`, { headers: { Cookie } })).text()),
  );
  check("номер нигде не остался", id.length === 16 && ![kept, ...seen, log].some((x) => x.includes(id)));
  const hide = (page: Page, hidden: boolean) =>
    page.evaluate((x) => {
      Object.defineProperty(document, "hidden", { value: x, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await hide(phone, true);
  await until("свернул: пропал", (x) => !x.all);
  await hide(phone, false);
  await until("вернулся: снова один", reads);
  await phone.locator("#start").click();
  await phone.waitForURL("**/m*");
  await until("включил эфир: из лендинга ушёл в эфир", (x) => x.all === 1 && !x.hello && x.air === 1 && !x.read);
  await phone.goBack();
  await until("вернулся на лендинг", (x) => x.all === 1 && x.hello === 1 && !x.air && x.read === 1);
  await phone.goto("about:blank");
  await until("закрыл лендинг: пропал", (x) => !x.all && !x.hello);
  await phone.context().close();

  const pc = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await pc.goto(`${base}/`);
  await until("компьютер открыл лендинг, проба готова: один", (x) => x.all === 1 && x.read === 1);
  await pc.locator("body.live").waitFor();
  await hide(pc, true);
  await until("компьютер свернул, пробу не нажимал: пропал", (x) => !x.all);
  await wait(300);
  await until("и не вернулся сам", (x) => !x.all);
  await hide(pc, false);
  await until("развернул: снова один", (x) => x.all === 1 && x.pc === 1 && x.read === 1);
  // SHOW_IDLE 2.5 секунды: не нажатая проба место уже не держит
  await wait(3000);
  await until("пробу не нажимает: место отдали, человек остался", (x) => x.all === 1 && x.pc === 1 && x.read === 1);
  await pc.locator("#start").click();
  await until("проба пошла: один, и уже не читает", (x) => x.all === 1 && x.hello === 1 && x.pc === 1 && !x.read, 9000);
  await wait(500);
  await hide(pc, true);
  await wait(300);
  await until("свернул, а проба играет: по-прежнему один", (x) => x.all === 1 && x.hello === 1 && !x.read);
  await pc.goto("about:blank");
  await until("закрыл: пропал", (x) => !x.all);
  await pc.context().close();
}

/** Песни, игры, туториал и помощники на тот же выдуманный месяц. Номера песен знает только запущенный сервер */
async function inventSongs(put: ReturnType<typeof invent>["put"], now: number) {
  const songs = (await (await fetch(`${base}/songs`)).json()) as { id: string }[];
  for (let k = 0; k < 90; k++)
    for (let day = dayOf(now) - 29 * DAY; day <= now; day += DAY) {
      const n = Math.round((60 / (1 + k / 6)) * (0.6 + 0.4 * Math.sin(k + day)));
      put.run(2, day, `song:${songs[(k * 37) % songs.length]!.id}`, n, n, 1);
      put.run(
        2,
        day,
        `skip:${songs[(k * 37) % songs.length]!.id}`,
        Math.round(n * (0.1 + 0.6 * Math.abs(Math.sin(k * 3)))),
        1,
        1,
      );
      if (k % 9 === 0) put.run(2, day, `broken:${songs[(k * 37) % songs.length]!.id}`, 1 + (k % 4), 1, 1);
      if (k % 3 === 0) put.run(2, day, `order:${songs[(k * 37) % songs.length]!.id}`, Math.round(n / 3), 1, 1);
      if (!k) {
        put.run(2, day, "song:link", 41, 1, 1);
        for (const [i, g] of [
          "battle",
          "reviews",
          "movies",
          "news",
          "art",
          "guide",
          "missions",
          "awards",
          "own",
        ].entries()) {
          put.run(2, day, `game:${g}`, Math.round(70 / (1 + i / 2)), 1, 1);
          put.run(2, day, `done:${g}`, Math.round(41 / (1 + i / 1.5)), 1, 1);
        }
        const { QUICK } = await import("../web/tour.ts");
        put.run(2, day, `tour:${QUICK.length}:start`, 88, 1, 1);
        put.run(2, day, `tour:${QUICK.length}:done`, 31, 1, 1);
        for (const [i, n2] of [
          [1, 12],
          [2, 19],
          [3, 9],
          [8, 6],
          [22, 5],
          [6, 4],
        ] as const)
          put.run(2, day, `tour:${QUICK.length}:${i}`, n2, 1, 1);
        for (const [w, n3] of [
          ["ok", 60],
          ["bad", 9],
        ] as const)
          put.run(2, day, `clip:${w}`, n3, 1, 1);
        for (const [w, n3] of [
          ["age", 7],
          ["bot", 6],
          ["long", 4],
          ["gone", 2],
        ] as const)
          put.run(2, day, `clip:why:${w}`, n3, 1, 1);
      }
    }
}

/** Прошлые сутки: листаем, набираем дату, открываем столбик, и нигде не видно сегодняшнего под чужой датой */
async function days() {
  let server = await serve({ ADMIN_KEY: KEY });
  servers.push(server);
  server.kill(15);
  await server.exited;
  const { db, put, now } = invent();
  server = await serve({ ADMIN_KEY: KEY });
  servers.push(server);
  await inventSongs(put, now);
  const today = dayOf(now);
  const day = (ago: number) => today - ago * DAY;
  // Тихий день, день, когда сервер лежал, и день, у которого часы уже удалены
  const [QUIET, DOWN, OLD] = [3, 5, 45];
  // День, когда песен много, а каждая звучала раз-другой. Одну начали до шести утра, а пропустили после
  const THIN = 8;
  const songs = ((await (await fetch(`${base}/songs`)).json()) as { id: string }[]).map((s) => s.id);
  db.query(
    "DELETE FROM pulse_cells WHERE span = 2 AND at = ? AND (name = 'ask' OR name LIKE '%:%' AND name NOT LIKE 'who:%' AND name NOT LIKE 'way:%')",
  ).run(day(THIN));
  for (const [k, id] of songs.slice(0, 40).entries()) {
    const n = 1 + (k % 3);
    put.run(2, day(THIN), `song:${id}`, n, n, 1);
    if (k % 4) put.run(2, day(THIN), `skip:${id}`, 1 + (k % n), 1, 1);
    if (k < 7) put.run(2, day(THIN), `order:${id}`, 1, 1, 1);
    if (k < 12) put.run(2, day(THIN), `broken:${id}`, 1, 1, 1);
  }
  put.run(2, day(THIN), `skip:${songs[50]!}`, 1, 1, 1);
  // У этой песни два старта, один ранний пропуск и один вечер от пяти минут.
  const opening = "Верка Сердючка — Новогодняя";
  put.run(2, day(THIN), "first:" + opening, 2, 2, 1);
  for (const name of ["stayed", "firstSkip", "firstEarly"]) put.run(2, day(THIN), name + ":" + opening, 1, 1, 1);
  for (const [name, n] of [
    ["clip:ok", 4],
    ["clip:why:blocked", 2],
    ["clip:why:gone", 1],
    ["tour:1:start", 3],
    ["tour:1:done", 3],
  ] as const)
    put.run(2, day(THIN), name, n, 1, 1);
  db.query("DELETE FROM pulse_cells WHERE at >= ? AND at < ? AND name NOT IN ('cpu', 'memory', 'rooms')").run(
    day(QUIET),
    day(QUIET - 1),
  );
  for (const [span, at] of [
    [1, day(QUIET) + 14 * HOUR],
    [2, day(QUIET)],
  ] as const)
    for (const [name, n] of [
      ["who:guest:phone", 2],
      ["who:guest:pc", 1],
      ["way:open:tv", 1],
    ] as const)
      put.run(span, at, name, n, 1, 1);
  db.query("DELETE FROM pulse_cells WHERE at >= ? AND at < ?").run(day(DOWN), day(DOWN - 1));
  for (const [name, n] of [
    ["land:phone", 40],
    ["land:pc", 21],
    ["way:open:tv", 12],
    ["way:on:tv", 9],
    ["minutes", 800],
    ["rooms", 17],
  ] as const)
    put.run(2, day(OLD), name, n, 1, n);
  const sum = (name: string, ago: number) =>
    db
      .query<{ n: number }, [number, string]>(
        "SELECT coalesce(sum(sum), 0) AS n FROM pulse_cells WHERE span = 2 AND at = ? AND name LIKE ?",
      )
      .get(day(ago), name)!.n;
  const text = (x: number) => Math.round(x).toLocaleString("ru");
  const came = (ago: number) => text(sum("who:guest:%", ago));

  const cookie = (await enter(KEY)).headers.get("set-cookie")!.split(";")[0]!;
  const ask = async (span: string) =>
    (await (
      await fetch(`${base}/admin/data?span=${encodeURIComponent(span)}`, { headers: { Cookie: cookie } })
    ).json()) as AdminData;
  const odd = await Promise.all(
    ["", "вчера", "2026-02-31", "constructor", "9999-01-01", dateOf(today), "x".repeat(5000)].map(ask),
  );
  check(
    "непонятный срок по запросу это обычные сутки",
    odd.every((d) => d.view.span === "day" && d.view.from === today && Array.isArray(d.signs)),
  );
  const plain = (await (await fetch(`${base}/admin/data`, { headers: { Cookie: cookie } })).json()) as AdminData;
  check("сторож без срока получает то же, что и раньше", plain.view.span === "day" && Array.isArray(plain.signs));
  const piece = await fetch(`${base}${plain.probe}`, { headers: { Range: "bytes=0-1023" } });
  const bytes = await piece.text();
  check(
    `и адрес клипа для пробы: ${plain.probe}, ответ ${piece.status}`,
    /^\/clip\/[\w-]{11}(\?v=[^&]+)?$/.test(plain.probe) && piece.status === 206 && bytes.slice(0, 16).includes("ftyp"),
  );

  // Живая связь: срок меняется в одном подключении, прошлое приходит один раз
  const live = async () => {
    const wire = new WebSocket(`ws://localhost:${PORT}/admin/live`, {
      headers: { Origin: base, Cookie: cookie },
    } as unknown as string[]);
    const got: (Partial<AdminData> & { span: string })[] = [];
    wire.onmessage = (e) => got.push(JSON.parse(String(e.data)) as (typeof got)[number]);
    await new Promise((ok) => (wire.onopen = ok));
    /** Столько посылок об этом сроке */
    const tell = (span: unknown, n = 1) => {
      got.length = 0;
      wire.send(JSON.stringify({ span, q: "", level: "" }));
      return reach(
        `посылок ${n} о сроке ${String(span).slice(0, 20)}`,
        () => got.filter((x) => x.span === (typeof span === "string" ? span.slice(0, 100) : "")),
        (list) => list.length >= n,
        15_000,
      );
    };
    const past = await tell(dateOf(day(1)), 3);
    check(
      "по живой связи пришли вчерашние сутки, все 24 часа",
      past[0]?.view?.span === dateOf(day(1)) && past[0].starts?.length === 24,
    );
    check(
      `дальше вчерашние числа не повторяются, идёт только живое: ${past.length} раз`,
      past.length >= 3 &&
        past
          .slice(1)
          .every(
            (x) =>
              !["view", "people", "guests", "ways", "studio", "songs", "links", "machine", "tour"].some((k) => k in x),
          ),
    );
    for (const bad of ["2026-99-99", "2099-01-01", "__proto__", 5, "y".repeat(500)])
      check(
        `живая связь, плохой срок ${JSON.stringify(bad)?.slice(0, 20)}: сегодня`,
        (await tell(bad))[0]?.view?.span === "day",
      );
    wire.send("не json");
    check("связь жива, вернулись к 7 дням", (await tell("week"))[0]?.starts?.length === 7);
    wire.close();
  };

  const open = async (width: number, colorScheme: "light" | "dark", hash = "", timezoneId?: string) => {
    const context = await browser.newContext({
      viewport: { width, height: width < 500 ? 780 : 900 },
      colorScheme,
      hasTouch: width < 500,
      timezoneId,
    });
    const [name, value] = cookie.split("=") as [string, string];
    await context.addCookies([
      { name, value: cookie.slice(name.length + 1) || value, url: `${base}/admin`, httpOnly: true, sameSite: "Strict" },
    ]);
    context.setDefaultTimeout(15_000);
    const page = await context.newPage();
    page.on("pageerror", (e) => check(`${width} ${colorScheme}: ${e.message}`, false));
    await page.goto(`${base}/admin${hash}`);
    await page.locator("#desk").waitFor();
    await page.locator("#fresh.live").waitFor();
    return page;
  };
  /** Снимок и то, что должно быть верно в любом виде */
  const shot = async (page: Page, name: string, full = true) => {
    await page.waitForTimeout(350);
    const width = page.viewportSize()!.width;
    const bad = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth - innerWidth,
      small: [...document.querySelectorAll("#filter button, #filter input, .period button, .period input")].filter(
        (e) => e.checkVisibility() && e.getBoundingClientRect().height < 43,
      ).length,
      cut: [
        ...document.querySelectorAll<HTMLElement>(
          "#filter button, .stat, .sum, .parts li, .sheet, .tabs button, #since, .steps button, .total",
        ),
      ]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.textContent),
    }));
    check(
      `${name} ${width}: вбок не едет, кнопки под палец, ничего не обрезано ${bad.cut.join("; ")}`,
      bad.over <= 0 && !bad.small && !bad.cut.length,
    );
    await page.screenshot({ path: `${shots}/${name}-${width}.png`, fullPage: full });
  };
  const title = (page: Page) => page.locator("#since h2").innerText();
  const first = (page: Page) => page.locator("#guests-sum .total b").innerText();
  const long = (at: number) =>
    new Date(at).toLocaleString("ru", { timeZone: "Europe/Moscow", day: "numeric", month: "long" });
  const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
  const on = (page: Page, at: number) =>
    // С пробелом: «27 декабря» тоже кончается на «7 декабря»
    page.waitForFunction((x) => !!document.querySelector("#since h2")?.textContent?.endsWith(` ${x}`), long(at), {
      timeout: 15_000,
    });

  /** Середина столбика n из of */
  const column = async (p: Page, n: number, of: number, chart = "#guests-plot") => {
    const box = p.locator(`${chart} .plot`);
    await box.scrollIntoViewIfNeeded();
    const { x, y, height } = (await box.boundingBox())!;
    return [x + ((n + 0.5) * (await field(box))) / of, y + height / 2] as const;
  };
  /** Нажали у левого и правого края первого, среднего и последнего столбика: открылись его сутки, а не соседние */
  const opens = async (page: Page, name: string, of: number) => {
    const ready = () =>
      page.waitForFunction((n) => document.querySelectorAll("#guests-plot .aloud tr").length === n + 1, of);
    await ready();
    const list = await edges(page, "#guests-plot", name);
    const width = page.viewportSize()!.width;
    const saw: string[] = [];
    const three = [list[0]!, list[Math.floor(list.length / 2)]!, list.at(-1)!];
    for (const x of three)
      for (const at of [x.left + 0.5, x.right - 0.5]) {
        const { y } = (await posts(page, "#guests-plot")).list[0]!;
        await (width < 500 ? page.touchscreen.tap(at, y) : page.mouse.click(at, y));
        await page.waitForFunction(() => !document.querySelector("#since h2")!.textContent!.startsWith("С "));
        const ago = of - 1 - x.i;
        if ((await title(page)).endsWith(long(day(ago)))) saw.push(x.time);
        await page.goBack();
        await ready();
        await page.waitForTimeout(600); // раньше библиотека ждёт двойного нажатия и новое глотает
      }
    check(`${name}, ${width}: края столбиков открывают свои сутки ${saw.join(", ")}`, saw.length === 6);
  };
  /** Слагаемые дают число, и число это ровно все столбики */
  const sums = async (page: Page, of = 3) => {
    const list = await bills(page, "#guests-sum");
    const saw = await page.locator("#guests-sum .parts b").first().innerText();
    return (
      adds(list, of) && list[0]!.total > 0 && (await columns(page)) === `${list[0]!.total},${saw.replace(/\D/g, "")}`
    );
  };
  /** Окно сузили и вернули: страница и все графики вместе с ним */
  const squeeze = async () => {
    const page = await open(1440, "light");
    await unfolded(page, "перед сужением");
    await page.evaluate(() => document.querySelectorAll("details").forEach((e) => (e.open = true)));
    const seen: string[] = [];
    let good = true;
    for (const width of [1440, 620, 390, 1000, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(400);
      const x = await page.evaluate(() => {
        const plots = [...document.querySelectorAll<HTMLElement>("figure.chart .plot")].filter((e) => e.clientWidth);
        return {
          page: document.documentElement.scrollWidth,
          plots: plots.length,
          // Холст ровно по месту, а само место внутри карточки
          fit: plots.filter((e) => {
            const [own, art] = [e, e.querySelector("table")!].map((y) => y.getBoundingClientRect());
            const card = e.closest(".card")!.getBoundingClientRect();
            return Math.abs(own!.width - art!.width) < 2 && own!.right <= card.right && own!.width > card.width * 0.35;
          }).length,
        };
      });
      seen.push(`${width}: ${x.page}, ${x.fit} из ${x.plots}`);
      good &&= x.page <= width && x.plots === 10 && x.fit === 10;
      if (width === 620) await edges(page, "#guests-plot", "после сужения");
    }
    check(`окно сузили и вернули, страница и графики с ним: ${seen.join("; ")}`, good);
    await edges(page, "#guests-plot", "после расширения");
    await page.context().close();
  };
  /** Раскрытые разделы: полный день, жиденький, тихий, неделя и месяц */
  const inside = async () => {
    const page = await open(1440, "light");
    const go = async (hash: string, head: string) => {
      await page.evaluate((h) => (location.hash = h), hash);
      await page.waitForFunction((x) => document.querySelector("#since h2")?.textContent?.includes(x), head);
    };
    check("сегодня с нулём разделов нет", (await unfolded(page, "сегодня")) === "");
    await go(dateOf(day(THIN)), long(day(THIN)));
    const nil = await unfolded(page, "песни по разу-другому");
    check(`в тот день не играли, и раздел не раскрывается: ${nil}`, nil === "Игры и передачи,Реклама");
    check(
      "откуда смотрели, в тот день не считали",
      (await page.locator("#geo").innerText()).startsWith("Считаем с 28 декабря, в эти сутки никого"),
    );
    const lines = await page
      .locator("#songs .part")
      .evaluateAll((all) =>
        all.map((e) =>
          [...e.querySelectorAll("li")].map((x) => [...x.querySelectorAll(".name, b")].map((y) => y.textContent!)),
        ),
      );
    const [broken] = lines;
    check("не открылись двенадцать: пять песен и ещё семь", broken!.length === 6 && broken![5]![1] === "7");
    const tracks = page.locator("#song-list .track");
    await tracks.first().waitFor();
    await page.locator("#song-more").click();
    check("доступна следующая десятка", (await tracks.count()) === 20);
    const skip = page.locator("[data-sort=skip]");
    await skip.click();
    check("сверху все пропущенные", (await tracks.first().locator(".song-rate b").innerText()) === "100%");
    await skip.click();
    check("сверху ни разу не пропущенные", (await tracks.first().locator(".song-rate b").innerText()) === "0%");
    await page.locator("#song-filters").click();
    await page.selectOption("#song-group", "silent");
    check(
      "песни без показов не считаются пропущенными",
      (await tracks.first().locator(".song-rate b").innerText()) === "—",
    );
    await page.selectOption("#song-group", "all");
    await page.selectOption("#song-column", "skipped");
    const skips = await tracks.evaluateAll((list) =>
      list.map((el) => Number(el.querySelector(".song-num:nth-child(3)")!.lastChild!.textContent)),
    );
    check("самые частые пропуски сверху", skips[0] === 3 && skips.every((x, i) => !i || skips[i - 1]! >= x));
    await page.selectOption("#song-column", "ordered");

    await page.selectOption("#song-group", "never");
    check("только песни без пропусков", (await tracks.count()) === 10);
    await page.selectOption("#song-min", "5");
    check("отсекаем маленькую выборку", (await tracks.count()) === 0);
    await page.locator("[data-music=first]").click();
    check("первыми идут девять песен", (await tracks.count()) === 9);
    check(
      "на старте половина пропустила, без остальных показов",
      (await tracks.first().locator(".song-rate.skip b").innerText()) === "50%",
    );
    check("из двух остался один", (await tracks.first().locator(".song-rate.stay b").innerText()) === "50%");
    await page.locator("#f-songs").screenshot({ path: shots + "/music-start.png" });
    await page.locator("#song-post").click();
    await page.locator("#music-save[href]").waitFor();
    await page.locator("#music-modal").screenshot({ path: shots + "/music-top.png" });
    await page.keyboard.press("Escape");
    await page.locator("[data-music=all]").click();
    const mobile = await open(360, "light", "#" + dateOf(day(THIN)));
    await mobile.locator("#song-jump").tap();
    await mobile.locator("#song-list .track").first().waitFor();

    await mobile.locator("#music").scrollIntoViewIfNeeded();
    await mobile.locator("#music").evaluate((e) => e.scrollIntoView());
    await shot(mobile, "music", false);
    await mobile.locator("#song-list .track").first().tap();
    await mobile.locator("#music-modal").screenshot({ path: shots + "/music-track.png" });
    await mobile.locator("#music-detail button").click();
    await mobile.locator("#music-save[href]").waitFor();
    check(
      "пост 1080 × 1350",
      await mobile
        .locator("#music-image")
        .evaluate((e) => e instanceof HTMLCanvasElement && e.width === 1080 && e.height === 1350),
    );
    await mobile.locator("[data-ratio='9']").click();
    await mobile.locator("#music-save[href]").waitFor();
    check(
      "история 1080 × 1920",
      await mobile
        .locator("#music-image")
        .evaluate((e) => e instanceof HTMLCanvasElement && e.width === 1080 && e.height === 1920),
    );
    await mobile.locator("#music-modal").screenshot({ path: shots + "/music-post.png" });
    await mobile.keyboard.press("Escape");
    await mobile.locator("[data-music=first]").tap();
    const mobileSkip = mobile.locator("[data-sort=skip]");
    const left = (await mobileSkip.boundingBox())!.x;
    await mobileSkip.tap();
    check("после нажатия кнопка не уехала", Math.abs((await mobileSkip.boundingBox())!.x - left) < 1);
    await shot(mobile, "music-first", false);
    await mobile.locator("[data-sort=stay]").tap();
    check("удержание с телефона", (await mobile.locator(".track .primary.stay b").first().innerText()) === "50%");
    await shot(mobile, "music-stay", false);
    await mobile.locator("[data-music=all]").tap();
    await mobile.locator("[data-span=month]").tap();
    await mobile.waitForFunction(() => location.hash === "#month" && !!document.querySelector(".song-bars"));
    await mobile.locator("#song-list .track").first().tap();
    await mobile.locator(".song-daily div").first().waitFor();
    check("разбивка на 30 дней и шапка", (await mobile.locator(".song-daily div").count()) === 31);
    await mobile.context().close();
    const direct = await open(390, "dark", "?section=songs#month");
    await direct.locator("#song-list .track").first().waitFor();
    check(
      "ссылка открывает песни сразу",
      await direct
        .locator("#f-songs")
        .evaluate((e) => e.getBoundingClientRect().top >= 0 && e.getBoundingClientRect().top < innerHeight / 2),
    );
    await shot(direct, "music-dark", false);
    await direct.context().close();
    const guests = (await page.locator("#helpers").innerText()).replace(/\s+/g, " ");
    check(
      "песни по ссылкам: вышло 4, не вышло 3, и видно почему",
      guests.endsWith(
        "Песни по ссылкам гостей без сбоев 4 3 Песни по ссылкам гостей не вышли 3 Закрыл правообладатель 2 Ролик удалён или закрыт 1",
      ),
    );
    await shot(page, "day-thin-light");
    await go(dateOf(day(QUIET)), long(day(QUIET)));
    const quiet = await unfolded(page, "тихий день");
    check(`в тихий день не раскрываются: ${quiet}`, quiet.endsWith("Песни,Игры и передачи,Реклама,Туториал"));
    await go("week", "С ");
    check("из тихого дня в неделю: всё снова раскрыто", (await unfolded(page, "7 дней")) === "");
    await go("month", long(dayOf(now) - 29 * DAY));
    check("30 дней: пустых нет", (await unfolded(page, "30 дней")) === "");
    await page.context().close();
  };
  const desk = async () => {
    const page = await open(1440, "light");
    check("открывается на сегодня", (await title(page)) === `Сегодня, ${long(today)}` && page.url().endsWith("/admin"));
    await press(page, "Вчера");
    await on(page, day(1));
    check(
      "«Вчера» в одно нажатие",
      (await title(page)) === `Вчера, ${long(day(1))}` && (await first(page)) === came(1),
    );
    check(
      "у сравнения число за накануне",
      (await page.locator("#guests-sum").innerText()).includes(`накануне ${came(2)}`),
    );
    const scope = await page.locator("#scope").innerText();
    check(
      `живых показаний среди вчерашних чисел нет ${/.{20}(Работает с|ждут|Не отвечает|свободно|ещё идёт).{20}/i.exec(scope)?.[0] ?? ""}`,
      !/Работает с|ждут|Не отвечает|свободно|ещё идёт/i.test(scope) && scope.includes("Отдали"),
    );
    check(
      "у каждого раздела стоит дата",
      await page
        .locator("#scope h2")
        .evaluateAll((all) => all.every((h) => getComputedStyle(h, "::after").content.length > 4)),
    );
    await page.reload();
    await page.locator("#since h2").waitFor();
    check(
      "обновили страницу: день тот же",
      (await title(page)) === `Вчера, ${long(day(1))}` && page.url().endsWith(`#${dateOf(day(1))}`),
    );
    await shot(page, "day-full-light");
    check("гости = смотрели + пульты + заглянули = телефоны + компьютеры + телевизоры", await sums(page));
    await page.getByRole("button", { name: "7 дней" }).click();
    await page.waitForFunction(() => document.querySelector("#since h2")!.textContent!.startsWith("С "));
    check(
      "7 дней: число это сумма столбиков",
      (await sums(page)) && (await page.locator("#guests-sum .total").innerText()).includes("за 6 дней"), // седьмой сервер лежал
    );
    await page.getByRole("button", { name: "Вчера" }).click();
    await on(page, day(1));

    // Листаем
    const [back, forth] = [page.locator("#back"), page.locator("#forth")];
    await back.click();
    await on(page, day(2));
    check("на день назад", (await first(page)) === came(2));
    await back.focus();
    await page.keyboard.press("Enter");
    await on(page, day(QUIET));
    check("с клавиатуры тоже, место не теряется", await back.evaluate((e) => e === document.activeElement));
    await shot(page, "day-quiet-light");
    for (let i = QUIET - 1; i >= 0; i--) {
      await forth.click();
      await on(page, day(i));
    }
    check(
      "вперёд до сегодня, дальше нельзя",
      (await forth.getAttribute("aria-disabled")) === "true" && page.url().endsWith("/admin"),
    );
    await forth.click({ force: true });
    await page.waitForTimeout(500);
    check("в будущее не ушли", (await title(page)) === `Сегодня, ${long(today)}`);

    // Дата руками и по частям, как её набирают с клавиатуры
    const field = page.locator("#date");
    await field.fill(dateOf(day(10)));
    await on(page, day(10));
    check(
      "дата из календаря",
      (await first(page)) === came(10) && (await page.locator('#span [aria-pressed="true"]').count()) === 0,
    );
    await field.fill(dateOf(today + 4 * DAY));
    await field.blur();
    await on(page, today);
    check("набрали будущее: сегодня", (await field.inputValue()) === dateOf(today));
    await page.context().close();
  };
  /** 30 дней: столбики открывают свои сутки */
  const month = async () => {
    const page = await open(1440, "light");
    const [back, field] = [page.locator("#back"), page.locator("#date")];
    await press(page, "30 дней");
    await page.waitForFunction(() => document.querySelector("#since h2")!.textContent!.startsWith("С "));
    check("у 30 дней стрелок нет, дата пустая", !(await back.isVisible()) && (await field.inputValue()) === "");
    await page.locator("#song-list .track").first().waitFor();
    await page.locator("#f-songs").screenshot({ path: shots + "/music-month.png" });
    await shot(page, "month-light");
    await opens(page, "30 дней", 30);
    await page.mouse.click(...(await column(page, 29 - 7, 30)));
    await on(page, day(7));
    check(
      "нажали на столбик: открылись эти сутки",
      (await first(page)) === came(7) && (await readout(page, "#guests-plot")).time.includes("–"),
    );
    await page.goBack();
    await page.waitForFunction(() => document.querySelector("#since h2")!.textContent!.startsWith("С "));
    check("«Назад» вернул 30 дней", page.url().endsWith("#month"));
    await press(page, "7 дней");
    await page.waitForFunction(() => document.querySelectorAll("#guests-plot .aloud tr").length === 8);
    await page.context().close();
  };
  /** 7 дней: то же, сутки без сервера и клавиатура */
  const seven = async () => {
    const page = await open(1440, "light");
    await press(page, "7 дней");
    await page.waitForFunction(() => document.querySelectorAll("#guests-plot .aloud tr").length === 8);
    await opens(page, "7 дней", 7);
    // День, когда сервер лежал: столбика нет, и сверху прочерки, а не нули
    await page.mouse.move(...(await column(page, 6 - DOWN, 7)));
    await page.waitForTimeout(100);
    const down = await readout(page, "#guests-plot");
    const row = (await aloud(page, "#guests-plot"))[DOWN]!;
    check(
      `7 дней, сервер лежал: ${down.time}, ${down.nums.join(" ")}`,
      down.time === row[0] && down.nums.join() === "–,–" && row[1] === "нет данных",
    );
    await page.mouse.move(...(await column(page, 5, 7)));
    await page.waitForTimeout(100);
    const seen = await readout(page, "#guests-plot");
    check(
      `числа сверху те же, что в таблице: ${seen.time}, ${seen.nums.join(" ")}`,
      seen.nums[0] === came(1) && [seen.time, ...seen.nums].join() === (await aloud(page, "#guests-plot"))[1]!.join(),
    );
    await page.mouse.move(0, 0);
    await page.locator("#guests-plot .plot").focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !document.querySelector("#since h2")!.textContent!.startsWith("С "));
    const byKey = await title(page);
    check(
      `столбик с клавиатуры: ${byKey}`,
      [day(1), day(2)].some((x) => byKey.endsWith(long(x))),
    );
    check("в часовом графике нажимать нечего", (await page.locator(".plot.pick").count()) === 0);
    await page.context().close();
  };
  /** Старые сутки и адреса с ошибкой. told: живая связь своё проверила */
  const older = async (told: Promise<void>) => {
    const page = await open(1440, "light");
    // Счёт сменился двадцать дней назад, дважды за сутки. Вид у всех дней один
    const guests = page.locator("#guests-sum");
    await page.goto(`${base}/admin#${dateOf(day(21))}`);
    await on(page, day(21));
    check(
      "сутки по вкладкам: числа есть и сходятся, о пультах и новичках ничего не придумано",
      (await sums(page, 2)) &&
        !/пульт|Впервые/i.test(await guests.innerText()) &&
        (await guests.innerText()).includes("примерно"),
    );
    const [pale, full] = [await ink(page, "#guests-plot", "--s3"), await ink(page, "#studio", "--ink")];
    check(
      `все столбики этих суток светлее, а линия рядом обычная: ${pale} и ${full} точек`,
      !pale && full > 100 && (await readout(page, "#guests-plot")).time.endsWith("примерно"),
    );
    await shot(page, "day-stale-light");
    await page.goto(`${base}/admin#${dateOf(day(20))}`);
    await on(page, day(20));
    const mixed = await guests.innerText();
    check(
      `сутки с тремя счётами: видны с утра, сходятся ${/Пульт\s\S+\s\S+/.exec(mixed)?.[0] ?? ""}`,
      (await sums(page)) &&
        mixed.includes("Пульт с 14:00") &&
        mixed.includes("Неизвестно") &&
        mixed.includes("накануне"),
    );
    await shot(page, "day-mixed-light");
    await press(page, "30 дней");
    await page.waitForFunction(() => document.querySelector("#since h2")!.textContent!.startsWith("С "));
    check(
      "30 дней: старые и новые дни в одной сумме",
      (await sums(page)) && /за 29 дней[^]*Пульт с \d+ \S+/.test(await guests.innerText()),
    );

    // Дни, о которых знаем не всё
    await page.goto(`${base}/admin#${dateOf(day(DOWN))}`);
    await page.locator("#void:visible").waitFor();
    check(
      "сервер лежал: данных нет, нулей тоже",
      (await page.locator("#void").innerText()).includes("не работал") && !(await page.locator("#scope").isVisible()),
    );
    await page.goto(`${base}/admin#2020-01-01`);
    await page.waitForFunction(() => document.querySelector("#void")!.textContent!.includes("Статистика есть с"));
    await shot(page, "day-before-light");
    await page.goto(`${base}/admin#${dateOf(day(OLD))}`);
    await on(page, day(OLD));
    check(
      "часов уже нет: итоги на месте, пустых графиков нет",
      (await first(page)) === "61" &&
        (await page.locator("#since").innerText()).includes("только итоги") &&
        (await page.locator("#scope .plot:visible").count()) === 0,
    );
    await shot(page, "day-old-light");
    for (const bad of ["#2099-01-01", "#2026-02-31", "#%E0%A4%A", "#<b>"]) {
      await page.goto(`${base}/admin${bad}`);
      await page.reload();
      await on(page, today);
      check(`адрес ${bad}: сегодня`, (await title(page)).startsWith("Сегодня") && !page.url().includes("2099"));
    }

    // Ссылка, которую завели сегодня, вчера ещё не жила. Новая меняет и посылки о вчерашних сутках
    await told;
    await page.goto(`${base}/admin#${dateOf(day(1))}`);
    await on(page, day(1));
    await page.getByText("Новая ссылка").click();
    await page.locator("#from").fill("Дзен");
    await press(page, "Сделать ссылку");
    await page.getByText("Заведены позже").waitFor();
    await page.reload();
    await page.getByText("Заведены позже").waitFor();
    check("новая ссылка в прошлых сутках стоит отдельно и после обновления", true);
    await page.context().close();
  };
  // Свой период у «Гостей»: кнопки, поле, мышь и палец. Браузер живёт во Владивостоке, а время на странице московское
  const guests = (query: string) => fetch(`${base}/admin/guests?${query}`, { headers: { Cookie: cookie } });
  const card = async (query: string) => (await (await guests(query)).json()) as GuestCard;
  const msk = (at: number, how: Intl.DateTimeFormatOptions) =>
    new Date(at).toLocaleString("ru", { timeZone: "Europe/Moscow", ...how });
  const stamp = (at: number) =>
    `${msk(at, { day: "numeric", month: "short" })}, ${msk(at, { hour: "2-digit", minute: "2-digit" })}`;
  const about = (page: Page) => page.locator("#guests-head").getAttribute("data-when");
  const tap = (page: Page, name: string) => page.locator("#guests").getByRole("button", { name, exact: true }).click();
  /** Ждём, пока карточка ответит на этот вопрос, и сверяем её с ответом сервера */
  const shows = async (page: Page, what: string, query: string) => {
    const d = await card(query);
    const till = d.view.past ? "" : " – сейчас";
    const good = await page
      .waitForFunction(
        ([n, from, till]) =>
          document.querySelector("#guests-sum .total b")!.textContent === n &&
          document.querySelector<HTMLElement>("#guests-head")!.dataset.when!.startsWith(from!) &&
          document.querySelector<HTMLElement>("#guests-head")!.dataset.when!.endsWith(till!) &&
          !document.querySelector("#guests.old"),
        [text(d.people.guests), stamp(d.view.from), till],
      )
      .then(
        () => true,
        () => false,
      );
    const list = await bills(page, "#guests-sum");
    const few = d.starts.length <= 48; // таблица для чтения вслух длиннее не бывает
    const [come] = (await columns(page)).split(",");
    const step = await page.locator('#guests-steps [aria-pressed="true"]').getAttribute("data-step");
    check(
      `${what}: ${await about(page)}, гостей ${text(d.people.guests)}, столбиков ${d.starts.length}`,
      good && adds(list) && (!few || Number(come) === d.people.guests) && Number(step) === d.step,
    );
    return d;
  };
  // График спрашивает сервер через 250 мс после жеста. На занятой странице таймер может сработать позже. Прежний вопрос не в
  // счёт: карточка со своим периодом сама повторяет его раз в десять секунд
  const requested = async (asked: string[], n: number) => {
    const fresh = () => asked.slice(n).some((x) => x !== asked[n - 1]);
    for (const end = Date.now() + 10_000; !fresh() && Date.now() < end;) await wait(25);
    return fresh();
  };
  /** Протянуть график карточки на столько столбиков, когда их видно of. axis: взялись за шкалу. В ответе, спросила ли карточка
   *  сервер ровно один раз и только когда отпустили */
  const pull = async (
    page: Page,
    card: string,
    asked: string[],
    bars: number,
    of: number,
    axis = false,
    rest = 500,
  ) => {
    const plot = page.locator(`#${card}-plot .plot`);
    await plot.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const box = (await plot.boundingBox())!;
    const [x, y] = [box.x + box.width * (bars > 0 ? 0.3 : 0.7), box.y + (axis ? box.height - 10 : box.height / 3)];
    const n = asked.length;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + ((await field(plot)) * bars) / of, y, { steps: 40 });
    await page.waitForTimeout(300);
    const early = asked.length > n; // пока держат, не спрашиваем
    await page.mouse.up();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(rest);
    const fresh = rest !== 500 || (await requested(asked, n));
    return !early && fresh && asked.length === n + 1;
  };
  /** Обновить вкладку, которая помнит у этих карточек такой период. Пишем, когда страница уже уходит: раньше нельзя, с каждой
   *  посылкой живой связи карточка без своего периода стирает его из памяти */
  const comeback = async (page: Page, names: string[], from: number, to: number) => {
    await page.evaluate(
      ({ names, period }) =>
        addEventListener("pagehide", () => {
          for (const x of names) sessionStorage.setItem(x, JSON.stringify({ span: "day", period, step: null }));
        }),
      { names, period: { from, to } },
    );
    await page.reload();
  };
  // «Зрители» и «Студия»: поведение то же, что у «Гостей», поэтому здесь только то, что у каждой своё
  const NAMES = ["guests", "ways", "studio"] as const;
  type Name = "ways" | "studio";
  const head = (page: Page, name: string) => page.locator(`#${name}-head`).getAttribute("data-when");
  /** Главное число карточки, и по таблице для чтения вслух */
  const main = (page: Page, name: Name) =>
    page.evaluate((name) => {
      const n = (e: Element | null) => Number((e?.textContent ?? "").split("→")[0]!.replace(/\D/g, ""));
      const rows = [...document.querySelectorAll(`#${name} .aloud tr:not(.ahead)`)]
        .slice(1)
        .map((tr) => n(tr.children[1]!));
      return name === "ways"
        ? [n(document.querySelector("#ways-sum .on td")), rows.reduce((a, b) => a + b, 0), rows.length]
        : [n(document.querySelectorAll("#studio-sum .stat b")[1]!), Math.max(...rows), rows.length];
    }, name) as Promise<[number, number, number]>;
  const agree = async (page: Page, name: Name, what: string, query: string) => {
    const d = (await (await fetch(`${base}/admin/${name}?${query}`, { headers: { Cookie: cookie } })).json()) as
      | WayCard
      | StudioCard;
    const want = "kinds" in d ? d.kinds.tv[2]! + d.kinds.pc[2]! + d.kinds.phone[2]! : d.crowd;
    const whole = d.view.past && d.view.from === dayOf(d.view.from) && d.view.to - d.view.from === DAY;
    const good = await page
      .waitForFunction(
        ([name, from, till]) => {
          const when = document.getElementById(`${name}-head`)!.dataset.when!;
          return when.startsWith(from!) && when.endsWith(till!) && !document.querySelector(`#${name}.old`);
        },
        [
          name,
          whole ? `Сутки с ${stamp(d.view.from).split(",")[0]}` : stamp(d.view.from),
          d.view.past ? "" : " – сейчас",
        ],
      )
      .then(
        () => true,
        () => false,
      );
    const [top, sum, rows] = await main(page, name);
    check(
      `${name}, ${what}: ${await head(page, name)}, число ${top}, по столбикам ${sum}, их ${d.starts.length}`,
      good && top === want && (rows < d.starts.length || sum === want), // вслух читаем не больше сорока восьми
    );
    return d;
  };
  const pair = async (width: number, scheme: "light" | "dark") => {
    const junk = await Promise.all(
      [
        "ways?last=0",
        "ways?last=20&step=900000",
        "ways/tape?step=900000",
        "studio?from=5&to=4",
        "studio?",
        "studio/tape",
      ].map(async (x) => (await fetch(`${base}/admin/${x}`, { headers: { Cookie: cookie } })).status),
    );
    check(
      `мусор у «Зрителей» и «Студии»: ${junk.join(" ")}`,
      junk.every((x) => x === 400),
    );
    const page = await open(width, scheme, "", "Asia/Vladivostok");
    const asked: Record<string, string[]> = { guests: [], ways: [], studio: [] };
    page.on("request", (r) => {
      const [, name, query] = /\/admin\/(guests|ways|studio)\?(.*)/.exec(r.url()) ?? [];
      if (name) asked[name]!.push(query!);
    });
    const count = () => NAMES.map((x) => asked[x]!.length).join();
    const button = (name: Name, text: string) =>
      page.locator(`#${name}`).getByRole("button", { name: text, exact: true });
    const fold = (name: Name, on: boolean) =>
      page.locator(`#f-${name}`).evaluate((e: HTMLDetailsElement, on) => {
        if (e.open !== on) e.querySelector("summary")!.click();
      }, on);
    for (const x of ["ways", "studio"] as const) await fold(x, true);
    await page.waitForFunction(
      () => document.querySelector("#ways .aloud tr") && document.querySelector("#studio .aloud tr"),
    );
    const usual = [await main(page, "ways"), await main(page, "studio")].join();
    const ahead = (await page.locator("#ways-sum .ahead").innerText()).replace(/\s+/g, " ");
    const hours = (await page.locator("#ways .aloud tr.ahead").allInnerTexts()).filter((x) => /прогноз.*≈.*≈/s.test(x));
    check(
      `зрители: ${ahead}, часов впереди ${hours.length}, 15 минут здесь нет`,
      /сегодня к 6:00 ≈ \d/.test(ahead) &&
        hours.length === 24 - (Math.floor((Date.now() - today) / HOUR) + 1) &&
        !(await button("ways", "15м").count()),
    );
    check(`обычный вид ни у кого не спрашивает: ${count()}`, count() === "0,0,0");
    await shot(page, `cards-today-${scheme}`);

    // Последние часы, у каждой карточки свои
    await page.locator("#ways-last").fill("20");
    await page.keyboard.press("Enter");
    await agree(page, "ways", "20 часов", "last=20");
    check(
      `остальные две карточки остались на сегодня: ${count()}`,
      count() === "0,1,0" && !(await head(page, "studio")) && !(await head(page, "guests")),
    );
    await button("studio", "3д").click();
    await agree(page, "studio", "3 дня", "last=72");
    await button("studio", "4ч").click();
    const four = (await agree(page, "studio", "3 дня по 4 часа", `last=72&step=${4 * HOUR}`)) as StudioCard;
    check("прогноз мест по 4 часа есть", !!four.forecast?.bars.length);
    await button("studio", "6ч").click();
    const six = (await agree(page, "studio", "6 часов", "last=6")) as StudioCard;
    check(
      "6 часов по 15 минут, прогноза на них нет",
      six.step === 15 * MINUTE && !(await page.locator("#studio .aloud tr.ahead").count()),
    );
    await button("ways", "4ч").click();
    await agree(page, "ways", "20 часов по 4 часа", `last=20&step=${4 * HOUR}`);
    await shot(page, `cards-own-${scheme}`);

    // Мышь: сдвинули и растянули
    await button("ways", "24ч").click();
    await agree(page, "ways", "24 часа", "last=24");
    check("потянули «Зрителей»: один запрос, когда отпустили", await pull(page, "ways", asked.ways!, 5, 24));
    const moved = await agree(page, "ways", "сдвинули", asked.ways!.at(-1)!);
    check("длина прежняя, и это уже прошлое", moved.view.to - moved.view.from === DAY && moved.view.past);
    // Срок кончился внутри идущего деления: столбик обрезан, но за ним есть куда тянуть, и график не застрянет в прошлом
    await button("ways", "24ч").click();
    await agree(page, "ways", "снова 24 часа", "last=24");
    await pull(page, "ways", asked.ways!, 1, 24);
    const past = asked.ways!.at(-1)!;
    await button("ways", "4ч").click();
    const cut = await agree(page, "ways", "то же по 4 часа", past.replace(/step=\d+/, `step=${4 * HOUR}`));
    await pull(page, "ways", asked.ways!, -2, cut.starts.length);
    const back = await agree(page, "ways", "потянули обратно", asked.ways!.at(-1)!);
    check(`из прошлого вернулись к «сейчас»: ${asked.ways!.at(-1)}`, cut.view.past && !back.view.past);
    await button("ways", "24ч").click();
    await agree(page, "ways", "и ещё раз 24 часа", "last=24");
    await pull(page, "ways", asked.ways!, 5, 24);
    await button("studio", "12ч").click();
    await agree(page, "studio", "12 часов", "last=12");
    await pull(page, "studio", asked.studio!, 4, 12, true);
    const wide = await agree(page, "studio", "шкалу растянули", asked.studio!.at(-1)!);
    check(`видно часов ${wide.starts.length}`, wide.starts.length > 12 && !wide.view.past);

    // Обновили вкладку: у каждой свой срок
    const kept = [await head(page, "ways"), await head(page, "studio")].join("; ");
    await page.reload();
    await page.locator("#desk").waitFor();
    await agree(page, "ways", "после обновления", asked.ways!.at(-1)!);
    await agree(page, "studio", "после обновления", asked.studio!.at(-1)!);
    check("сроки прежние", [await head(page, "ways"), await head(page, "studio")].join("; ") === kept);

    // Свёрнутая не спрашивает, а в строке число за свой период. Раскрыли: спросила сразу
    const line = page.locator("#f-ways .key");
    const own = (await main(page, "ways"))[0];
    await fold("ways", false);
    const quiet = asked.ways!.length;
    // Срок вышел у обеих, спрашивают их вместе. «Студия» спросила: значит, повод был и у свёрнутой
    await skip(page, 11_000);
    const beside = asked.studio!.length;
    await reach(
      "раскрытая «Студия» спросила снова",
      () => asked.studio!.length,
      (n) => n > beside,
      22_000,
    );
    await page.waitForTimeout(300);
    check(
      `свёрнутая молчит, в строке ${await line.innerText()}`,
      asked.ways!.length === quiet &&
        (await line.innerText()) === text(own) &&
        (await head(page, "ways")) === kept.split(";")[0],
    );
    await fold("ways", true);
    await page.waitForTimeout(300);
    check("раскрыли: спросила один раз", asked.ways!.length === quiet + 1);
    await agree(page, "ways", "снова раскрыта", asked.ways!.at(-1)!);
    // Свернули, пока ответ в пути: ленту свёрнутой не берём. И сразу раскрыли: числа всё равно свежие
    let tapes = 0;
    page.on("request", (r) => void (tapes += Number(r.url().includes("/admin/ways/tape"))));
    const query = asked.ways!.at(-1)!;
    await page.route("**/admin/ways?*", async (r) => (await wait(400), r.continue()));
    await button("ways", "4ч").click();
    await fold("ways", false);
    await page.waitForTimeout(900);
    const folded = [asked.ways!.length, tapes];
    await fold("ways", true);
    await page.waitForTimeout(900);
    check(
      `свернули в пути: лент ${folded[1]}, раскрыли сразу: ещё запросов ${asked.ways!.length - folded[0]!}`,
      !folded[1] && asked.ways!.length === folded[0]! + 1,
    );
    await page.unroute("**/admin/ways?*");
    await button("ways", "1ч").click();
    await agree(page, "ways", "снова по часам", query);
    const calls = asked.ways!.length;
    await fold("ways", false);
    await page.reload();
    await page.locator("#desk").waitFor();
    await page.waitForTimeout(500);
    check(
      `обновили со свёрнутой: ${await line.innerText()}, ${await head(page, "ways")}`,
      (await line.innerText()) === "…" &&
        (await head(page, "ways")) === kept.split(";")[0] &&
        asked.ways!.length === calls,
    );
    await fold("ways", true);
    await agree(page, "ways", "раскрыли после обновления", asked.ways!.at(-1)!);

    // «Сбросить» только свою, верхняя кнопка все
    await button("studio", "Сбросить").click();
    await page.waitForFunction(() => !document.querySelector<HTMLElement>("#studio-head")!.dataset.when);
    check("сбросили «Студию», «Зрители» на месте", (await head(page, "ways")) === kept.split(";")[0]);
    await button("studio", "24ч").click();
    await tap(page, "12ч");
    await agree(page, "studio", "24 часа", "last=24");
    await shows(page, "и свой у «Гостей»", "last=12");
    await press(page, "Вчера");
    await on(page, day(1));
    const heads = await Promise.all(NAMES.map((x) => head(page, x)));
    const yesterday = await ask(dateOf(day(1)));
    check(
      `верхняя кнопка сбросила все три: ${heads.join("; ")}`,
      heads.every((x) => x === msk(day(1), { day: "numeric", month: "short" })) &&
        (await main(page, "ways"))[0] === sum("way:on:%", 1) &&
        (await main(page, "studio"))[0] === yesterday.studio.crowd,
    );
    await press(page, "Сегодня");
    await on(page, today);
    check("и сегодня числа прежние", [await main(page, "ways"), await main(page, "studio")].join() === usual);

    // Пустые часы: сервер в те сутки лежал. Карточки раскрыты и дают вернуться
    await comeback(page, ["ways", "studio"], day(DOWN), day(DOWN - 1));
    await page.locator("#desk").waitFor();
    const zero = [];
    for (const x of ["ways", "studio"] as const) {
      await agree(page, x, "сервер лежал", `from=${day(DOWN)}&to=${day(DOWN - 1)}`);
      zero.push((await main(page, x))[0], await page.locator(`#f-${x}`).evaluate((e: HTMLDetailsElement) => e.open));
      await button(x, "Сбросить").click();
      await page.waitForFunction((x) => !document.querySelector<HTMLElement>(`#${x}-head`)!.dataset.when, x);
    }
    check(`пустой период карточку не захлопнул: ${zero.join()}`, zero.join() === "0,true,0,true");
    await page.context().close();
  };
  /** «Гости» на своей странице: о чём она спрашивала сервер, как тянуть её график и сколько на нём столбиков */
  const lone = async (hash = "") => {
    const page = await open(1440, "light", hash, "Asia/Vladivostok");
    const asked: string[] = [];
    page.on("request", (r) => r.url().includes("/admin/guests?") && asked.push(r.url().split("?")[1]!));
    return {
      page,
      asked,
      plot: page.locator("#guests-plot .plot"),
      drag: (bars: number, of: number, axis = false, rest = 500) => pull(page, "guests", asked, bars, of, axis, rest),
      lines: async () => (await page.locator("#guests-plot .aloud tr").count()) - 1,
    };
  };
  /** Прогноз, кнопки и поле */
  const ranges = async () => {
    const answers = await Promise.all(
      [
        "last=0",
        "last=961",
        "last=abc",
        "from=x",
        "from=5&to=4",
        "last=20&step=1",
        "last=20&span=day",
        "span=",
        "",
      ].map(async (q) => (await guests(q)).status),
    );
    check(
      `мусор вместо периода: ${answers.join(" ")}`,
      answers.every((x) => x === 400),
    );
    const { headers } = await guests("last=20");
    check("ответ не кешируется и закрыт от поиска", headers.get("cache-control") === "no-store" && !!headers.get("x-robots-tag")); // prettier-ignore

    const { page, asked } = await lone();
    /** Когда сутки кончаются прямо сейчас, часы проверки и страницы могут разойтись на час */
    const passed = Math.floor((Date.now() - today) / HOUR) + 1;

    // Прогноз на сегодня
    const plain = await card("span=day");
    const total = (await page.locator("#guests-sum .total").innerText()).replace(/\s+/g, " ");
    const rows = await page.locator("#guests-plot .aloud tr.ahead").allInnerTexts();
    check(
      `прогноз на сутки: ${total}, часов впереди ${rows.length}`,
      /сегодня к 6:00 ≈ \d/.test(total) && rows.length === 24 - passed && rows.every((x) => /прогноз.*≈/s.test(x)),
    );
    await page.locator("#guests-plot .plot").focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowRight");
    const going = await readout(page, "#guests-plot");
    await page.keyboard.press("ArrowRight");
    const next = await readout(page, "#guests-plot");
    const [likely] = plain.forecast!.bars[0]!;
    check(
      `стрелки доходят до прогноза: ${going.time}, ${going.nums.join(" ")}, потом ${next.time}, ${next.nums.join(" ")}`,
      going.time.endsWith("ещё идёт") &&
        going.nums[0]!.includes("≈") === likely > plain.guests.at(-1)! &&
        (passed === 24 || (next.time.endsWith("прогноз") && next.nums.every((x) => x.startsWith("≈")))),
    );
    if (passed < 24) {
      await page.mouse.move(...(await column(page, passed, 24)));
      await page.waitForTimeout(100);
      const over = await readout(page, "#guests-plot");
      check(`и мышь тоже: ${over.time}`, over.time === next.time);
    }
    await page.mouse.move(0, 0);
    await page.locator("#guests-plot .plot").blur();
    await shot(page, "guests-today-light");
    // Занятые места до утра: пунктиром дальше настоящей линии
    await page.locator("#f-studio").evaluate((e: HTMLDetailsElement) => (e.open = true));
    await page.waitForFunction(() => document.querySelector("#studio .aloud tr"));
    const seats = await page.locator("#studio .aloud tr.ahead").allInnerTexts();
    check(
      `прогноз занятых мест, часов впереди ${seats.length}`,
      seats.length === 24 - passed && seats.every((x) => /прогноз.*≈/s.test(x)),
    );
    check(`обычный вид живёт на общих числах, отдельно не спрашивает: ${asked.join(" ")}`, !asked.length);

    // Кнопки и поле
    await tap(page, "24ч");
    await shows(page, "24 часа", "last=24");
    await page.locator("#guests-last").fill("20");
    await page.keyboard.press("Enter");
    const twenty = await shows(page, "поле «Последние 20 ч»", "last=20");
    check(
      `подпись у числа и один запрос на нажатие: ${asked.join(" ")}`,
      (await page.locator("#guests-sum .total").innerText()).includes("за 20 часов") &&
        !(await page.locator("#guests-sum .total").innerText()).includes("накануне") &&
        twenty.starts.length === 20 &&
        asked.join() === "last=24,last=20",
    );
    await shot(page, "guests-last-light");
    for (const [name, step] of [
      ["4ч", 4 * HOUR],
      ["15м", 15 * MINUTE],
    ] as const) {
      await tap(page, name);
      const d = await shows(page, `20 часов по ${name}`, `last=20&step=${step}`);
      check(`${name}: число то же`, d.people.guests === twenty.people.guests);
    }
    await tap(page, "6ч");
    const six = await shows(page, "6 часов, деление страница не помнит", "last=6");
    check("6 часов сами по 15 минут, прогноза на них нет", six.step === 15 * MINUTE && !(await page.locator("#guests-plot tr.ahead").count())); // prettier-ignore
    await page.locator("#guests-last").fill("5000");
    await page.keyboard.press("Enter");
    check(
      "5000 часов: объяснили, период прежний",
      (await page.locator("#guests-note").innerText()) === "От 1 до 960 часов" &&
        (await about(page))!.endsWith("сейчас"),
    );

    await press(page, "Вчера");
    await on(page, day(1));
    const still = asked.length;
    await page.waitForTimeout(1500);
    check(
      "верхняя кнопка сбросила свой период, лишних запросов больше нет",
      (await first(page)) === came(1) &&
        (await about(page)) === msk(day(1), { day: "numeric", month: "short" }) &&
        asked.length === still,
    );
    await page.context().close();
  };
  /** Свой период поверх вчерашних суток, и всё мышью */
  const dragged = async () => {
    const { page, asked, plot, drag, lines } = await lone(`#${dateOf(day(1))}`);
    await on(page, day(1));
    await tap(page, "3д");
    await shows(page, "3 дня поверх вчерашних суток", "last=72");
    check("остальные разделы остались на вчера", (await title(page)).startsWith("Вчера"));
    await page.locator("#back").click();
    await on(page, day(2));
    check("стрелка тоже сбрасывает", (await first(page)) === came(2));

    // Мышью, как в TradingView: график тянут, шкалу под ним растягивают
    check("потянули сутки вправо на пять часов: один запрос, когда отпустили", await drag(5, 24));
    const pan = await shows(page, "график утащили в прошлое", asked.at(-1)!);
    check(
      `длина та же, границы ровно по часам: ${await about(page)}`,
      pan.view.from === day(2) - 5 * HOUR && pan.view.to === day(1) - 5 * HOUR && (await lines()) === 24,
    );
    await drag(-12, 24);
    await shows(page, "и обратно, дальше начала суток", asked.at(-1)!);
    await tap(page, "Сбросить");
    await drag(10, 24, true);
    const wide = await shows(page, "шкалу потянули вправо: видно больше", asked.at(-1)!);
    check(
      `правый край на месте, часов ${wide.starts.length}`,
      wide.view.to === day(1) && wide.starts.length > 28 && (await lines()) === Math.min(48, wide.starts.length),
    );
    await shot(page, "guests-own-light");
    await drag(-8, 24, true);
    const close = await shows(page, "шкалу потянули влево: видно меньше", asked.at(-1)!);
    check(`часов ${close.starts.length}`, close.starts.length < wide.starts.length && close.step === HOUR);
    const kept2 = await about(page);
    await page.reload();
    await page.locator("#desk").waitFor();
    await shows(page, "период и деление пережили обновление", asked.at(-1)!);
    check("и подпись прежняя", (await about(page)) === kept2);
    await plot.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const box = (await plot.boundingBox())!;
    await page.mouse.dblclick(box.x + 300, box.y + box.height - 10);
    await page.waitForTimeout(400);
    check(
      "дважды по шкале: обычный вид",
      (await first(page)) === came(2) && !(await page.locator("#guests-reset").isVisible()),
    );
    await page.reload();
    await page.locator("#guests-sum .total").waitFor();
    check("сброшенный период после обновления не вернулся", (await first(page)) === came(2));
    await page.context().close();
  };
  /** 7 дней, колесо и сдвиг на столбик */
  const shifted = async () => {
    const { page, asked, drag, lines } = await lone();
    // Сутки: сблизили шкалой, взяли деление мельче
    const week = async () => {
      await press(page, "7 дней");
      await page.waitForFunction(() => document.querySelectorAll("#guests-plot .aloud tr").length === 8);
    };
    await week();
    const barred = await page.locator("#guests-steps :disabled").allInnerTexts();
    check(`7 дней: недоступно ${barred.join()}`, barred.join() === "15м");
    await drag(-3, 7, true);
    const few = await shows(page, "7 дней сблизили шкалой", asked.at(-1)!);
    check(`суток ${few.starts.length}`, few.step === DAY && few.starts.length < 7 && !few.view.past);
    await tap(page, "4ч");
    const fine = await shows(page, "тот же период по 4 часа", `from=${few.view.from}&step=${4 * HOUR}`);
    check("число от деления не зависит", fine.people.guests === few.people.guests);
    await week();
    // Колесо листает страницу, пока по графику не нажали
    const spot = await column(page, 3, 7);
    const top = () => page.evaluate(() => scrollY);
    const was = await top();
    await page.mouse.move(...spot);
    await page.mouse.wheel(0, -60);
    await page.waitForTimeout(500);
    check("колесо над графиком листает страницу", (await top()) < was && (await about(page)) === "");
    await page.mouse.click(...(await column(page, 5, 7)));
    await on(page, day(1));
    check("короткий щелчок открывает сутки, как раньше", (await first(page)) === came(1));
    await press(page, "Сегодня");
    await on(page, today);

    // Крайние столбики обрезаны границами периода, а длину сдвиг не меняет
    for (const [hours, name] of [
      [20, "4ч"],
      [30, "1д"],
      [6, "15м"],
    ] as const) {
      await page.locator("#guests-last").fill(String(hours));
      await page.keyboard.press("Enter");
      await shows(page, `${hours} часов перед сдвигом`, `last=${hours}`);
      if (name !== "15м") await tap(page, name);
      await page.waitForTimeout(300);
      await drag(1, await lines());
      const d = await shows(page, `${hours} часов по ${name}, сдвиг на столбик`, asked.at(-1)!);
      check(`длина прежняя: ${(d.view.to - d.view.from) / HOUR} ч, и это уже прошлое`, d.view.to - d.view.from === hours * HOUR && d.view.past); // prettier-ignore
    }
    await page.context().close();
  };
  /** Спешка, один столбик, опоздавший ответ и сбой */
  const hurried = async () => {
    const { page, asked, plot, drag, lines } = await lone();
    const hour = Math.floor(now / HOUR) * HOUR;
    const edgesOne = async (name: string) => {
      const { rows, same } = await posts(page, "#guests-plot");
      check(`${name}: на холсте он один`, rows === 1 && same);
    };
    // Отпустили график и тут же выбрали другое: жест больше ничего не значит. Спешит сама страница, через 60 мс: пока нажатие
    // шло бы отсюда, проходило больше 250 мс, и график успевал честно досчитать жест
    const hasty = async (name: string, button: Locator, want: string) => {
      await tap(page, "24ч");
      await page.waitForFunction(() => !document.querySelector("#guests.old"));
      const n = asked.length;
      await button.evaluate((e: HTMLElement) =>
        addEventListener("pointerup", () => setTimeout(() => e.click(), 60), { once: true }),
      );
      await drag(5, 24, false, 60);
      // Лишний запрос ушёл бы за это время. Считает его тоже страница: её таймеры идут по порядку, как бы она ни отстала
      await page.evaluate(() => new Promise((ok) => setTimeout(ok, 700)));
      if (want) await requested(asked, n);
      const got = asked.slice(n).join(" ");
      check(`потянули и сразу «${name}»: спросили «${got}», столбиков ${await lines()}`, got === want);
    };
    const own = (name: string) => page.locator("#guests").getByRole("button", { name, exact: true });
    await hasty("12ч", own("12ч"), "last=12");
    await shows(page, "и видно 12 часов", "last=12");
    await hasty("Сбросить", own("Сбросить"), "");
    check("и видно сегодня", (await about(page)) === "" && (await lines()) === 24);
    await hasty("Вчера", page.getByRole("button", { name: "Вчера", exact: true }), "");
    await on(page, day(1));
    check("и видно вчера", (await first(page)) === came(1) && (await lines()) === 24);
    await press(page, "Сегодня");
    await on(page, today);

    // Ушли в другую вкладку с нажатой кнопкой, и отпустили уже там: график всё равно досчитал
    await plot.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const grip = await column(page, 6, 24);
    const held = asked.length;
    await page.mouse.move(...grip);
    await page.mouse.down();
    await page.mouse.move(grip[0] + (await field(plot)) / 6, grip[1], { steps: 20 });
    await page.evaluate(() => dispatchEvent(new Event("blur")));
    await page.waitForTimeout(500);
    const over = await requested(asked, held);
    check("отпустили не над страницей: жест закончился сам", over && asked.length === held + 1);
    await page.mouse.up();
    await page.mouse.move(0, 0);

    // Период в один столбик: виден он один, без соседа, и число его же. Час берём тот, где гости есть и у соседа
    let busy = 0;
    for (let ago = 3; !busy && ago < 12; ago++) {
      const { starts, guests: come } = await card(`span=${dateOf(day(ago))}`);
      busy = starts[come.findIndex((n, i) => i > 0 && !!n && !!come[i - 1])] ?? 0;
    }
    await comeback(page, ["guests"], busy, busy + HOUR);
    await page.locator("#desk").waitFor();
    const single = await shows(page, "один час", `from=${busy}&to=${busy + HOUR}`);
    await edgesOne("один столбик");
    await plot.hover(); // подъехала лента, соседи появились, но за краем
    await page.waitForTimeout(500);
    await edgesOne("он же посреди ленты");
    check(`столбик и число это ${single.people.guests}`, single.starts.length === 1 && single.people.guests > 0);
    await tap(page, "Сбросить");

    // Долгий ответ на прежний выбор новому не мешает, сбой повторяется сам
    let fails = 1;
    await page.route("**/admin/guests?*", async (r) => {
      const url = r.request().url();
      if (url.includes("last=24")) await wait(1200);
      await (url.includes("last=72") && fails-- > 0 ? r.fulfill({ status: 503 }) : r.continue()).catch(() => {});
    });
    await tap(page, "24ч");
    await tap(page, "12ч");
    await shows(page, "нажали 24 и сразу 12", "last=12");
    await page.waitForTimeout(1500);
    const kept = await about(page);
    check(`опоздавший ответ ничего не изменил: ${kept}`, kept === `${stamp(hour - 11 * HOUR)} – сейчас` || now < Date.now() - HOUR); // prettier-ignore
    const before = await first(page);
    await tap(page, "3д"); // первый запрос сорвётся
    await page.waitForTimeout(500);
    check(
      "сбой: прежние числа стоят",
      (await first(page)) === before && (await page.locator("#guests.old").count()) === 1,
    );
    await shows(page, "и карточка собралась сама", "last=72");
    await page.context().close();
  };
  const small = async (width: number, scheme: "light" | "dark") => {
    const phone = await open(width, scheme, "", "Asia/Vladivostok");
    await shot(phone, `guests-today-${scheme}`);
    const asked: string[] = [];
    phone.on("request", (r) => r.url().includes("/admin/guests?") && asked.push(r.url().split("?")[1]!));
    await phone.locator("#guests-last").fill("20");
    await phone.keyboard.press("Enter");
    for (const x of ["ways", "studio"] as const) {
      await phone.locator(`#f-${x} > summary`).tap();
      await phone.locator(`#${x}-last`).fill("20");
      await phone.keyboard.press("Enter");
      await agree(phone, x, `${width} ${scheme}: 20 часов`, "last=20");
    }
    const twenty = await shows(phone, `${width} ${scheme}: 20 часов`, "last=20");
    await shot(phone, `guests-last-${scheme}`);
    await phone.locator("section.card", { has: phone.locator("#guests") }).screenshot({
      path: `${shots}/guests-card-${width}-${scheme}.png`,
    });
    if (width === 390) {
      const plot = phone.locator("#guests-plot .plot");
      const free = await swipe(phone, phone.locator("#now"));
      const moved = await swipe(phone, plot);
      check(
        `${width} ${scheme}: палец вверх листает страницу: ${Math.round(moved)} и ${Math.round(free)}, период прежний`,
        moved > free * 0.8 && (await phone.locator("#guests-sum .total").innerText()).includes("за 20 часов"),
      );
      for (const x of ["ways", "studio"]) {
        const far = await swipe(phone, phone.locator(`#${x}-plot .plot`));
        check(`${width} ${scheme}: и по графику «${x}»: ${Math.round(far)}`, far > free * 0.8);
      }
      // Вбок тянет график, а по шкале растягивает
      const side = async (by: number, axis: boolean) => {
        await plot.evaluate((e) => e.scrollIntoView({ block: "center" }));
        const { x, y, height } = (await plot.boundingBox())!;
        const spots = [0];
        for (let far = 20; far <= Math.abs(by); far += 10) spots.push(far * Math.sign(by));
        const n = asked.length;
        await finger(
          phone,
          spots.map((far) => ({ x: x + 150 + far, y: y + (axis ? height - 10 : 80) })),
        );
        await requested(asked, n); // после пальца график ещё катится
      };
      await side(90, false);
      const pan = await shows(phone, `${width} ${scheme}: пальцем вбок`, asked.at(-1)!);
      await side(-60, true);
      const close = await shows(phone, `${width} ${scheme}: пальцем по шкале`, asked.at(-1)!);
      check(
        `${width} ${scheme}: сдвинулся, потом сблизился: ${pan.starts.length} и ${close.starts.length} часов`,
        pan.view.from < twenty.view.from && close.starts.length < pan.starts.length,
      );
    }
    if (width === 390 && scheme === "light") await blank(phone);
    await phone.context().close();
  };
  /** Песен за срок не было, на графике пауз ни одного числа. Палец и стрелки его не роняют (29 декабря: «Value is null») */
  const blank = async (phone: Page) => {
    const errors: string[] = [];
    phone.on("pageerror", (e) => errors.push(e.message));
    await phone.route(/\/admin\/gaps(\/tape)?\?/, async (r) => {
      const d = (await (await r.fetch()).json()) as { usual: unknown[]; worst: unknown[] };
      await r.fulfill({ json: { ...d, usual: d.usual.map(() => null), worst: d.worst.map(() => null) } });
    });
    await phone.locator("#gaps-range").getByRole("button", { name: "24ч", exact: true }).tap();
    await phone.locator("#gaps-plot .blank").waitFor();
    await phone.touchscreen.tap(...(await column(phone, 12, 24, "#gaps-plot")));
    const time = phone.locator("#gaps-plot .readout time");
    const last = await time.innerText();
    await phone.locator("#gaps-plot .plot").focus();
    for (let i = 0; i < 3; i++) await phone.keyboard.press("ArrowLeft");
    const chosen = await time.innerText();
    check(
      `пустой график под пальцем и стрелками: с «${last}» на «${chosen}» ${errors.join("; ")}`,
      !errors.length && chosen !== last,
    );
  };
  // Телефоны, обе темы
  const other = async (width: number, scheme: "light" | "dark") => {
    const phone = await open(width, scheme, `#${dateOf(day(1))}`);
    await on(phone, day(1));
    await shot(phone, `day-full-${scheme}`);
    await shot(phone, `day-full-${scheme}-top`, false);
    await edges(phone, "#guests-plot", `сутки по часам ${scheme}`);
    if (width < 500) {
      await phone.locator("#back").tap();
      await on(phone, day(2));
      await phone.locator("#back").tap();
      await on(phone, day(QUIET));
      await shot(phone, `day-quiet-${scheme}`);
      await phone.getByRole("button", { name: "30 дней" }).tap();
      await phone.waitForFunction(() => document.querySelector("#since h2")!.textContent!.startsWith("С "));
      await shot(phone, `month-${scheme}`);
      await phone.touchscreen.tap(...(await column(phone, 29 - 7, 30)));
      await on(phone, day(7));
      check(`${width} ${scheme}: столбик под пальцем открыл сутки`, (await first(phone)) === came(7));
    }
    await phone.context().close();
  };
  /** Пальцем по краям столбиков */
  const tapped = async (name: string, of: number) => {
    const phone = await open(390, "dark");
    await phone.getByRole("button", { name }).tap();
    await opens(phone, name, of);
    await phone.context().close();
  };
  const talk = live();
  // Сначала самые долгие. Сервер держит не больше двадцати живых связей хозяина
  await Promise.all([
    talk,
    crew(8, [
      () => pair(1280, "light"),
      hurried,
      () => small(390, "light"),
      () => small(390, "dark"),
      dragged,
      shifted,
      month,
      seven,
      inside,
      () => tapped("30 дней", 30),
      () => tapped("7 дней", 7),
      ranges,
      desk,
      () => older(talk),
      squeeze,
      () => other(320, "light"),
      () => other(390, "dark"),
      () => other(390, "light"),
      () => other(1280, "dark"),
      () => small(320, "dark"),
    ]),
  ]);
  db.close();
}

/** График «Сколько людей»: деления, числа под указателем, дыра, прокрутка и сбои */
async function graph(page: Page) {
  const card = page.locator("#online");
  const plot = page.locator("#online .plot");
  const steps = { "1м": MINUTE, "5м": 5 * MINUTE, "15м": 15 * MINUTE, "1ч": HOUR, "1д": DAY };
  await page.evaluate(() => scrollTo(0, 0));
  await plot.scrollIntoViewIfNeeded();
  const box = (await plot.boundingBox())!;
  /** Легенда, когда указатель стоит на этой доле ширины */
  const at = async (part: number) => {
    await page.mouse.move(box.x + box.width * part, box.y + 60);
    await page.waitForTimeout(80);
    return page.locator("#online .readout").evaluate((e) => ({
      time: e.querySelector("time")!.textContent!,
      nums: [...e.querySelectorAll("b")].map((b) =>
        b.textContent === "–" ? null : Number(b.textContent!.replace(/\D/g, "")),
      ),
    }));
  };
  /** Подпись времени, посчитанная без страницы */
  const label = (t: number, step: number) =>
    new Date(t).toLocaleString("ru", {
      timeZone: "Europe/Moscow",
      day: "numeric",
      month: "short",
      ...(step === DAY ? {} : { hour: "2-digit", minute: "2-digit" }),
    });
  const ask = (step: number) =>
    page.evaluate((x) => fetch(`/admin/online?step=${x}&since=0`).then((r) => r.json()), step) as Promise<
      (number | null)[][]
    >;
  const press = async (name: string) => {
    const come = page.waitForResponse((r) => r.url().includes("/admin/online"));
    await card.getByRole("button", { name, exact: true }).click();
    await come;
    await page.waitForTimeout(150);
  };
  /** Что под указателем, то и на сервере. Последние деления ещё растут, поэтому смотрим левее */
  const right = async (step: number, part = 0.5) => {
    const [seen, list] = [await at(part), await ask(step)];
    const row = list.find((x) => label(x[0]!, step) === seen.time);
    return { ok: !!row && row.slice(1).join() === seen.nums.join(), seen };
  };
  for (const [name, step] of Object.entries(steps)) {
    await press(name);
    const { ok, seen } = await right(step);
    check(`график ${name}: ${seen.time}, ${seen.nums.join(" ")}, как на сервере`, ok);
    check(
      `график ${name}: нажата одна кнопка`,
      (await page.locator('#steps [aria-pressed="true"]').allInnerTexts()).join() === name,
    );
    await page.mouse.move(0, 0);
    await card.screenshot({ path: `${shots}/online-${step / MINUTE}.png` });
  }
  const days = await ask(DAY);
  check(
    "сутки с шести утра, все тридцать, о лендинге и пультах до счёта прочерк",
    days.length === 30 &&
      days.every((x) => x[0] === dayOf(x[0]!)) &&
      days[3]![2] === null &&
      days[3]![4] === null &&
      days.at(-1)![4] !== null,
  );

  // Дыра. Видно 120 минут, и две свободные справа
  await press("1м");
  const width = await field(plot);
  const hole = await at(((120 - (HOLE[0] + HOLE[1]) / 2) / 122) * (width / box.width));
  check(
    `сервер молчал: ${hole.time}, прочерки, а не нули`,
    hole.nums.length === 5 && hole.nums.every((x) => x === null),
  );

  // Колесо листает страницу, пока по графику не нажали
  const aside = await at(0.7);
  const before = await at(0.3);
  const top = () => page.evaluate(() => scrollY);
  const was = await top();
  await page.mouse.wheel(0, 40);
  await page.waitForTimeout(300);
  const moved = (await top()) - was;
  await page.mouse.wheel(0, -40);
  await page.waitForTimeout(300);
  check(`колесо листает страницу: ${moved}`, moved > 0 && (await at(0.3)).time === before.time);
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.wheel(0, 240);
  await page.waitForTimeout(300);
  // Сближает вокруг указателя, поэтому смотрим в стороне от него
  const [stands, zoomed] = [await top(), await at(0.7)];
  check(
    `нажали: колесо отдаляет график, страница стоит: ${stands} и ${was}, ${zoomed.time} и ${aside.time}`,
    stands === was && zoomed.time !== aside.time,
  );

  // Долистали до прошлого: свежий хвост места не сбивает
  await press("1м");
  const start = await at(0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + 60, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(900); // график ещё катится по инерции
  const old = await at(0.3);
  // Хвост на полчаса впереди: справа прибавилось, слева столько же старше двух суток ушло
  await page.route("**/admin/online?step=60000&since=*", async (r) => {
    const list = (await (await r.fetch()).json()) as number[][];
    await r.fulfill({ json: [...list, [list.at(-1)![0]! + 30 * MINUTE, 7, 0, 7, 0, 0]] });
  });
  // Хвост страница спрашивает раз в двадцать секунд
  const tail = page.waitForResponse((r) => /\/admin\/online\?step=60000&since=[1-9]/.test(r.url()), {
    timeout: 25_000,
  });
  await skip(page, 21_000);
  await tail;
  await page.waitForTimeout(200);
  const still = await page.locator("#online .readout time").innerText();
  check(
    `утащили с ${start.time} на ${old.time}, хвост пришёл, место то же`,
    old.time !== start.time && still === old.time && (await right(MINUTE, 0.31)).ok,
  );

  await page.unroute("**/admin/online?step=60000&since=*");

  // Медленный ответ не переспрашиваем, неудачу повторяем сами, и старые числа с новыми не смешиваются
  let calls = 0;
  await page.route("**/admin/online*", async (r) => {
    calls++;
    if (calls === 1) await wait(2500);
    await (calls === 1 ? r.fulfill({ status: 503 }) : r.continue());
  });
  const lost = page.waitForResponse((r) => r.url().includes("/admin/online") && r.status() === 503, {
    timeout: 10_000,
  });
  await card.getByRole("button", { name: "1ч", exact: true }).click();
  await wait(2300);
  check(`ответа ждём, второй раз не спрашиваем: ${calls}`, calls === 1);
  await lost;
  await page.waitForTimeout(200); // срок повтора страница считает от этого ответа
  const found = page.waitForResponse((r) => r.url().includes("/admin/online") && r.ok(), { timeout: 10_000 });
  await skip(page, 3100);
  await found;
  await page.waitForTimeout(200);
  check("после сбоя график собрался сам", calls === 2 && (await right(HOUR)).ok);
  await page.unroute("**/admin/online*");
  check(
    "имя и ссылка TradingView на странице один раз",
    (await page.locator("#tv-attr-logo").count()) === 0 &&
      (await page.getByText("TradingView Lightweight Charts™").count()) === 1 &&
      (await page.locator('main > footer a[href="https://www.tradingview.com/"]').isVisible()),
  );
  await page.reload();
  await page.locator("#online .readout time").waitFor();
  check("после обновления деление то же", (await page.locator('#steps [aria-pressed="true"]').innerText()) === "1ч");
  await press("5м");
  await page.mouse.move(0, 0);
}

/** Вид страницы. База заполнена, живых комнат 46 */
/** Главная метрика стоит первой, числа словами, обе версии страницы рядом */
async function pauses(page: Page, name: string) {
  const card = page.locator("section.card", { has: page.locator("#gaps") });
  const head = (await page.locator("#gaps-sum .total").innerText()).replace(/\s+/g, " ");
  check(
    `пауза первой карточкой: ${head}`,
    (await page.locator("main .card").first().locator("#gaps").count()) === 1 &&
      /^\d+(,\d)? с обычно, каждая десятая дольше \d+(,\d)? с Из неё ждали сам клип: \d+(,\d)? с, каждая десятая дольше \d+(,\d)? с$/.test(
        head,
      ),
  );
  const [begun] = await page.locator("#gaps-sum .stat", { hasText: "Начало было готово" }).allInnerTexts();
  check(`доля готовых начал: ${begun?.replace(/\s+/g, " ")}`, /\s[1-9]\d?%/.test(begun ?? ""));
  const rows = await page
    .locator("#gaps-pages tr:not(:first-child)")
    .evaluateAll((all) => all.map((tr) => [...tr.children].map((td) => (td as HTMLElement).innerText)));
  check(`версии страницы: ${rows.map((x) => x.join(" ")).join("; ")}`, rows.length === 1 && rows[0]![0]!.startsWith("d4e5f6a")); // prettier-ignore
  await card.screenshot({ path: `${shots}/gaps-${name}.png` });
  const [part] = await page.locator("#machine .stat", { hasText: "Простой на 100 минут" }).allInnerTexts();
  const said = [rows[0]?.at(-1), part?.split("\n").find((x) => x.endsWith("мин"))];
  check(`простой по версии и за сутки: ${said.join(" и ")}`, said.every((x) => /^\d+(,\d)? мин$/.test(x ?? ""))); // prettier-ignore
}
async function look() {
  let server = await serve({ ADMIN_KEY: KEY });
  servers.push(server);
  server.kill(15);
  await server.exited;
  // Снимки с выдуманной неделей
  const { db: base2, put, now } = invent();
  server = await serve({ ADMIN_KEY: KEY });
  const born = Date.now();
  servers.push(server);
  await inventSongs(put, now);
  const line = base2.query("INSERT OR REPLACE INTO pulse_log VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  for (const [i, x] of (
    [
      ["error", "Передачи", "TypeError: undefined is not an object (evaluating 'x.title')", "news.ts:118", 3],
      [
        "warn",
        "Экран",
        "TypeError: e.replaceAll is not a function",
        "index-DHFrIdn5.js:1:20931, Chrome 79, телевизор",
        41,
      ],
      ["warn", "Нейросеть", "ответ 429", "", 12],
      [
        "warn",
        "Клип не открылся",
        "Проверочный хор мальчиков и юношей имени Нового года — Песня с очень длинным названием, AbCdEfGh-01, 163 с: DECODE, address, net 1, ready 1 (PipelineStatus::PIPELINE_ERROR_DECODE: Failed to send video packet for decoding: {timestamp=163000000 duration=40000 size=12), server 206, first DECODE, blob",
        "YaBrowser 24, телевизор",
        4,
      ],
      ["info", "Клипы гостей", "age: ERROR: [youtube] Sign in to confirm your age", "youtube.com", 7],
      ["warn", "Вход хозяина", "Неверный ключ", "", 2],
    ] as const
  ).entries())
    line.run(`выдумка${i}`, x[0], x[1], x[2], x[3], x[4], now - 2 * DAY, now - i * 47 * MINUTE, "c67bec4 2026-12-23");
  base2.close();
  // Живые комнаты: телевизоры, компьютеры, телефоны
  const agents = [
    "Mozilla/5.0 (Linux; Android 9; MiTV) Chrome/138.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) Chrome/143.0 Safari/537.36",
    "Mozilla/5.0 (iPhone) Version/18.0 Mobile Safari/604.1",
  ];
  const live: WebSocket[] = [];
  // Девять проб на лендинге. Пульт рядом с пробой не второй человек, и у страницы, открытой до обновления, тоже.
  // А телефон, который навели на код с лендинга, человек
  const beside = (i: number) => ({ 37: "&inside=0", 38: "" })[i] ?? "&inside=1";
  for (let i = 0; i < 46; i++) {
    const id = `room${String(i).padStart(12, "0")}`;
    const join = (tv2: boolean) =>
      new Promise<WebSocket>((ok) => {
        const s = new WebSocket(
          `ws://localhost:${PORT}/live?room=${id}${tv2 ? `&as=tv${i % 5 > 2 ? "&via=m" : ""}` : ""}${i > 36 ? `&demo${tv2 ? "" : beside(i)}` : ""}`,
          {
            headers: { "User-Agent": agents[i % 3]!, "X-Forwarded-For": `10.1.${i}.2` },
          } as unknown as string[],
        );
        s.onopen = () => ok(s);
      });
    const screen = await join(true);
    await wait(15);
    const pult = await join(false);
    live.push(screen, pult);
    if (i % 9) screen.send(JSON.stringify({ do: { a: "ok" } }));
    if (i % 4 === 1) screen.send(JSON.stringify({ do: { a: "tile", x: "battle" } }));
    if (i % 7 === 2) screen.send(JSON.stringify({ do: { a: "menu" } }));
    if (i % 11 === 3) screen.send(JSON.stringify({ do: { a: "play" } }));
  }
  const pass = (await enter(KEY, "10.9.0.1")).headers.get("set-cookie")!.split(";")[0]!;
  const numbers = async () =>
    (await (await fetch(`${base}/admin/data`, { headers: { Cookie: pass } })).json()) as AdminData;
  /** Опоздание сервер записывает раз в десять секунд. Первая запись о том, как подключались комнаты,
   *  следующая её сотрёт. Поэтому отсчёт идёт отсюда, рядом со страницами */
  const steady = async () => {
    await wait(Math.max(0, 11_000 - (Date.now() - born)));
    const { signs } = await numbers();
    check(`комнаты подключились, сервер не опаздывал: ${signs.map((x) => x.what).join("; ")}`, !signs.length);
  };
  const calm = steady();
  calm.catch(() => {}); // ждём её в конце, вместе со страницами
  let last = "";
  await reach(
    "все комнаты на месте и заняты своим",
    numbers,
    ({ census: c, songs }) => {
      const same = last === (last = JSON.stringify([c, songs]));
      return same && c.people.all === 84 && c.taken === 46;
    },
    21_000,
  );

  const pages: [string, string[]][] = [];
  const open = async (width: number, scheme: "light" | "dark", span = "Сегодня") => {
    const context = await browser.newContext({
      viewport: { width, height: width < 500 ? 780 : 900 },
      colorScheme: scheme,
      hasTouch: width < 500,
      extraHTTPHeaders: { "X-Forwarded-For": `10.2.0.${width % 250}` },
    });
    context.setDefaultTimeout(8000);
    const page = await context.newPage();
    hearken(page);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !m.text().includes("401") && errors.push(m.text()));
    // Ругань на наблюдателя размеров Playwright ошибкой не считает, а страница пишет её в журнал
    await page.addInitScript(() => window.addEventListener("error", (e) => console.error(e.message)));
    pages.push([`${width} ${scheme}`, errors]);
    await page.goto(`${base}/admin`);
    await page.locator("#key").fill("не тот");
    await page.keyboard.press("Enter");
    await page.getByText("Ключ не подошёл").waitFor({ timeout: 4000 });
    if (width === 360) await page.screenshot({ path: `${shots}/door-${width}-${scheme}.png` });
    await page.locator("#key").fill(KEY);
    await page.keyboard.press("Enter");
    await page.locator("#desk").waitFor({ timeout: 5000 });
    if (span !== "Сегодня") await page.getByRole("button", { name: span }).click();
    await page.waitForTimeout(900);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`${width} ${scheme}: вбок не едет, ошибок нет ${errors.join("; ")}`, over <= 0 && !errors.length);
    check(
      `${width} ${scheme}: ключа в адресе нет`,
      !page.url().includes(KEY) && /\/admin(#(week|month))?$/.test(page.url()),
    );
    const name = `admin-${width}-${scheme}${span === "Сегодня" ? "" : `-${span.split(" ")[0]}`}`;
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: `${shots}/${name}-top.png` });
    await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
    return page;
  };
  /** Снимок всей страницы, графики «Сервера» раскрыты */
  const whole = async (page: Page, name: string) => {
    await page.locator("#machine-plots").evaluate((e) => {
      (e.closest(".card") as HTMLDetailsElement).open = true;
      e.closest("details")!.open = true;
    });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(600);
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: `${shots}/all-${name}.png`, fullPage: true });
  };
  const wide = await open(1440, "light");
  await wide.locator("section.card", { has: wide.locator("#now") }).screenshot({ path: `${shots}/now-1440-light.png` });
  await wide.locator("#online").screenshot({ path: `${shots}/online-1440-light.png` });
  const level = await wide
    .locator("#now .parts")
    .evaluateAll((all) => new Set(all.map((e) => Math.round(e.getBoundingClientRect().top))).size);
  check("четыре чека стоят на одной линии", level === 1);
  const top = (await wide.locator("#signs").innerText()).trim();
  check(`всё хорошо одной строкой: ${top}`, top === "Всё хорошо");
  const sums = await bills(wide, "#now");
  const [from, kinds, doing, seats] = sums;
  check(
    `«Сейчас» сходится: ${sums.map((x) => `${x.total} = ${x.parts.join(" + ")}`).join(", ")}`,
    adds(sums, 4) &&
      from!.parts.join() === "9,37,38" &&
      [from, kinds, doing].every((x) => x!.total === 84) &&
      kinds!.parts.length === 3 &&
      kinds!.parts.every(Boolean) &&
      doing!.parts[0] === 38 && // держат пульт
      seats!.parts.join() === "37,9,254" &&
      seats!.total === 300,
  );
  check("пояснений под числами нет", !/[.!?]/.test(await wide.locator("#now").innerText()));
  // Живая связь: новый вечер появляется сам. Страница спрашивает только хвост графика, раз в двадцать секунд
  const asked: string[] = [];
  wide.on("request", (r) => asked.push(r.url()));
  check("горит «живая связь»", (await wide.locator("#fresh.live").count()) === 1);
  const extra = new WebSocket(`ws://localhost:${PORT}/live?room=newroom000000001&as=tv`, {
    headers: { "User-Agent": agents[0]!, "X-Forwarded-For": "10.3.0.1" },
  } as unknown as string[]);
  live.push(extra);
  const since = Date.now();
  await wide.waitForFunction(() => document.querySelector("#now .total b")!.textContent === "85", null, {
    timeout: 5000,
  });
  const more = await bills(wide, "#now");
  check("и с новым вечером сходится", adds(more, 4) && more[0]!.parts.join() === "9,38,38" && more[3]!.parts[0] === 38);
  check(`новый вечер на странице через ${((Date.now() - since) / 1000).toFixed(1)} с`, Date.now() - since < 2500);
  const jar = (await wide.context().cookies(`${base}/admin`)).map((c) => `${c.name}=${c.value}`).join("; ");
  const wire = new WebSocket(`ws://localhost:${PORT}/admin/live`, {
    headers: { Origin: base, Cookie: jar },
  } as unknown as string[]);
  const sizes: number[] = [];
  wire.onmessage = (e) => sizes.push(String(e.data).length);
  // Под нагрузкой сервер шлёт реже, поэтому ждём посылок, а не времени
  await reach(
    "четыре посылки",
    () => sizes.length,
    (n) => n >= 4,
    15_000,
  );
  wire.close();
  const bytes = sizes.slice(1).reduce((a, b) => a + b, 0);
  check(
    `дальше летит только изменившееся: сначала ${sizes[0]} знаков, потом ${bytes} за ${sizes.length - 1} раза`,
    sizes.length >= 4 && bytes < sizes[0]! * 2,
  );
  const tails = asked.filter((x) => /\/admin\/online\?step=\d+&since=[1-9]\d+$/.test(x));
  check(
    `страница сама спрашивала только хвост графика, раз: ${tails.length}`,
    asked.length === tails.length && tails.length <= 1 + (Date.now() - since) / 20_000,
  );
  // Дальше у каждого своя страница. Мешают друг другу только чат, ссылки и буфер обмена: они в одной цепочке
  let cleared = () => {};
  const clean = new Promise<void>((ok) => (cleared = ok));
  const chat = (page: Page) => page.locator("section.card", { has: page.locator("#sms") });
  const desktop = async () => {
    await graph(wide);
    // Все графики одинаковые: время и числа сверху, холст, таблица вслух
    await wide.locator("#machine-plots").evaluate((e) => (e.closest("details")!.open = true));
    await wide.waitForTimeout(500);
    const set = await wide.locator("figure.chart").evaluateAll((all) =>
      all.map((e) => ({
        good:
          !!e.querySelector(".readout time") &&
          !!e.querySelector(".plot canvas") &&
          !!e.querySelector(".aloud tr + tr"),
        font: getComputedStyle(e.querySelector(".readout")!).font,
      })),
    );
    check(
      `графиков ${set.length}, все в одном виде`,
      set.length === 10 && set.every((x) => x.good && x.font === set[0]!.font),
    );
    await pauses(wide, "1440-light");
    check("больше ничем не рисуем", (await wide.locator("figure svg, .plot + .tip").count()) === 0);
    await wide.locator("#guests .plot").hover({ position: { x: 20, y: 80 } });
    const oldest = (await aloud(wide, "#guests")).at(-1)!;
    await wide
      .waitForFunction((x) => document.querySelector("#guests .readout time")!.textContent === x, oldest[0], {
        timeout: 2000,
      })
      .catch(() => {});
    const point = await readout(wide, "#guests");
    // В седьмом часу утра сутки только начались: первый час ещё идёт, и он же последний
    const hour = (x: string) => x.split(", ещё")[0]!;
    const under = await wide.evaluate(() => {
      const { left, top } = document.querySelector("#guests .plot")!.getBoundingClientRect();
      const e = document.elementFromPoint(left + 20, top + 80);
      return `${e?.tagName} ${e?.closest("[id]")?.id}, сверху ${Math.round(top)}`;
    });
    check(
      `первый час под мышкой: ${point.time}, ${point.nums.join(" ")}, там ${under}`,
      [hour(point.time), ...point.nums].join() === [hour(oldest[0]!), ...oldest.slice(1)].join(),
    );
    await wide.screenshot({ path: `${shots}/admin-hover.png` });
    await whole(wide, "1440-light");
    await wide.locator("#studio .plot").focus();
    await wide.keyboard.press("ArrowLeft");
    const studio = await readout(wide, "#studio");
    await wide.keyboard.press("ArrowLeft");
    const earlier = await readout(wide, "#studio");
    const spoken = (await aloud(wide, "#studio")).map((x) => x[0]!);
    const place = (x: string) => spoken.findIndex((s) => hour(s) === hour(x));
    check(
      `и с клавиатуры: ${studio.time}, потом ${earlier.time}, предел ${studio.nums[1]}`,
      place(studio.time) >= 0 &&
        place(earlier.time) === Math.min(place(studio.time) + 1, spoken.length - 1) &&
        studio.nums[1] === "300",
    );
    await wide.locator("#studio .plot").blur();
    const box = (name: string) => wide.locator(`.talk.${name} li`);
    const [air, gone, refused] = [await box("air").count(), await box("gone").count(), await box("refused").count()];
    check(`чат: в эфире ${air}, ушли ${gone}, не прошли ${refused}`, air === 6 && gone === 14 && refused === 41);
    const twice = wide.locator(".talk.refused li", { hasText: "Привет коту" });
    check(
      "одинаковые отказы одной строкой со счётчиком",
      (await twice.count()) === 1 && /^Рита Киров\s×3/.test(await twice.innerText()),
    );
    const parts = await wide
      .locator(".talk.refused li b")
      .evaluateAll((all) => all.map((e) => Number(/×(\d+)$/.exec(e.textContent!)?.[1] ?? 1)));
    const total = Number(await wide.locator(".talk.refused h3 i").innerText());
    check(
      `«Не прошли»: строки вместе дают ${total}`,
      total === 52 && parts.reduce((a, b) => a + b, 0) === total && parts.at(-1) === 10,
    );
    check("видно, сколько ещё в эфире", /ещё \d+ (мин|ч)/.test(await box("air").first().innerText()));
    await chat(wide).screenshot({ path: `${shots}/sms-light.png` });
    check(
      "в «Уже ушли» видно, с какого и до какого часа шло",
      /\d\d:\d\d–\d\d:\d\d/.test(await box("gone").last().innerText()),
    );
    const first = (await box("air").first().locator("p").innerText()).trim();
    await box("air").first().getByRole("button", { name: "Убрать" }).click();
    await wide.waitForFunction(() => document.querySelectorAll(".talk.air li").length === 5, null, { timeout: 4000 });
    check(
      "убрали: переехало в «Уже ушли»",
      (await wide.locator(".talk.gone li", { hasText: first }).innerText()).includes("убрали вы"),
    );
    await twice.getByRole("button", { name: "В эфир" }).click();
    await wide.waitForFunction(() => document.querySelectorAll(".talk.air li").length === 6, null, { timeout: 4000 });
    check(
      "«В эфир»: сообщение первое в эфире, а все три отказа ушли",
      (await box("air").first().innerText()).includes("Привет коту") &&
        (await twice.count()) === 0 &&
        (await wide.locator(".talk.refused h3 i").innerText()) === String(total - 3),
    );
    await box("air").first().getByRole("button", { name: "Убрать" }).click();
    await wide.waitForFunction(() => document.querySelectorAll(".talk.air li").length === 5, null, { timeout: 4000 });
    cleared();
    const sifted = (right: () => boolean) => wide.waitForFunction(right, null, { timeout: 8000 });
    await wide.locator("#q").fill("replaceall");
    await sifted(() => document.querySelectorAll(".log li").length === 1);
    check("поиск по журналу", (await wide.locator(".log li").count()) === 1);
    await wide.locator("#q").fill("хор мальчиков песня");
    await sifted(() => {
      const all = document.querySelectorAll(".log li");
      return all.length === 1 && all[0]!.textContent!.includes("AbCdEfGh-01");
    });
    const found = await wide.locator(".log li").allInnerTexts();
    check("упавший клип находится по названию песни", found.length === 1 && found[0]!.includes("AbCdEfGh-01"));
    await wide.locator("#q").fill("");
    await wide.locator("#level").selectOption("error");
    await sifted(() => {
      const all = [...document.querySelectorAll(".log li")];
      return all.length > 0 && all.every((e) => e.className === "error");
    });
    check(
      "фильтр по важности",
      (await wide.locator(".log li").evaluateAll((all) => all.every((e) => e.className === "error"))) &&
        (await wide.locator(".log li").count()) > 0,
    );
    // Снимки раздела без наложений: та же страница, другой срок
    await wide.getByRole("button", { name: "7 дней" }).click();
    await wide.waitForTimeout(700);
    await origins(wide, "light");
    await maker(wide);
    const slim = await open(390, "light", "7 дней");
    const both = await slim.locator("#gaps-pages tr:not(:first-child) > :first-child").allInnerTexts();
    check(`за неделю видно, что было до выкладки: ${both.join("; ").replace(/\s+/g, " ")}`, both.length === 2 && both[1]!.includes("a1b2c3d")); // prettier-ignore
    await slim
      .locator("section.card", { has: slim.locator("#gaps") })
      .screenshot({ path: `${shots}/gaps-390-light.png` });
    await maker(slim, true);
  };
  const dark = async () => {
    const night = await open(390, "dark", "30 дней");
    const drawnOn = () => night.locator("figure.chart:has(canvas)").count();
    check(`390: в свёрнутых разделах графиков нет, нарисовано ${await drawnOn()}`, (await drawnOn()) === 3);
    // Первый жест мимо графика: сколько листает палец вообще
    const free = await swipe(night, night.locator("#now"));
    for (const id of ["#online", "#guests-plot"]) {
      const moved = await swipe(night, night.locator(`${id} .plot`));
      check(
        `390: страница листается пальцем поверх ${id}: ${Math.round(moved)}, без графика ${Math.round(free)}`,
        free > 100 && moved > free * 0.8,
      );
    }
    await origins(night, "dark", true);
    await unfold(night, "studio");
    await night.waitForTimeout(500);
    check("390: раскрыли раздел, график появился", (await drawnOn()) === 4);
    await night.getByRole("button", { name: "Сегодня" }).click();
    await night.waitForTimeout(700);
    await whole(night, "390-dark");
    // Числа за прошлые сутки стоят на месте: графики не рисуются заново
    await night.getByRole("button", { name: "Вчера" }).click();
    await night.waitForTimeout(700);
    const brush = await night.evaluateHandle(() => {
      const proto = CanvasRenderingContext2D.prototype;
      const { clearRect } = proto;
      const count = { n: 0, stop: () => void (proto.clearRect = clearRect) };
      proto.clearRect = function (...a) {
        if (this.canvas.closest("#scope")) count.n++;
        return clearRect.apply(this, a);
      };
      return count;
    });
    await renewed(night, 3200);
    const strokes = await brush.evaluate((count) => {
      count.stop();
      return count.n;
    });
    check(`390: три секунды связи, графики перерисованы раз: ${strokes}`, strokes === 0);
    const was = await ink(night, "#guests-plot", "--s3");
    await night.emulateMedia({ colorScheme: "light" });
    await night.waitForTimeout(300);
    check(
      "390: сменили тему, столбики на месте, шкала другая",
      (await ink(night, "#guests-plot", "--s3")) > 0 && was > 0,
    );
    await night.emulateMedia({ colorScheme: "dark" });
    await night.getByRole("button", { name: "30 дней" }).click();
    await night.waitForTimeout(700);
    await whole(night, "390-dark-30");
    await night
      .locator("section.card", { has: night.locator("#now") })
      .screenshot({ path: `${shots}/now-390-dark.png` });
    await night.locator("#online").screenshot({ path: `${shots}/online-390-dark.png` });
    await night.locator("#f-links").screenshot({ path: `${shots}/links-390-dark-30.png` });
    await Promise.all([
      open(360, "light", "7 дней").then((p) => origins(p, "light")),
      open(1440, "light", "30 дней").then((p) => whole(p, "1440-light-30")),
      open(1440, "dark", "30 дней").then((p) =>
        p.locator("#f-links").screenshot({ path: `${shots}/links-1440-dark-30.png` }),
      ),
    ]);
  };
  const mobile = async () => {
    await clean; // в эфире должно остаться пять сообщений
    const narrow = await open(360, "dark");
    const long = await narrow.evaluate(() => document.documentElement.scrollHeight);
    check(`360: страница ${long} точек, было 13 000`, long < 4570); // ещё одна свёрнутая карточка «Реклама»
    const seen = narrow.locator(".talk:visible");
    check(
      "360: из окон чата видно одно, «В эфире»",
      (await seen.count()) === 1 && (await seen.locator(".quiet").count()) === 5,
    );
    await narrow.locator(".tabs .refused").click();
    await narrow.waitForTimeout(1500); // обновление не вернуло прежнее окно
    check(
      "360: переключили на «Не прошли»",
      (await seen.count()) === 1 && (await seen.innerText()).includes("недобро"),
    );
    await chat(narrow).screenshot({ path: `${shots}/sms-360-dark.png` });
    await narrow.getByRole("button", { name: "30 дней" }).click();
    await narrow.waitForTimeout(900);
    await origins(narrow, "dark");
    await narrow.getByRole("button", { name: "Сегодня" }).click();
    for (const name of [
      "ways",
      "studio",
      "geo",
      "links",
      "songs",
      "games",
      "ad",
      "tour",
      "helpers",
      "machine",
      "journal",
    ])
      await unfold(narrow, name);
    await narrow.waitForTimeout(500);
    await narrow.screenshot({ path: `${shots}/admin-360-dark-open.png`, fullPage: true });
    check(
      "360: всё раскрыто, вбок не едет",
      (await narrow.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0,
    );
    await narrow.reload();
    await narrow.locator("#desk").waitFor();
    check(
      "раскрытое помнит и после обновления",
      (await narrow.locator("#scope details.card:not([open])").count()) === 0,
    );
    const small = await narrow
      .locator("#desk button:visible, #desk summary:visible, #desk input:visible")
      .evaluateAll((all) => all.filter((e) => e.getBoundingClientRect().height < 43).length);
    check("кнопки на телефоне не мельче 44 точек", !small);
  };
  await Promise.all([desktop(), dark(), mobile(), calm]);

  // Один отказ 503 подстроила проверка графика
  const cries = pages.flatMap(([name, list]) =>
    list.filter((x) => !x.includes("status of 503")).map((x) => `${name}: ${x}`),
  );
  check(`страниц ${pages.length}, за всё время ни одной ошибки ${cries.join("; ")}`, !cries.length);
  // Сервер пропал: страница говорит об этом сама
  for (const s of live) s.close();
  server.kill(15);
  await server.exited;
  await skip(wide, 9000); // молчание страница замечает через восемь секунд
  await (wide as Page).getByText("Сервер не отвечает").waitFor({ timeout: 40_000 });
  check("сервер пропал: сверху написано", true);
  await wide.screenshot({ path: `${shots}/admin-lost.png` });
}

try {
  await ({ look, bare, days }[part] ?? flow)();
} finally {
  await browser.close();
  await voice.stop(true);
  for (const s of servers) s.kill(9);
  rmSync(data, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
