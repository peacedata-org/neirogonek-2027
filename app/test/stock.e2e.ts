/** Запас клипов в воркерах: клип отпускают, только когда плеер ушёл на другой, и страницу можно сменить посреди вечера.
 *  Всё в Chrome, главное ещё и в Firefox. Запуск: bun run test stock */
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"; // prettier-ignore
import { tmpdir } from "node:os";
import { type BrowserContext, chromium, type Route } from "playwright-core";
import { version } from "../server/files.ts";
import type { FromServer, View } from "../shared.ts";
import { firefox, found } from "./firefox.ts";
import { PORT } from "./port.ts";
import { DIST, edit, studio } from "./release.ts";

const dir = mkdtempSync(`${tmpdir()}/stock-`);
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
/** Клип один на все песни, свой: настоящие в каталоге меняются, а здесь важно только, где лежит файл */
const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const reel = `${dir}/reel.mp4`;
const film = "-f lavfi -i testsrc2=s=320x180:r=10:d=240 -f lavfi -i sine=f=300:r=44100:d=240 -c:v libx264 -preset ultrafast -crf 34 -g 20 -pix_fmt yuv420p -c:a aac -movflags +faststart"; // prettier-ignore
/** Собирается, пока запускается Chrome */
const filming = Bun.spawn(["ffmpeg", "-v", "error", ...film.split(" "), reel], { stdin: "ignore", stderr: "inherit" });
mkdirSync(`${dir}/clips`);
for (const f of readdirSync(`${REAL}/clips`))
  symlinkSync(/^[\w-]{11}\.mp4$/.test(f) ? reel : `${REAL}/clips/${f}`, `${dir}/clips/${f}`);
function stand(name: string, port: number) {
  const data = `${dir}/${name}`;
  mkdirSync(data);
  symlinkSync(`${dir}/clips`, `${data}/clips`);
  symlinkSync(`${REAL}/karaoke`, `${data}/karaoke`);
  for (const f of ["loudness", "still"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
  // С версиями настоящих файлов сервер решил бы, что заменили все песни, и минутами мерил бы их громкость
  const known = JSON.parse(readFileSync(`${REAL}/keyframes.json`, "utf8")) as object;
  const same = { n: 0, v: version(reel) };
  writeFileSync(`${data}/keyframes.json`, JSON.stringify(Object.fromEntries(Object.keys(known).map((c) => [c, same]))));
  return studio(data, port);
}
const until = async (what: () => unknown, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(80)) if (await what()) return true;
  return false;
};

/** Эфир в самой странице или в рамке, которой она его отдала. kept: ссылки на клипы, у которых есть воркер */
const LOOK = `(() => {
  const air = [...document.querySelectorAll("iframe")].filter((x) => x.style.visibility === "visible").pop();
  const d = air ? air.contentDocument : document;
  const v = d.querySelector("video");
  return {
    in: d.documentElement.dataset.release || "A",
    src: v ? v.src : "",
    at: v ? v.currentTime : 0,
    plays: !!v && !v.paused && v.readyState > 2,
    kept: [...(window.stock ? window.stock.keys() : [])],
    alone: !document.querySelector("body > #tv") && document.querySelectorAll("iframe").length === 1,
    ready: window.words.lastIndexOf("ready") > window.words.lastIndexOf("pass"),
  };
})()`;
type Look = { in: string; src: string; at: number; plays: boolean; kept: string[]; alone: boolean; ready: boolean };
const LISTEN = `window.words = window.words || []; addEventListener("message", (e) => e.data && e.data.fresh && words.push(e.data.fresh));`;
const LATER = `(() => {
  const x = JSON.parse(sessionStorage.getItem("fresh"));
  if (x) sessionStorage.setItem("fresh", JSON.stringify({ ...x, at: x.at - 11 * 60000 }));
})()`;
type Page = { run: <T>(code: string) => Promise<T>; enter: () => Promise<unknown> };

/** Экран с включённым вечером и пульт к нему */
async function screen({ run, enter }: Page, base: string) {
  await run(`void (() => { ${LISTEN} })()`);
  await until(() => run(`!!document.querySelector("#hello .codes").textContent`));
  await enter();
  const room = await run<string>(`localStorage.getItem("room")`);
  let view: View | undefined;
  let ws: WebSocket;
  let over = false;
  const connect = () => {
    ws = new WebSocket(`${base.replace("http", "ws")}/live?room=${room}&me=0123456789abcdef`);
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as FromServer;
      if (m.type === "state") view = m;
    };
    ws.onclose = () => over || setTimeout(connect, 200);
  };
  connect();
  await until(() => view?.on);
  const it = {
    run,
    look: () => run<Look>(LOOK),
    view: () => view!,
    act: (a: string, x?: string | number) => ws.send(JSON.stringify({ do: { a, x } })),
    end() {
      over = true;
      ws.close();
    },
    /** Песня идёт во весь кадр и дальше десятой секунды */
    async sing() {
      await until(() => ws.readyState === WebSocket.OPEN);
      it.act("hush");
      it.act("go", "clip");
      it.act("seek", 20);
      return until(async () => ((x) => x.plays && x.at > 20)(await it.look()));
    },
    async next() {
      const { n } = it.view();
      const { src } = await it.look();
      it.act("next");
      return until(async () =>
        ((x) => it.view().n > n && x.src !== src && x.plays && x.at > 0.3 && x.at < 15)(await it.look()),
      );
    },
    /** Перемотали, и клип оттуда пошёл. Без воркера он молча замер бы */
    async seeks(...list: number[]) {
      for (const to of list) {
        it.act("seek", to);
        const ok = await until(async () => ((x) => x.plays && x.at > to + 0.4 && x.at < to + 6)(await it.look()), 6000);
        if (!ok) return false;
      }
      return true;
    },
    /** Клип по этой ссылке ещё лежит */
    lies: (url: string) => run<boolean>(`fetch(${JSON.stringify(url)}).then((r) => r.ok, () => false)`),
    full: (n: number) => until(async () => (await it.look()).kept.length === n),
  };
  return it;
}
type Screen = Awaited<ReturnType<typeof screen>>;

/** Весь путь клипа: лёг, заиграл, доиграл. Потом две выкладки подряд */
async function evening(name: string, page: Page, s: Awaited<ReturnType<typeof studio>>, letters: string[]) {
  const x = await screen(page, s.base);
  await x.sing();
  check(`${name}: два клипа лежат в воркерах`, await x.full(2), await x.look());
  const first = (await x.look()).kept;
  await x.next();
  const one = await x.look();
  check(`${name}: следующий играет из запаса`, first.includes(one.src), [one, first]);
  check(`${name}: и перематывается`, await x.seeks(90, 5), await x.look());
  check(`${name}: играющий цел, а впереди снова два`, (await x.full(3)) && (await x.lies(one.src)), await x.look());
  const ahead = (await x.look()).kept;
  await x.next();
  const two = await x.look();
  check(`${name}: доигравший отпущен сразу`, await until(async () => !(await x.lies(one.src)), 3000));
  check(
    `${name}: а этот играет и перематывается`,
    two.src !== one.src && ahead.includes(two.src) && (await x.seeks(60, 20)),
    await x.look(),
  );

  for (const [k, to] of letters.entries()) {
    await s.deploy(edit(DIST, `${dir}/${name}-${to}`, "index", to));
    await x.sing();
    await page.run(LATER);
    await x.full(3);
    check(`${name}, ${to}: новая страница ждёт`, await until(async () => (await x.look()).ready, 30_000));
    const before = await x.look();
    await x.next();
    const after = await x.look();
    check(`${name}, ${to}: в новой играет клип, который скачала прежняя`, after.in === to && before.kept.includes(after.src), [before, after]); // prettier-ignore
    check(`${name}, ${to}: прежняя ушла`, await until(async () => (await x.look()).alone, 5000));
    // Перематываем после последней: она и первую прежнюю страницу убрала, и ту, что сама запускала воркеры
    if (k === letters.length - 1) {
      await Bun.sleep(500);
      check(`${name}, ${to}: клип после неё цел и перематывается`, await x.seeks(90, 20), await x.look());
    }
    check(`${name}, ${to}: клип прежней песни отпущен`, await until(async () => !(await x.lies(before.src)), 5000));
    const { kept } = await x.look();
    check(`${name}, ${to}: второй клип впрок тоже достался новой`, before.kept.filter((k) => kept.includes(k)).length === 2, [before.kept, kept]); // prettier-ignore
  }
  await x.next();
  const last = await x.look();
  check(`${name}: и дальше всё так же`, last.src.startsWith("blob:") && (await x.seeks(40)), last);
  check(`${name}: лишних воркеров нет`, await until(async () => ((k) => k.length <= 3 && k.includes(last.src))((await x.look()).kept)), await x.look()); // prettier-ignore
  return x;
}

const chrome = await chromium.launch({
  channel: "chrome",
  args: ["--no-proxy-server", "--autoplay-policy=no-user-gesture-required"],
});
const PC = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";
/** prepare: что сломать до того, как страница откроется */
async function open(base: string, prepare: (c: BrowserContext) => Promise<unknown> = async () => {}) {
  const c = await chrome.newContext({ userAgent: PC, viewport: { width: 1280, height: 720 } });
  await c.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  await prepare(c);
  const page = await c.newPage();
  const fails: string[] = [];
  page.on("pageerror", (e) => fails.push(e.message));
  page.on("request", (r) => {
    if (r.url().endsWith("/beat") && r.postData()?.includes(`"fail"`)) fails.push(r.postData()!);
  });
  await page.goto(`${base}/tv?new`);
  const run = <T>(code: string) => page.evaluate(code) as Promise<T>;
  return { page, fails, run, enter: () => page.keyboard.press("Enter") };
}
const quiet = (name: string, { fails }: { fails: string[] }) =>
  check(`${name}: хозяину писать не о чем`, !fails.length, fails);

async function main() {
  const s = await stand("main", PORT);
  const page = await open(s.base);
  const x = await evening("Chrome", page, s, ["B", "C"]);
  const { kept } = await x.look();
  check("Chrome: воркеров столько же, сколько клипов", page.page.workers().length === kept.length, [kept, page.page.workers().length]); // prettier-ignore
  quiet("Chrome", page);
  x.end();
  await s.stop();
}
async function fox() {
  if (!found) return console.log("  ?? Firefox не установлен");
  const s = await stand("fox", PORT + 1);
  const browser = await firefox(PORT + 5);
  try {
    const page = await browser.page(1280, 720);
    await page.go(`${s.base}/tv?new`);
    (await evening("Firefox", { run: page.run, enter: () => page.key("\uE007") }, s, ["B", "C"])).end();
  } finally {
    await browser.close();
    await s.stop();
  }
}

/** Песня играет из запаса, хотя воркеров нет */
async function plain(name: string, base: string, prepare: (c: BrowserContext) => Promise<unknown>, ms = 15_000) {
  const page = await open(base, prepare);
  const x = await screen(page, base);
  await x.sing();
  const saved = () => x.run<number>(`performance.getEntriesByType("resource").filter((r) => r.initiatorType === "fetch" && r.name.includes("/clip/")).length`); // prettier-ignore
  check(`${name}: клипы качает сама страница`, await until(async () => (await saved()) > 1, ms), await saved());
  await Bun.sleep(700); // последний ещё складывается
  await x.next();
  const now = await x.look();
  check(`${name}: и следующий играет из запаса`, now.src.startsWith("blob:") && !now.kept.length, now);
  check(`${name}: и перематывается`, await x.seeks(60, 20), await x.look());
  quiet(name, page);
  x.end();
}

/** Клип едет дольше, чем воркеру можно молчать (девять секунд, MUTE в ahead.ts). Воркер отзывается, и закачку никто не рвёт */
async function slow(base: string) {
  let asked = 0;
  const page = await open(base, (c) =>
    c.route(/\/clip\/[\w-]{11}/, async (r) => {
      if (r.request().resourceType() === "fetch" && !asked++) await Bun.sleep(12_000);
      await r.continue();
    }),
  );
  const x = await screen(page, base);
  await x.sing();
  await until(() => asked > 0);
  check(
    "медленный сервер: клип всё-таки лёг в воркер",
    await until(async () => (await x.look()).kept.length > 0, 25_000),
  );
  check("медленный сервер: и качали его один раз", asked <= 2, asked);
  quiet("медленный сервер", page);
  x.end();
}

/** Экран, у которого связь для запаса портим сами. asked: сколько раз он просил клип */
async function flaky(base: string, net: "good" | "lost" | "hang") {
  const line = { net, asked: 0 };
  const page = await open(base, (c) =>
    c.route(/\/clip\/[\w-]{11}/, (r: Route) => {
      if (r.request().resourceType() !== "fetch") return r.continue();
      line.asked++;
      return line.net === "lost" ? r.abort() : line.net === "hang" ? new Promise<void>(() => {}) : r.continue();
    }),
  );
  const x = await screen(page, base);
  await x.sing();
  return { line, page, x, workers: () => page.page.workers().length };
}

/** Обрыв посреди вечера */
async function lost(base: string) {
  const { line, page, x, workers } = await flaky(base, "lost");
  check(
    "обрыв: клип не доехал, воркера не осталось",
    (await until(() => line.asked > 1)) && (await until(() => !workers())),
  );
  line.net = "good";
  check("связь вернулась: запас полон", await x.full(2), await x.look());
  const { kept } = await x.look();
  await x.next();
  const now = await x.look();
  check(
    "связь вернулась: следующий играет из запаса и перематывается",
    kept.includes(now.src) && (await x.seeks(60, 20)),
    [now, kept],
  );
  quiet("обрыв", page);
  x.end();
}

/** Игра с отрывком, потом смена очереди посреди закачки */
async function game(base: string) {
  const { line, page, x, workers } = await flaky(base, "good");
  check("перед игрой запас полон", await x.full(2), await x.look());
  await x.next();
  // Песня из запаса, а поверх неё игра с отрывком: песня в это время на мониторе за спиной Аркадия
  const { src } = await x.look();
  x.act("tile", "battle");
  await until(() => x.view().mode === "game");
  for (let i = 0; i < 12 && !x.view().game?.media; i++) {
    x.act("ok");
    await Bun.sleep(400);
  }
  check("игра: отрывок занял видео", await until(async () => ((v) => v.src !== src && v.plays)(await x.look())));
  await Bun.sleep(2500);
  x.act("go", "clip");
  const back = await until(async () => ((v) => v.src === src && v.plays)(await x.look()));
  check("игра кончилась: песня та же, из запаса, и перематывается", back && (await x.seeks(60, 20)), await x.look());
  await x.full(3);
  line.net = "hang";
  const before = line.asked;
  await x.next();
  await x.sing();
  // Три воркера бывает и до смены песни, поэтому ждём ещё и новую закачку, ту, что зависла
  const stuck = async () => line.asked > before && workers() === 3 && (await x.look()).kept.length === 2;
  check("клип едет в третьем воркере", await until(stuck), [line.asked - before, workers(), (await x.look()).kept]);
  // Мы дошли до песни раньше, чем она доехала
  await x.next();
  await x.next();
  const { length } = (await x.look()).kept;
  check("очередь ушла вперёд: недокачанный выключен", await until(() => workers() <= length + 1, 4000), workers());
  quiet("игра", page);
  x.end();
}

try {
  if (await filming.exited) throw new Error("ffmpeg не собрал клип");
  const s = await stand("plain", PORT + 2);
  const nowhere = (c: BrowserContext) => c.route(/\/assets\/stock-/, (r) => r.fulfill({ status: 404, body: "" }));
  /** Отвечает, сколько клип весит, и больше ни слова */
  const faint = (c: BrowserContext) =>
    c.route(/\/assets\/stock-/, async (r) => {
      const response = await r.fetch();
      const spell = "setInterval = () => 0; Response.prototype.blob = () => new Promise(() => {});";
      await r.fulfill({ response, body: spell + (await response.text()) });
    });
  const fall = (e: Error) => check(e.message.split("\n").slice(0, 3).join(" "), false);
  await Promise.all(
    [
      main(),
      fox(),
      plain("браузер без воркеров", s.base, (c) => c.addInitScript("delete window.Worker")),
      plain("файл воркера не доехал", s.base, nowhere),
      plain("воркер замолчал посреди закачки", s.base, faint, 45_000),
      slow(s.base),
      lost(s.base),
      game(s.base),
    ].map((x) => x.catch(fall)),
  );
  await s.stop();
} finally {
  await chrome.close();
  rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
