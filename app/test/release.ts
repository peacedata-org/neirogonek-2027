/** Выкладка в проверках: из готовой сборки делаем следующую, а сервер перезапускаем уже с ней */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { stamp } from "../mark.ts";

const app = `${import.meta.dir}/..`;
export const DIST = process.env.SHOW_DIST ?? `${app}/dist`;
const CLIPS = process.env.HOME_DATA ?? `${app}/../data`;

/** Имена файлов с отпечатком содержимого: в следующей сборке они другие */
export const assets = (dist: string) => readdirSync(`${dist}/assets`).filter((f) => /-[\w-]{8}\.(js|css)$/.test(f));
const renamed = (f: string) =>
  f.replace(/-[\w-]{8}\.(js|css)$/, (x) => `-${x.slice(1, 9).split("").reverse().join("")}${x.slice(9)}`);
export const pages = (dist: string) => readdirSync(dist).filter((f) => f.endsWith(".html"));

/** Следующая сборка: код прежний, а имена всех файлов другие, как после правки в общем для всех месте */
export function release(from: string, to: string) {
  cpSync(from, to, { recursive: true });
  const names = assets(from);
  for (const f of [...pages(to), ...names.map((x) => `assets/${x}`)]) {
    let text = readFileSync(`${to}/${f}`, "utf8");
    for (const x of names) text = text.replaceAll(x, renamed(x));
    writeFileSync(`${to}/${f}`, f.endsWith(".html") ? stamp(text) : text);
  }
  for (const f of names) renameSync(`${to}/assets/${f}`, `${to}/assets/${renamed(f)}`);
  return to;
}
/** Сборка, где поправили одну страницу. name: чтобы узнать её: он попадёт в <html data-release> */
export function edit(from: string, to: string, page: "index" | "p", name: string, change = (html: string) => html) {
  cpSync(from, to, { recursive: true });
  const html = readFileSync(`${to}/${page}.html`, "utf8").replace(
    /<html( data-release="\w+")?/,
    `<html data-release="${name}"`,
  );
  writeFileSync(`${to}/${page}.html`, stamp(change(html)));
  return to;
}

/** Сервер со своей папкой данных. Перезапуск с другой сборкой и есть выкладка */
export async function serve(data: string, port: number, dist: string, env: object = {}) {
  if (!existsSync(data)) {
    mkdirSync(data, { recursive: true });
    for (const f of ["clips", "karaoke"]) symlinkSync(`${CLIPS}/${f}`, `${data}/${f}`);
    for (const f of ["loudness", "still", "keyframes"]) cpSync(`${CLIPS}/${f}.json`, `${data}/${f}.json`);
  }
  const base = `http://127.0.0.1:${port}`;
  const all = {
    ...process.env,
    VOICE_URL: "http://127.0.0.1:9",
    ...env,
    SHOW_DATA: data,
    SHOW_PORT: String(port),
    SHOW_DIST: dist,
  };
  const server = Bun.spawn(["bun", "server/index.ts"], { cwd: app, env: all, stdout: "ignore" });
  for (let i = 0; i < 200 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(50);
  return {
    base,
    async stop() {
      server.kill();
      await server.exited;
    },
  };
}

/** Сервер, где выкладывают. Страницам не велено ждать своей очереди: в проверке их мало */
export async function studio(data: string, port: number, more: object = {}) {
  const env = { SHOW_FRESH: "0", ...more };
  let server = await serve(data, port, DIST, env);
  return {
    base: server.base,
    data,
    /** more: что ещё поменять на сервере */
    async deploy(dist: string, more: object = {}) {
      await server.stop();
      server = await serve(data, port, dist, { ...env, ...more });
    },
    stop: () => server.stop(),
  };
}
