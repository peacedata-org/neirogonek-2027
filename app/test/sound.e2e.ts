/** Телевизор, где звук разрешают каждому источнику отдельно и только сразу после нажатия на его пульте (Android WebView).
 *  Аркадий, речь в полночь и музыка «Особого момента» должны звучать. Запуск: bun run test sound */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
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
const speaker = Bun.serve({ port: PORT + 1, hostname: "127.0.0.1", fetch: () => new Response(mp3) });
const env = {
  ...process.env,
  SHOW_DATA: data,
  SHOW_PORT: String(PORT),
  VOICE_URL: `http://127.0.0.1:${PORT + 1}`,
};
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
await Bun.sleep(1500);
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=user-gesture-required"];
const browser = await chromium.launch({ channel: "chrome", args });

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
  await Bun.sleep(1200);
  await page.keyboard.press("Enter");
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
  return { page, errors, send, heard: () => ask("heard.join()"), scene: () => ask("tv.dataset.eve"), view: () => view };
}

async function talk() {
  const { page, send, heard } = await screen();
  await Bun.sleep(8000);
  check("приветствие звучит", (await heard()) === "ok", await heard());
  await page.reload();
  await Bun.sleep(1500);
  await page.keyboard.press("Enter");
  await Bun.sleep(7000); // нажатие уже остыло
  send({ ask: "Как дела?" });
  await Bun.sleep(3500);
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
/** Реплики короче настоящих, поэтому речь начнётся ближе к бою, минуты через полторы */
async function midnight() {
  const { send, heard, scene } = await screen();
  await Bun.sleep(8000);
  send({ do: { a: "eve", x: "bells" } });
  send({ do: { a: "drill", x: "full" } });
  for (let i = 0; i < 240 && !(await heard()).includes(","); i++) await Bun.sleep(500);
  const all = `${await scene()}: ${await heard()}`;
  check("речь перед полуночью звучит", /^\w+: ok(,ok)+$/.test(all), all);
}
async function moment() {
  const { send, heard, view } = await screen();
  await Bun.sleep(8000);
  const draft = { to: "Вега", from: "Орион", words: "", ask: "", song: null };
  send({ part: "moment", data: { do: "start", draft } });
  await Bun.sleep(11_000);
  for (let i = 0; i < 6 && view()?.story?.name === "moment"; i++) {
    send({ part: "moment", data: { do: "next", step: view()!.story!.step } });
    await Bun.sleep(1200);
    if (view()?.story?.slide?.kind === "yes") break;
  }
  await Bun.sleep(4000);
  // Приветствие, тема, слова ведущего, финал, поздравление
  const all = await heard();
  check("музыка и слова «Особого момента» звучат", /^ok(,ok){4,}$/.test(all), all);
}
try {
  await Promise.all([talk(), midnight(), moment(), dumb()]);
} finally {
  await browser.close();
  server.kill();
  void speaker.stop(true);
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
