/** Убрать чужой ролик по жалобе: bun server/block.ts ССЫЛКА. Перезапускать сервер не надо. */
import { ROOT } from "./root.ts";
import { block, cleanLink } from "./links.ts";

const link = cleanLink(process.argv[2] ?? "");
if (!link) {
  console.log("Нужна ссылка на ролик с YouTube, VK, Rutube или OK");
  process.exit(1);
}
const data = process.env.SHOW_DATA ?? `${ROOT}/../data`;
console.log(`Убрал и больше не скачаю: ${link} (${await block(`${data}/links`, link)})`);
process.exit();
