/** Выкладка посреди вечера: между песнями эфир переходит в новую страницу, а зритель этого не замечает.
 *  Про звук и полный экран спрашиваем так, чтобы браузер не принял вопрос за нажатие. Части: air, telly, fox, wait, rest,
 *  fail, back, edge. Ещё rush: это одна половина back, отдельно её зовут руками.
 *  Запуск: bun run test swap */
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { OFF, SWAP_OFF } from "../server/fresh.ts";
import type { FromServer, Gap, ToServer, View } from "../shared.ts";
import { firefox, found } from "./firefox.ts";
import { PORT } from "./port.ts";
import { DIST, edit, studio } from "./release.ts";

const [part = "air", shots = ""] = process.argv.slice(2);
const dir = mkdtempSync(`${tmpdir()}/swap-`);
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
const release = (name: string, change?: (html: string) => string) =>
  edit(DIST, `${dir}/${name}`, "index", name, change);
/** Сборка, где новая страница в рамке ведёт себя, как скажем. Отдельным файлом: вписанный прямо в страницу скрипт сервер
 *  выполнять не велит */
function spoil(name: string, code: string) {
  const dist = release(name, (html) => html.replace("<head>", `<head><script src="/assets/${name}.js"></script>`));
  writeFileSync(`${dist}/assets/${name}.js`, `if (/fresh/.test(location.hash)) { ${code} }`);
  return dist;
}
const until = async (what: () => unknown, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(40)) if (await what()) return true;
  return false;
};

/** Что сейчас на экране: в самой странице или в рамке, которой она отдала эфир */
const LOOK = `(() => {
  const frames = [...document.querySelectorAll("iframe")];
  const air = frames.filter((x) => x.style.visibility === "visible").pop(); // прежняя рамка ещё секунду лежит под новой
  const d = air ? air.contentDocument : document;
  const v = d.querySelector("video");
  const on = (id) => d.getElementById(id).classList.contains("on");
  const words = window.words || [];
  return {
    in: d.documentElement.dataset.release || "A",
    frames: frames.length,
    nested: frames.some((x) => x.contentDocument && x.contentDocument.querySelector("iframe")),
    ready: words.lastIndexOf("ready") > Math.max(...["ask", "pass", "drop"].map((x) => words.lastIndexOf(x))),
    words,
    full: !!document.fullscreenElement,
    src: v ? v.src : "",
    at: v ? v.currentTime : 0,
    vol: v ? v.volume : 0,
    sounds: !!v && !v.paused && !v.muted && v.volume > 0 && v.readyState > 2,
    m: d.getElementById("tv").dataset.m,
    idle: d.getElementById("tv").classList.contains("idle"),
    panel: on("panel"),
    warn: on("warn"),
    ident: on("ident"),
    wide: d.body.classList.contains("wide"),
    hud: on("hud") ? d.getElementById("hud").textContent : "",
    old: !!document.querySelector("body > #tv"),
    // Чей это код: обработчик ушедшей страницы работал бы дальше и держал её в памяти
    alien: air && Object.entries(window.players.all).flatMap(([role, x]) => {
      const list = [];
      for (const k in x) if (k.startsWith("on") && x[k] && !(x[k] instanceof air.contentWindow.Function)) list.push(role + "." + k);
      return x.ownerDocument === document || x.ownerDocument === d ? list : [...list, role + " в чужом документе"];
    }),
  };
})()`;
type Look = {
  in: string;
  frames: number;
  nested: boolean;
  ready: boolean;
  words: string[];
  full: boolean;
  src: string;
  at: number;
  vol: number;
  sounds: boolean;
  m: string;
  idle: boolean;
  panel: boolean;
  warn: boolean;
  ident: boolean;
  wide: boolean;
  hud: string;
  old: boolean;
  alien: string[] | null;
};
/** Слова, которыми обмениваются страницы (web/home.ts) */
const LISTEN = `if (top === self) {
  window.words = [];
  addEventListener("message", (e) => e.data && e.data.fresh && e.data.fresh !== "tick" && window.words.push(e.data.fresh));
}`;
/** Прошло одиннадцать минут: чаще раза в десять страница не меняется */
const LATER = `(() => {
  const x = JSON.parse(sessionStorage.getItem("fresh"));
  if (x) sessionStorage.setItem("fresh", JSON.stringify({ ...x, at: x.at - 11 * 60000 }));
})()`;

/** Минуты проходят по нашему слову. idle: на экране тихо, а страница живёт. asleep: телевизор спал, и страница молчала */
const SLEEPY = `(() => {
  const own = performance.now.bind(performance), day = Date.now;
  performance.now = () => own() + (top.idle || 0);
  Date.now = () => day() + (top.asleep || 0);
})()`;
const idle = (x: Screen, sec: number) => x.run(`(window.idle = (window.idle || 0) + ${sec * 1000})`);
const sleep = (x: Screen) => x.run("(window.asleep = 6 * 60000)");
/** Страница смотрит на себя раз в секунду. Переведи часы раньше, чем она заметит паузу, и минута пойдёт уже после скачка */
const NOTICE = 2500;

/** Пульт без страницы: помнит всё, что ему сказал сервер. После выкладки подключается сам */
function phone(base: string, room: string) {
  const it = { views: [] as View[], tvs: [] as number[] };
  let ws: WebSocket;
  let over = false;
  /** Что сказал сервер на этой связи. До перезапуска было другое */
  let now: View | null = null;
  const connect = () => {
    ws = new WebSocket(`${base.replace("http", "ws")}/live?room=${room}&me=0123456789abcdef`);
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as FromServer;
      if (m.type !== "state") return;
      now = m;
      it.views.push(m);
      it.tvs.push(m.tvs);
    };
    ws.onclose = () => {
      now = null;
      if (!over) setTimeout(connect, 200);
    };
  };
  connect();
  const last = () => it.views[it.views.length - 1];
  /** В закрытый сокет нажатие пропало бы молча */
  const send = (m: object) => {
    if (ws.readyState !== WebSocket.OPEN) throw new Error(`пульт не на связи, пропало бы ${JSON.stringify(m)}`);
    ws.send(JSON.stringify(m));
  };
  return {
    ...it,
    last,
    act: (a: string, x?: string | number) => send({ do: { a, x } }),
    send: (m: ToServer) => send(m),
    async ready() {
      if (!(await until(() => ws.readyState === WebSocket.OPEN && now))) throw new Error("пульт не вернулся на связь");
    },
    /** После выкладки вернулся и экран: о новой версии он узнаёт как раз тогда */
    async joined() {
      if (!(await until(() => now?.tvs === 1))) throw new Error("экран не вернулся на связь");
    },
    end() {
      over = true;
      ws.close();
    },
  };
}
type Phone = ReturnType<typeof phone>;
type Screen = { look: () => Promise<Look>; run: (code: string) => Promise<unknown>; phone: Phone };

/** Песня идёт на весь кадр, дальше десятой секунды и без Аркадия: с этого места страница готова меняться.
 *  Сразу после выкладки сервер не знает длины клипа и перемотать отказывается, тогда просим ещё раз. Чаще раза в секунду
 *  нельзя: каждая просьба двигает клип */
async function sing({ phone, look }: Screen) {
  await phone.ready();
  await until(() => phone.last()?.on);
  let sent = 0;
  const ask = () => {
    phone.act("hush");
    phone.act("go", "clip");
    phone.act("seek", 20);
    sent = Date.now();
  };
  ask();
  const sings = await until(async () => {
    const x = await look();
    if (x.m === "clip" && x.sounds && x.at > 20) return true;
    if (x.at < 19 && Date.now() - sent > 1000) ask();
    return false;
  });
  if (!sings) console.log("  -- не дождались песни на 20-й секунде:", JSON.stringify(await look()));
  return sings;
}
/** Новая страница ждёт в рамке. Зовут после выкладки: пульту тоже надо вернуться на связь */
async function waits(x: Screen, ms = 30_000) {
  await x.phone.ready();
  return until(async () => (await x.look()).ready, ms);
}
/** Следующая песня. В ответ: что видел экран, пока она менялась */
async function next(x: Screen, ms = 6000) {
  const seen: (Look & { t: number })[] = [];
  const n = x.phone.last()!.n;
  const born = performance.now();
  x.phone.act("next");
  await until(async () => {
    const now = await x.look();
    seen.push({ ...now, t: performance.now() - born });
    return x.phone.last()!.n > n && now.sounds && now.at > 0.3 && now.at < 15;
  }, ms);
  return seen;
}

/** Безголовый Chrome сервер принял бы за робота и в счёт не взял */
const PC = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";
const TELLY =
  "Mozilla/5.0 (Linux; Android 11; MiTV-MSSP1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";
const errors: string[] = [];
/** each: звук разрешают каждому плееру отдельно и только из нажатия, как TV Bro на телевизоре Саши */
const chrome = (each = false) => {
  const policy = each ? "user-gesture-required" : "document-user-activation-required";
  return chromium.launch({ channel: "chrome", args: ["--no-proxy-server", `--autoplay-policy=${policy}`] });
};
type Chrome = Awaited<ReturnType<typeof chrome>>;
/** Экран в Chrome. Вечер включён нажатием, полный экран и звук настоящие */
async function screen(browser: Chrome, base: string, userAgent = PC, { time = 0, each = false, sleepy = false } = {}) {
  const context = await browser.newContext({ userAgent, viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const fails: string[] = [];
  let loads = 0;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads++;
    if (r.url().endsWith("/beat") && r.postData()?.includes(`"fail"`))
      fails.push((JSON.parse(r.postData()!) as { fail: string }).fail);
  });
  /** Паузы между песнями, как их насчитал экран: и прежняя страница, и новая */
  const gaps: Gap[] = [];
  /** Сколько раз сервер подал голос */
  let pings = 0;
  page.on("websocket", (ws) => {
    ws.on("framesent", ({ payload }) => {
      const m = JSON.parse(String(payload)) as ToServer;
      if ("tv" in m && m.tv.gap) gaps.push(m.tv.gap);
    });
    ws.on("framereceived", ({ payload }) => {
      if ((JSON.parse(String(payload)) as FromServer).type === "ping") pings++;
    });
  });
  // Автопроверки сервер гостями не считает, а здесь смотрим и на счёт
  await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  await page.addInitScript(LISTEN);
  // Часы браузера идут вместе с часами сервера: разницу он принял бы за другой пояс. Рамка берёт время у внешнего окна
  if (time)
    await page.addInitScript((ahead) => {
      const real = Date.now;
      if (top === self) Object.assign(window, { ahead });
      Date.now = () => real() + (top as unknown as { ahead: number }).ahead;
    }, time - Date.now());
  if (sleepy) await page.addInitScript(SLEEPY);
  const cdp = await context.newCDPSession(page);
  const run = async (expression: string) => {
    const r = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "ошибка на странице");
    return r.result.value as unknown;
  };
  await page.goto(`${base}/tv?new`);
  await until(() => run(`!!document.querySelector("#hello .codes").textContent`));
  await page.keyboard.press("Enter");
  const room = String(await run(`localStorage.getItem("room")`));
  const it = phone(base, room);
  await it.ready();
  // Где звук разрешают каждому плееру отдельно, первое нажатие ушло на полный экран: страница просит ещё одно
  const asks = `document.getElementById("warn").classList.contains("on")`;
  if (each && (await until(() => run(asks)))) await page.keyboard.press("Enter");
  return {
    page,
    cdp,
    room,
    fails,
    gaps,
    pings: () => pings,
    loads: () => loads,
    run,
    look: () => run(LOOK) as Promise<Look>,
    phone: it,
    shot: async (name: string) => {
      const { data } = await cdp.send("Page.captureScreenshot");
      if (shots) writeFileSync(`${shots}/${name}.png`, Buffer.from(data, "base64"));
    },
  };
}

/** Зритель не заметил: ни меню, ни заставки, ни просьбы нажать, темнота короче секунды, песня одна и с начала */
function unseen(name: string, seen: (Look & { t: number })[], to: string) {
  const last = seen.at(-1)!;
  check(`${name}: новая песня играет в новой странице со звуком`, last.in === to && last.sounds && last.at < 3, last);
  const bad = seen.filter(
    (x) => !x.full || x.idle || x.warn || x.ident || (x.hud && x.in === to) || !/^(clip|studio)$/.test(x.m),
  );
  check(`${name}: полный экран на месте, ни меню, ни заставки, ни просьб`, !bad.length, bad.slice(0, 2));
  // От последнего звука прежней до первого звука новой
  const gap =
    (seen.find((x) => x.in === to && x.sounds)?.t ?? 1e9) - seen.filter((x) => x.in !== to && x.sounds).at(-1)!.t;
  const steps = seen.map((x) => [Math.round(x.t), x.in, x.src.slice(0, 5), x.at.toFixed(2), x.sounds]);
  check(`${name}: между песнями меньше секунды (${Math.round(gap)} мс)`, gap < 1000, steps.slice(-12));
  // Клип идёт с начала, а звук нарастает: сразу в полную громкость был бы щелчок
  const first = seen.find((x) => x.in === to && x.at > 0);
  check(`${name}: клип с начала и без щелчка`, !!first && first.at < 1 && first.vol < 0.3, first);
}
/** Прежняя страница ушла совсем, а плееры служат только новой */
async function alone(name: string, x: Screen) {
  const ok = await until(async () => {
    const now = await x.look();
    return !now.old && now.frames === 1;
  }, 4000);
  const now = await x.look();
  check(`${name}: прежней страницы больше нет, рамка одна`, ok && !now.nested, now);
  check(`${name}: в плеерах не осталось чужого кода`, !now.alien!.length, now.alien);
}
/** Сколько экранов видел пульт, пока страница менялась: ни на миг не два и не ноль */
const single = (name: string, { phone: { tvs } }: Screen) =>
  check(`${name}: экран всё это время один`, tvs.length > 0 && tvs.every((n) => n === 1), tvs);

/** Кнопки пульта телевизора, щелчок и полный экран работают в странице внутри рамки */
async function keys(x: Screen, press: (key: string) => Promise<unknown>, click?: () => Promise<unknown>) {
  x.phone.act("hush");
  x.phone.act("go", "clip");
  await until(async () => (await x.look()).m === "clip");
  await press("ArrowUp");
  check("стрелка вверх открывает настройки", await until(async () => (await x.look()).panel, 3000));
  await press("Backspace");
  check("«Назад» их закрывает", await until(async () => !(await x.look()).panel, 3000));
  // Фокус остался снаружи: нажатие всё равно попадает внутрь
  await x.run(`(document.activeElement.blur(), window.focus(), 0)`);
  await press("Enter");
  // Ждём паузы и на самом телевизоре: до неё второй ОК снова попросил бы паузу
  check(
    "фокус снаружи: ОК ставит на паузу",
    await until(async () => x.phone.last()!.paused && !(await x.look()).sounds, 3000),
  );
  await press("Enter");
  check("и снимает с неё", await until(async () => !x.phone.last()!.paused && (await x.look()).sounds, 3000));
  if (!click) return;
  await Bun.sleep(900); // щелчок сразу вслед за ОК это то же нажатие: так делают телевизоры с курсором
  await click();
  check(
    "щелчок посреди экрана тоже пауза",
    await until(async () => x.phone.last()!.paused && !(await x.look()).sounds, 3000),
  );
  await click();
  check("и второй снимает", await until(async () => !x.phone.last()!.paused && (await x.look()).sounds, 3000));
}

/** Главное: три выкладки за вечер, третья из них откат */
async function air() {
  const s = await studio(`${dir}/air`, PORT);
  const browser = await chrome();
  const x = await screen(browser, s.base, TELLY);
  const pult = await browser.newContext({ userAgent: PC, viewport: { width: 390, height: 780 }, hasTouch: true });
  const remote = await pult.newPage();
  // Всё, что пульт хоть на миг говорил вместо «сейчас в эфире»
  await remote.addInitScript(() => {
    localStorage.setItem("taught", "1");
    Object.defineProperty(navigator, "webdriver", { get: () => false });
    const said = new Set<string>();
    Object.assign(window, { said });
    setInterval(() => {
      const away = document.getElementById("away");
      if (away && !away.hidden) said.add(away.textContent ?? "");
    }, 20);
  });
  await remote.goto(`${s.base}/remote#${x.room}`);
  await remote.locator(".dock [data-t=screen]").waitFor();
  check("вечер поёт на весь экран", (await sing(x)) && (await x.look()).full, await x.look());
  const before = await heap(x);
  await s.deploy(release("B"));
  check("новая страница ждёт в невидимой рамке", await waits(x), await x.look());
  const hidden = (await x.run(`(() => {
    const d = document.querySelector("iframe").contentDocument;
    return { video: d.querySelector("video").src, live: performance.getEntriesByType("resource").length > 0 };
  })()`)) as { video: string };
  check("клипа в ней нет, экран на связи один", !hidden.video && x.phone.last()!.tvs === 1, hidden);
  check("старая играет как играла", (await x.look()).in === "A" && (await x.look()).sounds);
  // С этой секунды пульт не должен заметить ничего
  await until(() => remote.evaluate(() => document.getElementById("away")!.hidden));
  await remote.evaluate(() => (window as unknown as { said: Set<string> }).said.clear());
  x.phone.tvs.length = 0;
  const { n, song } = x.phone.last()!;
  const [want] = x.phone.last()!.next;
  const seen = await next(x);
  unseen("первая выкладка", seen, "B");
  const now = x.phone.last()!;
  check("песня сменилась один раз, и это та, что была следующей", now.n === n + 1 && now.song.clip === want!.clip, [
    song.clip,
    want!.clip,
    now.song.clip,
  ]);
  check("клип новой достался из запаса прежней", seen.at(-1)!.src.startsWith("blob:"), seen.at(-1)!.src);
  await x.shot("after");
  await alone("первая выкладка", x);
  single("первая выкладка", x);
  const heard = () => remote.evaluate(() => [...(window as unknown as { said: Set<string> }).said]);
  const said = await heard();
  check("пульт ничего не заметил", !said.length, said);
  await keys(
    x,
    (key) => x.page.keyboard.press(key),
    () => x.page.mouse.click(640, 300),
  );
  await x.page.keyboard.press("f");
  check("F выходит из полного экрана", await until(async () => !(await x.look()).full, 3000));
  await x.page.keyboard.press("f");
  check(
    "и возвращает: разворачивается внешний документ",
    await until(async () => (await x.look()).full && (await x.look()).wide, 3000),
  );
  // Паузу экран шлёт с очередным отчётом о песне. На паузе отчёта нет, поэтому ждём с запасом на два
  const marked = () => x.gaps.filter((g) => g.swap);
  await until(() => marked().length, 11_000);
  check(
    `пауза посчитана один раз и помечена: ${marked()[0]?.all}`,
    marked().length === 1 && marked()[0]!.kept && marked()[0]!.all > 0.6 && marked()[0]!.all < 3,
    x.gaps,
  );
  const later = await heard();
  check("пульт не заметил и позже", !later.length, later);

  // Вторая выкладка подряд: рамку меняет то же внешнее окно
  await s.deploy(release("C"));
  await x.phone.joined();
  await sing(x);
  await Bun.sleep(2500);
  check("чаще раза в десять минут не меняемся", (await x.look()).frames === 1);
  const first = await heap(x);
  await x.run(LATER);
  check("прошло время: ждёт следующая", await waits(x), await x.look());
  unseen("вторая выкладка", await next(x), "C");
  await alone("вторая выкладка", x);
  // Откат: метка другая, хотя и старая
  await s.deploy(DIST);
  await sing(x);
  await x.run(LATER);
  check("откат тоже приходит", await waits(x), await x.look());
  unseen("откат", await next(x), "A");
  await alone("откат", x);
  await sing(x);
  const third2 = await heap(x);
  console.log(`  -- память: до ${before.mb} МБ, после первой ${first.mb} МБ, после третьей ${third2.mb} МБ`);
  console.log(`  -- документы, узлы, обработчики: ${[before, first, third2].map((h) => h.dom).join(" → ")}`);
  check("страницы в памяти не копятся", third2.docs <= first.docs && third2.mb < first.mb + 3, [first, third2]);
  check("страницу ни разу не перезагружали", x.loads() === 1);
  check("хозяину писать не о чем", !x.fails.length, x.fails);
  x.phone.end();
  await browser.close();
  await s.stop();
  const db = new Database(`${s.data}/show.db`);
  const count = (name: string) =>
    db.query<{ n: number }, [string]>("SELECT max(sum) AS n FROM pulse_cells WHERE name LIKE ?").get(name)!.n;
  const cells = Object.fromEntries(["way:open:%", "way:on:%", "who:fresh"].map((k) => [k, count(k)]));
  db.close();
  check("в статистике один вечер и один гость у экрана", Object.values(cells).join() === "1,1,1", cells);
}
/** Куча после уборки мусора и сколько всего браузер держит */
async function heap({ cdp }: Awaited<ReturnType<typeof screen>>) {
  await cdp.send("HeapProfiler.collectGarbage");
  await cdp.send("HeapProfiler.collectGarbage");
  const { usedSize } = await cdp.send("Runtime.getHeapUsage");
  const { documents, nodes, jsEventListeners } = await cdp.send("Memory.getDOMCounters");
  return { mb: +(usedSize / 1e6).toFixed(1), docs: documents, dom: `${documents}, ${nodes}, ${jsEventListeners}` };
}

/** Все источники звука открыты тем нажатием, что было на самой первой странице. Спрашиваем делом и без нажатия */
const OPEN = (clip: string) => `(async () => {
  const shut = [];
  for (const [role, x] of Object.entries(window.players.all)) {
    if (role === "video") continue;
    x.src = "/clip/${clip}";
    x.volume = 0.01;
    const late = new Promise((_, no) => setTimeout(no, 5000, new Error("молчит")));
    await Promise.race([x.play(), late]).catch((e) => shut.push(role + ": " + e.name + " " + e.message));
    // По одному и сразу отпуская файл: Firefox держит не больше шести соединений с сервером
    x.pause();
    x.removeAttribute("src");
    x.load();
  }
  return shut;
})()`;

/** Телевизор Саши: звук разрешён только тем плеерам, которые открыло нажатие. Две выкладки, и после них живо всё остальное.
 *  «Особый момент» в новой странице смотрит edge */
async function telly() {
  const s = await studio(`${dir}/telly`, PORT);
  const browser = await chrome(true);
  const x = await screen(browser, s.base, TELLY, { each: true });
  const { phone } = x;
  const air = (code: string) =>
    x.run(`(() => { const w = document.querySelector("iframe").contentWindow, d = w.document;
    return ${code}; })()`);
  check("вечер поёт на весь экран", (await sing(x)) && (await x.look()).full, await x.look());
  const own = await x.run(
    `(async () => { try { await new Audio("/clip/${phone.last()!.song.clip}").play(); return "ok"; } catch (e) { return e.name; } })()`,
  );
  check("новому плееру звук здесь не дают", own === "NotAllowedError", own);
  for (const [name, to] of [
    ["первая выкладка", "B"],
    ["вторая выкладка", "C"],
  ] as const) {
    await s.deploy(release(to));
    await phone.ready();
    await sing(x);
    if (to === "C") await x.run(LATER);
    check(`${name}: ждёт`, await waits(x), await x.look());
    phone.tvs.length = 0;
    unseen(name, await next(x), to);
    await alone(name, x);
    single(name, x);
  }
  await keys(x, (key) => x.page.keyboard.press(key));
  const { vol } = phone.last()!;
  const was = (await x.look()).vol;
  for (let i = 0; i < 3; i++) await x.page.keyboard.press("-");
  check(
    "громкость с пульта телевизора слышно",
    await until(async () => phone.last()!.vol === vol - 15 && (await x.look()).vol < was - 0.05, 4000),
    [vol, phone.last()!.vol, was, (await x.look()).vol],
  );
  // Другая раскладка: знаки чужие, клавиши на тех же местах
  const type = (key: string, code: string) =>
    x.page.evaluate(
      (k) => {
        const w = (document.querySelector("iframe")?.contentWindow ?? window) as Window & typeof globalThis;
        w.dispatchEvent(new w.KeyboardEvent("keydown", { ...k, cancelable: true }));
      },
      { key, code },
    );
  const quiet = phone.last()!.vol;
  await type("´", "Equal");
  check("«+» в чужой раскладке: громче", await until(() => phone.last()!.vol === quiet + 5, 4000), phone.last()!.vol);
  await type("ß", "Minus");
  check("«−» в чужой раскладке: тише", await until(() => phone.last()!.vol === quiet, 4000), phone.last()!.vol);
  await type("+", "BracketRight");
  await type("ь", "KeyM");
  check("«ь» это M: без звука", await until(() => phone.last()!.mute, 4000));
  check("немецкий «+» на месте «]» громкость не трогает", phone.last()!.vol === quiet, phone.last()!.vol);
  await type("ь", "KeyM");
  await until(() => !phone.last()!.mute);
  // Песня со словами: они появляются под клипом
  for (let i = 0; i < 20 && !phone.last()!.song.words; i++) {
    const { n } = phone.last()!;
    phone.act("next");
    await until(() => phone.last()!.n > n);
  }
  const { clip } = phone.last()!.song;
  phone.act("kar", 1);
  await until(async () => (await x.look()).sounds && (await x.look()).at > 0.3, 8000);
  const { lines } = (await (await fetch(`${s.base}/words/${clip}`)).json()) as { lines: { start: number }[] };
  phone.act("seek", Math.max(1, lines[2]!.start - 1));
  check("слова песни на экране", await until(() => air(`!!d.querySelector("#kar .cur")`), 15_000));
  phone.act("hush");
  phone.send({ ask: "Аркадий, ты тут?" });
  check("Аркадий отвечает", await until(() => air(`d.getElementById("tv").classList.contains("talk")`), 15_000));
  phone.act("hush");
  // Викторина: вопрос с клипом в том же видео
  phone.act("tile", "battle");
  await until(() => phone.last()!.mode === "game");
  for (let i = 0; i < 12 && !phone.last()!.game?.media; i++) {
    phone.act("ok");
    await Bun.sleep(400);
  }
  const media = phone.last()!.game!.media!;
  const shows = async () => {
    const now = await x.look();
    return now.src.includes(media.clip) && now.at > media.at && (media.mute || now.sounds);
  };
  check("викторина: отрывок играет", await until(shows, 8000), [media, await x.look()]);
  phone.act("go", "clip");
  check("и песня возвращается со звуком", await until(async () => (await x.look()).sounds, 8000), await x.look());
  phone.act("hush"); // дальше плееры перебираем сами, голос Аркадия помешал бы
  const effects =
    await x.run(`(async () => { const c = new (document.querySelector("iframe").contentWindow.AudioContext)();
    await new Promise((ok) => setTimeout(ok, 500)); return c.state; })()`);
  check("звуковые эффекты новая страница рисует сама", effects === "running", effects);
  const shut = await x.run(OPEN(phone.last()!.song.clip));
  check("все источники звука открыты", !(shut as string[]).length, shut);
  check("страницу ни разу не перезагружали", x.loads() === 1);
  check("хозяину писать не о чем", !x.fails.length, x.fails);
  // Ссылки стартового экрана уводят со всей страницы: внутри рамки открылся бы ещё один экран
  await air(`d.querySelector('#ways a[href="/pc"]').click()`);
  const left = async () => x.page.url().endsWith("/pc") && !(await x.page.locator("iframe").count());
  check("«Для компа» открывается во всём окне", await until(left, 5000), x.page.url());
  phone.end();
  await browser.close();
  await s.stop();
}

/** Firefox строже всех: после перезагрузки он бы замолчал */
async function fox() {
  if (!found) return console.log("  ?? Firefox не установлен");
  const s = await studio(`${dir}/fox`, PORT);
  const browser = await firefox(PORT + 5);
  const page = await browser.page(1280, 720);
  await page.go(`${s.base}/tv?new`);
  const quiet = await page.run("navigator.getAutoplayPolicy('mediaelement')");
  check("до нажатия звука нет", quiet !== "allowed", quiet);
  await page.run(`void (() => { ${LISTEN}
    window.told = [];
    navigator.sendBeacon = (_, text) => window.told.push(String(text)) > 0;
  })()`);
  await page.until(`document.querySelector("#hello .codes").textContent`);
  await page.key("\uE007");
  const room = await page.run<string>(`localStorage.getItem("room")`);
  const it = phone(s.base, room);
  await it.ready();
  const run = (code: string) => page.run(code);
  const x = { run, look: () => page.run<Look>(LOOK), phone: it };
  check("вечер поёт на весь экран", (await sing(x)) && (await x.look()).full, await x.look());
  await s.deploy(release("B"));
  check("новая страница ждёт в невидимой рамке", await waits(x), await x.look());
  it.tvs.length = 0;
  unseen("первая выкладка", await next(x), "B");
  await alone("первая выкладка", x);
  single("первая выкладка", x);
  if (shots) await page.shot(`${shots}/firefox.png`);
  const names: Record<string, string> = { ArrowUp: "\uE013", Backspace: "\uE003", Enter: "\uE007" };
  await keys(x, (key) => page.key(names[key]!));
  await page.key("f");
  check("F выходит из полного экрана", await until(async () => !(await x.look()).full, 3000));
  await page.key("f");
  check("и возвращает", await until(async () => (await x.look()).full, 3000));
  await s.deploy(release("C"));
  await sing(x);
  await run(LATER);
  check("ждёт следующая", await waits(x), await x.look());
  unseen("вторая выкладка", await next(x), "C");
  await alone("вторая выкладка", x);
  // Долгая пауза: страница сменится молча, а звук после неё спросят уже у новой
  await sing(x);
  it.act("play", 0);
  await until(() => it.last()!.paused);
  await Bun.sleep(NOTICE);
  const { at } = await x.look();
  await s.deploy(release("D"));
  await it.ready();
  await run(LATER);
  await run(`(() => { const p = document.querySelector("iframe").contentWindow.performance, real = p.now.bind(p);
    p.now = () => real() + 61000; })()`);
  check("на паузе страница сменилась", await until(async () => (await x.look()).in === "D", 40_000), await x.look());
  await alone("на паузе", x);
  it.act("play", 1);
  const goes = await until(async () => (await x.look()).sounds, 8000);
  const after = await x.look();
  check("сняли с паузы: звучит с того же места", goes && !after.warn && Math.abs(after.at - at) < 3, [at, after]);
  const shut = await page.run<string[]>(OPEN(it.last()!.song.clip));
  check("все источники звука открыты", !shut.length, shut);
  const told = (await page.run<string[]>("window.told")).filter((t) => t.includes(`"fail"`));
  check("хозяину писать не о чем", !told.length, told);
  it.end();
  await browser.close();
  await s.stop();
}
/** Песня доиграла сама: перематываем клип на самом экране */
const finish = (x: Screen) => {
  const n = x.phone.last()!.n;
  void x.run(`(() => { const v = document.querySelector("video"); v.currentTime = v.duration - 0.6; })()`);
  return until(() => x.phone.last()!.n > n, 8000);
};
type Guest = Awaited<ReturnType<typeof screen>>;
/** Новая уже ждёт, а на экране другое: страница прежняя, даже если песня сменилась. Вернулись к песням: сменилась и она */
async function busy(x: Guest, name: string, into: () => unknown, shift: () => Promise<unknown>, back: () => unknown) {
  check(`${name}: новая страница ждёт`, await waits(x), await x.look());
  into();
  await Bun.sleep(1200);
  check(`${name}: началось`, !!(await shift()));
  await Bun.sleep(1500);
  const now = await x.look();
  check(`${name}: страница прежняя`, now.in === "A" && now.old, now);
  const { n } = x.phone.last()!;
  back();
  await sing(x);
  if (x.phone.last()!.n === n) {
    const same = await x.look();
    check(
      `${name}: вернулись к той же песне, это ещё не смена`,
      same.in === "A" && !same.words.includes("pass"),
      same.words,
    );
  }
  await waits(x);
  const last = (await next(x)).at(-1)!;
  check(`${name}: дальше песни, и страница новая`, last.in === "B" && last.sounds, last);
  check(`${name}: хозяину писать не о чем`, !x.fails.length, x.fails);
  x.phone.end();
}
async function wait() {
  const s = await studio(`${dir}/wait`, PORT);
  // Полночь смотрим на своём сервере: часы у него переведены, страница берёт время оттуда
  const time = (day: number, h: number, m: number) => new Date(2026, 11, day, h, m).getTime();
  const at = (now: number) => ({ BUN_OPTIONS: "--preload ./test/midnight-clock.ts", NOW_IS: String(now) });
  const night = await studio(`${dir}/night`, PORT + 1, at(time(28, 23, 32)));
  const browser = await chrome();
  const [game, story, pause, panel, moment, late] = await Promise.all(
    [s, s, s, s, s, night].map((x) => screen(browser, x.base, PC, x === night ? { time: time(28, 23, 32) } : {})),
  );
  const all = [game!, story!, pause!, panel!, moment!];
  await Promise.all([...all, late!].map(sing));
  const B = release("B");
  await Promise.all([s.deploy(B), night.deploy(B, at(time(28, 23, 40)))]);
  await Promise.all([...all, late!].map((x) => x.phone.ready()));
  const act = (x: Guest, a: string, v?: string | number) => () => x.phone.act(a, v);
  const sees = (x: Guest, what: (p: View) => boolean) => () => until(() => what(x.phone.last()!), 3000);
  await Promise.all([
    busy(
      game!,
      "игра",
      act(game!, "tile", "battle"),
      // Дошли до вопроса с клипом: он занимает то же видео, и потом песня ставится в него заново
      async () => {
        await sees(game!, (p) => p.mode === "game")();
        for (let i = 0; i < 12 && !game!.phone.last()!.game?.media; i++) {
          game!.phone.act("ok");
          await Bun.sleep(400);
        }
        return until(async () => (await game!.look()).src.includes(game!.phone.last()!.game!.media!.clip), 3000);
      },
      act(game!, "go", "clip"),
    ),
    busy(
      story!,
      "новости",
      act(story!, "tile", "news"),
      sees(story!, (p) => p.mode === "story"),
      act(story!, "go", "clip"),
    ),
    busy(
      pause!,
      "пауза",
      act(pause!, "play", 0),
      sees(pause!, (p) => p.paused),
      act(pause!, "play", 1),
    ),
    busy(
      moment!,
      "«Особый момент»",
      () => {
        const draft = { to: "Вега", from: "Орион", words: "", ask: "", song: null };
        moment!.phone.send({ part: "moment", data: { do: "start", draft } });
      },
      sees(moment!, (p) => p.story?.name === "moment"),
      () => moment!.phone.send({ part: "moment", data: { do: "stop", step: moment!.phone.last()!.story!.step } }),
    ),
    busy(panel!, "открыты настройки", act(panel!, "up"), () => finish(panel!), act(panel!, "panel")),
    (async () => {
      const x = late!;
      await sing(x);
      await Bun.sleep(4000);
      const now = await x.look();
      check("скоро полночь: новую страницу даже не грузим", !now.frames && now.in === "A", now);
      const later = time(29, 0, 31);
      await x.run(`(window.ahead = ${later - Date.now()})`);
      await night.deploy(B, at(later));
      await x.phone.ready();
      await sing(x);
      check("полчаса после полуночи: ждёт", await waits(x), await x.look());
      check("и сменилась", (await next(x)).at(-1)!.in === "B");
      x.phone.end();
    })(),
  ]);
  await browser.close();
  await Promise.all([s.stop(), night.stop()]);
}

/** Долгая пауза и сон. Песня не меняется, а страница меняется: стоит всё там же и по нажатию играет с того же места */
async function rest() {
  const browser = await chrome(true);
  /** Дольше любой проверки: до кого очередь не дошла, тот сам не обновится */
  const queue = { SHOW_FRESH: String(30 * 86_400) };
  type Case = { s: Awaited<ReturnType<typeof studio>>; x: Guest };
  const pause = async ({ phone }: Guest, mode: "clip" | "menu") => {
    phone.act("play", 0);
    if (mode === "menu") phone.act("go", "menu");
    const stands = await until(() => phone.last()!.paused && phone.last()!.mode === mode, 4000);
    await Bun.sleep(NOTICE);
    return stands;
  };
  /** После скачка часов страница ждёт, пока сервер подаст голос. Дождались и дали ей дважды посмотреть на себя */
  const voice = async (x: Guest) => {
    await Bun.sleep(100); // голос, который прозвучал до скачка, мог дойти до нас чуть позже
    const was = x.pings();
    if (!(await until(() => x.pings() > was, 12_000))) throw new Error("сервер не подал голос после скачка часов");
    await Bun.sleep(2200);
  };
  /** Связь пропала и вернулась: дальше считаем экраны с этого места. Новая страница бывает быстрее, чем мы спросим */
  const rejoined = async ({ phone: { tvs } }: Guest) => {
    await until(() => tvs.includes(0) && tvs.at(-1) === 1);
    tvs.splice(0, tvs.lastIndexOf(0) + 1);
  };
  /** Страница сменилась на паузе, и дальше всё как было */
  async function changed(name: string, x: Guest, to: string, was: { at: number; n: number; mode: string }) {
    const came = await until(async () => (await x.look()).in === to, 40_000);
    const now = await x.look();
    check(`${name}: страница новая`, came && now.full && !now.warn && !now.idle && !now.ident, now);
    await alone(name, x);
    const it = x.phone.last()!;
    check(`${name}: та же пауза той же песни`, it.paused && it.n === was.n && it.mode === was.mode && !now.sounds, [
      it.paused,
      it.n,
      it.mode,
      was,
    ]);
    single(name, x);
    await x.shot(name);
    x.phone.act("go", "clip");
    x.phone.act("play", 1);
    const goes = await until(async () => (await x.look()).sounds, 8000);
    const after = await x.look();
    check(`${name}: сняли, и звучит с того же места`, goes && !after.warn && Math.abs(after.at - was.at) < 3, [
      was.at,
      after,
    ]);
    check(`${name}: в паузы между песнями это не попало`, !x.gaps.some((g) => g.swap), x.gaps);
    const last = (await next(x)).at(-1)!;
    check(`${name}: следующая песня там же`, last.in === to && last.sounds && !last.warn, last);
    check(`${name}: без перезагрузки, писать не о чем`, x.loads() === 1 && !x.fails.length, x.fails);
  }
  const place = async (x: Guest) => {
    const { n, mode } = x.phone.last()!;
    return { at: (await x.look()).at, n, mode };
  };

  const cases: [name: string, env: object, work: (name: string, it: Case) => Promise<void>][] = [
    [
      "пауза в меню",
      {},
      async (name, { s, x }) => {
        check(`${name}: стоим`, await pause(x, "menu"));
        await s.deploy(release("menu"));
        await x.phone.ready();
        await Bun.sleep(3000);
        check(`${name}: первую минуту не трогаем`, !(await x.look()).frames);
        await idle(x, 50);
        const { sel } = x.phone.last()!;
        x.phone.act("right");
        await until(() => x.phone.last()!.sel !== sel, 3000);
        await Bun.sleep(1500);
        await idle(x, 45); // с запасом до минуты: голос сервера может и опоздать
        await voice(x);
        const now = await x.look();
        check(`${name}: меню листали с телефона, минуту считаем заново`, !now.frames && now.in === "A", now);
        x.phone.tvs.length = 0;
        const was = await place(x);
        await idle(x, 15);
        await changed(name, x, "menu", was);
      },
    ],
    [
      "новая ждала конца песни",
      {},
      async (name, { s, x }) => {
        await s.deploy(release("clip"));
        check(`${name}: ждёт`, await waits(x), await x.look());
        await sing(x);
        check(`${name}: стоим`, await pause(x, "clip"));
        await Bun.sleep(2000);
        const same = await x.look();
        check(`${name}: на короткой паузе страница прежняя`, same.in === "A" && !same.words.includes("pass"), same);
        x.phone.tvs.length = 0;
        const was = await place(x);
        await idle(x, 61);
        await changed(name, x, "clip", was);
      },
    ],
    [
      "проспал выкладку на паузе",
      queue,
      async (name, { s, x }) => {
        check(`${name}: стоим`, await pause(x, "menu"));
        const was = await place(x);
        await s.deploy(release("slept"));
        await x.phone.ready();
        await idle(x, 61);
        await voice(x);
        check(`${name}: пока не спал, ждёт очереди`, !(await x.look()).frames);
        x.phone.tvs.length = 0;
        await sleep(x); // во сне связь пропала, и он подключается заново
        await rejoined(x);
        await changed(name, x, "slept", was);
      },
    ],
    [
      "проснулся раньше Wi-Fi",
      queue,
      async (name, { s, x }) => {
        check(`${name}: стоим`, await pause(x, "clip"));
        const was = await place(x);
        const dawn = release("dawn");
        await s.deploy(dawn);
        await x.phone.ready();
        await idle(x, 61);
        await voice(x);
        x.phone.tvs.length = 0;
        await s.stop();
        await sleep(x);
        await Bun.sleep(4000);
        const now = await x.look();
        check(`${name}: без связи новую не просим`, !now.words.includes("ask") && now.in === "A", now);
        await s.deploy(dawn);
        await x.phone.ready();
        await until(() => x.phone.tvs.includes(1));
        x.phone.tvs.splice(0, x.phone.tvs.indexOf(1));
        await changed(name, x, "dawn", was);
      },
    ],
    [
      "проспал и поёт",
      queue,
      async (name, { s, x }) => {
        await s.deploy(release("awake"));
        await x.phone.ready();
        await sing(x);
        await Bun.sleep(3000);
        check(`${name}: пока не спал, ждёт очереди`, !(await x.look()).frames);
        await sleep(x);
        check(`${name}: проснулся, и новая сразу грузится`, await waits(x), await x.look());
        const now = await x.look();
        check(`${name}: песню не прерываем`, now.in === "A" && now.sounds && !now.words.includes("pass"), now);
        const last = (await next(x)).at(-1)!;
        check(`${name}: со следующей страница новая`, last.in === "awake" && last.sounds && last.full, last);
        check(`${name}: писать не о чем`, x.loads() === 1 && !x.fails.length, x.fails);
      },
    ],
    [
      "на паузе не вышло",
      {},
      async (name, { s, x }) => {
        check(`${name}: стоим`, await pause(x, "clip"));
        const was = await place(x);
        await s.deploy(spoil("mute", "window.WebSocket = class { static OPEN = 1; close() {} };"));
        await x.phone.ready();
        await idle(x, 61);
        check(`${name}: плееры вернулись`, await until(async () => (await x.look()).words.includes("stay"), 40_000));
        const now = await x.look();
        check(`${name}: прежняя стоит на паузе`, now.in === "A" && now.old && !now.frames && !now.sounds, now);
        check(`${name}: одна запись в журнале`, x.fails.join() === "Fresh page: did not connect", x.fails);
        x.phone.act("play", 1);
        const goes = await until(async () => (await x.look()).sounds, 8000);
        const after = await x.look();
        check(`${name}: сняли, и звучит с того же места`, goes && Math.abs(after.at - was.at) < 3, [was.at, after]);
      },
    ],
    [
      "на паузе клип не открылся",
      {},
      async (name, { s, x }) => {
        check(`${name}: стоим`, await pause(x, "clip"));
        const was = await place(x);
        // Пока плеер у новой страницы, любой клип для него пропал
        const code = `addEventListener("message", (e) => { if (e.data.fresh !== "go") return;
          const v = parent.players.all.video;
          const { get, set } = Object.getOwnPropertyDescriptor(parent.HTMLMediaElement.prototype, "src");
          Object.defineProperty(v, "src", { configurable: true, get() { return get.call(v); }, set(to) {
            if (${gone}) delete v.src;
            set.call(v, ${gone} ? to : "/clip/none");
          } });
        });`;
        // Отказ приходит не сразу: поспеши новая сказать «играю», и возвращать эфир было бы уже некому
        await x.page.route(/\/clip\/none/, (r) => Bun.sleep(2000).then(() => r.fulfill({ status: 404 })));
        await s.deploy(spoil("torn", code));
        await x.phone.ready();
        await idle(x, 61);
        check(`${name}: плееры вернулись`, await until(async () => (await x.look()).words.includes("stay"), 40_000));
        await Bun.sleep(5000);
        const now = await x.look();
        const it = x.phone.last()!;
        check(`${name}: прежняя стоит на паузе`, now.in === "A" && !now.frames && !now.sounds && !now.warn, now);
        check(`${name}: вечер сам с паузы не снялся`, it.paused && it.n === was.n, [it.paused, it.n, was.n]);
        check(`${name}: одна запись в журнале`, x.fails.join() === "Fresh page: clip does not open", x.fails);
        x.phone.act("play", 1);
        const goes = await until(async () => (await x.look()).sounds, 8000);
        const after = await x.look();
        check(`${name}: сняли, и звучит с того же места`, goes && Math.abs(after.at - was.at) < 3, [was.at, after]);
      },
    ],
    [
      "клип сломался на паузе",
      {},
      async (name, { x }) => {
        check(`${name}: стоим`, await pause(x, "clip"));
        const { n, at } = await place(x);
        let torn = true;
        // Сервер жив, не отдаётся один этот клип
        await x.page.route(/\/clip\/.*torn/, (r) => (torn ? r.abort() : r.continue()));
        await x.run(`(() => { const v = document.querySelector("video"), at = v.currentTime;
          v.src = "/clip/${x.phone.last()!.song.clip}?torn"; v.currentTime = at; })()`);
        await Bun.sleep(11_000); // две неудачи позади, до третьей попытки ещё несколько секунд
        const it = x.phone.last()!;
        const now = await x.look();
        check(`${name}: песню не листаем, вечер стоит`, it.paused && it.n === n && !now.warn, [
          it.paused,
          it.n,
          n,
          now,
        ]);
        torn = false;
        await x.page.mouse.click(640, 360); // так ОК приходит на телевизоре с курсором
        const goes = await until(async () => (await x.look()).sounds, 8000);
        const after = await x.look();
        check(
          `${name}: один щелчок, и играет она же с того же места`,
          goes && x.phone.last()!.n === n && !after.warn && Math.abs(after.at - at) < 3,
          [n, x.phone.last()!.n, at, after],
        );
      },
    ],
  ];
  await Promise.all(
    cases.map(async ([name, env, work], i) => {
      const s = await studio(`${dir}/rest${i}`, PORT + i, env);
      const x = await screen(browser, s.base, TELLY, { each: true, sleepy: true });
      await sing(x);
      await work(name, { s, x }).catch((e: Error) =>
        check(`${name}: ${e.message.split("\n").slice(0, 3).join(" ")}`, false),
      );
      x.phone.end();
      await s.stop();
    }),
  );
  await browser.close();
}

/** Что бы ни случилось с новой страницей, вечер идёт дальше */
async function fail() {
  const browser = await chrome();
  const start = async (port: number) => {
    const s = await studio(`${dir}/${port}`, port);
    const x = await screen(browser, s.base);
    await sing(x);
    return { s, x };
  };
  const end = async ({ s, x }: Awaited<ReturnType<typeof start>>) => {
    x.phone.end();
    await s.stop();
  };
  const plays = async (x: Guest, name: string) => {
    await sing(x);
    const last = (await next(x)).at(-1)!;
    check(`${name}: вечер идёт на прежней странице`, last.in === "A" && last.old && last.sounds && last.full, last);
    check(`${name}: рамки не осталось`, !last.frames);
  };
  /** Главный файл новой страницы не доехал */
  async function broken() {
    const it = await start(PORT);
    const { s, x } = it;
    await s.deploy(release("lost", (html) => html.replace(/\/assets\/index-[\w-]+\.js/g, "/assets/none.js")));
    check("новая не открылась: прежняя узнала", await until(() => x.fails.length, 25_000), await x.look());
    await plays(x, "новая не открылась");
    await Bun.sleep(3000);
    check("одна запись в журнале", x.fails.length === 1 && x.fails[0]!.startsWith("Fresh page: "), x.fails);
    check("второй раз ту же не пробуем", !(await x.look()).frames);
    await end(it);
  }
  /** Посредник или память браузера вместо новой отдают прежнюю */
  async function stranger() {
    const it = await start(PORT + 1);
    const { s, x } = it;
    const old = await Bun.file(`${DIST}/index.html`).text();
    await x.page.route(/\/swap\//, (r) => r.fulfill({ body: old, contentType: "text/html" }));
    await s.deploy(release("other"));
    check("отдали не ту страницу: рамку убрали", await until(() => x.fails.length, 25_000), await x.look());
    await Bun.sleep(4000);
    const { words, frames } = await x.look();
    check("второй раз не просим", words.filter((w) => w === "ask").length === 1 && !frames, words);
    check("одна запись в журнале", x.fails.join() === "Fresh page: another page came", x.fails);
    await plays(x, "отдали не ту страницу");
    await end(it);
  }
  /** Сервер пропал ровно тогда, когда песня сменилась */
  async function dead() {
    const it = await start(PORT + 2);
    const { s, x } = it;
    const B = release("dead");
    await s.deploy(B);
    check("сервер упадёт: новая ждёт", await waits(x), await x.look());
    const { n } = x.phone.last()!;
    x.phone.act("next");
    await until(() => x.phone.last()!.n > n);
    await s.stop();
    check(
      "сервер упал посреди замены: прежняя поёт дальше сама",
      await until(async () => {
        const now = await x.look();
        return now.words.includes("pass") && now.in === "A" && now.old && now.sounds && !now.frames;
      }),
      await x.look(),
    );
    await s.deploy(B);
    await x.phone.ready();
    check("запись в журнале", /^Fresh page: (did not connect|lost the link)$/.test(x.fails.join()), x.fails);
    await plays(x, "сервер вернулся");
    await end(it);
  }
  /** Пока новая ждала, выложили ещё одну. Потом правка одного пульта */
  async function twice() {
    const it = await start(PORT + 3);
    const { s, x } = it;
    await s.deploy(release("early"));
    check("две выкладки подряд: первая ждёт", await waits(x), await x.look());
    const later = release("later");
    await s.deploy(later);
    await until(async () => (await x.look()).words.filter((w) => w === "ask").length === 2, 20_000);
    check("вместо неё ждёт вторая", (await waits(x)) && (await x.look()).frames === 1, await x.look());
    await sing(x);
    const last = (await next(x)).at(-1)!;
    check("и встала последняя", last.in === "later" && last.sounds && last.full, last);
    // Оборвись связь раньше, чем новая скажет «играю», эфир вернулся бы прежней: это проверяет edge
    await alone("последняя", x);
    await s.deploy(edit(later, `${dir}/pult`, "p", "pult"));
    await x.run(LATER);
    await x.phone.joined();
    await sing(x);
    await Bun.sleep(5000);
    check("поправили только пульт: у телевизора ничего", (await x.look()).frames === 1 && !x.fails.length, x.fails);
    await end(it);
  }
  /** Рубильник повернули, пока новая ждала: рамку убрали. Вернули: она ждёт снова и выходит в эфир. Файл сервер смотрит
   *  раз в несколько секунд, поэтому у каждого рубильника свой вечер, и идут они рядом */
  async function lever(port: number, file: string, to: string, name: string, off: string, on: string) {
    const it = await start(port);
    const { s, x } = it;
    await s.deploy(release(to));
    check(`${name}: новая ждёт`, await waits(x), await x.look());
    writeFileSync(`${s.data}/${file}`, "");
    check(off, await until(async () => !(await x.look()).frames));
    await plays(x, name);
    rmSync(`${s.data}/${file}`);
    await sing(x);
    check(on, await waits(x), await x.look());
    const last = (await next(x)).at(-1)!;
    check(`${name}: включили, и новая встала`, last.in === to && last.sounds && last.full, last);
    await end(it);
  }
  const every = () =>
    lever(PORT + 4, OFF, "every", "рубильник", "рубильник выключили: рамку убрали", "включили: снова ждёт");
  const midway = () =>
    lever(
      PORT + 5,
      SWAP_OFF,
      "midway",
      "второй рубильник",
      "второй рубильник, только для замены посреди вечера: рамку убрали",
      "включили и его: снова ждёт",
    );
  const fall = (e: Error) => check(e.message.split("\n").slice(0, 3).join(" "), false);
  await Promise.all([broken, stranger, dead, twice, every, midway].map((x) => x().catch(fall)));
  await browser.close();
}

/** Случаи рядом, у каждого свой вечер. Один сорвался, остальные доходят до конца: браузер у них общий */
const each = <T extends [name: string, ...unknown[]]>(cases: T[], work: (it: T, i: number) => Promise<void>) =>
  Promise.all(
    cases.map((it, i) =>
      work(it, i).catch((e: Error) => check(`${it[0]}: ${e.message.split("\n").slice(0, 3).join(" ")}`, false)),
    ),
  );
const gone = "!self.parent"; // рамку убрали, а код её плеер ещё зовёт
/** Новая страница взяла плееры и не справилась: прежняя получает их назад и играет ту же песню. Без перезагрузки */
async function returned(browser: Chrome, port: number) {
  const video = "parent.players.all.video";
  const go = (code: string) => `addEventListener("message", (e) => { if (e.data.fresh === "go") { ${code} } });`;
  const hold = (say: string) => go(`const v = ${video}; v.play = () => ${gone} ? (delete v.play, v.play()) : ${say};`);
  const cases: [name: string, code: string, why: string, ms: number][] = [
    ["молчит", hold("new Promise(() => {})"), "does not play", 14_000],
    ["просит нажать", hold(`Promise.reject(new DOMException("", "NotAllowedError"))`), "no sound", 3500],
    ["упала", go(`setTimeout(() => { throw new Error("проверка"); }, 250);`), "broke, Uncaught Error: проверка", 4000],
    ["не подключилась", `window.WebSocket = class { static OPEN = 1; close() {} };`, "did not connect", 6000],
  ];
  await each(cases, async ([name, code, why, ms], i) => {
    const s = await studio(`${dir}/back${i}`, port + i);
    const x = await screen(browser, s.base, PC, { each: true });
    await sing(x);
    // Chrome считает и SVG-картинки. До обоих замеров показываем титр с его лентой.
    x.phone.act("seek", 2);
    check(
      `${name}: до обновления показан титр`,
      await until(() => x.run(`!!document.querySelector("#now.show .scratch")`)),
    );
    await sing(x);
    const docs = (await heap(x)).docs;
    await s.deploy(spoil(`back${i}`, code));
    check(`${name}: ждёт`, await waits(x), await x.look());
    await x.run('void (window.failedDoc = new WeakRef(document.querySelector("iframe").contentDocument))');
    x.phone.tvs.length = 0;
    const { n } = x.phone.last()!;
    const born = Date.now();
    x.phone.act("next");
    const came = await until(async () => {
      const now = await x.look();
      return now.words.includes("stay") && now.sounds && now.in === "A";
    }, ms);
    const now = await x.look();
    const { song, n: later } = x.phone.last()!;
    check(`${name}: прежняя поёт дальше (${Date.now() - born} мс)`, came && now.old && !now.frames && now.full, now);
    check(`${name}: песню не пропустили, и она с начала`, later === n + 1 && now.at < 3, [n, later, now.at]);
    check(`${name}: это она и есть`, now.src.startsWith("blob:") || now.src.includes(song.clip), [now.src, song.clip]);
    single(name, x);
    // Одна на всё: сама новая страница о своей беде молчит, иначе запись подняла бы дежурного
    check(`${name}: одна запись в журнале`, x.fails.join() === `Fresh page: ${why}`, x.fails);
    check(`${name}: без перезагрузки`, x.loads() === 1);
    await keys(x, (key) => x.page.keyboard.press(key));
    await x.page.keyboard.press("f");
    check(`${name}: F выходит из полного экрана`, await until(async () => !(await x.look()).full, 3000));
    await sing(x);
    const last = (await next(x)).at(-1)!;
    check(`${name}: и следующая песня на прежней странице`, last.in === "A" && last.sounds && !last.warn, last);
    const left = (await heap(x)).docs;
    const released = (await x.run("!window.failedDoc.deref()")) === true;
    check(`${name}: от неудачной ничего не осталось в памяти`, released && left <= docs, { docs, left, released });
    x.phone.end();
    await s.stop();
  });
  // Одна из страниц падала нарочно
  errors.splice(0, errors.length, ...errors.filter((e) => e !== "проверка"));
}

/** Беда приходит в самый неудобный миг: между словами двух страниц. Эфир всё равно один, и он звучит */
async function edge() {
  const browser = await chrome(true);
  const video = "parent.players.all.video";
  /** Слово, которое новая страница говорит окну: сразу после него делаем своё. Подменяем, когда плееры уже у неё: до
   *  этого тем же postMessage с окном говорит прежняя */
  const after = (word: string, code: string) => `addEventListener("message", (e) => {
    if (e.data.fresh !== "go") return;
    const post = parent.postMessage;
    parent.postMessage = function (m, to) { post.call(parent, m, to); if (m.fresh === "${word}") { parent.postMessage = post; ${code} } };
  });`;
  /** Новая берёт видео, а играть оно не начинает, пока не попросят ещё раз */
  const hold = `addEventListener("message", (e) => { if (e.data.fresh !== "go") return;
    const v = ${video}; v.play = () => { delete v.play; return new Promise(() => {}); }; });`;
  const said = async (x: Guest, word: string) => (await x.look()).words.includes(word);
  /** Прежняя страница снова в эфире, и дальше вечер идёт как шёл */
  async function kept(name: string, x: Guest, why: string, home = "A") {
    const ok = await until(async () => {
      const now = await x.look();
      return now.sounds && now.in === home && now.frames === (home === "A" ? 0 : 1);
    }, 6000);
    const now = await x.look();
    check(`${name}: прежняя поёт дальше`, ok && now.full && !now.warn && !now.nested, now);
    await Bun.sleep(1500);
    check(`${name}: одна запись в журнале`, x.fails.join() === `Fresh page: ${why}`, x.fails);
    await sing(x);
    const last = (await next(x)).at(-1)!;
    check(`${name}: и следующая песня там же`, last.in === home && last.sounds && !last.warn, last);
    single(name, x);
    check(`${name}: без перезагрузки`, x.loads() === 1);
  }
  let port = PORT;
  type Case = { s: Awaited<ReturnType<typeof studio>>; x: Guest };
  async function one(name: string, work: (it: Case) => Promise<void>) {
    const own = port++;
    const s = await studio(`${dir}/edge${own - PORT}`, own);
    const x = await screen(browser, s.base, PC, { each: true });
    await sing(x);
    await work({ s, x }).catch((e: Error) => check(`${name}: ${e.message.split("\n").slice(0, 3).join(" ")}`, false));
    x.phone.end();
    await s.stop();
  }
  /** Новая сборка ждёт в рамке, и песня сменилась */
  async function turn(name: string, { s, x }: Case, dist: string) {
    await s.deploy(dist);
    check(`${name}: ждёт`, await waits(x), await x.look());
    await sing(x); // Аркадий мог заговорить: тогда страница осталась бы прежней
    x.phone.tvs.length = 0;
    x.phone.act("next");
  }

  const cases: Record<string, (name: string, it: Case) => Promise<void>> = {
    /** Упала, пока прежняя освобождала плееры: слова «не вышло» и «отдаю» разминулись */
    async "упала ровно на смене"(name, it) {
      const code = `const v = ${video}, pause = v.pause;
        v.pause = function () { delete v.pause; parent.postMessage({ fresh: "fail", why: "test" }, location.origin); pause.call(v); };`;
      await turn(name, it, spoil("cross", code));
      await until(() => said(it.x, "fail"), 4000);
      const { words } = await it.x.look();
      check(`${name}: это она и есть`, words.indexOf("fail") < words.indexOf("pass"), words);
      await kept(name, it.x, "test");
    },
    /** Посредник отдал в рамку сборку, которая о договоре не знает и сразу включает эфир. Особого адреса у неё нет */
    async "сборка без договора"(name, { s, x }) {
      await x.page.route(/\/swap\//, (r) => r.fulfill({ status: 404, body: "" }));
      x.phone.tvs.length = 0;
      await s.deploy(spoil("ancient", `history.replaceState(null, "", "/tv");`));
      await until(() => x.phone.tvs.at(-1) === 1);
      x.phone.tvs.length = 0; // пока сервер перезапускали, экранов у него не было
      await until(() => said(x, "ask"), 20_000);
      await until(() => x.fails.length, 6000);
      await Bun.sleep(3000);
      const { words, frames } = await x.look();
      check(`${name}: рамку убрали, второй раз не просим`, !frames && words.join() === "ask,lost", words);
      await kept(name, x, "no such page");
    },
    /** Подключилась, и связь тут же пропала насовсем */
    async "связь оборвалась"(name, it) {
      const code = `let ws; const Real = WebSocket;
        window.WebSocket = class extends Real { constructor(url) { super(url); ws = this; } };
        ${after("here", `ws.close(); window.WebSocket = class { static OPEN = 1; close() {} };`)}`;
      await turn(name, it, spoil("cut", code));
      check(`${name}: успела показаться`, await until(() => said(it.x, "here"), 4000), (await it.x.look()).words);
      await kept(name, it.x, "lost the link");
    },
    /** То же, но на миг позже: «играю» уже сказано, прежнюю отпускают. Возвращать эфир некому, новая справляется сама */
    async "связь моргнула вслед за «играю»"(name, it) {
      const { x } = it;
      const code = `let ws; const Real = WebSocket;
        window.WebSocket = class extends Real { constructor(url) { super(url); ws = this; } };
        ${after("plays", "ws.close();")}`;
      await turn(name, it, spoil("wink", code));
      check(`${name}: эфир у новой`, await until(async () => (await x.look()).in === "wink", 6000), await x.look());
      await Bun.sleep(1500);
      const now = await x.look();
      check(`${name}: назад не просится`, now.words.includes("plays") && !now.words.includes("fail"), now.words);
      check(`${name}: поёт`, now.sounds && now.frames === 1 && !now.warn, now);
      check(`${name}: и снова на связи`, await until(() => x.phone.last()!.tvs === 1, 5000));
      await sing(x);
      const last = (await next(x)).at(-1)!;
      check(`${name}: слушается пульта`, last.in === "wink" && last.sounds, last);
      check(`${name}: хозяину писать не о чем`, !x.fails.length, x.fails);
    },
    /** Плееры уже отдали, а сервер говорит: не меняйтесь */
    async "рубильник повернули в последний миг"(name, it) {
      const code = `window.WebSocket = class extends WebSocket {
        set onmessage(f) { super.onmessage = f && ((e) => f({ data: String(e.data).replace('"swap":true', '"swap":false') })); }
      };`;
      await turn(name, it, spoil("switch", code));
      check(`${name}: плееры вернули`, await until(() => said(it.x, "stay"), 5000), (await it.x.look()).words);
      const { words } = await it.x.look();
      check(`${name}: новую не показали`, !words.includes("here") && !words.includes("plays"), words);
      await kept(name, it.x, "not wanted any more");
    },
    /** «Особый момент» прибирает за собой через две секунды, а плееры к этому времени уже чужие */
    async "после «Особого момента»"(name, { s, x }) {
      await x.run(
        `(() => { const real = setTimeout; window.setTimeout = (f, ms, ...more) => real(f, ms === 1800 ? 9000 : ms, ...more); })()`,
      );
      await s.deploy(release("tidy"));
      check(`${name}: ждёт`, await waits(x), await x.look());
      const draft = { to: "Вега", from: "Орион", words: "", ask: "", song: null };
      const theme = `["theme1", "theme2"].some((k) => { const a = window.players.all[k]; return !a.paused && a.volume > 0.05 && a.currentTime > 0; })`;
      const start = async () => {
        x.phone.send({ part: "moment", data: { do: "start", draft } });
        return until(() => x.run(theme), 20_000);
      };
      check(`${name}: музыка звучит`, await start());
      x.phone.send({ part: "moment", data: { do: "stop", step: x.phone.last()!.story!.step } });
      const since = Date.now();
      await until(async () => (await x.look()).sounds, 8000);
      const last = (await next(x)).at(-1)!;
      check(`${name}: страница сменилась раньше уборки`, last.in === "tidy" && Date.now() - since < 8000, last);
      check(`${name}: второй момент звучит у новой`, await start());
      await Bun.sleep(Math.max(0, since + 10_000 - Date.now()));
      check(`${name}: и уборка первого его не глушит`, !!(await x.run(theme)));
      x.phone.send({ part: "moment", data: { do: "stop", step: x.phone.last()!.story!.step } });
      const sings = async () => {
        const now = await x.look();
        return !x.phone.last()!.story && now.in === "tidy" && now.m === "clip" && now.sounds && !now.warn;
      };
      check(`${name}: и песня возвращается со звуком`, await until(sings), await x.look());
      check(`${name}: хозяину писать не о чем`, !x.fails.length, x.fails);
    },
    /** Прежняя сама живёт в рамке, а следующая не вышла */
    async "вторая замена не вышла"(name, it) {
      const { s, x } = it;
      await s.deploy(release("good"));
      check(`${name}: первая ждёт`, await waits(x), await x.look());
      check(`${name}: первая встала`, (await next(x)).at(-1)!.in === "good");
      await alone(name, x);
      await sing(x);
      await x.run(LATER);
      const code = `addEventListener("message", (e) => { if (e.data.fresh !== "go") return;
        const v = ${video}; v.play = () => { delete v.play; return Promise.reject(new DOMException("", "NotAllowedError")); }; });`;
      await turn(name, it, spoil("worse", code));
      // «Играй дальше» окно говорит уже рамке, здесь его не слышно
      check(`${name}: это она и есть`, await until(() => said(x, "fail"), 5000), (await x.look()).words);
      await kept(name, x, "no sound", "good");
      check(`${name}: в плеерах не осталось чужого кода`, !(await x.look()).alien!.length, (await x.look()).alien);
      await keys(x, (key) => x.page.keyboard.press(key));
    },
    /** Новая уже на экране, но ещё не запела, а фокус остался снаружи */
    async "нажали, пока не запела"(name, it) {
      const { x } = it;
      await turn(name, it, spoil("early", hold));
      check(`${name}: показалась`, await until(() => said(x, "here"), 4000), (await x.look()).words);
      await x.run(`(document.activeElement.blur(), window.focus(), 0)`);
      const early = !(await said(x, "plays"));
      await x.page.keyboard.press("Enter");
      check(`${name}: ОК ставит на паузу`, (await until(() => x.phone.last()!.paused, 3000)) && early, early);
      check(
        `${name}: эфир у новой`,
        await until(async () => (await x.look()).in === "early" && (await said(x, "plays")), 4000),
      );
      await x.page.keyboard.press("Enter");
      check(`${name}: ОК, и песня звучит`, await until(async () => (await x.look()).sounds, 5000), await x.look());
      check(`${name}: хозяину писать не о чем`, !x.fails.length, x.fails);
    },
    /** Данные всё едут и едут, а песни нет: полминуты это предел */
    async "еле грузится"(name, it) {
      const { x } = it;
      const code = `${hold.replace("delete v.play; return", "return")}
        setInterval(() => parent.postMessage({ fresh: "loads" }, location.origin), 500);
        addEventListener("pagehide", () => delete ${video}.play);`;
      await turn(name, it, spoil("slow", code));
      check(`${name}: показалась`, await until(() => said(x, "here"), 4000), (await x.look()).words);
      // Предел окно считает по своим часам: пускаем их быстрее. Скачком нельзя и намного быстрее тоже: страница решит, что
      // сервер замолчал, и порвёт связь. Миг отказа отмечает само окно: наш опрос под нагрузкой опоздал бы
      await x.run(`(() => {
        const day = Date.now.bind(Date), from = day();
        Date.now = () => from + (day() - from) * 1.8;
        addEventListener("message", (e) => { if (e.data && e.data.fresh === "stay") window.stayed = Date.now(); });
        window.steady = () => { const at = Date.now(), then = day(); Date.now = () => at + day() - then; };
      })()`);
      const since = Number(await x.run("Date.now()"));
      const born = performance.now();
      const gave = await until(() => said(x, "stay"), 30_000);
      const sec = Math.round((Number(await x.run("window.stayed")) - since) / 1000);
      const real = performance.now() - born;
      await x.run("window.steady()");
      check(`${name}: ждём полминуты, не дольше (${sec} с)`, gave && sec >= 28 && sec <= 32, sec);
      check(`${name}: данные едут, и обычный срок продлевается`, real > 10_000, real);
      await kept(name, x, "does not play");
    },
  };
  const only = process.env.ONLY;
  await Promise.all(
    Object.entries(cases)
      .filter(([name]) => !only || name.includes(only))
      .map(([name, work]) => one(name, (it) => work(name, it))),
  );
  await browser.close();
}

/** Пульт нажали в те самые миллисекунды, пока новая страница подключалась. Это не поломка: она показывает то, что просили */
async function pressed(browser: Chrome, port: number) {
  // Ждёт секунду с небольшим, прежде чем выйти в эфир: в неё и попадаем. Дольше трёх окно ждать не станет
  const slow = `addEventListener("message", (e) => {
    if (e.data.fresh !== "go" || e.data.late) return;
    e.stopImmediatePropagation();
    const { origin, source } = e;
    setTimeout(() => dispatchEvent(new MessageEvent("message", { data: { ...e.data, late: true }, origin, source })), 1200);
  });`;
  const cases: [name: string, into: [string, (string | number)?], back: [string, (string | number)?]][] = [
    ["пауза", ["play", 0], ["play", 1]],
    ["игра", ["tile", "battle"], ["go", "clip"]],
    ["«На ТВ»", ["go", "tv"], ["go", "clip"]],
  ];
  await each(cases, async ([name, into, from], i) => {
    const s = await studio(`${dir}/rush${i}`, port + i);
    const x = await screen(browser, s.base, PC, { each: true });
    await sing(x);
    await s.deploy(spoil(`rush${i}`, slow));
    check(`${name}: новая ждёт`, await waits(x), await x.look());
    // Срок, за который новая должна запеть, здесь короче. Настоящий проходит случай «молчит»
    await x.run(`(() => {
      const real = window.setTimeout;
      window.cut = 0;
      window.setTimeout = (f, ms, ...more) => {
        const its = more[0] === "does not play";
        if (its) window.cut++;
        return real(f, its ? Math.min(ms, 4000) : ms, ...more);
      };
    })()`);
    x.phone.tvs.length = 0;
    x.phone.act("next");
    check(`${name}: эфир отдали`, await until(async () => (await x.look()).words.includes("pass"), 4000));
    const early = !(await x.look()).words.includes("here");
    x.phone.act(...into);
    const plays = await until(async () => (await x.look()).words.includes("plays"), 6000);
    const { words } = await x.look();
    check(`${name}: успели до подключения, новая его пережила`, early && plays, words);
    check(`${name}: сначала «показывайте», потом «играю»`, words.indexOf("here") < words.indexOf("plays"), words);
    await alone(name, x);
    const now = x.phone.last()!;
    const kept =
      name === "пауза" ? now.paused && !(await x.look()).sounds : now.mode === (name === "игра" ? "game" : "tv");
    check(`${name}: на экране то, что просили`, kept, [now.mode, now.paused]);
    // Раньше через двадцать секунд страницу перезагружали. Ждём дольше укороченного срока
    check(`${name}: срок и правда укорочен`, Number(await x.run("window.cut")) > 0);
    await Bun.sleep(5000);
    check(
      `${name}: и дальше всё спокойно`,
      x.loads() === 1 && !x.fails.length && (await x.look()).frames === 1,
      x.fails,
    );
    x.phone.act(...from);
    check(`${name}: сняли, и песня звучит`, await until(async () => (await x.look()).sounds, 8000), await x.look());
    single(name, x);
    x.phone.end();
    await s.stop();
  });
}
/** Оба набора рядом в одном браузере: пока «молчит» ждёт свой срок, нажатия успевают */
async function back() {
  const browser = await chrome(true);
  await Promise.all([returned(browser, PORT), pressed(browser, PORT + 4)]);
  await browser.close();
}
/** Одни нажатия, без возврата плееров. Входит в back */
async function rush() {
  const browser = await chrome(true);
  await pressed(browser, PORT);
  await browser.close();
}
const PARTS: Record<string, () => Promise<void>> = { air, telly, fox, wait, rest, rush, fail, back, edge };
await PARTS[part]!().catch((e: Error) => check(e.message.split("\n").slice(0, 3).join(" "), false));
check("ошибок на страницах нет", !errors.length, errors);
rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
