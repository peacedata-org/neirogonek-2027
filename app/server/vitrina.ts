/** Витрина: самостоятельный эфир для стрима. Живой сайт её не знает, она только читает его данные.
 *  Запуск: `bun run vitrina`, страница на http://127.0.0.1:2029. Пишем только в data/vitrina. */
import { existsSync, mkdirSync } from "node:fs";
import { MUSIC, PORT } from "../vitrina.ts";
import { readJson, writeJson } from "./files.ts";
import { letter } from "./letters.ts";
import { ROOT } from "./root.ts";
import { type Draft, finish, makePools, type Memory, plan, type Playlist, tracks } from "./vitrina-scenes.ts";

// voice.ts читает адрес голоса при загрузке, поэтому сначала адрес, потом модуль
process.env.VOICE_URL ??= "http://127.0.0.1:2033";
const { readable, Voice } = await import("./voice.ts");

const DATA = process.env.SHOW_DATA ?? process.env.HOME_DATA ?? `${ROOT}/../data`;
const DIST = `${ROOT}/dist`;
const LIST = `${ROOT}/../tools/playlist`;
const OURS = `${DATA}/vitrina`;
const SEEN = `${OURS}/seen.json`;

mkdirSync(OURS, { recursive: true });
const voice = new Voice(`${OURS}/voice`, `${DATA}/phrases`);

const songs = tracks(
  await Bun.file(`${LIST}/index.html`).text(),
  (await readJson<Playlist>(`${LIST}/playlist.json`))!,
  (await readJson<Record<string, { adult?: boolean }>>(`${LIST}/tags.json`)) ?? {},
  (clip) => existsSync(`${DATA}/clips/${clip}.mp4`),
);
const pools = makePools(songs, letter);
console.log(
  "Запас витрины:",
  Object.entries(pools)
    .map(([kind, list]) => `${kind} ${list.length}`)
    .join(", "),
);

/** Файл испорчен или его нет: начинаем с начала, эфир важнее */
async function remembered(): Promise<Memory> {
  const old = await readJson<Partial<Memory>>(SEEN).catch(() => null);
  return {
    turn: Number.isSafeInteger(old?.turn) && old!.turn! >= 0 ? old!.turn! : 0,
    seen: Array.isArray(old?.seen) ? old.seen.filter((x) => typeof x === "string") : [],
  };
}

const AHEAD = 2;
/** Дольше голос не ждём: номер понятен и без него */
const PATIENCE = 3000;
const ready: { draft: Draft; memory: Memory }[] = [];
let memory = await remembered();
let speaking = Promise.resolve();
const lines = (draft: Draft) => draft.frames.flatMap((f) => (f.speak ? [f.speak] : []));

/** Готовим номера заранее. Голос один на всех, поэтому просим по одной фразе */
function prepare() {
  while (ready.length < AHEAD) {
    const next = plan(pools, memory, Math.random);
    memory = next.memory;
    ready.push(next);
    speaking = speaking.then(async () => {
      for (const line of lines(next.draft)) await voice.say(line);
    });
  }
}

function heard(speak: string) {
  const name = voice.ready(speak);
  const seconds = voice.seconds(speak);
  return name && seconds ? { name, seconds } : null;
}

async function next() {
  const { draft, memory: shown } = ready.shift()!;
  prepare();
  // Голос мог ожить с прошлого раза, поэтому недостающее просим ещё раз
  await Promise.race([Promise.all(lines(draft).map((x) => voice.say(x))), Bun.sleep(PATIENCE)]);
  try {
    writeJson(SEEN, shown);
  } catch (e) {
    console.log("Показанное не записалось:", e instanceof Error ? e.message : e);
  }
  return finish(draft, heard, readable);
}

const NO_STORE = { "Cache-Control": "no-store" };
const fail = (status: number) => new Response(null, { status, headers: NO_STORE });
function file(path: string, cache: string, headers: Record<string, string> = {}) {
  if (!existsSync(path)) return fail(404);
  return new Response(Bun.file(path), { headers: { "Cache-Control": cache, ...headers } });
}

prepare();
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.VITRINA_PORT ?? PORT),
  async fetch(req) {
    const path = new URL(req.url).pathname;
    // Каждый запрос двигает эфир, поэтому только GET
    if (path === "/next") return req.method === "GET" ? Response.json(await next(), { headers: NO_STORE }) : fail(405);
    if (req.method !== "GET" && req.method !== "HEAD") return fail(405);
    if (path === "/")
      return file(`${DIST}/vitrina.html`, "no-cache", {
        "Content-Security-Policy": "script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
      });
    if (/^\/assets\/[\w.-]+$/.test(path)) return file(DIST + path, "public, max-age=31536000, immutable");
    const art = /^\/art\/([\w-]+\.webp)$/.exec(path);
    if (art) return file(`${ROOT}/web/art/${art[1]}`, "public, max-age=86400");
    const said = /^\/voice\/([0-9a-f]{16})$/.exec(path);
    if (said) return file(voice.file(said[1]!), "private, max-age=86400", { "Content-Type": "audio/mpeg" });
    const music = MUSIC.find((name) => path === `/music/${name}`);
    if (music) return file(`${ROOT}/web/vitrina/${music}`, "no-cache", { "Content-Type": "audio/mp4" });
    return fail(404);
  },
  error(e) {
    console.log("Запрос не обработан:", e);
    return fail(500);
  },
});
console.log(`Витрина: http://127.0.0.1:${server.port}`);
