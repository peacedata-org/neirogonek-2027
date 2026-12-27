/** Гость шлёт ерунду: эфир остальных не замечает. И вечер после перезапуска сервера остаётся тем же.
 *  Запуск: bun run test guard */
import { chmodSync, cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import type { FromServer, View } from "../shared.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/guard-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const base = `127.0.0.1:${PORT}`;
const alive = () => fetch(`http://${base}/robots.txt`).then((r) => r.ok, () => false); // prettier-ignore
async function start() {
  const p = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
  for (let i = 0; i < 100 && !(await alive()); i++) await Bun.sleep(100);
  return p;
}
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}

type Guest = { ws: WebSocket; view: () => View | undefined };
const enter = (room: string, tv: boolean, ip = "10.0.0.2") =>
  new Promise<Guest>((done, no) => {
    const headers = { "X-Forwarded-For": ip };
    const ws = new WebSocket(`ws://${base}/live?room=${room}${tv ? "&as=tv" : ""}`, { headers } as unknown as string[]);
    let view: View | undefined;
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as FromServer;
      if (m.type === "state") view = m;
    };
    ws.onopen = () => done({ ws, view: () => view });
    ws.onerror = no;
  });

let server = await start();
try {
  const ours = await enter("guard-family-001", true);
  ours.ws.send('{"do":{"a":"ok"}}');
  await Bun.sleep(300);

  // Каждое поле каждого сообщения получает каждое странное значение
  const odd: unknown[] = [
    null,
    true,
    -1,
    1e308,
    "",
    "я".repeat(3000),
    [],
    {},
    [[]],
    { toString: 1, valueOf: 1 },
    "__proto__",
  ];
  const send: unknown[] = [...odd];
  const spread = (make: (x: unknown) => unknown) => send.push(...odd.map(make));
  for (const key of ["do", "tv", "ask", "whisper", "forget", "link", "own", "drop", "move", "part"])
    spread((x) => ({ [key]: x }));
  for (const a of [
    "vol",
    "seek",
    "shift",
    "add",
    "playNow",
    "drop",
    "want",
    "eve",
    "zone",
    "tile",
    "go",
    "score",
    "drill",
  ])
    spread((x) => ({ do: { a, x } }));
  spread((a) => ({ do: { a } }));
  for (const a of ["next", "play", "talks"]) spread((x) => ({ do: { a, x }, id: 1 }));
  spread((n) => ({ do: { a: "next", n } }));
  spread((id) => ({ do: { a: "vp" }, id }));
  for (const key of ["n", "pos", "dur", "ended", "broken", "near", "alone", "stuck"])
    spread((x) => ({ tv: { n: 1, [key]: x } }));
  for (const key of ["text", "answer"]) spread((x) => ({ own: { text: "а", answer: "б", [key]: x } }));
  for (const part of ["news", "party", "moment", "guide", "constructor"]) {
    spread((data) => ({ part, data }));
    for (const act of ["add", "take", "done", "award", "save", "start", "next", "drop"]) {
      for (const key of ["id", "name", "award", "draft", "step"])
        spread((x) => ({ part, data: { do: act, [key]: x } }));
      spread((x) => ({ part, data: { [act]: x } }));
    }
  }
  for (const field of ["to", "from", "words", "ask", "song"])
    spread((x) => ({ part: "moment", data: { do: "save", draft: { [field]: x } } }));
  // С одного подключения можно немного сообщений, поэтому подключений много
  for (let i = 0; i < send.length; i += 400) {
    const ip = `10.0.1.${i / 400}`;
    const guests = await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map((k) => enter("guard-stranger-1", k % 2 === 0, ip)));
    send.slice(i, i + 400).forEach((x, k) => guests[k >> 3 & 7]!.ws.send(JSON.stringify(x))); // prettier-ignore
    guests[0]!.ws.send('{"do":');
    await Bun.sleep(150);
    for (const g of guests) g.ws.close();
    if (!(await alive())) break;
  }
  check(`сервер пережил ${send.length} странных сообщений`, server.exitCode === null && (await alive()));
  check("соседний вечер на связи", ours.ws.readyState === WebSocket.OPEN && ours.view()?.on === true);

  // Полная комната телефонов жмёт всё подряд: сосед этого не чувствует
  const crowd = await Promise.all(Array.from({ length: 55 }, (_, i) => enter("guard-crowd-0001", !i, "10.0.2.1")));
  const press = setInterval(() => crowd.forEach((g) => g.ws.send('{"do":{"a":"vp"}}')), 70);
  await Bun.sleep(1500);
  let slowest = 0;
  for (let i = 0; i < 5; i++) {
    const { mute } = ours.view()!;
    const since = performance.now();
    ours.ws.send('{"do":{"a":"mute"}}');
    while (ours.view()!.mute === mute && performance.now() - since < 3000) await Bun.sleep(5);
    slowest = Math.max(slowest, performance.now() - since);
    await Bun.sleep(100);
  }
  clearInterval(press);
  for (const g of crowd) g.ws.close();
  check("полная комната телефонов не тормозит соседа", slowest < 400, slowest);
  await Bun.sleep(100);

  // Папку вечеров не записать: место кончилось. Эфир идёт
  chmodSync(`${data}/rooms`, 0o500);
  const { vol } = ours.view()!;
  ours.ws.send('{"do":{"a":"vp"}}');
  await Bun.sleep(1300);
  check("диск не пишет, а эфир идёт", (await alive()) && ours.view()!.vol === vol + 5);
  chmodSync(`${data}/rooms`, 0o700);
  ours.ws.send('{"do":{"a":"vm"}}');
  await Bun.sleep(100);

  const heavy = await fetch(`http://${base}/evening`, { method: "POST", body: "9".repeat(2e6) }).then(
    (r) => r.status,
    () => 413,
  );
  check("огромный запрос не принимаем", heavy === 413, heavy);

  const { code, pin, song } = ours.view()!;
  ours.ws.close();
  await Bun.sleep(200);
  server.kill();
  await server.exited;
  server = await start();
  const entry = await fetch(`http://${base}/evening`, { method: "POST", body: JSON.stringify({ code, pin }) });
  check("код и пароль пережили перезапуск", ((await entry.json()) as { room: string }).room === "guard-family-001");
  const back = await enter("guard-family-001", true);
  await Bun.sleep(300);
  const now = back.view()!;
  check("на экране те же код, пароль и песня", now.code === code && now.pin === pin && now.song.id === song.id);
} finally {
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
