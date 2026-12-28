/** Скопировать уже собранный эфир на дев без удаления ресурсов открытых вкладок. */
import { copyFileSync, cpSync, mkdirSync, renameSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const src = resolve(root, "app/dist");
const out = resolve(process.env.SHOW_DIST || resolve(root, "cache/chrome-live/dist"));
if (out === src || out.startsWith(src + "/") || src.startsWith(out + "/")) {
  throw Error("Для локального сервера нужен отдельный SHOW_DIST вне app/dist");
}
mkdirSync(out, { recursive: true });
cpSync(src + "/assets", out + "/assets", { recursive: true });
for (const name of new Bun.Glob("*.html").scanSync(src)) {
  const file = out + "/" + name;
  copyFileSync(src + "/" + name, file + ".tmp");
  renameSync(file + ".tmp", file);
}
console.log("Копия эфира: SHOW_DIST=" + out);
