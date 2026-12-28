/** Проверка защиты: шумим с одного адреса и смотрим, что сосед этого не замечает. Запуск: bun run test flood */
import { cpSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { STUDIO } from "../server/limits.ts";
import { PORT } from "./port.ts";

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
  const flood = await Promise.all(Array.from({ length: 3000 }, () => get("6.6.6.6")));
  const passed = flood.filter((s) => s === 200).length;
  check(`из 3000 запросов прошло ${passed}`, passed >= 1200 && passed < 1700);
  const t = performance.now();
  check("сосед в это время открывает сайт", (await get("10.0.0.2")) === 200 && performance.now() - t < 200);

  const sockets = await Promise.all(Array.from({ length: 150 }, (_, i) => connect("7.7.7.7", code(i))));
  await Bun.sleep(500);
  const open = sockets.filter(Boolean).length;
  check(`подключений с одного адреса ${open}`, open === 100);
  check(`новых комнат с одного адреса ${rooms() - 1}`, rooms() - 1 === STUDIO.unlit);

  const noisy = (await connect("8.8.8.8", code(5000)))!;
  const closed = new Promise<number>((done) => (noisy.onclose = (e) => done(e.code)));
  for (let i = 0; i < 500; i++) noisy.send('{"do":{"a":"vp"}}');
  check("болтливое подключение закрыто", (await Promise.race([closed, Bun.sleep(3000)])) === 1008);

  const before = seen;
  guest!.send('{"do":{"a":"ok"}}');
  await Bun.sleep(300);
  check("эфир соседа работает", seen > before);

  // Двадцать пультов одного вечера без остановки крутят громкость, каждый в своих пределах
  const delay = async () => {
    const all: number[] = [];
    for (let i = 0; i < 30; i++) {
      const from = performance.now();
      const answer = new Promise<void>(
        (done) => (guest!.onmessage = (e) => String(e.data).includes("state") && done()),
      );
      guest!.send(JSON.stringify({ do: { a: i % 2 ? "vp" : "vm" } }));
      await Promise.race([answer, Bun.sleep(3000)]);
      all.push(performance.now() - from);
      await Bun.sleep(100);
    }
    return all.sort((x, y) => x - y)[28]!;
  };
  const calm = await delay();
  const crowd = await Promise.all(
    Array.from({ length: 20 }, (_, i) => connect("5.5.5.5", code(7000), i === 0).then((ws) => ws!)),
  );
  const spin = setInterval(() => crowd.forEach((ws, i) => ws.send(`{"do":{"a":"vol","x":${(i * 7) % 100}}}`)), 77);
  await Bun.sleep(1000);
  const loud = await delay();
  clearInterval(spin);
  check(`сосед ждёт ответа ${calm.toFixed(1)} мс в тишине и ${loud.toFixed(1)} мс при шуме`, loud < 60);
  check(
    "шумных никто не отключил",
    crowd.every((ws) => ws.readyState === WebSocket.OPEN),
  );
  for (const ws of crowd) ws.close();

  const full = await Promise.all(Array.from({ length: 80 }, (_, i) => connect("4.4.4.4", code(8000), i === 0)));
  await Bun.sleep(500);
  const inside = full.filter((ws) => ws?.readyState === WebSocket.OPEN).length;
  check(`в одном вечере помещается ${inside}`, inside === 60);
  for (const ws of [...sockets, ...full]) ws?.close();
  await Bun.sleep(300);
  check("после отключения место освободилось", !!(await connect("7.7.7.7", code(1))));
} finally {
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
