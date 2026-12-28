/** Перезапуск приложения за настоящим Caddy с настройкой из deploy/caddy: страницы и файлы ждут, ошибок нет.
 *  Запуск: bun run test caddy */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { PORT } from "./port.ts";

const app = `${import.meta.dir}/..`;
const deploy = `${app}/../deploy`;
const dir = mkdtempSync(`${tmpdir()}/caddy-`);
const [site, inner, control] = [PORT, PORT + 1, PORT + 2];
const base = `http://127.0.0.1:${site}`;
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}

for (const f of ["caddy", "data", "data/clips", "clips"]) mkdirSync(`${dir}/${f}`);
for (const f of ["clips", "data/clips"]) writeFileSync(`${dir}/${f}/AAAAAAAAAAA.mp4`, "0123456789");
const ours = readFileSync(`${deploy}/caddy/Caddyfile`, "utf8")
  .replace(/^neirogonek\S+ \{/m, `http://:${site} {`)
  .replaceAll("127.0.0.1:2028", `127.0.0.1:${inner}`);
writeFileSync(`${dir}/caddy/Caddyfile`, `{\n\tadmin 127.0.0.1:${control}\n\tauto_https off\n}\n${ours}`);
const image = /image: (caddy:\S+)/.exec(readFileSync(`${deploy}/compose.yaml`, "utf8"))![1]!;
const box = `neirogonek-test-caddy-${site}`;
const mounts = ["-v", `${dir}/caddy:/etc/caddy:ro`, "-v", `${dir}/clips:/clips:ro`];
Bun.spawnSync(["docker", "run", "-d", "--rm", "--network", "host", "--name", box, ...mounts, image]);
process.on("exit", () => Bun.spawnSync(["docker", "rm", "-f", box]));

const env = { ...process.env, SHOW_DATA: `${dir}/data`, SHOW_PORT: String(inner), VOICE_URL: "http://127.0.0.1:9" };
const start = () => Bun.spawn(["bun", "server/index.ts"], { cwd: app, env, stdout: "ignore" });
let server = start();
for (let i = 0; i < 100 && !(await fetch(`${base}/m`).catch(() => null))?.ok; i++) await Bun.sleep(100);
const asset = /\/assets\/p-[\w-]+\.js/.exec(await (await fetch(`${base}/m`)).text())![0];

type Seen = { ok: boolean; ms: number };
const seen: Record<string, Seen[]> = { "/m": [], [asset]: [], "/songs": [], "/live": [] };
let on = true;
/** Гости приходят десять раз в секунду, а приложение в это время уходит */
async function crowd() {
  const all: Promise<unknown>[] = [];
  for (; on; await Bun.sleep(100))
    for (const [path, list] of Object.entries(seen)) {
      const at = performance.now();
      const done = (ok: boolean) => void list.push({ ok, ms: performance.now() - at });
      if (path !== "/live") {
        all.push(
          fetch(base + path, { keepalive: false }).then(
            async (r) => done(!!(await r.arrayBuffer()) && r.ok),
            () => done(false),
          ),
        );
        continue;
      }
      const ws = new WebSocket(`${base.replace("http", "ws")}/live?room=${"a".repeat(16)}&robot`);
      all.push(
        new Promise<void>((over) => {
          ws.onopen = () => ws.close();
          ws.onclose = (e) => over(done(e.code !== 1006 && e.code !== 1002));
        }),
      );
    }
  await Promise.all(all);
}
const guests = crowd();
await Bun.sleep(1000);
server.kill();
await server.exited;
await Bun.sleep(800);
// Контейнер уже поднят, а приложение ещё нет: docker принимает связь и тут же бросает
const proxy = Bun.listen({ hostname: "127.0.0.1", port: inner, socket: { open: (s) => void s.end(), data() {} } });
await Bun.sleep(1000);
proxy.stop(true);
server = start();
for (let i = 0; i < 100 && !(await fetch(`http://127.0.0.1:${inner}/m`).catch(() => null)); i++) await Bun.sleep(50);
await Bun.sleep(1000);
on = false;
await guests;
for (const [path, list] of Object.entries(seen)) {
  const bad = list.filter((x) => !x.ok);
  const longest = Math.max(...list.map((x) => x.ms));
  const said = `запросов ${list.length}, ошибок ${bad.length}, дольше всего ${(longest / 1000).toFixed(1)} с`;
  if (path === "/live")
    check(`живая связь ждать не остаётся, вернётся сама: ${said}`, bad.length > 0 && longest < 1000);
  else check(`${path.replace(asset, "/assets")}: перезапуск никто не заметил: ${said}`, !bad.length && longest > 1000);
}

/** Просит ли ответ забыть про HTTP/3, см. deploy/caddy/Caddyfile */
const forgets = (r: Response) => r.headers.get("alt-svc") === "clear";
const kinds = ["/m", asset, "/clip/AAAAAAAAAAA", "/clip/AAAAAAAAAAA?v=old", "/clip/BBBBBBBBBBB"];
const answers = await Promise.all(kinds.map((path) => fetch(base + path)));
check(
  "HTTP/3 не предлагаем ни на странице, ни на клипе",
  answers.map((r) => r.status).join() === "200,200,200,200,404" && answers.every(forgets),
  answers.map((r) => [r.status, r.headers.get("alt-svc")]),
);

/** Кусок клипа: статус, что сказано в заголовке, само тело и можно ли его хранить */
const part = async (query: string, range = "bytes=4-7") => {
  const r = await fetch(`${base}/clip/AAAAAAAAAAA${query}`, { headers: range ? { Range: range } : {} });
  return [r.status, r.headers.get("content-range"), await r.text(), r.headers.get("cache-control") === "no-store"];
};
const parts = await Promise.all([part(""), part("?v=old&skew=1"), part("?skew=1", "bytes=4-"), part("?skew=1", "")]);
check(
  "браузеру, который берёт куски не с того места, тело идёт с начала файла, остальным как просили",
  JSON.stringify(parts) ===
    JSON.stringify([
      [206, "bytes 4-7/10", "4567", false],
      [206, "bytes 4-7/10", "01234567", true],
      [206, "bytes 4-9/10", "0123456789", true],
      [200, null, "0123456789", false],
    ]),
  parts,
);

server.kill();
await server.exited;
const down = await fetch(`${base}/tv`);
check(
  "приложение не вернулось: страница говорит об этом и открывается снова сама",
  down.status === 502 &&
    down.headers.get("refresh") === "5" &&
    forgets(down) &&
    (await down.text()).includes("Сейчас вернётся"),
);
rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
