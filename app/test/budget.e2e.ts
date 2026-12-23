/** Дневной запас ответов модели общий на всех: один адрес не может потратить его за остальных. Модель поддельная.
 *  Запуск: bun test/budget.e2e.ts, порты BUDGET_PORT (2101) и следующий */
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import type { FromServer, View } from "../shared.ts";

const PORT = Number(process.env.BUDGET_PORT ?? 2101);
const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/budget-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
await Bun.write(`${data}/.env`, `LLM_BASE_URL=http://127.0.0.1:${PORT + 1}\nLLM_API_KEY=x\nLLM_MODEL=x\n`);
let calls = 0;
const model = Bun.serve({
  port: PORT + 1,
  hostname: "127.0.0.1",
  fetch() {
    calls++;
    return Response.json({ choices: [{ message: { content: '{"say":"Проверка","remember":[]}' } }] });
  },
});
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
await Bun.sleep(1500);

/** Собирает выпуск новостей раз за разом: на каждый нужен ответ модели */
async function press(ip: string, room: string, times: number) {
  const headers = { "X-Forwarded-For": ip };
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/live?room=${room}&as=tv`, { headers } as unknown as string[]);
  let view: View | undefined;
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as FromServer;
    if (m.type === "state") view = m;
  };
  await new Promise((ok) => (ws.onopen = ok));
  const send = (x: unknown) => ws.send(JSON.stringify(x));
  send({ do: { a: "ok" } });
  for (let i = 0; i < times; i++) {
    send({ part: "news", data: { add: `Новость ${i}` } });
    send({ do: { a: "tile", x: 3 } });
    for (let k = 0; k < 60 && !view?.story?.slide; k++) await Bun.sleep(20);
    send({ do: { a: "stop" } });
    for (let k = 0; k < 60 && view?.story; k++) await Bun.sleep(20);
  }
  ws.close();
}
let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
try {
  await Promise.all(Array.from({ length: 10 }, (_, i) => press("10.0.0.1", `budget-room-${1000 + i}`, 36)));
  check(`один адрес просил 360 ответов, получил ${calls}`, calls >= 290 && calls <= 310, calls);
  const was = calls;
  await press("10.0.0.2", "budget-neighbour", 2);
  check("соседу ответы остались", calls - was === 2, calls - was);
} finally {
  server.kill();
  void model.stop(true);
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
