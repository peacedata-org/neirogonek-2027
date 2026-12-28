/** После сборки app: bun tools/air-studio/live.ts. Для другого каталога задайте SHOW_DIST. */
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "../../app/node_modules/vite";
import { palettes } from "./palettes.js";

const art = import.meta.dir;
const root = resolve(art, "../..");
const src = resolve(root, "app/dist");
const out = resolve(process.env.SHOW_DIST || resolve(root, "cache/chrome-live/dist"));
if (out === src || out.startsWith(src + "/") || src.startsWith(out + "/")) {
  throw Error("Для примерки нужен отдельный SHOW_DIST вне app/dist");
}
const read = (file: string) => readFileSync(file, "utf8");
const screen = read(src + "/index.html");
const phone = read(src + "/p.html");
const palette = Object.entries(palettes.chrome)
  .map(([k, v]) => "--" + k + ":" + v)
  .join(";");
const styles = [
  "signal",
  "broadcast",
  "station",
  "shows",
  "series",
  "remix",
  "chrome-interface",
  "chrome-games",
  "live-rules",
  "live-frame",
  "chrome-shows",
  "live-collect",
];
const fonts = new Map<string, string>();
// Поля с рамкой внутри исходных кадров 1280×720. Пара «загадка / ответ»
// получает один и тот же кадр без повторного сжатия и замеров на телевизоре.
const borders: Record<string, [number, number]> = {
  21: [336, 18], 22: [201, 18], 25: [135, 18], 33: [18, 18], 71: [411, 18],
  104: [358, 18], 202: [117, 18], 208: [18, 73], 209: [89, 18], 211: [18, 54],
  212: [18, 97], 213: [47, 18], 214: [145, 18], 215: [18, 90], 219: [54, 18],
  220: [23, 18], 221: [18, 53], 222: [18, 131], 225: [74, 18], 228: [18, 18],
};
const framing = Object.entries(borders).map(([id, [x, y]]) => {
  const scale = Math.min(720 / (720 - 2 * y), (58 / 49.78) * 1280 / (1280 - 2 * x));
  return `#pic[src$="frame${id}.webp"],#pic[src$="scene${id}.webp"]{
    --mat-x:${x / 12.8}%;--mat-y:${y / 7.2}%;--zoom:${scale.toFixed(4)}
  }`;
}).join("\n");
const css =
  styles
    .map((name) => read(art + "/" + name + ".css"))
    .join("\n")
    .replace(/\/web\/(hello|fonts)\/([\w.-]+\.woff2)/g, (path, _, name) => {
      fonts.set(name, root + "/app" + path);
      return "/assets/" + name;
    }) +
  framing +
  `
:root[data-skin="chrome"]{${palette}}
#tv .entry-row #enter{display:flex}
#tv.solo .entry-row, .solo #tv .entry-row, #tv #pad.on~.entry-row {display:none!important}
#tv #ident:not(.on){display:none}
`;
const overlay = read(art + "/chrome-overlay.css") + "\n#air,#off.connecting{" + palette + "}";

// Браузер телевизора может не понимать современный синтаксис. Цель та же, что в app/vite.config.ts.
const bundle = await build({
  configFile: false,
  root: art,
  publicDir: false,
  logLevel: "warn",
  build: {
    write: false,
    target: "chrome79",
    modulePreload: false,
    rolldownOptions: { input: art + "/live-screen.js" },
  },
});
if (!("output" in bundle) || bundle.output.filter((item) => item.type === "chunk").length !== 1) {
  throw Error("Ожидался один скрипт примерки эфира");
}

// Сервер отдаёт /assets как immutable. Новые страницы включаем последними, оставляя прежние файлы открытым вкладкам.
mkdirSync(out, { recursive: true });
cpSync(src + "/assets", out + "/assets", { recursive: true });
for (const [name, path] of fonts) copyFileSync(path, out + "/assets/" + name);
function asset(name: string, ext: string, content: string) {
  const hash = createHash("sha256").update(content).digest("hex").slice(0, 10);
  const path = `/assets/${name}-${hash}.${ext}`;
  writeFileSync(out + path, content);
  return path;
}
const sheet = (name: string, content: string) =>
  `<link rel="stylesheet" href="${asset(name, "css", content)}">`;
for (const item of bundle.output) {
  if (item.type === "asset") writeFileSync(out + "/" + item.fileName, item.source);
}
const script = asset("live-chrome", "js", bundle.output.find((item) => item.type === "chunk")!.code);
const tags = sheet("index-chrome", css) + `<script type="module" src="${script}"></script>`;
function page(name: string, html: string) {
  const file = out + "/" + name;
  writeFileSync(file + ".tmp", html);
  renameSync(file + ".tmp", file);
}
for (const name of new Bun.Glob("*.html").scanSync(src)) {
  if (name !== "index.html" && name !== "p.html") page(name, read(src + "/" + name));
}
page("p.html", phone.replace("</head>", sheet("p-chrome", overlay) + "</head>"));
page(
  "index.html",
  screen
    .replace("<html ", '<html class="running" data-skin="chrome" ')
    .replace("</head>", tags + "</head>"),
);
console.log("Хром: SHOW_DIST=" + out);
