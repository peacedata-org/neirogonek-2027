/** Сколько процессора и памяти ест страница телевизора в разных режимах. Запуск: bun run test load */
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/load-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT) };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
await Bun.sleep(1200);

const profile = `${data}/profile`;
/** Секунды процессора и мегабайты всех процессов этого браузера */
function usage() {
  let ticks = 0;
  let kb = 0;
  for (const pid of readdirSync("/proc").filter((x) => /^\d+$/.test(x))) {
    try {
      if (!readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(profile)) continue;
      const f = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1]!.split(" ");
      ticks += Number(f[11]) + Number(f[12]);
      kb += Number(/Pss:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/smaps_rollup`, "utf8"))?.[1] ?? 0);
    } catch {}
  }
  return { cpu: ticks / 100, mb: Math.round(kb / 1024) };
}
const args = ["--no-proxy-server", "--autoplay-policy=no-user-gesture-required"];
const ctx = await chromium.launchPersistentContext(profile, {
  channel: "chrome",
  args,
  viewport: { width: 1920, height: 1080 },
});
const tv = ctx.pages()[0]!;
await tv.goto(`http://localhost:${PORT}/tv`);
await tv.waitForTimeout(800);
await tv.keyboard.press("Enter");
await tv.waitForTimeout(5000);
const ws = new WebSocket(`ws://127.0.0.1:${PORT}/live?room=${await tv.evaluate(() => localStorage.getItem("room"))}`);
await new Promise((ok) => (ws.onopen = ok));
for (const mode of ["clip", "studio", "menu", "rest"]) {
  ws.send(JSON.stringify({ do: { a: "go", x: mode } }));
  await tv.waitForTimeout(1200);
  const a = usage();
  await tv.waitForTimeout(4000);
  const b = usage();
  console.log(mode.padEnd(7), `процессор ${Math.round(((b.cpu - a.cpu) / 4) * 100)}% ядра, память ${b.mb} МБ`);
}
// Полночь: короткая репетиция, наши часы и поздравление. Полночь на сороковой секунде
ws.send(JSON.stringify({ do: { a: "go", x: "clip" } }));
ws.send(JSON.stringify({ do: { a: "eve", x: "bells" } }));
ws.send(JSON.stringify({ do: { a: "drill", x: "short" } }));
for (const [name, wait] of [
  ["часы", 5000],
  ["удары", 33_000],
] as const) {
  await tv.waitForTimeout(wait);
  const a = usage();
  await tv.waitForTimeout(4000);
  const b = usage();
  console.log(name.padEnd(7), `процессор ${Math.round(((b.cpu - a.cpu) / 4) * 100)}% ядра, память ${b.mb} МБ`);
}
ws.close();
await ctx.close();
server.kill();
rmSync(data, { recursive: true });
