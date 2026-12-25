/** Ссылка на ролик, который уже есть в эфире: ничего не качаем, песня сразу в очереди. Запуск: bun run test dup */
import { cpSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import type { FromServer, View } from "../shared.ts";
import { PORT } from "./port.ts";

const HOME = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/dup-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${HOME}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${HOME}/${f}.json`, `${data}/${f}.json`);
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: `${PORT}`, VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
const base = `127.0.0.1:${PORT}`;
try {
  let songs: { id: string; title: string }[] = [];
  for (let i = 0; i < 80 && !songs.length; i++) {
    songs = await fetch(`http://${base}/songs`)
      .then((r) => r.json() as Promise<typeof songs>)
      .catch(() => []);
    await Bun.sleep(100);
  }
  const { loadSongs } = await import("../server/songs.ts");
  const song = (await loadSongs(data)).at(-1)!;
  const at = `ws://${base}/live?room=dupdupdupdupdup0`;
  const tv = new WebSocket(`${at}&as=tv`);
  await new Promise((ok) => (tv.onopen = ok));
  await Bun.sleep(300);
  const phone = new WebSocket(at);
  let last: View | undefined;
  phone.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as FromServer;
    if (m.type === "state") last = m;
  };
  await new Promise((ok) => (phone.onopen = ok));
  phone.send(JSON.stringify({ link: `https://youtu.be/${song.clip}?t=5` }));
  await Bun.sleep(700);
  const shown = last?.asked?.filter((x) => x.id === song.id) ?? [];
  check(`«${song.title}» сразу готова`, shown.length === 1 && shown[0]!.state === "ready");
  check("стоит в заказах", (last?.q ?? 0) === 1);
  check("ничего не скачивали", readdirSync(`${data}/links`).length === 0);
  phone.send(JSON.stringify({ link: `https://www.youtube.com/watch?v=${song.clip}` }));
  await Bun.sleep(400);
  check("второй раз не двоится", last?.q === 1 && last.asked?.filter((x) => x.id === song.id).length === 1);
} finally {
  server.kill();
  rmSync(data, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
