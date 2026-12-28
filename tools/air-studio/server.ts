import { watch, existsSync, writeFileSync, renameSync } from "node:fs";
import { resolve, join } from "node:path";
import { networkInterfaces } from "node:os";
import { transformWithOxc } from "../../app/node_modules/vite-plus";
import { CHANNELS } from "../../app/web/channels.ts";
import { moodArt } from "../../app/web/moods.ts";
import { TOWER } from "../../app/web/parts/tower.ts";
import { TILES, PANEL } from "../../app/tiles.ts";
import qrcode from "../../app/node_modules/qrcode-generator";

const dir = import.meta.dir,
  root = resolve(dir, "../.."),
  web = join(root, "app/web"),
  cache = join(root, "cache/air-studio");
const port = Number(process.env.AIR_PORT || 2988);
const file = join(cache, port === 2988 ? "draft.json" : "draft-" + port + ".json");
const draft = existsSync(file) ? await Bun.file(file).json() : { scene: "K1", device: "tv", take: 14, edits: {} };
// В исходной карте часы (K7) были сняты поверх S4. В редакторе у них свой лист стиля.
if (draft.scene === "K7") draft.scene = "D3";
async function scenes() {
  const map = await Bun.file(join(cache, "scenes.json")).json();
  const index = map.findIndex((scene: { id: string }) => scene.id === "K7");
  if (index >= 0) {
    const [old] = map.splice(index, 1);
    const style = map.findIndex((scene: { id: string }) => scene.id === "D2");
    map.splice(style + 1, 0, {
      id: "D3",
      group: "Стиль",
      title: "Часы и отсчёт",
      img: old.img,
      items: [
        ["Местное время", "Циферблат, снег"],
        ["До Нового года", "Обратный отсчёт"],
      ],
    });
  }
  // В исходной карте сразу шли правила. Сбор вопросов не сдвигает номера остальных макетов.
  const first = map.findIndex((scene: { id: string }) => scene.id === "G1");
  if (first >= 0) {
    const { group, img } = map[first];
    const items = [
      ["Вопросы от своих", "Передайте телефон по кругу"],
      ["Пульт", "Вопрос, ответ, добавить вопрос, начать игру"],
    ];
    map.splice(
      first,
      0,
      { id: "G0", group, img, items, title: "Сбор вопросов · минимум 3" },
      { id: "G0+", group, img, items, title: "Можно начинать или добавить ещё" },
    );
  }
  const picture = map.findIndex((scene: { id: string }) => scene.id === "G6");
  if (picture >= 0) {
    const { group, img, items, variants } = map[picture];
    map.splice(picture + 1, 0, {
      id: "G6+",
      group,
      img: variants?.[0]?.[1] ?? img,
      items,
      title: "Картина · ответ под рамкой",
    });
  }
  return JSON.stringify(map);
}
const ip = Object.values(networkInterfaces())
  .flat()
  .find((x) => x?.family === "IPv4" && /^192\.168\./.test(x.address))?.address;
const STANDBY = await Bun.file(join(web, "standby.svg")).text();
const MOOD_ICONS = ["настр:новогоднее", "настр:танцы"].map(moodArt);
const menu =
  "export const {CHANNELS,TILES,PANEL,TOWER,STANDBY,MOOD_ICONS}=" +
  JSON.stringify({ CHANNELS, TILES, PANEL, TOWER, STANDBY, MOOD_ICONS });
const raw = (s: string) => Bun.file(join(web, s)).text();
async function frame(remote: boolean, solo: boolean) {
  const css = remote
    ? ["phone", "parts/party", "parts/news", "parts/midnight-remote", "parts/moment-remote"]
    : ["parts/midnight", "parts/moment", ...(solo ? ["solo"] : [])];
  const links =
    css.map((s) => '<link rel="stylesheet" href="/web/' + s + '.css">').join("") +
    '<link rel="stylesheet" href="/questions.css">';
  let html = (await raw(remote ? "p.html" : "index.html"))
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(' class="running" data-skin="chrome"', "")
    .replace('<div id="cl" class="dial"></div>', '<canvas id="cl"></canvas>')
    .replaceAll('href="./', 'href="/web/')
    .replaceAll('src="./', 'src="/web/')
    .replaceAll('srcset="./', 'srcset="/web/')
    .replace(
      "</head>",
      links +
        "<style>*,*::before,*::after{transition:none!important}html:not(.running) *,html:not(.running) *::before,html:not(.running) *::after{animation-play-state:paused!important}html{scrollbar-width:none}::-webkit-scrollbar{display:none}</style></head>",
    );
  if (!remote) html = html.replace("</body>", '<script type="module" src="/clock.js"></script></body>');
  return html;
}
let clock = "";
async function clockJs() {
  if (!clock) {
    const res = await Bun.build({ entrypoints: [join(dir, "clock.ts")], target: "browser", minify: true });
    if (!res.success) throw new Error(res.logs.join("\n"));
    clock = await res.outputs[0]!.text();
  }
  return clock;
}
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const text = (s: string, type = "text/javascript") =>
  new Response(s, { headers: { ...headers, "Content-Type": type + ";charset=utf-8" } });
const missing = () => new Response("Не найдено", { status: 404 });
const asset = (s: string) => (existsSync(s) ? new Response(Bun.file(s), { headers }) : missing());
function answerVideo(path: string, range: string | null) {
  if (!existsSync(path)) return missing();
  const file = Bun.file(path);
  const h = {
    ...headers,
    "Content-Type": "video/mp4",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Accept-Ranges": "bytes",
  };
  const m = /^bytes=(\d*)-(\d*)$/.exec(range ?? "");
  if (!m || (!m[1] && !m[2])) return new Response(file, { headers: h });
  const start = m[1] ? Number(m[1]) : Math.max(0, file.size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), file.size - 1) : file.size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.size}` } });
  return new Response(file.slice(start, end + 1), {
    status: 206,
    headers: { ...h, "Content-Range": `bytes ${start}-${end}/${file.size}` },
  });
}
async function script(path: string, source: string) {
  const result = await transformWithOxc(source, path, { target: "chrome79" });
  return text(result.code);
}
const sockets = new Set<any>();
function notify(msg: object, except?: unknown) {
  const body = JSON.stringify(msg);
  for (const ws of sockets) if (ws !== except) ws.send(body);
}
const local = ["127.0.0.1:" + port, "localhost:" + port];
const allowed = [...local, ip + ":" + port];
function listen(hostname: string) {
  return Bun.serve<{ editor: boolean }>({
    hostname,
    port,
    development: false,
    async fetch(req, server) {
      const url = new URL(req.url),
        p = url.pathname;
      if (!allowed.includes(url.host) || req.method !== "GET") return missing();
      const editor = hostname === "127.0.0.1" && local.includes(url.host);
      if (p === "/sync") {
        if (req.headers.get("origin") !== url.origin) return missing();
        if (server.upgrade(req, { data: { editor: editor && url.searchParams.has("edit") } })) return;
        return missing();
      }
      if (p === "/" && !editor) return Response.redirect(url.origin + "/view");
      if (p === "/" || p === "/view") return asset(join(dir, "index.html"));
      if (/^\/[a-z-]+\.(js|css)$/.test(p) && existsSync(join(dir, p))) {
        const path = join(dir, p);
        return p.endsWith(".js") ? script(path, await Bun.file(path).text()) : asset(path);
      }
      // Общая графика эфира: исходники те же, что собирает Vite для телевизора.
      const shared = /^\/([a-z-]+)\.js$/.exec(p);
      if (shared) {
        const name = shared[1]!;
        const file = name === "snow-clock" || name === "palette" ? name + ".ts" : p.slice(1);
        const path = join(web, "air", file);
        if (existsSync(path)) return script(path, await Bun.file(path).text());
      }
      if (p === "/menu.js") return text(menu);
      if (editor && /^\/answers\/(G8|G10)\.mp4$/.test(p)) return answerVideo(join(cache, p), req.headers.get("range"));
      if (editor && /^\/special\/(theme|finale)\.mp3$/.test(p)) return asset(join(web, "parts/moment", p.slice(9)));
      if (editor && /^\/special\/Z[146]\.mp3$/.test(p)) return asset(join(cache, "voice", p.slice(9)));
      if (editor && p.startsWith("/samples/")) {
        const voice = join(cache, "voice");
        if (p === "/samples/voice.json") {
          const available = ["G0", "G0+", "G1", "G2", "G3", "G4", "G5", "G6", "G6+", "G9", "G11"].filter((id) =>
            existsSync(join(voice, id + ".mp3")),
          );
          return text(JSON.stringify(available), "application/json");
        }
        const path = join(cache, "samples");
        const index = join(path, "index.json");
        if (p === "/samples/index.json") return existsSync(index) ? asset(index) : text("[]", "application/json");
        const sample = /^\/samples\/((?:G[06]\+|G?\d+)\.mp3)$/.exec(p);
        const file = sample && join(sample[1]!.startsWith("G") ? voice : path, sample[1]!);
        if (file && existsSync(file))
          return new Response(Bun.file(file), {
            headers: { ...headers, "Cross-Origin-Resource-Policy": "same-origin" },
          });
        return missing();
      }
      if (p === "/qr.svg" && editor) {
        const qr = qrcode(0, "M");
        qr.addData("http://" + (ip || "127.0.0.1") + ":" + port + "/view");
        qr.make();
        return text(qr.createSvgTag({ scalable: true }), "image/svg+xml");
      }
      if (p === "/dishes.js") return script(join(web, "dishes.ts"), await raw("dishes.ts"));
      if (p === "/clock.js") return script(p, await clockJs());
      if (p === "/scenes.json") return text(await scenes(), "application/json");
      if (p === "/frame/tv" || p === "/frame/remote")
        return text(await frame(p.endsWith("remote"), url.searchParams.has("solo")), "text/html");
      if (/^\/web\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(css|webp|svg|woff2|jpg|png)$/.test(p))
        return asset(join(web, p.slice(5)));
      if (p === "/img/orbit.webp" || p === "/img/orbitsignal.webp") return asset(join(dir, p.slice(5)));
      if (/^\/img\/[a-z0-9]+\.webp$/.test(p)) return asset(join(cache, p));
      if (/^\/take(14|10|20|2)\.webp$/.test(p)) return asset(join(cache, p));
      return missing();
    },
    websocket: {
      idleTimeout: 0,
      maxPayloadLength: 300000,
      open(ws) {
        sockets.add(ws);
        ws.send(
          JSON.stringify({
            type: "init",
            draft,
            editor: ws.data.editor,
            viewer: "http://" + (ip || "127.0.0.1") + ":" + port + "/view",
          }),
        );
      },
      close(ws) {
        sockets.delete(ws);
      },
      message(ws, body) {
        if (!ws.data.editor) return;
        try {
          const msg = JSON.parse(String(body));
          if (msg.type === "minute-preview" || msg.type === "answer-preview") {
            notify({ type: msg.type, cue: msg.cue }, ws);
            return;
          }
          if (msg.type === "ping") return;
          if (!["preview", "save"].includes(msg.type) || !msg.draft || typeof msg.draft.edits !== "object") return;
          if (msg.type === "save") {
            writeFileSync(file + ".tmp", JSON.stringify(msg.draft, null, 2));
            renameSync(file + ".tmp", file);
            Object.assign(draft, msg.draft);
            ws.send(JSON.stringify({ type: "saved", seq: msg.seq }));
          }
          notify({ type: msg.type, draft: msg.draft }, ws);
        } catch {
          ws.send(JSON.stringify({ type: "failure" }));
        }
      },
    },
  });
}
listen("127.0.0.1");
if (ip) listen(ip);
console.log("Редактор: http://127.0.0.1:" + port + "  Монитор: http://" + (ip || "127.0.0.1") + ":" + port + "/view");
let timer: ReturnType<typeof setTimeout>;
for (const path of [dir, web])
  watch(path, { recursive: true }, (_, n) => {
    if (!n || !/\.(css|html|js|ts|svg|webp)$/.test(n)) return;
    clock = "";
    clearTimeout(timer);
    timer = setTimeout(() => notify({ type: "reload" }), 160);
  });
