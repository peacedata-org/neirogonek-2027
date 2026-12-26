// Из локальной карты берём только иллюстрации и подписи. Без ссылок на файлы и JS страницы.
import { mkdirSync, copyFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
const out = resolve(import.meta.dir, "../../cache/air-studio");
const input = process.argv[2];
if (!input || !process.argv[3]) throw Error("Укажите файл карты index.html и папку web с индикатором");
const source = await Bun.file(input).text();
const get = (key: string) => JSON.parse(source.match(new RegExp("const " + key + " = (.+);\\n"))![1]!);
mkdirSync(out + "/img", { recursive: true });
const scenes = get("scenes").map(({ id, group, title, img, items, variants }: any) => ({
  id,
  group,
  title,
  img,
  items: items.map((a: string[]) => [a[0], a[3]]),
  variants,
}));
for (const [id, data] of Object.entries<string>(get("images"))) {
  if (!/^[a-z0-9]+$/i.test(id)) throw Error(id);
  await Bun.write(out + "/img/" + id + ".webp", Buffer.from(data.split(",")[1]!, "base64"));
}
await Bun.write(out + "/scenes.json", JSON.stringify(scenes));
for (const f of ["tuning.css", "tuning.html"]) copyFileSync(resolve(process.argv[3], f), out + "/" + f);
for (const [take, img] of [
  [14, "h9"],
  [10, "t33"],
  [20, "c90"],
  [2, "t32"],
]) {
  const dst = out + "/take" + take + ".webp";
  if (!existsSync(dst)) copyFileSync(out + "/img/" + img + ".webp", dst);
}
console.log("Сцен:", scenes.length);
