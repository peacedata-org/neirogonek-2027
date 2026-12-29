/** Зеркало клипов: отдаёт песни вместо главного сервера, а любая его беда гостю не слышна.
 *  Запуск: bun run test mirrors. Частями: guests (разные беды разом), frozen (замерла закачка), life (умерло, вернулось, выключили) */
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { chromium, type Route } from "playwright-core";
import type { AdminData, State } from "../shared.ts";
import { version } from "../server/files.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const KEY = "proverka-zerkal-0123456789";
const base = `http://127.0.0.1:${PORT}`;
const far = `http://127.0.0.1:${PORT + 1}`;
const PARTS = ["guests", "frozen", "life"];
/** Без части или с одной папкой для снимков проверяем всё подряд */
const [part = ""] = process.argv.slice(2).filter((x) => !x.startsWith("/"));
if (part && !PARTS.includes(part)) throw new Error(`Нет части ${part}. Есть: ${PARTS.join(", ")}`);
const has = (name: string) => !part || part === name;
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
async function soon(what: () => Promise<boolean> | boolean, ms = 12_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100))
    if (await Promise.resolve(what()).catch(() => false)) return true;
  return false;
}

// Зеркало отвечает как Caddy с настройкой из deploy/mirror, её саму проверяет mirror-caddy. Клип льёт чуть быстрее, чем он играет:
// иначе страница скачала бы его целиком и беды посреди песни не заметила
const list = readdirSync(`${REAL}/clips`).flatMap((name) => {
  const { size, mtimeNs } = statSync(`${REAL}/clips/${name}`, { bigint: true });
  const at = new Date(Number(mtimeNs / 1_000_000n)).toISOString().slice(0, 19);
  return [{ name, size: Number(size), mod_time: `${at}.${String(mtimeNs % 1_000_000_000n).padStart(9, "0")}Z` }];
});
const OPEN = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Range",
  "Cache-Control": "no-store",
};
/** Зеркало скоро умрёт: льём клип ровно за две с половиной минуты, чтобы плеер не набрал впрок и не доигрывал это полминуты */
let sparing = false;
/** whole: сколько весит весь клип, а не кусок, который попросили */
const slow = (file: Blob, whole: number) => {
  const [step, free, rest] = sparing ? [125_000, 500_000, (125_000 / (whole / 150)) * 1000] : [250_000, 1_500_000, 500];
  return new ReadableStream({
    async start(out) {
      try {
        for (let at = 0; at < file.size; at += step) {
          out.enqueue(await file.slice(at, at + step).bytes());
          if (at + step >= free) await Bun.sleep(rest);
        }
        out.close();
      } catch {
        // страница больше не ждёт
      }
    },
  });
};
/** Как провайдер, который замораживает связь: треть обещанного, и тишина. Обещаем мало: от этого зависит срок закачки */
const ice = has("frozen")
  ? createServer((_, res) => {
      res.writeHead(200, { ...OPEN, "Content-Type": "video/mp4", "Content-Length": "300000" });
      res.write(new Uint8Array(100_000));
    }).listen(PORT + 2, "127.0.0.1")
  : null;
const serve = () =>
  Bun.serve({
    port: PORT + 1,
    hostname: "127.0.0.1",
    idleTimeout: 60,
    fetch(req) {
      const { pathname } = new URL(req.url);
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: OPEN });
      if (pathname === "/clip/") return Response.json(list);
      if (pathname === "/sent") return new Response(String(Date.now()));
      const path = `${REAL}/clips/${pathname.slice(6)}.mp4`;
      const file = Bun.file(path);
      const [, a = "0", b = ""] = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get("range") ?? "") ?? [];
      const end = b ? Math.min(Number(b), file.size - 1) : file.size - 1;
      const part = file.slice(Number(a), end + 1);
      const headers = {
        ...OPEN,
        ETag: `"${version(path)}"`,
        "Accept-Ranges": "bytes",
        "Content-Type": "video/mp4",
        "Content-Length": String(part.size),
        "Content-Range": `bytes ${a}-${end}/${file.size}`,
      };
      const whole = !req.headers.has("range");
      return new Response(b ? part : slow(part, file.size), { status: whole ? 200 : 206, headers });
    },
  });
let mirror = serve();

const data = mkdtempSync(`${tmpdir()}/mirrors-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
// Как в жизни: пока идёт опенинг, страница успевает попробовать зеркало
symlinkSync(`${REAL}/opener.mp4`, `${data}/opener.mp4`);
// Канал такой, что главному серверу не достанется почти никого
const plan = (on: boolean) =>
  writeFileSync(`${data}/mirrors.json`, JSON.stringify({ from: 0, list: [{ name: "m1", host: far, mbit: 1e9, on }] }));
plan(true);
const env = {
  ...process.env,
  SHOW_DATA: data,
  SHOW_PORT: String(PORT),
  ADMIN_KEY: KEY,
  VOICE_URL: "http://127.0.0.1:9",
};
const server = Bun.spawn(["bun", "--preload", "./test/mirrors-clock.ts", "server/index.ts"], {
  cwd: `${import.meta.dir}/..`,
  env,
  stdout: "ignore",
});
await soon(async () => (await fetch(`${base}/robots.txt`)).ok, 15_000);
const enter = await fetch(`${base}/admin/enter`, { method: "POST", body: KEY, headers: { Origin: base } });
const headers = { Cookie: enter.headers.get("set-cookie")!.split(";")[0]! };
const seen = async () => ((await (await fetch(`${base}/admin/data`, { headers })).json()) as AdminData).mirrors[0]!;

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"],
});
type Saved = State & { n: number };
/** how: что в этом браузере происходит с запросами к зеркалу. passed: проба уже прошла */
async function visit(how?: (r: Route, passed: boolean) => Promise<unknown> | undefined) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const it = { near: 0, far: 0, passed: false, fails: [] as string[] };
  c.on("request", (r) => {
    if (/^http.*\/clip\/[\w-]{11}/.test(r.url())) it[r.url().startsWith(far) ? "far" : "near"]++;
    if (r.url().endsWith("/beat") && r.postData()?.includes('"fail"')) it.fails.push(r.postData()!);
  });
  if (how)
    await c.route(`${far}/**`, async (r) => {
      const probe = r.request().headers().range === "bytes=0-199999";
      const work = how(r, it.passed);
      if (probe) it.passed = true;
      await (work ?? r.continue());
    });
  // Возвращённое зеркало экраны пробуют вразнобой в течение минуты. Здесь хватит и полутора секунд
  await c.addInitScript("setTimeout(() => (Math.random = ((r) => () => r() / 40)(Math.random)), 20_000)");
  const page = await c.newPage();
  await page.goto(`${base}/tv?new`);
  await page.locator("#hello .qr svg").waitFor({ state: "attached" });
  const room = await page.evaluate(() => localStorage.getItem("room")!);
  const show = () => JSON.parse(readFileSync(`${data}/rooms/${room}.json`, "utf8")) as Saved;
  const video = () =>
    page.evaluate(() => {
      const v = document.querySelector("video")!;
      return { src: v.src, at: v.currentTime, on: !v.paused && !v.error && v.currentTime > 0.3 };
    });
  const from = async (host: string) => {
    const { on, src } = await video();
    return on && src.startsWith(host) && !src.endsWith("opener");
  };
  // На занятом компьютере страница слышит ОК не сразу
  await soon(async () => {
    if (!show().on) await page.keyboard.press("Enter");
    await Bun.sleep(700);
    return show().on;
  });
  // Опенинг дальше не смотрим. Первые две с половиной секунды он ОК не слышит
  await soon(async () => {
    const { src, at } = await video();
    if (src.endsWith("opener") && at > 2.5) await page.keyboard.press("Enter");
    return !src.endsWith("opener");
  });
  return { c, page, it, show, video, from };
}

async function works() {
  const x = await visit();
  check("зеркало работает: первая же песня идёт с него", await soon(() => x.from(far)), await x.video());
  check("и запас качается с него", await soon(() => x.it.far >= 3), x.it);
  check("главный сервер клипов не отдавал", x.it.near === 0, x.it);
  await x.page.keyboard.press("n");
  check("следующая тоже идёт", await soon(async () => x.show().n === 2 && (await x.video()).on), await x.video());
  check("жалоб нет", !x.it.fails.length, x.it.fails);
  await x.c.close();
}
async function blocked(name: string, how: (r: Route) => Promise<unknown>) {
  const x = await visit(how);
  check(`${name}: песня сразу идёт с главного сервера`, await soon(() => x.from(base)), await x.video());
  check(`${name}: дальше пробы не пошли`, x.it.far <= 1, x.it);
  await x.c.close();
}
async function broken(name: string, how: (r: Route) => Promise<unknown>, ms: number) {
  const x = await visit((r, passed) => (passed ? how(r) : undefined));
  check(`${name}: та же песня пошла с главного сервера`, (await soon(() => x.from(base), ms)) && x.show().n === 1, [
    await x.video(),
    x.show().n,
  ]);
  check(`${name}: гостя ни о чём не просим`, (await x.page.locator("#warn").innerText()) === "");
  const was = x.it.far;
  await x.page.keyboard.press("n");
  const next = await soon(async () => x.show().n === 2 && (await x.video()).on);
  check(`${name}: к зеркалу страница больше не ходит`, next && x.it.far <= was, [was, x.it]);
  check(`${name}: у хозяина одна запись`, x.it.fails.length === 1, x.it.fails);
  await x.c.close();
}
const hang = () => new Promise<void>(() => {});
/** Играет с зеркала, а закачка в запас замерла на середине */
async function frozen() {
  // В запас клип качают целиком, без Range
  const x = await visit((r) =>
    r.request().headers().range ? undefined : r.continue({ url: `http://127.0.0.1:${PORT + 2}/` }),
  );
  check("закачка замерла: песня тем временем играет с зеркала", await soon(() => x.from(far)), await x.video());
  // Срок закачки: десять секунд и ещё немного по обещанному размеру
  check("закачка замерла: запас взяли с главного сервера", await soon(() => x.it.near >= 2, 30_000), x.it);
  check("закачка замерла: у хозяина одна запись", x.it.fails.length === 1, x.it.fails);
  check("закачка замерла: песня не прервалась", x.show().n === 1 && (await x.video()).on, x.show().n);
  await x.c.close();
}
/** Зеркала не стало совсем, потом оно вернулось, а потом его выключили */
async function life() {
  sparing = true;
  const x = await visit();
  await soon(() => x.from(far));
  await Bun.sleep(2500);
  const fed = () => x.page.evaluate(() => document.querySelector("video")!.readyState >= 3);
  check(
    "перед смертью зеркала песня идёт с него и данных ей хватает",
    await soon(async () => (await x.from(far)) && (await fed()), 5000),
    await x.video(),
  );
  const { at } = await x.video();
  await mirror.stop(true);
  await Promise.all([
    (async () => {
      const moved = await soon(() => x.from(base), 40_000);
      const now = await x.video();
      check(
        "зеркало умерло посреди песни: она идёт дальше с того же места",
        moved && now.at >= at && x.show().n === 1,
        [at, now],
      );
    })(),
    // Пока старый экран доигрывает, что успел скачать, открываем новый
    (async () => {
      check("приложение это заметило", await soon(async () => (await seen()).state === "bad", 15_000), await seen());
      const y = await visit();
      check("новый вечер о зеркале уже не знает", (await soon(() => y.from(base))) && y.it.far === 0, y.it);
    })(),
  ]);

  const was = x.it.far;
  sparing = false;
  mirror = serve();
  check(
    "вернулось: сервер снова его даёт",
    await soon(async () => (await seen()).state === "on", 25_000),
    await seen(),
  );
  check("вернулось: старый экран попробовал его ещё раз", await soon(() => x.it.far > was, 8000), x.it);
  await x.page.keyboard.press("n");
  await soon(async () => x.show().n === 2 && (await x.video()).on);
  await x.page.keyboard.press("n");
  check("вернулось: запас и песни снова с зеркала", await soon(() => x.it.far > was + 1, 15_000), [was, x.it]);

  plan(false);
  check(
    "выключили: приложение заметило без перезапуска",
    await soon(async () => (await seen()).state === "off", 8000),
    await seen(),
  );
}

try {
  check("приложение видит зеркало", await soon(async () => (await seen()).state === "on", 25_000), await seen());
  const { clips, songs, rate } = await seen();
  check("и все песни на нём", clips === songs && songs > 100 && rate >= 0, await seen());
  await Promise.all([
    ...(has("guests")
      ? [
          works(),
          // Когда запрос сразу обрывают, проверяет taste.test.ts: здесь случай понеприятнее
          blocked("связь замирает", hang),
          broken("отдаёт 404", (r) => r.fulfill({ status: 404, headers: OPEN }), 15_000),
          broken("замолчало посреди вечера", hang, 25_000),
        ]
      : []),
    ...(has("frozen") ? [frozen()] : []),
  ]);
  if (has("life")) await life();
} finally {
  await browser.close();
  server.kill();
  void mirror.stop(true);
  ice?.closeAllConnections();
  ice?.close();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
