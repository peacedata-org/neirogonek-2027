/** Пауза между клипами: клип задержали на известное время, и экран называет то же число. Реплика Аркадия в ожидание не
 *  входит, пауза с пульта не считается, а страница хозяина показывает то же самое. Запуск: bun run test gap */
import { Database } from "bun:sqlite";
import { cpSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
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
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  });
  const page = await context.newPage();
  const errors: string[] = [];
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
  /** Какой клип задержать и на сколько */
  let held = { clip: "", ms: 0 };
  /** Можно ли сложить клип в запас */
  let stock = false;
  await context.route(/\/clip\/[\w-]{11}/, async (r) => {
    if (r.request().resourceType() === "fetch") return stock ? r.continue() : r.abort();
    const { clip, ms } = held;
    if (clip && r.request().url().includes(clip)) {
      held = { clip: "", ms: 0 }; // дальше тот же клип идёт кусками как обычно
      await Bun.sleep(ms);
    }
    await r.continue().catch(() => {}); // песню могли уже сменить
  });
  const gaps: Gap[] = [];
  const addresses: string[] = [];
  page.on("websocket", (ws) => {
    addresses.push(ws.url());
    ws.on("framesent", ({ payload }) => {
      const m = JSON.parse(String(payload)) as ToServer;
      if ("tv" in m && m.tv.gap) gaps.push(m.tv.gap);
    });
  });
  const until = async (ok: () => Promise<unknown> | unknown, ms = 15_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(30)) if (await ok()) return true;
    return false;
  };
  const at = () => page.evaluate(() => document.querySelector("video")!.currentTime);
  const goes = (from = 0.5) => until(async () => (await at()) > from);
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
  await until(() => readdirSync(`${data}/rooms`).length > 0);
  const room = readdirSync(`${data}/rooms`)[0]!.replace(".json", "");
  const phone = new WebSocket(`ws://127.0.0.1:${PORT}/live?room=${room}&me=0123456789abcdef`);
  let view: View | null = null;
  phone.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as View;
    if (m.type === "state") view = m;
  };
  await until(() => view);
  const now = () => view as unknown as View;
  /** Следующий клип сервер отдаст только через столько мс */
  const hold = (ms: number) => (held = { clip: now().next[0]!.clip, ms });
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
  const loud = next();
  act("next");
  const far = await loud;
  check(`громче стрелкой, потом «дальше» с телефона: пауза ${far?.all}`, !!far && !far.lost && far.all < 1.5, far);
  await page.keyboard.press("Escape");
  await until(() => now().panel === null, 8000);

  // Пауза с пульта посреди песни: не смена. А потом пауза, пока следующий клип ещё грузится
  await goes();
  const quiet = gaps.length;
  act("play", 0);
  await until(() => now().paused);
  await Bun.sleep(3000);
  act("play", 1);
  await until(() => !now().paused);
  await Bun.sleep(1000);
  hold(6000);
  const { n } = now();
  await end();
  await until(() => now().n > n);
  await Bun.sleep(2500);
  act("play", 0);
  await until(() => now().paused);
  await Bun.sleep(4500); // клип за это время доехал
  act("play", 1);
  await until(() => gaps.length > quiet);
  const [stop, ...others] = gaps.slice(quiet);
  check(
    `пауза с пульта не считается: клип ждали 2,5 с до неё, насчитано ${stop?.all}`,
    !!stop && !stop.lost && stop.all > 2.3 && stop.all < 3.4 && !others.length,
    [stop, others],
  );

  // Аркадий договаривает после песни: это часть паузы, но клип ни при чём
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

  // Клип из запаса
  stock = true;
  await goes();
  const kept = page.waitForEvent("requestfinished", {
    predicate: (r) => r.resourceType() === "fetch" && r.url().includes(now().next[0]!.clip),
    timeout: 60_000,
  });
  await kept;
  await Bun.sleep(700);
  await end();
  const ready = await next();
  check(`клип из запаса: ${ready?.all}`, !!ready && ready.kept && ready.all < 1, ready);

  // Клип так и не пришёл, песню пропустили
  stock = false;
  await context.unroute(/\/clip\/[\w-]{11}/);
  let dead = "никакой";
  await context.route(/\/clip\/[\w-]{11}/, async (r) => {
    if (r.request().url().includes(dead) || r.request().resourceType() === "fetch") return;
    await r.continue().catch(() => {});
  });
  // Запас уже держит два клипа: до пустого места листаем
  while (await page.evaluate(() => document.querySelector("video")!.src.startsWith("blob:"))) {
    const { n } = now();
    act("next");
    await until(() => now().n > n);
    await Bun.sleep(1500);
  }
  await goes();
  dead = now().next[0]!.clip;
  await Bun.sleep(400);
  const lost = gaps.length;
  await end();
  await until(() => now().song.clip === dead);
  await Bun.sleep(4000);
  act("next");
  // Отчёт о прошлой смене мог прийти только сейчас
  const from = () => gaps.findIndex((x, i) => i >= lost && x.lost);
  await until(() => from() >= 0 && gaps.length > from() + 1);
  const [never, after] = from() < 0 ? [] : gaps.slice(from());
  check(
    `клип не пошёл, песню пропустили: ${never?.all}`,
    !!never && never.lost === true && never.all > 3.5 && never.all < 6 && !!after && !after.lost,
    [never, after],
  );

  // Сервер насчитал то же самое
  const enter = await fetch(`${base}/admin/enter`, { method: "POST", body: KEY, headers: { Origin: base } });
  const Cookie = enter.headers.get("set-cookie")!.split(";")[0]!;
  const d = (await (await fetch(`${base}/admin/data`, { headers: { Cookie } })).json()) as AdminData;
  const all = gaps.filter((x) => !x.first);
  const longest = Math.max(...all.map((x) => x.all));
  check(
    `у хозяина столько же: ${d.gaps.n} из ${all.length}, самая долгая ${d.gaps.longest}`,
    d.gaps.n === all.length && Math.abs(d.gaps.longest - longest) < 0.01 && d.gaps.first === gaps.length - all.length,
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
  check(`простой ${halt?.s.toFixed(1)} с, ждали клип ${waited.toFixed(1)} с`, Math.abs(halt!.s - waited) < 2, halt);
  check("лишнего в запас и в паузы не попало", d.gaps.lost === all.filter((x) => x.lost).length, d.gaps);
  check("ошибок на странице нет", !errors.length, errors);
  phone.close();
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
