/** Запас клипов: телевизор теряет связь, доигрывает две песни сам и потом догоняет сервер. Запуск: bun run test ahead */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import type { View } from "../shared.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/ahead-`);
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 50 && !(await fetch(base).catch(() => null)); i++) await Bun.sleep(100);

let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : more);
}
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-proxy-server", "--autoplay-policy=no-user-gesture-required"],
});
const waits =
  (page: Page) =>
  async (ok: () => Promise<boolean> | boolean, ms = 12_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(50)) if (await ok()) return true;
    return false;
  };

/** Телевизор: запас двух песен, смена на ходу и обрыв связи */
async function telly() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const clips: string[] = [];
  const bare: string[] = [];
  page.on("request", (r) => {
    // С точкой это не песня: /clip/toon.ask, по нему страница узнаёт, верно ли браузер берёт куски
    const [, clip, v] = /\/clip\/([^?.]+)(\?v=[\w-]+)?$/.exec(r.url()) ?? [];
    if (clip) clips.push(clip);
    if (clip && !v && clip !== "opener") bare.push(clip);
  });
  // Обрываем связь сами: живой сокет Playwright в offline не рвёт
  let cut = false;
  const views: View[] = [];
  const drop: (() => Promise<void>)[] = [];
  await page.routeWebSocket(/\/live/, (ws) => {
    if (cut) return void ws.close();
    const up = ws.connectToServer();
    drop.push(() => ws.close());
    up.onMessage((m) => {
      const v = JSON.parse(String(m)) as View;
      if (v.type === "state") views.push(v);
      ws.send(m);
    });
  });
  const net = async (on: boolean) => {
    cut = !on;
    await page.context().setOffline(!on);
    if (!on) for (const close of drop.splice(0)) void close().catch(() => {});
  };
  const video = () =>
    page.evaluate(() => {
      const v = document.querySelector("video")!;
      return { src: v.src, at: v.currentTime, left: v.duration - v.currentTime, volume: v.volume, paused: v.paused };
    });
  const until = waits(page);
  const seek = (left: number) =>
    page.evaluate((x) => {
      const v = document.querySelector("video")!;
      v.currentTime = v.duration - x;
    }, left);
  // В SVG снега и шарика есть отступы. Сверяем каждое поле титра отдельно.
  const title = () =>
    page.evaluate(() => {
      const box = document.getElementById("now")!;
      return {
        label: box.querySelector("span")!.textContent,
        title: box.querySelector("b")!.textContent,
        artist: box.querySelector("i")!.textContent,
      };
    });
  const announced = async (label: string, song: View["song"]) => {
    const shown = await title();
    return shown.label === label && shown.title === song.title && shown.artist === song.artist;
  };

  await page.goto(`${base}/tv?new`);
  await page.locator("#hello .codes:not(:empty)").waitFor();
  const room = await page.evaluate(() => localStorage.getItem("room")); // в папке лежит и вечер с главной
  const phone = new WebSocket(`ws://127.0.0.1:${PORT}/live?room=${room}&me=0123456789abcdef`);
  await new Promise((r) => (phone.onopen = r));
  const act = (a: string, x?: string | number) => phone.send(JSON.stringify({ do: { a, x } }));
  act("go", "clip");
  act("talks");
  check("клип пошёл", await until(async () => (await video()).at > 1), await video());
  await page.evaluate(() => (document.querySelector("video")!.currentTime = 10));
  const first = views[views.length - 1]!;
  const [second, third] = first.next;
  check(
    "два следующих клипа скачаны заранее",
    await until(() => clips.includes(second!.clip) && clips.includes(third!.clip)),
    clips,
  );
  await page.waitForTimeout(1500);

  // Одно нажатие: до конца выезда виден именно анонс.
  const preview = page.locator("#now.show span", { hasText: "Дальше в эфире" });
  act("right");
  await preview.waitFor();
  await preview.waitFor({ state: "hidden" });
  await page.waitForTimeout(300);
  check("уезжает анонс следующей песни", await announced("Дальше в эфире", second!));

  // Переключили на ходу: старая песня стихает, новая вступает мягко
  const loud = (await video()).volume;
  act("right");
  await preview.waitFor();
  const plate = await page.evaluateHandle(() => {
    const box = document.getElementById("now")!;
    // Ловим даже смену на один кадр: опрос раз в 60 мс её пропускает.
    const changes: string[] = [];
    const observer = new MutationObserver((items) => {
      for (const item of items) changes.push((item.target as Element).tagName);
    });
    observer.observe(box, { attributes: true, attributeFilter: ["class"] });
    for (const line of box.querySelectorAll("b, i")) observer.observe(line, { childList: true });
    return { changes, observer };
  });
  act("next");
  const heard: number[] = [];
  let dark = false;
  for (let i = 0; i < 24; i++) {
    const v = await video();
    heard.push(v.volume);
    dark ||= await page.evaluate(() => document.getElementById("tv")!.classList.contains("swap"));
    await page.waitForTimeout(60);
  }
  check(
    "при переключении звук плавно ушёл",
    Math.min(...heard) < 0.05 && heard.some((x) => x > 0.05 && x < loud * 0.8),
    heard,
  );
  check("картинка погасла", dark);
  const changes = await plate.evaluate(({ observer, changes }) => {
    observer.disconnect();
    return changes;
  });
  check(
    "из анонса в песню: меняется только подпись, титр не гаснет и не показывает чужую песню",
    changes.length === 0 && (await announced("Сейчас играет", second!)),
    changes,
  );
  check("следующий клип взят из запаса", (await video()).src.startsWith("blob:"), await video());
  check(
    "и громкость вернулась",
    await until(async () => (await video()).volume > 0.15 && !(await video()).paused),
    await video(),
  );
  const now = views[views.length - 1]!;
  await until(() => clips.includes(now.next[1]!.clip));
  await page.waitForTimeout(1500);

  // Интернет пропал
  await net(false);
  for (const song of now.next.slice(0, 2)) {
    const { src } = await video();
    await page.waitForTimeout(1800);
    const full = (await video()).volume;
    await seek(2.5);
    await page.waitForTimeout(1500);
    const v = await video();
    check("конец песни стихает", v.volume < full * 0.6, [full, v]);
    check(
      `без связи пошла «${song.title}»`,
      await until(async () => (await video()).src !== src && (await announced("Сейчас играет", song))),
      await title(),
    );
    check("и она играет", await until(async () => (await video()).at > 0.5 && !(await video()).paused), await video());
    if (shots) await page.screenshot({ path: `${shots}/alone.png` });
  }
  const before = await video();
  await net(true);
  check(
    "сервер догнал телевизор",
    await until(() => views[views.length - 1]!.n === now.n + 2),
    views[views.length - 1]!.n,
  );
  await page.waitForTimeout(400);
  const after = await video();
  check("песню после связи не перезапустили", after.src === before.src && after.at > before.at, { before, after });
  check("сервер знает ту же песню", views[views.length - 1]!.song.clip === now.next[1]!.clip, [
    now.next.map((s) => s.title),
    views.slice(-4).map((v) => [v.n, v.song.title]),
  ]);
  check("в адресе каждого клипа версия файла", !bare.length, bare);
  check("ошибок на странице нет", !errors.length, errors);
  phone.close();
}

/** На главной запас нужен только тому, кто включил эфир и слушает, а не листает песни.
 *  Страница своя, поэтому обрыв связи у телевизора её не касается */
async function home() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const until = waits(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Аркадий начал здороваться: просим помолчать, иначе смена песни ждёт конца реплики
  let hushed = false;
  await page.routeWebSocket(/\/live\?.*as=tv/, (ws) => {
    const up = ws.connectToServer();
    up.onMessage((m) => {
      ws.send(m);
      const v = JSON.parse(String(m)) as View;
      if (hushed || v.type !== "state" || !v.on || !v.say) return;
      hushed = true;
      up.send(JSON.stringify({ do: { a: "hush" } }));
    });
  });
  const saved: string[] = [];
  page.on("requestfinished", (r) => {
    if (r.resourceType() === "fetch" && /\/clip\/[\w-]{11}/.test(r.url())) saved.push(r.url());
  });
  await page.goto(base);
  await page.locator("body.live").waitFor();
  await page.locator("#start").click();
  const air = page.frameLocator("#screen iframe").locator("#v");
  const progress = () =>
    air.evaluate((v: HTMLVideoElement) => ({ at: v.currentTime, buffered: v.src.startsWith("blob:"), on: !v.paused }));
  check("главная: эфир пошёл", await until(async () => (await progress()).at > 1, 20_000), errors);
  check("главная: в начале запас не качаем", !saved.length);
  await air.evaluate((v: HTMLVideoElement) => (v.currentTime = v.duration * 0.6));
  check("главная: следующая песня загрузилась заранее", await until(() => saved.length > 0));
  await page.waitForTimeout(1500);
  check("главная: в запасе только один клип", saved.length === 1);
  await air.evaluate((v: HTMLVideoElement) => (v.currentTime = v.duration - 1));
  check(
    "главная: при смене песни заиграл клип из запаса",
    await until(async () => {
      const v = await progress();
      return v.on && v.buffered && v.at > 0.3;
    }),
    errors,
  );
}

try {
  // Упала одна часть: вторая договорит до конца
  for (const x of await Promise.allSettled([telly(), home()]))
    if (x.status === "rejected") check(x.reason instanceof Error ? x.reason.message : String(x.reason), false);
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
