/** Настоящий сервер без браузера. В beforeAll — await served(), в afterAll — await site.stop().
 * beforeAll дай срок 20_000: обычных пяти секунд под нагрузкой не хватит, и сервер останется без уборки.
 * На тест своя комната из 16 знаков. await site.tv(room) и await site.remote(room, me)
 * ждут первого состояния. После send жди tv.until(v => ...) вместо паузы.
 * Для проверок лимитов можно передать свой ip после строки параметров. */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { version, writeJson } from "../server/files.ts";
import type { AdminData, FromServer, View } from "../shared.ts";
import { ports } from "./hold.ts";

async function samples(data: string, clips: string[]) {
  mkdirSync(`${data}/clips`);
  if (!clips.length) return;
  const sample = `${data}/sample.mp4`;
  const cmd = "ffmpeg -v error -f lavfi -i color=s=160x90:d=1 -f lavfi -i anullsrc=r=44100:d=1 -c:v libx264 -c:a aac";
  if (await Bun.spawn([...cmd.split(" "), sample]).exited) throw new Error("Не собрался пробный клип");
  const fixed: Record<string, { n: number; v: string }> = {};
  for (const id of clips) {
    if (!/^[\w-]{11}$/.test(id)) throw new Error(`Не номер клипа: ${id}`);
    const file = `${data}/clips/${id}.mp4`;
    copyFileSync(sample, file);
    fixed[id] = { n: 0, v: version(file) };
  }
  writeJson(`${data}/keyframes.json`, fixed);
  writeJson(`${data}/still.json`, Object.fromEntries(clips.map((id) => [id, false])));
  writeJson(`${data}/loudness.json`, Object.fromEntries(clips.map((id) => [id, -16])));
}

type Options = { env?: Record<string, string>; clips?: string[] };
export async function served({ env = {}, clips = [] }: Options = {}) {
  const port = ports();
  const base = `http://127.0.0.1:${port}`;
  const data = mkdtempSync(`${tmpdir()}/served-`);
  const key = env.ADMIN_KEY ?? crypto.randomUUID();
  let child: Bun.Subprocess | undefined;
  let cookie = "";
  async function halt() {
    cookie = "";
    child?.kill();
    await child?.exited;
    child = undefined;
  }
  async function stop() {
    await halt();
    rmSync(data, { recursive: true, force: true });
  }
  async function start() {
    child = Bun.spawn(["bun", "server/index.ts"], {
      cwd: `${import.meta.dir}/..`,
      env: {
        ...process.env,
        VOICE_URL: "http://127.0.0.1:9",
        LLM_API_KEY: "",
        HELPER_URL: "",
        ...env,
        SHOW_DATA: data,
        SHOW_PORT: String(port),
        ADMIN_KEY: key,
      },
      stdout: "ignore",
    });
    for (let i = 0; i < 200 && child.exitCode === null; i++) {
      const r = await fetch(`${base}/robots.txt`, { signal: AbortSignal.timeout(500) }).catch(() => null);
      if (r?.ok) return;
      await Bun.sleep(20);
    }
    throw new Error(`Сервер ${base} не поднялся, код ${child.exitCode}`);
  }
  async function admin(): Promise<AdminData> {
    if (!cookie) {
      const r = await fetch(`${base}/admin/enter`, { method: "POST", headers: { Origin: base }, body: key });
      cookie = r.headers.get("set-cookie")?.split(";")[0] ?? "";
      if (!cookie) throw new Error(`Вход в /admin: ${r.status}`);
    }
    const r = await fetch(`${base}/admin/data`, { headers: { Cookie: cookie } });
    if (!r.ok) throw new Error(`/admin/data: ${r.status}`);
    return (await r.json()) as AdminData;
  }
  async function join(room: string, query: string, ip?: string) {
    const url = `ws://127.0.0.1:${port}/live?room=${encodeURIComponent(room)}&${query}`;
    const headers = { Origin: base, ...(ip && { "X-Forwarded-For": ip }) };
    const ws = new WebSocket(url, { headers } as unknown as string[]) as WebSocket & { terminate(): void };
    const messages: FromServer[] = [];
    let latest: View | undefined;
    const changed = new Set<() => void>();
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as FromServer;
      messages.push(m);
      if (m.type === "state") latest = m;
      changed.forEach((check) => check());
    };
    ws.onclose = () => changed.forEach((check) => check());
    function until(ok: (v: View) => unknown, ms = 4000) {
      return new Promise<View>((resolve, reject) => {
        const finish = () => {
          clearTimeout(timer);
          changed.delete(check);
        };
        const check = () => {
          try {
            if (latest && ok(latest)) {
              finish();
              resolve(latest);
            } else if (ws.readyState >= WebSocket.CLOSING) {
              finish();
              reject(new Error(`Связь закрыта: ${url}`));
            }
          } catch (e) {
            finish();
            reject(e);
          }
        };
        const timer = setTimeout(() => {
          finish();
          reject(new Error(`${url}: не дождались ${ok}`));
        }, ms);
        changed.add(check);
        check();
      });
    }
    try {
      await until(() => true);
    } catch (e) {
      ws.close();
      throw e;
    }
    return {
      view: () => latest!,
      news: () => messages.slice(),
      send: (m: unknown) => ws.send(JSON.stringify(m)),
      until,
      close: () => ws.close(),
      vanish: () => ws.terminate(),
    };
  }
  try {
    await samples(data, clips);
    await start();
  } catch (e) {
    await stop();
    throw e;
  }
  return {
    base,
    data,
    admin,
    stop,
    restart: async () => {
      await halt();
      await start();
    },
    tv: (room: string, query = "", ip?: string) => join(room, `as=tv&frames&collect&ads&${query}`, ip),
    remote: (room: string, me: string, query = "", ip?: string) =>
      join(room, `me=${encodeURIComponent(me)}&${query}`, ip),
  };
}
