/** Зеркало на настоящем Caddy с настройкой из deploy/mirror: сертификат на адрес, перечень, версии, журнал без гостей.
 *  Запуск: bun run test mirror-caddy */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { version } from "../server/files.ts";
import { Mirrors } from "../server/mirrors.ts";
import { PORT } from "./port.ts";

const deploy = `${import.meta.dir}/../../deploy`;
const dir = mkdtempSync(`${tmpdir()}/mirror-`);
const clips = `${dir}/clips`;
for (const d of ["conf", "clips"]) mkdirSync(`${dir}/${d}`);
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}

// Настоящего сертификата на 127.0.0.1 не дадут, поэтому выпускает его сам Caddy. Весь остальной файл как есть
const text = readFileSync(`${deploy}/mirror/Caddyfile`, "utf8");
const own = text.replace(/issuer acme \{[^}]*\}/, "issuer internal");
check("в настройке есть сертификат на адрес", own !== text && text.includes("profile shortlived"));
writeFileSync(`${dir}/conf/Caddyfile`, own);
writeFileSync(
  `${dir}/conf/extra`,
  `https_port ${PORT}\nhttp_port ${PORT + 1}\nadmin off\nlocal_certs\nskip_install_trust\n`,
);
const image = /image: (caddy:\S+)/.exec(readFileSync(`${deploy}/compose.yaml`, "utf8"))![1]!;
const box = `neirogonek-test-mirror-${PORT}`;
const docker = (...args: string[]) => Bun.spawnSync(["docker", ...args]);
const names = { MIRROR_IP: "127.0.0.1", MIRROR_NAMES: "127-0-0-1.sslip.io, 127-0-0-1.nip.io", MIRROR_NET: "lo" };
const given = [
  ...Object.entries(names).flatMap(([k, v]) => ["-e", `${k}=${v}`]),
  ...["-v", `${dir}/conf:/etc/mirror:ro`, "-v", `${clips}:/srv/mirror/clips:ro`],
];
process.on("exit", () => docker("rm", "-f", box));

// Так файл лежит на машине: без добавки для проверок
renameSync(`${dir}/conf/extra`, `${dir}/extra`);
writeFileSync(`${dir}/conf/real`, text);
const valid = docker(
  "run",
  "--rm",
  ...given,
  image,
  "caddy",
  "validate",
  "--adapter",
  "caddyfile",
  "--config",
  "/etc/mirror/real",
);
check("настройка для машины без ошибок", valid.exitCode === 0, valid.stderr.toString().slice(-500));
renameSync(`${dir}/extra`, `${dir}/conf/extra`);

const [A, B] = ["AAAAAAAAAAA", "BBBBBBBBBBB"];
writeFileSync(`${clips}/${A}.mp4`, "a".repeat(5000));
docker("run", "-d", "--network", "host", "--name", box, ...given, image, "caddy", "run", "--config", "/etc/mirror/Caddyfile", "--adapter", "caddyfile"); // prettier-ignore
const base = `https://127.0.0.1:${PORT}`;
const get = (path: string, init: RequestInit = {}) =>
  fetch(base + path, { ...init, tls: { rejectUnauthorized: false } });
for (let i = 0; i < 100 && !(await get("/sent").catch(() => null))?.ok; i++) await Bun.sleep(100);

const v = version(`${clips}/${A}.mp4`);
const two = await get(`/clip/${A}?v=${v}`, { headers: { Range: "bytes=0-1" } });
check("два байта с версией: 206, хранить месяц, ETag как у приложения", two.status === 206 && (await two.text()) === "aa" && two.headers.get("etag") === `"${v}"` && two.headers.get("cache-control") === "public, max-age=2592000", [...two.headers]); // prettier-ignore
check(
  "чужая страница может скачать клип в запас и видит его размер",
  two.headers.get("access-control-allow-origin") === "*" &&
    two.headers.get("access-control-expose-headers") === "Content-Length",
);
const other = await get(`/clip/${A}?v=old-1`);
check("версия другая: отдаёт, но не закрепляет", other.status === 200 && other.headers.get("cache-control") === "no-cache" && (await other.text()).length === 5000); // prettier-ignore
const ask = await get(`/clip/${A}`, { method: "OPTIONS" });
check(
  "старому Chrome разрешает Range",
  ask.status === 204 && ask.headers.get("access-control-allow-headers") === "Range",
);
check("сколько отдала машина: число", Number(await (await get("/sent")).text()) > 0);
const gone = await Promise.all(
  [`/clip/${B}`, "/", "/etc/passwd", `/clip/${A}.mp4`, "/clip/..%2f..%2fetc/passwd"].map((x) => get(x)),
);
check("остального нет", gone.every((r) => r.status === 404), gone.map((r) => r.status)); // prettier-ignore
const offers = [two, other, ask, ...gone].map((r) => r.headers.get("alt-svc"));
check("HTTP/3 не предлагает и на ошибках", offers.every((x) => x === "clear"), offers); // prettier-ignore

// То же самое глазами приложения. Половинка файла лежит под другим именем
const near = new Mirrors((url, init) => get(new URL(url).pathname, init));
near.know([
  { clip: A, v },
  { clip: B, v: "x-1" },
]);
near.load(JSON.stringify({ from: 0, list: [{ name: "m1", host: `http://127.0.0.1:${PORT}`, mbit: 1e9, on: true }] }));
writeFileSync(`${clips}/.${B}.mp4`, "половина");
for (let i = 0; i < 3; i++) await near.look();
check(
  "приложение считает его здоровым и знает, что на нём лежит",
  near.give("room", [A, B])?.[0]!.clips.join() === A,
  near.report(),
);
copyFileSync(`${clips}/${A}.mp4`, `${clips}/${B}.mp4`);
const list = (await (await get("/clip/", { headers: { Accept: "application/json" } })).json()) as { name: string }[];
check(
  "новая песня сразу в перечне",
  list.some((x) => x.name === `${B}.mp4`),
  list,
);

// Шумим и ищем себя в журнале
await get("/clip/%zz").catch(() => null);
await Bun.connect({
  hostname: "127.0.0.1",
  port: PORT,
  socket: { open: (s) => void (s.write("не TLS"), s.end()), data() {} },
});
await Bun.sleep(300);
const log = docker("logs", box);
const said = log.stdout.toString() + log.stderr.toString();
check("в журнале нет адресов и запросов", !/remote_ip|"uri"|127\.0\.0\.1:\d+/.test(said), said.slice(-600));

docker("rm", "-f", box);
rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
