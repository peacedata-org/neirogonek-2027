/** Когда обрывы связи это тревога для хозяина, а когда беда одного дома. Браузер не нужен.
 *  Запуск: bun run build && bun test/drops.e2e.ts, порт DROPS_PORT (2175) */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const PORT = Number(process.env.DROPS_PORT ?? 2175);
const KEY = "proverka-obryvov-0123456789";
const TV = "Mozilla/5.0 (Linux; Android 9; MiTV) AppleWebKit/537.36 Chrome/79.0.0.0 Safari/537.36";
const base = `http://127.0.0.1:${PORT}`;
let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}

const data = mkdtempSync(`${tmpdir()}/drops-`);
const env = {
  ...process.env,
  SHOW_DATA: data,
  SHOW_PORT: String(PORT),
  ADMIN_KEY: KEY,
  VOICE_URL: "http://127.0.0.1:9",
};
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });

/** Экран пропадает молча, не попрощавшись: сервер видит код 1006 */
async function vanish(room: string, more = "") {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/live?as=tv&room=${room.padEnd(16, "0")}${more}`, {
    headers: { "User-Agent": TV },
  } as unknown as string[]) as WebSocket & { terminate(): void };
  await new Promise((ok, no) => {
    ws.onopen = ok;
    ws.onerror = no;
  });
  await Bun.sleep(100);
  ws.terminate();
  await Bun.sleep(100);
}
try {
  for (let i = 0; i < 200 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(50);
  const enter = await fetch(`${base}/admin/enter`, { method: "POST", body: KEY, headers: { Origin: base } });
  const cookie = enter.headers.get("set-cookie")!.split(";")[0]!;
  const look = async () => {
    const r = await fetch(`${base}/admin/data`, { headers: { Cookie: cookie } });
    const x = (await r.json()) as { machine: { drops: number }; signs: { level: string; what: string }[] };
    const sign = x.signs.find((s) => /связь/i.test(s.what));
    return `${x.machine.drops} ${sign?.level ?? "тихо"}`;
  };
  const is = async (what: string, want: string) => {
    const got = await look();
    check(`${what}: ${got}`, got === want);
  };
  for (let i = 0; i < 6; i++) await vanish("telefon", "&via=m");
  await is("эфир на телефоне шесть раз закрыли, экраны ни при чём", "0 тихо");
  for (let i = 0; i < 6; i++) await vanish("dom1");
  await is("шесть обрывов в одном доме: видно на странице, письма нет", "6 warn");
  await vanish("dom2");
  await vanish("dom3");
  await is("обрывы в трёх домах: тревога", "8 bad");
} finally {
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
