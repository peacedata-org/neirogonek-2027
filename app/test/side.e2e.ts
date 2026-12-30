/** Клип в обход больной связи за настоящим Caddy, по HTTPS и HTTP/2, как на сайте. Между Chrome и Caddy стоит посредник: связи,
 *  которые уже открыты, и первую новую он душит до 5 КБ в секунду, а следующие пускает. Так было 30 декабря 2026.
 *  Запуск: bun run test side */
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { PORT } from "./port.ts";

const REAL = realpathSync(process.env.HOME_DATA ?? `${import.meta.dir}/../../data`);
const deploy = `${import.meta.dir}/../../deploy`;
const TV = "Mozilla/5.0 (Linux; Android 9; MiTV) AppleWebKit/537.36 Chrome/79.0.0.0 Safari/537.36";
const [door, inner, control, tls] = [PORT, PORT + 1, PORT + 2, PORT + 3];
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
async function soon(what: () => Promise<boolean> | boolean, ms: number) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(200))
    if (await Promise.resolve(what()).catch(() => false)) return true;
  return false;
}

const dir = mkdtempSync(`${tmpdir()}/side-`);
for (const f of ["caddy", "data"]) mkdirSync(`${dir}/${f}`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${dir}/data/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${dir}/data/${f}.json`);
// Посредник стоит на door, а Caddy слушает tls. Имя сайта он сверяет без порта
const site = readFileSync(`${deploy}/caddy/Caddyfile`, "utf8")
  .replace(/^neirogonek\S+ \{/m, `https://localhost:${tls} {\n\tbind 127.0.0.1\n\ttls internal`)
  .replace(/^\t\tStrict-Transport-Security.*\n/m, "")
  .replaceAll("127.0.0.1:2028", `127.0.0.1:${inner}`);
const head = `{\n\tadmin 127.0.0.1:${control}\n\tskip_install_trust\n\tauto_https disable_redirects\n}\n`;
writeFileSync(`${dir}/caddy/Caddyfile`, head + site);
const image = /image: (caddy:\S+)/.exec(readFileSync(`${deploy}/compose.yaml`, "utf8"))![1]!;
const box = `neirogonek-test-side-${door}`;
const mounts = ["-v", `${dir}/caddy:/etc/caddy:ro`, "-v", `${REAL}/clips:/clips:ro`];
Bun.spawnSync(["docker", "run", "-d", "--rm", "--network", "host", "--name", box, ...mounts, image]);
const env = { ...process.env, SHOW_DATA: `${dir}/data`, SHOW_PORT: String(inner), VOICE_URL: "http://127.0.0.1:9" };
// Одна и та же песня для сравнения версий: случайная может весить 80 МБ и не успеть за 90 с даже на здоровой связи.
writeFileSync(
  `${dir}/first.ts`,
  `import { FIRST } from ${JSON.stringify(import.meta.resolve("../server/first.ts"))}; FIRST.splice(1);`,
);
const server = Bun.spawn(["bun", "--preload", `${dir}/first.ts`, "server/index.ts"], {
  cwd: `${import.meta.dir}/..`,
  env,
  stdout: "ignore",
});
process.on("exit", () => {
  server.kill();
  Bun.spawnSync(["docker", "rm", "-f", box]);
  rmSync(dir, { recursive: true, force: true });
});

/** Байт за 50 мс. Здоровая связь: 1 МБ/с, иначе Chrome успел бы набрать клип впрок */
const [FAST, SLOW] = [50_000, 250];
type Link = { slow: boolean; sent: number };
const links: Link[] = [];
/** Сколько новых связей ещё задушить */
let sick = 0;
async function carry(from: Socket, to: Socket, link: Link) {
  for await (const chunk of from as AsyncIterable<Buffer>)
    for (let at = 0; at < chunk.length;) {
      const part = chunk.subarray(at, at + (link.slow ? SLOW : FAST));
      if (to.destroyed) return;
      to.write(part);
      at += part.length;
      link.sent += part.length;
      await Bun.sleep(50 * (part.length / (link.slow ? SLOW : FAST)));
    }
  to.end();
}
const middle = createServer((guest) => {
  const link = { slow: sick > 0, sent: 0 };
  if (sick > 0) sick--;
  links.push(link);
  const up = connect(tls, "127.0.0.1");
  for (const [a, b] of [[guest, up], [up, guest]] as const) a.on("error", () => b.destroy()).on("close", () => b.destroy()); // prettier-ignore
  guest.pipe(up);
  void carry(up, guest, link).catch(() => {});
}).listen(door, "127.0.0.1");

const up = await soon(async () => (await fetch(`http://127.0.0.1:${inner}/m`)).ok, 15_000);
const chrome = await chromium.launch({
  channel: "chrome",
  args: [
    `--log-net-log=${dir}/net.json`,
    "--no-proxy-server",
    "--mute-audio",
    "--autoplay-policy=no-user-gesture-required",
    "--ignore-certificate-errors",
  ],
});
const page = await (await chrome.newContext({ userAgent: TV, viewport: { width: 1280, height: 720 }, ignoreHTTPSErrors: true })).newPage(); // prettier-ignore
const base = `https://localhost:${door}`;
const opened = await soon(async () => !!(await page.goto(`${base}/tv`, { timeout: 5000 }))?.ok(), 20_000);
check("страница открылась через Caddy по HTTPS", up && opened);
const proto = () =>
  page.evaluate(() => (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).nextHopProtocol);
check("и по HTTP/2, как на сайте", (await proto()) === "h2", await proto());
await page.locator("#hello .qr svg").waitFor({ state: "attached" });
await page.keyboard.press("Enter");
const now = () =>
  page.evaluate(() => {
    const { currentTime, src, error } = document.querySelector("video")!;
    return { at: currentTime, src, error: !!error };
  });
const isSong = (src: string) => /\/clip\/[\w-]{11}(\?|$)/.test(src);
check("песня пошла", await soon(async () => isSong((await now()).src) && (await now()).at > 0.3, 60_000), await now());

const before = links.length;
for (const x of links) x.slow = true;
sick = 1;
let [fell, since] = [-1, Date.now()];
const still = await soon(async () => {
  const { at } = await now();
  if (at !== fell) [fell, since] = [at, Date.now()];
  return Date.now() - since > 5000;
}, 90_000);
check("связи задушены: клип встал", still, await now());
const from = Date.now();
const goes = await soon(async () => (await now()).at > fell + 3, 90_000);
const then = await now();
console.log(`Позиция: ${fell.toFixed(2)} → ${then.at.toFixed(2)} с`);
const fresh = links
  .slice(before)
  .map(({ slow, sent }) => `${slow ? "больная" : "здоровая"} ${Math.round(sent / 1e3)} КБ`);
console.log(`Стоял ещё ${Math.round((Date.now() - from) / 1000)} с. Новые связи: ${fresh.join(", ") || "нет"}`);
check("клип приехал по новым связям и пошёл сам", goes && then.src.startsWith("blob:"), { fell, then, fresh });
check("с того же места", goes && then.at < fell + 15, { fell, then });
check("первая новая связь была больной, и на ней не остановились", links.slice(before).some((x) => x.slow) && links.slice(before).filter((x) => !x.slow).length > 1, fresh); // prettier-ignore

await chrome.close();
// Номер источника в NetLog — это сессия HTTP/2. TCP-соединения считает посредник выше.
const net = JSON.parse(readFileSync(`${dir}/net.json`, "utf8"));
const types = net.constants.logEventTypes;
const media = new Set<number>();
const bypass = new Set<number>();
const goodbye = new Set<number>();
for (const { type, source, params } of net.events) {
  if (type === types.HTTP2_SESSION_RECV_GOAWAY) goodbye.add(source.id);
  if (type !== types.HTTP2_SESSION_SEND_HEADERS) continue;
  const path = params.headers.find((h: string) => h.startsWith(":path: /clip/"));
  if (path) (path.includes("side=1") ? bypass : media).add(source.id);
}
console.log(`HTTP/2: клипы ${[...media]}, обход ${[...bypass]}, GOAWAY ${[...goodbye]}`);
check(
  "обход по отдельным сессиям HTTP/2",
  media.size > 0 && bypass.size > 0 && [...bypass].every((id) => !media.has(id)),
);
check("Chrome получил GOAWAY на обходе", bypass.size > 1 && [...bypass].every((id) => goodbye.has(id)));
middle.close();
console.log(failed ? `Не прошло: ${failed}` : "Всё прошло");
process.exit(failed ? 1 : 0);
