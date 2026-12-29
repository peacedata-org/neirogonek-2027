/** Длинная реплика Аркадия идёт частями: ничего не теряется, лицо открыто во всех режимах.
 *  Есть голос, голоса нет, голос запрещён браузером. Запуск: bun run test subs */
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { SPEECH } from "../server/parts/midnight-plan.ts";
import { Voice } from "../server/voice.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const shots = process.argv[2] ?? "/tmp/shots-subs";
mkdirSync(shots, { recursive: true });
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
const LONG =
  "Дорогие мои, это была песня, под которую моя мама лепила пельмени, а папа делал вид, что помогает. Говорят, автор написал её за одну ночь, потому что утром надо было сдавать квартиру. А дальше в эфире то, чего вы ждали весь вечер, кроме меня, разумеется.";
const SECONDS = 9;
// Модель и голос подставные: один и тот же длинный ответ и запись известной длины
function tone(seconds: number) {
  const args = `-v error -f lavfi -i sine=f=220:d=${seconds} -b:a 64k -ar 44100 -f mp3 -`.split(" ");
  return new Response(Bun.spawn(["ffmpeg", ...args]).stdout).arrayBuffer();
}
const mp3 = await tone(SECONDS);
// Речь в полночь идёт по часам одинаково с голосом и без него. Первая реплика остаётся без записи, остальным даём
// короткие. Ещё короче нельзя: последний кусок подписи занимает малую долю реплики и мелькнул бы
const brief = await tone(6);
const fake = Bun.serve({
  port: PORT + 2,
  hostname: "127.0.0.1",
  fetch: (r) =>
    r.url.endsWith("/speak")
      ? new Response(mp3)
      : Response.json({ choices: [{ message: { content: JSON.stringify({ say: LONG, remember: [] }) } }] }),
});
const folders: string[] = [];
function start(port: number, voice: string) {
  const data = mkdtempSync(`${tmpdir()}/subs-`);
  folders.push(data);
  for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
  for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
  writeFileSync(`${data}/.env`, `LLM_BASE_URL=http://127.0.0.1:${PORT + 2}\nLLM_API_KEY=x\nLLM_MODEL=x\n`);
  mkdirSync(`${data}/phrases`);
  const names = new Voice(`${data}/voice`);
  for (const x of SPEECH.slice(1)) writeFileSync(`${data}/phrases/${names.name(x)}.mp3`, new Uint8Array(brief));
  const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(port), VOICE_URL: voice };
  return Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
}
const servers = [start(PORT, "http://127.0.0.1:9"), start(PORT + 1, `http://127.0.0.1:${PORT + 2}`)];
for (const p of [PORT, PORT + 1])
  for (let i = 0; i < 100 && !(await fetch(`http://127.0.0.1:${p}/robots.txt`).catch(() => null)); i++)
    await Bun.sleep(100);

const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"];
const browser = await chromium.launch({ channel: "chrome", args });

/** drill: репетицию полуночи назначаем сразу, её запас накрывает заставку */
async function evening(port: number, name: string, { deaf = false, drill = false } = {}) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on("pageerror", (e) => check(`${name}: ${e.message}`, false));
  // Запрет на звук подделываем: Playwright сам считается нажатием
  if (deaf)
    await page.addInitScript(() => {
      const play = HTMLMediaElement.prototype.play as (this: HTMLMediaElement) => Promise<void>;
      HTMLMediaElement.prototype.play = function () {
        return this.tagName === "AUDIO"
          ? Promise.reject(new DOMException("нельзя", "NotAllowedError"))
          : play.call(this);
      };
    });
  await page.goto(`http://127.0.0.1:${port}/tv?new`);
  await page.locator("#hello .codes:not(:empty)").waitFor();
  const room = await page.evaluate(() => localStorage.getItem("room"));
  const ws = new WebSocket(`ws://127.0.0.1:${port}/live?me=0123456789abcdef&room=${room}`);
  await new Promise((ok) => (ws.onopen = ok));
  const send = (x: unknown) => ws.send(JSON.stringify(x));
  send({ do: { a: "ok" } });
  if (drill) send({ do: { a: "drill", x: "full" } });
  await page.waitForTimeout(4500);
  send({ do: { a: "hush" } });
  await page.waitForTimeout(300);
  return { page, send };
}
type Heard = { got: { text: string; rows: number; covers: boolean }[]; over: boolean; seconds: number };
/** Ждёт реплику и собирает её части, пока он не замолчит */
async function hear(page: Page, shot: string, most = 35_000) {
  await page.locator("#tv.talk").waitFor({ timeout: 15_000 });
  // Части ловит сама страница: последняя бывает короткой, и опрос снаружи мог её пропустить
  await page.evaluate(() => {
    const tv = document.querySelector("#tv")!;
    const sub = document.querySelector("#sub span")!;
    const heard: Heard = { got: [], over: false, seconds: 0 };
    Object.assign(window, { heard });
    const since = performance.now();
    const look = () => {
      if (heard.over) return;
      if (!tv.classList.contains("talk")) {
        heard.over = true;
        heard.seconds = (performance.now() - since) / 1000;
        return watch.disconnect();
      }
      const text = sub.textContent!;
      const { got } = heard;
      if (got.length && got[got.length - 1]!.text === text) return;
      const a = sub.getBoundingClientRect();
      const face = document.querySelector(".host .mouth")!.getBoundingClientRect();
      const row = parseFloat(getComputedStyle(sub.parentElement!).lineHeight);
      const cat = document.querySelector("#cat .head")!.getBoundingClientRect();
      const beside = a.right < face.left || !face.width;
      got.push({
        text,
        rows: Math.round(sub.parentElement!.getBoundingClientRect().height / row),
        covers: cat.width ? a.top < cat.bottom : !beside && a.top < face.bottom + innerHeight * 0.03,
      });
    };
    const watch = new MutationObserver(look);
    watch.observe(tv, { attributes: true, attributeFilter: ["class"] });
    watch.observe(sub, { childList: true, characterData: true, subtree: true });
    look();
  });
  const read = () => page.evaluate(() => (window as unknown as { heard: Heard }).heard);
  let shown = false;
  let heard = await read();
  for (const end = Date.now() + most; !heard.over && Date.now() < end; heard = await read()) {
    if (heard.got.length > 1 && !shown) {
      shown = true;
      await page.screenshot({ path: `${shots}/${shot}.png` });
    }
    await page.waitForTimeout(100);
  }
  if (!heard.over) check(`${shot}: не замолчал за ${most / 1000} с`, false, heard.got);
  return heard;
}
function judge(name: string, { got, seconds }: Awaited<ReturnType<typeof hear>>, text = LONG) {
  const rows = Math.max(0, ...got.map((x) => x.rows));
  if (name.startsWith("rest")) check(`${name}: у Сони одна строка`, rows === 1, got);
  const all = got.map((x) => x.text).join(" ");
  check(`${name}: частей ${got.length}, строк до ${rows}, ${seconds.toFixed(0)} с`, rows > 0 && rows <= 3, got);
  check(`${name}: текст целиком и по порядку`, all === text, all);
  check(`${name}: лицо открыто`, got.length > 0 && !got.some((x) => x.covers));
}
/** Каждый режим на своём экране, чтобы не ждать друг друга */
async function mode(name: string, port: number, deaf: boolean, prepare: object[]) {
  const { page, send } = await evening(port, name, { deaf });
  for (const x of prepare) {
    send({ do: x });
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(1000);
  send({ ask: "Скажи тост" });
  // В игре он мог ещё договаривать правила
  await page.waitForFunction((x) => document.querySelector("#sub")!.textContent!.startsWith(x), LONG.slice(0, 20));
  const heard = await hear(page, name.replace(/\W+/g, "") || String(port) + prepare.length);
  judge(name, heard);
  await page.close();
  return heard.seconds;
}
async function midnight() {
  const { page } = await evening(PORT, "полночь", { drill: true });
  await page.locator("#tv[data-eve=host].talk").waitFor({ timeout: 15_000 });
  for (const [k, text] of SPEECH.entries()) {
    await page.waitForFunction((x) => document.querySelector("#sub")!.textContent!.startsWith(x), text.slice(0, 12));
    judge(`полночь ${k + 1}`, await hear(page, `midnight-${k + 1}`), text);
  }
}
try {
  const [, , , , , long] = await Promise.all([
    mode("clip клип без голоса", PORT, false, []),
    mode("studio студия, голос запрещён", PORT + 1, true, [{ a: "go", x: "studio" }]),
    mode("menu меню с голосом", PORT + 1, false, [{ a: "menu" }]),
    mode("game игра без голоса", PORT, false, [{ a: "tile", x: "battle" }, { a: "ok" }, { a: "ok" }]),
    mode("rest едим с голосом", PORT + 1, false, [{ a: "go", x: "rest" }]),
    mode("voice клип с голосом", PORT + 1, false, []),
    midnight(),
  ]);
  check(`части идут за голосом: ${long.toFixed(1)} с из ${SECONDS}`, Math.abs(long - SECONDS) < 1.5);
} catch (e) {
  check(e instanceof Error ? e.message : String(e), false);
} finally {
  await browser.close();
  for (const s of servers) s.kill();
  void fake.stop(true);
  for (const f of folders) rmSync(f, { recursive: true });
}
process.exit(failed ? 1 : 0);
