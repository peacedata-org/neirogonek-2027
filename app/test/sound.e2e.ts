/** Телевизор, где звук разрешают каждому источнику отдельно и только сразу после нажатия на его пульте (Android WebView).
 *  Аркадий, речь в полночь и музыка «Особого момента» должны звучать. Запуск: bun run test sound */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { EVE_LINES } from "../server/parts/midnight-plan.ts";
import { Voice } from "../server/voice.ts";
import type { FromServer, View } from "../shared.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/sound-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));
mkdirSync(`${data}/phrases`);
// Голос короткий: две секунды на любую реплику
const tone = "-v error -f lavfi -i sine=f=220:d=2 -b:a 64k -ar 44100 -f mp3 -".split(" ");
const mp3 = await new Response(Bun.spawn(["ffmpeg", ...tone]).stdout).arrayBuffer();
// Записи полуночи лежат заранее: иначе репетицию назначат по длине ненаписанной речи, а короткие записи придут позже
// и отодвинут её начало. Приход записей после назначения репетиции эта проверка поэтому не проходит
const names = new Voice(`${data}/voice`);
for (const x of EVE_LINES) await Bun.write(`${data}/phrases/${names.name(x)}.mp3`, mp3);
const speaker = Bun.serve({ port: PORT + 1, hostname: "127.0.0.1", fetch: () => new Response(mp3) });
const env = {
  ...process.env,
  SHOW_DATA: data,
  SHOW_PORT: String(PORT),
  VOICE_URL: `http://127.0.0.1:${PORT + 1}`,
};
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
for (let i = 0; i < 100 && !(await fetch(`http://127.0.0.1:${PORT}/robots.txt`).catch(() => null)); i++)
  await Bun.sleep(100);
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=user-gesture-required"];
const browser = await chromium.launch({ channel: "chrome", args });
/** Нажатие в Chrome остывает за пять секунд. Дальше звук должен идти без него */
const COLD = 6000;

/** Экран, начатый одним нажатием, и телефон рядом. Дальше к пульту телевизора никто не прикасается */
async function screen(prepare = () => {}) {
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  await page.addInitScript(prepare);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    const play = HTMLMediaElement.prototype.play as (this: HTMLMediaElement) => Promise<void>;
    HTMLMediaElement.prototype.play = function () {
      const done = play.call(this);
      if (this.tagName === "AUDIO")
        done.then(
          () => heard.push("ok"),
          (e: Error) => heard.push(e.name),
        );
      return done;
    };
  });
  const cdp = await page.context().newCDPSession(page);
  // evaluate у Playwright считается нажатием, поэтому спрашиваем через CDP
  const ask = async (expression: string) =>
    String((await cdp.send("Runtime.evaluate", { expression })).result.value ?? "");
  await page.goto(`http://127.0.0.1:${PORT}/tv?new`);
  const heard = () => ask("heard.join()");
  /** Ждёт условия на странице или в комнате. Не дождались: проверка не прошла, дальше идём, чтобы увидеть остальное */
  const until = async (what: string, ok: () => Promise<boolean> | boolean, ms: number) => {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await ok()) return;
    check(`не дождались за ${ms / 1000} с: ${what}`, false, await heard());
  };
  await until(
    "код на стартовом экране",
    async () => !!(await ask("document.querySelector('#hello .codes').textContent")),
    15_000,
  );
  await page.keyboard.press("Enter");
  const pressed = Date.now();
  const ws = new WebSocket(
    `ws://127.0.0.1:${PORT}/live?me=soundtestphone01&room=${await ask("localStorage.getItem('room')")}`,
  );
  let view: View | undefined;
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as FromServer;
    if (m.type === "state") view = m;
  };
  await new Promise((ok) => (ws.onopen = ok));
  const send = (x: unknown) => ws.send(JSON.stringify(x));
  /** Поздоровался и договорил, а нажатие остыло. Пока приветствие не началось, классов тоже нет: сначала ждём звук */
  const greeted = async () => {
    const quiet = "!tv.classList.contains('talk') && !tv.classList.contains('aside')";
    await until("приветствие", async () => !!(await heard()) && (await ask(quiet)) === "true", 20_000);
    await Bun.sleep(Math.max(0, pressed + COLD - Date.now()));
  };
  const count = async () => (await heard()).split(",").filter(Boolean).length;
  return { page, errors, send, until, greeted, heard, count, scene: () => ask("tv.dataset.eve"), view: () => view };
}

async function talk() {
  const { page, send, until, greeted, heard, count } = await screen();
  await greeted();
  check("приветствие звучит", (await heard()) === "ok", await heard());
  await Bun.sleep(300); // сервер узнаёт, что он договорил
  await page.reload();
  await Bun.sleep(1500);
  await page.keyboard.press("Enter");
  await Bun.sleep(7000); // нажатие уже остыло
  const before = await count(); // здесь ноль. Лишняя запись не сойдёт за ответ и провалит сравнение ниже
  send({ ask: "Как дела?" });
  await until("ответ голосом", async () => (await count()) > before, 8000);
  await Bun.sleep(300); // за первой записью не должно прийти отказа
  check("после перезагрузки и одного нажатия Аркадий отвечает голосом", (await heard()) === "ok", await heard());
}
/** Звуки игр рисует AudioContext. Нет звукового выхода или браузер его не дал: вечер всё равно начинается */
async function dumb() {
  const { page, errors, heard } = await screen(() => {
    window.AudioContext = class {
      constructor() {
        throw new DOMException("No audio device", "NotSupportedError");
      }
    } as unknown as typeof AudioContext;
  });
  await Bun.sleep(8000);
  const { ident, at } = await page.evaluate(() => ({
    ident: document.querySelector("#ident")!.classList.contains("on"),
    at: document.querySelector<HTMLVideoElement>("#v")!.currentTime,
  }));
  check("звуковой системы нет: заставка ушла, клип идёт", !ident && at > 1, { ident, at });
  check("и Аркадий здоровается", (await heard()) === "ok", await heard());
  check("и ошибок на странице нет", !errors.length, errors);
}
/** Вместо звуковой системы пустышка: создаётся, но close нет, а createGain() отдаёт null. Так ответил телевизор зрителя
 *  30 декабря 2026. Игра рисуется, полночь идёт до конца, и после неё возвращается песня */
async function hollow() {
  const { page, errors, send, until, greeted, scene, view } = await screen(() => {
    window.AudioContext = class {
      currentTime = 0;
      createGain() {
        return null;
      }
    } as unknown as typeof AudioContext;
  });
  await greeted();
  const board = () => page.evaluate(() => document.querySelector("#game")!.className.split(" ")[0]);
  send({ do: { a: "tile", x: "battle" } });
  await until("пустышка: правила игры", async () => (await board()) === "rules", 8000);
  send({ do: { a: "open" } });
  await until("пустышка: заставка рубрики", async () => (await board()) === "title", 8000);
  send({ do: { a: "go", x: "clip" } });
  await until("пустышка: снова песня", () => view()?.mode === "clip", 5000);
  send({ do: { a: "eve", x: "bells" } });
  send({ do: { a: "drill", x: "short" } });
  const come = () => page.evaluate(() => document.querySelector(".say span")?.textContent === "С Новым");
  await until("пустышка: полночь наступила", come, 60_000);
  await Bun.sleep(2000); // куранты бьют, сервер замечает полночь раз в секунду
  send({ do: { a: "eve", x: "off" } });
  await until("пустышка: полночь ушла", async () => !(await scene()), 10_000);
  const time = () => page.evaluate(() => document.querySelector<HTMLVideoElement>("#v")!.currentTime);
  const from = await time();
  await until("пустышка: после полуночи идёт песня", async () => (await time()) !== from, 10_000);
  check("пустышка вместо звука: ошибок на странице нет", !errors.length, errors);
}
async function midnight() {
  const { send, greeted, heard, scene } = await screen();
  await greeted();
  send({ do: { a: "eve", x: "bells" } });
  send({ do: { a: "drill", x: "full" } });
  for (let i = 0; i < 60 && !(await heard()).includes(","); i++) await Bun.sleep(500);
  const all = `${await scene()}: ${await heard()}`;
  check("речь перед полуночью звучит", /^\w+: ok(,ok)+$/.test(all), all);
}
async function moment() {
  const { send, until, greeted, heard, count, view } = await screen();
  await greeted();
  const draft = { to: "Вега", from: "Орион", words: "", ask: "", song: null };
  send({ part: "moment", data: { do: "start", draft } });
  await until("тема и слова ведущего", async () => (await count()) >= 3, 22_000);
  for (let i = 0; i < 6 && view()?.story?.name === "moment" && view()?.story?.slide?.kind !== "yes"; i++) {
    const { step } = view()!.story!;
    send({ part: "moment", data: { do: "next", step } });
    await until("следующий кадр момента", () => view()?.story?.step !== step, 5000);
  }
  await until("финал и поздравление", async () => (await count()) >= 5, 10_000);
  await Bun.sleep(500); // лишний отказ пришёл бы следом
  // Приветствие, тема, слова ведущего, финал, поздравление
  const all = await heard();
  check("музыка и слова «Особого момента» звучат", /^ok(,ok){4,}$/.test(all), all);
}
try {
  await Promise.all([talk(), midnight(), moment(), dumb(), hollow()]);
} finally {
  await browser.close();
  server.kill();
  void speaker.stop(true);
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
