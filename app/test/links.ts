/** Клипы по ссылке: очередь и блокировка на подделке, потом пульт целиком с настоящей ссылкой.
 *  Запуск: bun run test links (без сети) или links-live. Своя ссылка: bun test/links.ts ССЫЛКА */
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { Fail, SAY } from "../server/errors.ts";
import { block, cleanLink, linkId, Links, watcher } from "../server/links.ts";
import { run } from "../server/spawn.ts";
import { PORT } from "./port.ts";

const REAL = process.argv[2] || "https://rutube.ru/video/9a7881df5ce273173b49fdeedbf16e1f/";
const HOME = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/links-`);
let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}

let asked = 0;
const links = new Links(
  `${data}/fake`,
  async () => {
    asked++;
    throw new Error("нет ролика");
  },
  0,
);
await Promise.allSettled([links.add("a"), links.add("a")]);
check("одну ссылку из двух комнат качаем один раз", asked === 1);
await links.add("a").catch(() => 0);
check("после ошибки можно попробовать снова", asked === 2);
await block(`${data}/fake`, "a");
const why = await links.add("a").then(
  () => "",
  (e: Error) => e.message,
);
check("убранный по жалобе ролик не качаем", why.includes("правообладателя") && asked === 2);

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof Fail ? e : new Fail("other", String(e))),
  );

// Настоящие зависшие процессы: и сама программа, и то, что она породила
const alive = async () => (await run(["pgrep", "-f", "sleep 61[7]"], { ms: 5000 })).out.trim();
let got = await failure(run(["sh", "-c", "sleep 617 & sleep 617"], { ms: 500 }));
await Bun.sleep(200);
check("зависшую программу убиваем вместе с детьми", got === null || got.kind === "slow");
check("процессов не осталось", !(await alive()));
const cut = new AbortController();
setTimeout(() => cut.abort(new Fail("slow")), 300);
got = await failure(run(["sh", "-c", "sleep 617 & sleep 617"], { ms: 60_000, signal: cut.signal }));
await Bun.sleep(200);
check("по общей отмене тоже", got?.kind === "slow" && !(await alive()));

mkdirSync(`${data}/stall`);
writeFileSync(`${data}/stall/clip.mp4.part`, "x".repeat(100));
got = await failure(run(["sleep", "617"], { ms: 60_000, watch: watcher(`${data}/stall`, 1500) }));
check("замерший файл не ждём", got?.kind === "slow");
got = await failure(run(["sleep", "617"], { ms: 60_000, watch: watcher(`${data}/stall`, 60_000, 50) }));
check("разросшийся файл обрываем", got?.kind === "heavy");

// Поддельный загрузчик, который не слушает даже отмену
const stages: string[] = [];
const hung = new Links(
  `${data}/hung`,
  async (link, folder, _signal, report) => {
    report("load");
    writeFileSync(`${folder}/clip.mp4.part`, "недокачано");
    if (link === "quick") throw new Fail("gone");
    return new Promise(() => {});
  },
  0,
  { total: 1500, patience: 300, queue: 1000 },
);
const first = failure(hung.add("hang", (s) => stages.push(s)));
const second = failure(hung.add("quick"));
check("очередь не дождалась: говорим об этом", (await second)?.message === SAY.queue);
check("зависший клип обрываем по общему пределу", (await first)?.kind === "slow");
check("гость видел шаги и что долго", stages.join() === "queue,load,slow");
await Bun.sleep(100);
check("недокачанное удалено", readdirSync(`${data}/hung`).length === 0);
check("очередь идёт дальше", (await failure(hung.add("quick")))?.kind === "gone");

// Длинный ролик очередь не держит, а третий длинный просим подождать
const film = new Links(
  `${data}/film`,
  async (link, _folder, _signal, report) => {
    if (link.includes("song")) throw new Fail("gone");
    report("long");
    return new Promise(() => {});
  },
  0,
  { total: 400, longTotal: 1500 },
);
const start = Date.now();
const films = ["film1", "film2"].map((x) => failure(film.add(x)));
await Bun.sleep(100);
check("третий длинный просим подождать", (await failure(film.add("film3")))?.kind === "busy");
check("песня длинного не ждёт", (await failure(film.add("song")))?.kind === "gone" && Date.now() - start < 350);
await Promise.all(films);
check("у длинного свой общий предел", Date.now() - start > 1400);

mkdirSync(`${data}/hung/.left`);
writeFileSync(`${data}/hung/.left/clip.mp4.part`, "x");
new Links(`${data}/hung`);
check("после перезапуска заброшенных папок нет", readdirSync(`${data}/hung`).length === 0);

let knocks = 0;
const robot = new Links(
  `${data}/robot`,
  async () => {
    knocks++;
    throw new Fail("bot");
  },
  0,
);
const tube = (id: string) => `https://www.youtube.com/watch?v=${id}`;
const [a, b] = await Promise.all([failure(robot.add(tube("aaaaaaaaaaa"))), failure(robot.add(tube("bbbbbbbbbbb")))]);
const c = await failure(robot.add(tube("ccccccccccc")));
check("после проверки на робота YouTube не дёргаем", [a, b, c].every((e) => e?.kind === "bot") && knocks === 1);
await failure(robot.add("https://vkvideo.ru/video-1_2"));
check("другие площадки качаем", knocks === 2);

if (process.env.OFFLINE) {
  rmSync(data, { recursive: true });
  process.exit(failed ? 1 : 0);
}

for (const f of ["clips", "karaoke"]) symlinkSync(`${HOME}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${HOME}/${f}.json`, `${data}/${f}.json`);
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 80 && !(await fetch(base).catch(() => null)); i++) await Bun.sleep(100);
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
try {
  const tv = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await tv.goto(`${base}/tv?new`);
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  const r = await browser.newPage({ viewport: { width: 390, height: 780 } });
  await r.goto(`${base}/remote#${room}`);
  await r.waitForTimeout(500);
  await tv.keyboard.press("Enter");
  await r.click("[data-t=music]");
  await r.fill("#link input", "https://evil.com/x");
  await r.click("#link button");
  await r.waitForTimeout(300);
  check("чужую ссылку объясняем", (await r.locator("#asked").innerText()).includes("Нужна ссылка"));
  await r.click("#asked button");
  await r.fill("#link input", REAL);
  await r.click("#link button");
  await r.waitForTimeout(300);
  check("пульт показывает, что качает", (await r.locator("#asked .fact").count()) === 1);
  const started = Date.now();
  // Пока клип готовится, у строки нет кнопки «Убрать»
  const seen = new Set<string>();
  while (Date.now() - started < 400_000) {
    const row = r.locator("#asked .fact");
    if (!(await row.count()) || (await r.locator("#asked button").count())) break;
    seen.add((await row.locator("small").allInnerTexts()).join());
    await r.waitForTimeout(250);
  }
  console.log("    шаги:", [...seen].join(" → "));
  const note = await r.locator("#asked").innerText();
  check(`скачался за ${Math.round((Date.now() - started) / 1000)} с ${note}`, !note);
  await r.click("[data-l=up]");
  const id = linkId(cleanLink(REAL)!);
  const part = await fetch(`${base}/clip/${id}`, { headers: { Range: "bytes=1000-1999" } });
  check("клип отдаётся по кускам", part.status === 206);
  const words = await fetch(`${base}/words/${id}`);
  console.log("    слова:", words.ok ? `${((await words.json()) as { lines: unknown[] }).lines.length} строк` : "нет");
  const probe = ["-v", "error", "-show_entries", "stream=codec_name,height:format=duration", "-of", "csv=p=0"];
  console.log(
    "    файл:",
    (await run(["ffprobe", ...probe, `${data}/links/${id}/ready.mp4`], { ms: 20_000 })).out.replace(/\n/g, " "),
  );
  console.log("    в очереди:", (await r.locator(".row").first().innerText()).replace(/\n/g, " | "));
  await r.click("#music [data-a=next]");
  await tv.waitForTimeout(2500);
  const v = await tv.evaluate(() => {
    const x = document.querySelector("video")!;
    x.currentTime = 40;
    return { paused: x.paused, error: x.error?.message };
  });
  await tv.waitForTimeout(1200);
  const t = await tv.evaluate(() => document.querySelector("video")!.currentTime);
  check("клип гостя играет и перематывается", !v.paused && !v.error && t > 40);

  await r.click("[data-t=guests]");
  for (const [q, a] of [
    ["Кто печёт пирог?", "Оля"],
    ["Кто спит в эфире?", "Соня"],
  ] as const) {
    await r.locator("#own input").first().fill(q);
    await r.locator("#own input").last().fill(a);
    await r.click("#own button");
    await r.waitForTimeout(200);
  }
  await r.screenshot({ path: `${process.argv[3] ?? "/tmp/shots"}/own.png` });
  check("ответов на пульте не видно", !(await r.content()).includes("Оля"));
  await r.click("#ownGo");
  await r.waitForTimeout(500);
  await r.click("#open"); // правила поняли
  await tv.waitForTimeout(700);
  check("игра со своими вопросами пошла", (await tv.locator("#ask").innerText()).startsWith("Кто "));
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
