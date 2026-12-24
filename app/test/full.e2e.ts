/** «Студия полна»: лишние экраны ждут, начатый вечер возвращается, место освободилось и эфир начался сам.
 *  Запуск: bun test/full.e2e.ts (сначала bun run build) */
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";

const PORT = 2146;
const HOME = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/full-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${HOME}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${HOME}/${f}.json`, `${data}/${f}.json`);
const env = {
  ...process.env,
  SHOW_DATA: data,
  SHOW_PORT: `${PORT}`,
  SHOW_ROOMS: "3",
  SHOW_IDLE: "9000",
  VOICE_URL: "http://127.0.0.1:9",
};
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `127.0.0.1:${PORT}`;
let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
/** Телевизор без браузера: помнит последний ответ сервера */
function connect(name: string, extra = "&as=tv") {
  const ws = new WebSocket(`ws://${base}/live?room=${name.padEnd(16, "0")}${extra}`);
  const tv = { ws, got: "" };
  ws.onmessage = (e) => {
    const { type } = JSON.parse(String(e.data)) as { type: string };
    if (type !== "ping" && type !== "progress") tv.got = type;
  };
  return tv;
}
for (let i = 0; i < 80 && !(await fetch(`http://${base}/songs`).catch(() => null)); i++) await Bun.sleep(100);
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
try {
  const first = connect("first");
  await Bun.sleep(300);
  first.ws.send('{"do":{"a":"ok"}}'); // вечер начался
  await Bun.sleep(300);
  const demos = [connect("demoA", "&as=tv&demo"), connect("demoB", "&as=tv&demo")];
  const [second, third] = [connect("second"), connect("third")];
  await Bun.sleep(500);
  check("вечера пускаем, пробам места меньше", first.got === "state" && demos.every((d) => d.got === "full"));
  check("второй и третий вечер поместились", second.got === "state" && third.got === "state");
  const phone = connect("first", "");
  await Bun.sleep(300);
  check("телефон входит и в полную студию", phone.got === "state");

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(`http://${base}/tv`);
  const title = page.locator("#hello > div:nth-child(2) b");
  await page.waitForFunction(() => document.querySelector("#hello")!.classList.contains("full"));
  await page.waitForTimeout(1500);
  const shown = await title.evaluate((e) => {
    const { x, y, width, height } = e.getBoundingClientRect();
    return (
      document.elementFromPoint(x + width / 2, y + height / 2) === e && getComputedStyle(e).visibility === "visible"
    );
  });
  check("лишний телевизор видит табличку", shown && (await title.textContent()) === "Студия полна");
  await page.screenshot({ path: process.env.SHOT ?? `${data}/full.png` });

  // Второй и третий открыты, но эфир в них так и не включили: скоро место отдадут, а их самих не выгонят
  const again = connect("first");
  await Bun.sleep(300);
  check("начатый вечер возвращается без очереди", again.got === "state");
  await page.waitForFunction(() => !document.querySelector("#hello")!.classList.contains("full"), null, {
    timeout: 40_000,
  });
  check("брошенные вечера уступили место, и эфир открылся сам", (await title.textContent()) === "Это пульт");
  second.got = "";
  second.ws.send('{"do":{"a":"ok"}}');
  await Bun.sleep(400);
  check("в брошенном нажали позже: он работает", second.got === "state" && second.ws.readyState === WebSocket.OPEN);
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
