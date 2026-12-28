/** Настоящая полночь за три минуты: сервер верит, что сейчас 31 декабря, телевизоры в разных бедах.
 *  Запуск: bun run test midnight. Запись-заглушку делает сам. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { type BrowserContext, chromium, type Page } from "playwright-core";
import { agree } from "./sure.ts";
import { EVE_LINES, type Rec } from "../server/parts/midnight-plan.ts";
import { Voice } from "../server/voice.ts";
import type { View } from "../shared.ts";
import { PORT } from "./port.ts";

const near = `${import.meta.dir}/../../data`;
const REAL = process.env.HOME_DATA ?? (existsSync(near) ? near : `${process.env.HOME}/code/new-2027/data`);
const shots = process.argv[2] ?? "/tmp/shots-midnight";
mkdirSync(shots, { recursive: true });
const T = Date.UTC(2026, 11, 31, 21);
/** За сколько до полуночи запускается сервер. Меньше нельзя: про запас телевизор качает, только если до записи больше
 *  минуты, а начинается она за 20 секунд до полуночи. Остальное уходит на подготовку экранов */
const BEFORE = 100_000;

let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
const tools = `${import.meta.dir}/../../tools/midnight`;
const run = async (cmd: string[], env = {}) => {
  const p = Bun.spawn(cmd, { env: { ...process.env, ...env }, stdout: "ignore", stderr: "inherit" });
  if (await p.exited) throw new Error(cmd.join(" "));
};
const made = mkdtempSync(`${tmpdir()}/eve-stub-`);
await run(["bun", `${tools}/stub.ts`, `${made}/stub.mp4`, "--short"]);

async function studio(port: number, shifted: boolean) {
  const data = mkdtempSync(`${tmpdir()}/eve-`);
  mkdirSync(`${data}/clips`);
  for (const f of readdirSync(`${REAL}/clips`))
    if (f.endsWith(".mp4")) symlinkSync(`${REAL}/clips/${f}`, `${data}/clips/${f}`);
  symlinkSync(`${REAL}/karaoke`, `${data}/karaoke`);
  for (const f of ["loudness", "still", "keyframes"])
    await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));
  // Голос короткий, чтобы не ждать: ровно секунда на реплику
  const voice = new Voice(`${data}/voice`);
  mkdirSync(`${data}/phrases`);
  const tone = "-v error -f lavfi -i sine=f=220:d=1 -b:a 64k -ar 44100".split(" ");
  await run(["ffmpeg", ...tone, `${data}/one.mp3`]);
  for (const x of EVE_LINES) await Bun.write(`${data}/phrases/${voice.name(x)}.mp3`, Bun.file(`${data}/one.mp3`));
  const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(port), VOICE_URL: "http://127.0.0.1:9", NOW_IS: "" };
  env.NOW_IS = String(shifted ? T - BEFORE : Date.now());
  const cmd = ["bun", "--preload", "./test/midnight-clock.ts", "server/index.ts"];
  const born = Date.now();
  const server = Bun.spawn(cmd, { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80 && !(await fetch(base).catch(() => null)); i++) await Bun.sleep(100);
  // Точное время берём у самого сервера, как телевизор
  const probe = new WebSocket(`ws://127.0.0.1:${port}/live?room=0123456789abcdef`);
  const ahead = await new Promise<number>((ok) => {
    probe.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { type: string; now?: number };
      if (m.type === "ping") ok(m.now! - Date.now());
    };
  });
  probe.close();
  return { data, base, server, born, now: () => Date.now() + ahead };
}
type Studio = Awaited<ReturnType<typeof studio>>;
const errors: string[] = [];

async function screen(s: Studio, ctx: BrowserContext, id = "", init?: () => void) {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  if (init) await page.addInitScript(init);
  if (id) await page.addInitScript((x) => localStorage.setItem("room", x), id);
  const views: View[] = [];
  let cut = false;
  const drop: (() => void)[] = [];
  await page.routeWebSocket(/\/live/, (ws) => {
    if (cut) return void ws.close();
    const up = ws.connectToServer();
    drop.push(() => void ws.close().catch(() => {}));
    up.onMessage((m) => {
      const v = JSON.parse(String(m)) as View;
      if (v.type === "state") views.push(v);
      ws.send(m);
    });
  });
  await page.goto(`${s.base}/tv${id ? "" : "?new"}`);
  await page.waitForFunction(
    () => document.querySelector("#hello .codes")!.textContent || document.querySelector("#tv:not(.idle)"),
  );
  const room = await page.evaluate(() => localStorage.getItem("room")!);
  const phone = new WebSocket(`${s.base.replace("http", "ws")}/live?room=${room}&me=0123456789abcdef`);
  await new Promise((ok) => (phone.onopen = ok));
  return {
    page,
    room,
    views,
    act: (a: string, x?: string | number) => phone.send(JSON.stringify({ do: { a, x } })),
    async net(on: boolean) {
      cut = !on;
      await ctx.setOffline(!on);
      if (!on) for (const f of drop.splice(0)) f();
    },
    last: () => views[views.length - 1]!,
  };
}
const look = (page: Page) =>
  page.evaluate(() => {
    const v = document.querySelector("video")!;
    const text = (q: string) => document.querySelector(q)?.textContent ?? "";
    const tv = document.getElementById("tv")!;
    return {
      eve: tv.dataset.eve ?? "",
      m: tv.dataset.m,
      at: v.currentTime,
      src: v.src,
      paused: v.paused,
      muted: v.muted,
      ready: v.readyState,
      now: Date.now(),
      say: text("#eve .say"),
      sub: text("#sub"),
      talk: tv.classList.contains("talk"),
      notice: document.querySelector("#eve-notice.on")?.textContent ?? "",
      credit: document.querySelector("#eve-credit.on")?.textContent ?? "",
      ask: text("#ask"),
      n: text("#now b"),
      clock: document.querySelector("#cl svg")?.getAttribute("aria-label"),
    };
  });
async function until(ok: () => Promise<boolean> | boolean, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await ok()) return true;
  return false;
}

const free = await chromium.launch({
  channel: "chrome",
  args: ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"],
});
/** Как настоящий телевизор: звук только после нажатия. Playwright сам считается нажатием, поэтому запрет подделываем */
const strict = () => {
  let pressed = false;
  addEventListener("keydown", () => (pressed = true), true);
  const play = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "play")!.value as () => Promise<void>;
  HTMLMediaElement.prototype.play = function () {
    return pressed || this.muted ? play.call(this) : Promise.reject(new DOMException("тихо", "NotAllowedError"));
  };
};
/** Помнит, сколько весит каждый файл, который страница держит в памяти. Отпустила: веса в списке нет */
type Held = { held: Map<string, number> };
const holds = () => {
  const { held } = Object.assign(window, { held: new Map() }) as unknown as Held;
  const [make, free] = [URL.createObjectURL.bind(URL), URL.revokeObjectURL.bind(URL)];
  URL.createObjectURL = (x) => {
    const url = make(x);
    held.set(url, x instanceof Blob ? x.size : 0);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    held.delete(url);
    free(url);
  };
};
const size = { viewport: { width: 1280, height: 720 }, timezoneId: "Europe/Moscow" };
const [live, calm] = await Promise.all([studio(PORT, true), studio(PORT + 1, false)]);

async function midnight() {
  const s = live;
  const till = (sec: number) => Bun.sleep(Math.max(0, T + sec * 1000 - s.now()));
  const open = async (browser = free, id = "", init?: () => void) =>
    screen(s, await browser.newContext(size), id, init);
  // Часы этого телевизора спешат на три минуты, а на страницу ещё и обрушится обрыв связи
  const main = await open(free, "", () => {
    const real = Date.now;
    Date.now = () => real() + 180_000;
  });
  const [game, tv, pause, broken] = [await open(), await open(free, "", holds), await open(), await open()];
  for (const x of [main, game, tv, pause, broken]) x.act("go", "clip");
  main.act("eve", "show");
  pause.act("play");
  tv.act("eve", "show");
  broken.act("eve", "show");
  await broken.page.route(/\/clip\/mn/, (r) => r.abort());
  game.act("tile", "reviews");
  await Bun.sleep(500);
  game.act("ok");
  await Bun.sleep(500);
  game.act("ok");
  await Bun.sleep(300);
  const asked = game.last().game!;
  check("запись появилась на ходу, пока её нет в комнате", main.last().midnight!.rec === null);
  await run(["bun", `${tools}/ready.ts`, `${made}/stub.mp4`, "--local", "--yes"], { SHOW_DATA: s.data });
  check("сервер подхватил запись без перезапуска", await until(() => !!main.last().midnight!.rec));
  const spare = Math.round((T - s.now()) / 1000) - 80;
  check(`подготовка успела, в запасе ${spare} с`, spare > 0);
  const rec = main.last().midnight!.rec as Rec;
  check("метка полуночи на своём месте", Math.abs(rec.mark - 20) < 0.06, rec);
  // Выбрали обращение, запись приехала, а потом передумали. Остальные экраны этого не ждут
  const leaves = (async () => {
    const kept = () => tv.page.evaluate((x) => [...(window as unknown as Held).held.values()].includes(x), rec.size);
    const came = await until(kept, 25_000);
    check("запись приехала заранее", came);
    tv.act("eve", "tv");
    check("эфир сам замолчал, если выбрали обычный канал", await until(async () => (await look(tv.page)).m === "tv"));
    check("и запись место отдала", came && (await until(async () => !(await kept()), 3000)));
  })().catch((x) => check(String(x), false));

  await till(-58);
  let g = await look(game.page);
  check("игру сменили наши часы", g.eve === "clock", g);
  check("часы считают до полуночи", /До Нового года\d:\d\d|До Нового года\d+/.test(g.say), g.say);
  await game.page.screenshot({ path: `${shots}/clock.png` });
  const p = await look(pause.page);
  check("пауза полночь не держит", p.eve === "clock", p);
  await till(-28);
  let m = await look(main.page);
  check("Аркадий говорит в студии", m.eve === "host" && m.m === "studio", m);
  check("на часах точное время, хотя телевизор спешит", m.clock === "23:59", m.clock);
  await main.page.screenshot({ path: `${shots}/host.png` });
  await main.net(false);
  await till(-15);
  m = await look(main.page);
  check("связи нет, а запись идёт из запаса", m.eve === "film" && m.src.startsWith("blob:") && !m.paused, m);
  check("источник подписан", !!m.credit, m);
  await main.page.screenshot({ path: `${shots}/film.png` });
  const b = await look(broken.page);
  check("запись не открылась: вместо неё часы", b.eve === "clock", b);
  await till(-6);
  await game.page.screenshot({ path: `${shots}/last.png` });
  // Насколько точно попали: спрашиваем раз в четверть секунды вокруг полуночи
  const late: number[] = [];
  await till(-1.5);
  for (let i = 0; i < 12; i++) {
    const from = s.now();
    const x = await look(main.page);
    late.push((s.now() + from) / 2 - T - (x.at - rec.mark) * 1000);
    await Bun.sleep(250);
  }
  const worst = Math.max(...late.map(Math.abs));
  check(`перезвон попал в 00:00:00, наибольшая ошибка ${Math.round(worst)} мс`, worst < 150, late);
  g = await look(game.page);
  check("Новый год на экране", g.say === "С Новым2027 годом!", g.say);
  await game.page.screenshot({ path: `${shots}/year.png` });
  check("экран со временем показывает 00:00", g.clock === "00:00", g.clock);

  // Опоздавший открывает телевизор уже во время курантов, а другой перезагружает страницу
  const late1 = await open();
  late1.act("eve", "show");
  await Bun.sleep(300);
  await late1.page.keyboard.press("Enter");
  await Bun.sleep(3500);
  let l = await look(late1.page);
  check(
    "опоздавший попал сразу на нужное место",
    l.eve === "film" && Math.abs((s.now() - T) / 1000 - (l.at - rec.mark)) < 0.5,
    l,
  );
  check("заставка и приветствие ему не мешают", !(await late1.page.locator("#ident.on").count()));
  await late1.page.reload();
  await Bun.sleep(3500);
  l = await look(late1.page);
  check(
    "после перезагрузки запись идёт с того же места",
    l.eve === "film" && !l.paused && Math.abs((s.now() - T) / 1000 - (l.at - rec.mark)) < 0.6,
    l,
  );
  // Второй телевизор в том же вечере, на нём ещё ничего не нажимали
  const twin = await open(free, late1.room, strict);
  await Bun.sleep(4000);
  const [x, y] = await Promise.all([look(late1.page), look(twin.page)]);
  const gap = x.at - y.at - (x.now - y.now) / 1000;
  check(`второй экран идёт вровень: ${gap.toFixed(2)} с`, y.eve === "film" && Math.abs(gap) < 0.2, [x, y]);
  check("пока не нажмут, запись идёт без звука, а не стоит", y.muted && !y.paused, y);
  check("и экран просит нажать ОК", await twin.page.locator("#warn.on").isVisible());
  await twin.page.keyboard.press("Enter");
  await Bun.sleep(400);
  l = await look(twin.page);
  check("нажали ОК: звук появился", !l.muted && !l.paused, l);
  // «Назад» выходит только со второго раза
  await late1.page.keyboard.press("Escape");
  await Bun.sleep(300);
  check("одно «Назад» праздник не обрывает", (await look(late1.page)).eve === "film");
  await late1.page.keyboard.press("Escape");
  check(
    "два «Назад» выходят к музыке на обоих экранах",
    await until(async () => !(await look(late1.page)).eve && !(await look(twin.page)).eve),
  );

  await till(52);
  g = await look(game.page);
  check("игра вернулась на тот же вопрос", g.eve === "" && g.m === "game" && game.last().game!.text === asked.text, [
    g,
    asked,
  ]);
  const q = await look(pause.page);
  check("после полуночи музыка идёт, паузы нет", !q.paused && q.m === "clip", q);
  await main.net(true);
  await till(64);
  check("после записи поздравление", await until(async () => (await look(main.page)).eve === "party", 8000));
  await Bun.sleep(1500);
  await main.page.screenshot({ path: `${shots}/party.png` });
  await till(84);
  m = await look(main.page);
  check(
    "праздник продолжается песней",
    m.eve === "" && m.m === "clip" && !m.paused && !m.src.includes(rec.id) && m.ready > 2,
    m,
  );
  await leaves;
  check("телевизор на обычном канале так и молчит", (await look(tv.page)).m === "tv");
}

async function rehearsal() {
  const s = calm;
  await run(["bun", `${tools}/ready.ts`, `${made}/stub.mp4`, "--local", "--yes", "--test"], { SHOW_DATA: s.data });
  const ctx = await free.newContext(size);
  const a = await screen(s, ctx);
  a.act("go", "clip");
  a.act("eve", "show");
  await Bun.sleep(1500);
  check("тестовая запись в настоящую полночь не попадёт", a.last().midnight!.rec === null);
  const remote = await (await free.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  remote.on("pageerror", (e) => errors.push(e.message));
  await remote.addInitScript(() => localStorage.setItem("taught", "1"));
  await agree(remote);
  await remote.goto(`${s.base}/remote#${a.room}`);
  await remote.locator("[data-t=more]").click();
  await remote.getByText("Репетиция целиком").scrollIntoViewIfNeeded();
  await remote.screenshot({ path: `${shots}/remote.png` });
  await remote.getByText("Репетиция целиком").click();
  check("репетиция: Аркадий", await until(async () => (await look(a.page)).eve === "host"));
  await Bun.sleep(1500);
  check("пульт предлагает выйти", await remote.getByText("Выйти из полуночи к музыке").isVisible());
  a.act("next");
  check("репетиция: запись", await until(async () => (await look(a.page)).eve === "film", 20_000));
  const { n } = a.last();
  await remote.getByText("Выйти из полуночи к музыке").click();
  check("вышли к той же песне", (await until(async () => !(await look(a.page)).eve)) && a.last().n === n);
  await remote.getByText("Аркадий и куранты", { exact: true }).click();
  await remote.getByText("Только куранты").click();
  check("короткая репетиция: наши часы", await until(async () => (await look(a.page)).eve === "clock"));
  check("предупреждают, что это репетиция", await until(async () => (await look(a.page)).notice === "Репетиция", 3000));
  const next = new Date(Date.now() + 180 * 24 * 3600_000).getUTCFullYear();
  check(
    "и поздравляют со следующим годом, а не с этим",
    await until(async () => (await look(a.page)).say.includes(`${next} годом`), 60_000),
    (await look(a.page)).say,
  );
}

try {
  const done = await Promise.allSettled([midnight(), rehearsal()]);
  for (const x of done) if (x.status === "rejected") check(String(x.reason), false);
  check("ошибок на страницах нет", !errors.length, errors);
} finally {
  await free.close();
  for (const s of [live, calm]) {
    s.server.kill();
    rmSync(s.data, { recursive: true });
  }
  rmSync(made, { recursive: true });
}
process.exit(failed ? 1 : 0);
