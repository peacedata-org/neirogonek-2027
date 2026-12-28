/** В каком порядке везти клипы на новое зеркало: сначала те, что играют чаще. Половина эфира это сотня песен почти из шести сотен.
 *  Складываем поровну две вещи: что на самом деле звучало (последняя копия базы сервера) и что поставит автоподбор сегодня вечером.
 *  SHOW_DATA=data bun deploy/mirror/order.ts печатает номера клипов по одному в строке */
import { Database } from "bun:sqlite";
import { readdirSync } from "node:fs";
import { library } from "../../app/server/library.ts";
import { Show } from "../../app/server/show.ts";
import { TILES } from "../../app/tiles.ts";

const data = process.env.SHOW_DATA!;
const { songs, quiz } = await library(data);
/** Доля каждой песни */
const share = (from: Map<string, number>) => {
  const all = [...from.values()].reduce((a, b) => a + b, 0) || 1;
  return (id: string) => (from.get(id) ?? 0) / all;
};

const heard = new Map<string, number>();
try {
  const last = readdirSync(`${data}/server`).filter((x) => /^20\d\d-/.test(x)).sort().at(-1); // prettier-ignore
  const base = new Database(`${data}/server/${last}/copy.db`, { readonly: true });
  const rows = base.query("select substr(name, 6) id, sum(sum) n from pulse_cells where span = 2 and name like 'song:%' group by 1");
  for (const { id, n } of rows.all() as { id: string; n: number }[]) heard.set(id, n);
} catch (e) {
  console.error(`   Счётчиков песен нет, беру только автоподбор: ${e instanceof Error ? e.message : e}`);
}

// Вечера бывают короткими, поэтому первые песни важнее дальних
const picked = new Map<string, number>();
for (let i = 0; i < 300; i++)
  new Show(songs, TILES, {}, Math.random, quiz).s.order
    .slice(0, 40)
    .forEach((id, k) => picked.set(id, (picked.get(id) ?? 0) + 1 / (k + 1)));

const [a, b] = [share(heard), share(picked)];
console.log([...songs].sort((x, y) => a(y.id) + b(y.id) - a(x.id) - b(x.id)).map((s) => s.clip).join("\n")); // prettier-ignore
