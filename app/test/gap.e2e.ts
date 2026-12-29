/** Пауза между клипами: клип задержали на известное время, и экран называет то же число. Реплика Аркадия в ожидание не
 *  входит, пауза с пульта не считается, а страница хозяина показывает то же самое. Запуск: bun run test gap */
import { Database } from "bun:sqlite";
import { cpSync, existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import type { AdminData, Gap, ToServer, View } from "../shared.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const KEY = "proverka-pauz-0123456789";
const data = mkdtempSync(`${tmpdir()}/gap-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
// Голоса нет: Аркадий отвечает текстом, и держится он на экране столько, сколько нужно, чтобы прочесть
const env = {
  ...process.env,
  SHOW_DATA: data,
  SHOW_PORT: String(PORT),
  ADMIN_KEY: KEY,
  VOICE_URL: "http://127.0.0.1:9",
};
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 200 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(50);

let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
/** Экран смотрит на плеер двенадцать раз в секунду, а браузер ещё и сам тратит время на клип */
const NEAR = 0.25;

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"],
});
const errors: string[] = [];
const until = async (ok: () => Promise<unknown> | unknown, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(30)) if (await ok()) return true;
  return false;
};
/** Свой вечер на общем сервере: страница, пульт и паузы, о которых рассказал экран.
 *  me: номер телефона, stock: можно ли сложить клип в запас */
async function visit(me: string, stock = false) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  // Проверка притворяется гостем, иначе её не считают. И меряет паузу сама, часто и не по нашему коду
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => false });
    const it = { from: 0, was: "", at: 0, ran: [] as number[] };
    Object.assign(window, { own: it });
    // Смена бывает быстрее опроса: конец ловим событием
    addEventListener(
      "ended",
      (e) => e.target === document.querySelector("video") && (it.from = performance.now()),
      true,
    );
    setInterval(() => {
      const v = document.querySelector("video");
      if (!v) return;
      if (v.src === it.was) {
        if (it.from && !v.ended && v.currentTime > it.at) {
          it.ran.push((performance.now() - it.from) / 1000);
          it.from = 0;
        }
      } else if (v.src) {
        it.was = v.src;
        it.at = v.currentTime;
      }
    }, 8);
  });
  /** Какой клип задержать и на сколько. given: сервер его отдал */
  let held = { clip: "", ms: 0, given: () => {} };
  await context.route(/\/clip\/[\w-]{11}/, async (r) => {
    if (r.request().resourceType() === "fetch") return stock ? r.continue() : r.abort();
    const { clip, ms, given } = held;
    const late = clip && r.request().url().includes(clip);
    if (late) {
      held = { clip: "", ms: 0, given: () => {} }; // дальше тот же клип идёт кусками как обычно
      await Bun.sleep(ms);
    }
    await r.continue().catch(() => {}); // песню могли уже сменить
    if (late) given();
  });
  const gaps: Gap[] = [];
  const addresses: string[] = [];
  /** Клипы, которые доехали в запас */
  const stocked = new Set<string>();
  page.on("requestfinished", (r) => {
    const id = /\/clip\/([\w-]{11})/.exec(r.url())?.[1];
    if (id && r.resourceType() === "fetch") stocked.add(id);
  });
  page.on("websocket", (ws) => {
    addresses.push(ws.url());
    ws.on("framesent", ({ payload }) => {
      const m = JSON.parse(String(payload)) as ToServer;
      if ("tv" in m && m.tv.gap) gaps.push(m.tv.gap);
    });
  });
  const spot = () =>
    page.evaluate(() => {
      const v = document.querySelector("video")!;
      return { at: v.currentTime, src: v.src };
    });
  const goes = (from = 0.5) => until(async () => (await spot()).at > from);
  /** Пошёл другой клип, не was */
  function other(was: string) {
    let from = Infinity;
    return until(async () => {
      const { at, src } = await spot();
      if (src === was) return false;
      from = Math.min(from, at);
      return at > from + 0.3;
    });
  }
  /** Экран рассказывает о паузе раз в несколько секунд или сразу после перемотки. Клип уже идёт, и пауза сосчитана:
   *  чуть сдвигаем его, чтобы не ждать */
  async function nudge() {
    await Bun.sleep(300);
    await page.evaluate(() => void (document.querySelector("video")!.currentTime += 0.05));
  }
  /** Клип сейчас кончится */
  const end = (left = 1) =>
    page.evaluate((left) => {
      const v = document.querySelector("video")!;
      v.currentTime = v.duration - left;
      const { own } = window as unknown as { own: { from: number; ran: number[] } };
      own.from = 0;
      own.ran.length = 0;
    }, left);
  const own = () => page.evaluate(() => (window as unknown as { own: { ran: number[] } }).own.ran[0] ?? NaN);
  /** Экран рассказал ещё об одной паузе */
  async function next(ms = 25_000) {
    const n = gaps.length;
    await until(() => gaps.length > n, ms);
    return gaps[n];
  }

  await page.goto(`${base}/tv?new`);
  // Код рисует только ответ сервера: значит, экран уже в вечере
  await page.locator("#hello .qr svg").waitFor({ state: "attached" });
  const room = await page.evaluate(() => localStorage.getItem("room")!);
  if (!(await until(() => existsSync(`${data}/rooms/${room}.json`)))) throw new Error("Вечер не завёлся");
  const phone = new WebSocket(`ws://127.0.0.1:${PORT}/live?room=${room}&me=${me}`);
  let view: View | null = null;
  phone.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as View;
    if (m.type === "state") view = m;
  };
  if (!(await until(() => view))) throw new Error("Пульт не подключился");
  const now = () => view as unknown as View;
  /** Следующий клип сервер отдаст только через столько мс. Говорит, отдал ли уже */
  function hold(ms: number) {
    let done = false;
    held = { clip: now().next[0]!.clip, ms, given: () => (done = true) };
    return () => done;
  }
  const send = (m: ToServer) => phone.send(JSON.stringify(m));
  const act = (a: string, x?: string | number) => send({ do: { a, x } });
  act("talks", 0);
  const opened = next();
  act("go", "clip");
  const first = await opened;
  // Он загрузился ещё до того, как вечер включили
  check("первый клип отдельно", !!first && !!first.first && first.wait < 1, first);
  check("страница назвала свою версию", /&mark=[0-9a-f]{12}(&|$)/.test(addresses[0] ?? ""), addresses);
  await goes();
  return { context, page, phone, gaps, stocked, spot, goes, other, nudge, end, own, next, now, hold, send, act };
}
type Evening = Awaited<ReturnType<typeof visit>>;

/** Клип опоздал: песня доиграла, нажали «дальше», сменили с телефона */
async function late({ page, spot, goes, other, nudge, end, own, next, now, hold, act }: Evening) {
  // Песня доиграла, а следующий клип сервер отдаёт через три секунды
  hold(3000);
  await end();
  const late = await next();
  const seen = await own();
  check(
    `клип задержали на 3 с: экран насчитал ${late?.all}, проверка ${seen.toFixed(2)}`,
    !!late && Math.abs(late.all - seen) < NEAR && late.wait > 2.9 && late.wait <= late.all && !late.kept && !late.first,
    [late, seen],
  );

  // Сменили на телевизоре: прежняя песня ещё 0,7 с стихает
  await goes();
  hold(2000);
  const press = next();
  const pressed = Date.now();
  await page.keyboard.press("n");
  const skip = await press;
  check(
    `«дальше» и клип через 2 с: вся пауза ${skip?.all}, ждали ${skip?.wait}`,
    !!skip && skip.wait > 1.9 && skip.wait < 2.6 && skip.all - skip.wait > 0.6 && skip.all - skip.wait < 1.1,
    [skip, Date.now() - pressed],
  );

  // Стрелкой в настройках сделали громче, а следом песню сменили с телефона: стрелка её не листала
  await goes();
  await page.keyboard.press("ArrowUp");
  await until(() => now().panel !== null);
  await page.keyboard.press("ArrowRight");
  await Bun.sleep(1800);
  const { src } = await spot();
  const loud = next();
  act("next");
  if (await other(src)) await nudge();
  const far = await loud;
  check(`громче стрелкой, потом «дальше» с телефона: пауза ${far?.all}`, !!far && !far.lost && far.all < 1.5, far);
}

/** Пауза с пульта посреди песни: не смена. А потом пауза, пока следующий клип ещё грузится */
async function paused({ gaps, end, now, hold, act }: Evening) {
  const quiet = gaps.length;
  act("play", 0);
  await until(() => now().paused);
  await Bun.sleep(1000);
  act("play", 1);
  await until(() => !now().paused);
  await Bun.sleep(1000);
  const given = hold(4000);
  const { n } = now();
  await end();
  await until(() => now().n > n);
  await Bun.sleep(2500);
  act("play", 0);
  await until(() => now().paused);
  const early = !given();
  const came = await until(given);
  await Bun.sleep(300);
  act("play", 1);
  await until(() => gaps.length > quiet);
  const [stop, ...others] = gaps.slice(quiet);
  check(
    `пауза с пульта не считается: клип ждали 2,5 с до неё, насчитано ${stop?.all}`,
    early && came && !!stop && !stop.lost && stop.all > 2.3 && stop.all < 3.4 && !others.length,
    [early, came, stop, others],
  );
}

/** Аркадий договаривает после песни: это часть паузы, но клип ни при чём. Отчёт здесь ждём обычный, без перемотки */
async function talks({ page, end, own, next, send }: Evening) {
  await end(4);
  const talk = next(40_000);
  send({ ask: "Как дела?" });
  const spoken = await until(() => page.evaluate(() => document.getElementById("tv")!.classList.contains("aside")));
  await end(1);
  const said = await talk;
  check(
    `Аркадий говорил: вся пауза ${said?.all}, проверка ${(await own()).toFixed(2)}, ждали ${said?.wait}`,
    spoken && !!said && Math.abs(said.all - (await own())) < NEAR && said.all > 3 && said.wait < 1.2,
    said,
  );
}

/** Клип из запаса, а потом клип, который так и не пришёл */
async function shelf({ context, gaps, stocked, spot, goes, other, nudge, end, next, now, act }: Evening) {
  const came = await until(() => stocked.has(now().next[0]!.clip), 60_000);
  await Bun.sleep(700);
  const { src } = await spot();
  const swift = next();
  await end();
  if (await other(src)) await nudge();
  const ready = await swift;
  check(`клип из запаса: ${ready?.all}`, came && !!ready && ready.kept && ready.all < 1, [came, ready]);

  // Клип так и не пришёл, песню пропустили
  await context.unroute(/\/clip\/[\w-]{11}/);
  let dead = "никакой";
  await context.route(/\/clip\/[\w-]{11}/, async (r) => {
    if (r.request().url().includes(dead) || r.request().resourceType() === "fetch") return;
    await r.continue().catch(() => {});
  });
  // Запас уже держит два клипа: до пустого места листаем
  for (let was = await spot(); was.src.startsWith("blob:"); was = await spot()) {
    act("next");
    if (!(await other(was.src))) throw new Error("Листали запас, а следующий клип не пошёл");
  }
  await goes();
  dead = now().next[0]!.clip;
  await Bun.sleep(400);
  const lost = gaps.length;
  await end();
  await until(() => now().song.clip === dead);
  // Дольше двух секунд: экран успевает сказать, что стоит, и сервер не должен сложить это время дважды
  await Bun.sleep(3000);
  const stuck = await spot();
  act("next");
  if (await other(stuck.src)) await nudge();
  // Отчёт о прошлой смене мог прийти только сейчас
  const from = () => gaps.findIndex((x, i) => i >= lost && x.lost);
  await until(() => from() >= 0 && gaps.length > from() + 1);
  const [never, after] = from() < 0 ? [] : gaps.slice(from());
  check(
    `клип не пошёл, песню пропустили: ${never?.all}`,
    !!never && never.lost === true && never.all > 2.5 && never.all < 5 && !!after && !after.lost,
    [never, after],
  );
}

try {
  // Каждой части свой вечер, идут разом. Упала одна: остальные досматриваем. Страницы до сверки с сервером не закрываем
  const evenings: Evening[] = [];
  const part = async (name: string, me: string, run: (x: Evening) => Promise<void>, stock = false) => {
    try {
      const x = await visit(me, stock);
      evenings.push(x);
      await run(x);
    } catch (e) {
      check(`${name}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`, false);
    }
  };
  await Promise.all([
    part("клип опоздал", "0123456789abcde1", late),
    part("пауза с пульта", "0123456789abcde2", paused),
    part("Аркадий говорил", "0123456789abcde3", talks),
    part("запас", "0123456789abcde4", shelf, true),
  ]);

  // Сервер насчитал то же самое
  const enter = await fetch(`${base}/admin/enter`, { method: "POST", body: KEY, headers: { Origin: base } });
  const Cookie = enter.headers.get("set-cookie")!.split(";")[0]!;
  const d = (await (await fetch(`${base}/admin/data`, { headers: { Cookie } })).json()) as AdminData;
  const gaps = evenings.flatMap((x) => x.gaps);
  const all = gaps.filter((x) => !x.first);
  const longest = Math.max(...all.map((x) => x.all));
  check(
    `у хозяина столько же: ${d.gaps.n} из ${all.length}, самая долгая ${d.gaps.longest}`,
    d.gaps.n === all.length &&
      Math.abs(d.gaps.longest - longest) < 0.01 &&
      d.gaps.first === evenings.length &&
      gaps.length - all.length === 4,
    d.gaps,
  );
  check(
    "и версия страницы подписана",
    d.gaps.pages.length === 1 && d.gaps.pages[0]!.since > 0 && d.gaps.pages[0]!.n === all.length,
    d.gaps.pages,
  );
  // Секунды простоя те же, что ждали клип. Минут просмотра могло ещё не набраться, поэтому смотрим в базу
  server.kill();
  await server.exited;
  const db = new Database(`${data}/show.db`, { readonly: true });
  const [halt] = db.query("SELECT sum(sum) AS s FROM pulse_cells WHERE span = 1 AND name LIKE 'halt:sec:%'").all() as {
    s: number;
  }[];
  db.close();
  const waited = gaps.reduce((s, x) => s + (x.wait >= 1 ? x.wait : 0), 0);
  check(`простой ${halt?.s.toFixed(1)} с, ждали клип ${waited.toFixed(1)} с`, Math.abs(halt!.s - waited) < 1, halt);
  check("лишнего в запас и в паузы не попало", d.gaps.lost === all.filter((x) => x.lost).length, d.gaps);
  check("ошибок на странице нет", !errors.length, errors);
  for (const x of evenings) x.phone.close();
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
