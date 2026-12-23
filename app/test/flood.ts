/** Проверка защиты: шумим с одного адреса и смотрим, что сосед этого не замечает. Запуск: bun test/flood.ts */
import { cpSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";

const PORT = 2094;
const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/flood-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `127.0.0.1:${PORT}`;
const get = (ip: string, path = "/songs") =>
  fetch(`http://${base}${path}`, { headers: { "X-Forwarded-For": ip } }).then((r) => r.status);
for (let i = 0; i < 80 && !(await get("0.0.0.1").catch(() => 0)); i++) await Bun.sleep(100);

let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
const connect = (ip: string, room: string, tv = true) =>
  new Promise<WebSocket | null>((done) => {
    const ws = new WebSocket(`ws://${base}/live?room=${room}${tv ? "&as=tv" : ""}`, {
      headers: { "X-Forwarded-For": ip },
    } as unknown as string[]);
    ws.onopen = () => done(ws);
    ws.onerror = () => done(null);
  });
const code = (i: number) => `room${String(i).padStart(12, "0")}`;
const rooms = () => readdirSync(`${data}/rooms`).length;

try {
  const guest = await connect("10.0.0.2", code(9999));
  let seen = 0;
  guest!.onmessage = () => seen++;
  const flood = await Promise.all(Array.from({ length: 1500 }, () => get("6.6.6.6")));
  const passed = flood.filter((s) => s === 200).length;
  check(`из 1500 запросов прошло ${passed}`, passed >= 300 && passed < 420);
  const t = performance.now();
  check("сосед в это время открывает сайт", (await get("10.0.0.2")) === 200 && performance.now() - t < 200);

  const sockets = await Promise.all(Array.from({ length: 150 }, (_, i) => connect("7.7.7.7", code(i))));
  await Bun.sleep(500);
  const open = sockets.filter(Boolean).length;
  check(`подключений с одного адреса ${open}`, open === 100);
  check(`новых комнат с одного адреса ${rooms() - 1}`, rooms() - 1 === 20);

  const noisy = (await connect("8.8.8.8", code(5000)))!;
  const closed = new Promise<number>((done) => (noisy.onclose = (e) => done(e.code)));
  for (let i = 0; i < 500; i++) noisy.send('{"do":{"a":"vp"}}');
  check("болтливое подключение закрыто", (await Promise.race([closed, Bun.sleep(3000)])) === 1008);

  const before = seen;
  guest!.send('{"do":{"a":"ok"}}');
  await Bun.sleep(300);
  check("эфир соседа работает", seen > before);
  for (const ws of sockets) ws?.close();
  await Bun.sleep(300);
  check("после отключения место освободилось", !!(await connect("7.7.7.7", code(1))));
} finally {
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
