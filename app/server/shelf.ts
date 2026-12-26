/** Файлы страниц прошлых выкладок. Страницу открыли до выкладки, а часть её просят после: в новой сборке у файла уже другое имя.
 *  Каждая версия кладёт свои файлы в data/assets, и гость с прежней страницей ещё неделю получает то, что просит. */
import { copyFileSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from "node:fs";
import { DAY } from "../day.ts";

const KEEP = 7 * DAY;

/** from: файлы этой сборки, to: общая полка. Дата файла на полке это день, когда он был в эфире в последний раз */
export function shelve(from: string, to: string, now = Date.now()) {
  try {
    mkdirSync(to, { recursive: true });
    const there = new Set(readdirSync(to));
    for (const name of readdirSync(from)) {
      if (!there.has(name)) {
        // Через временный файл: выключение посреди записи не оставит половину
        copyFileSync(`${from}/${name}`, `${to}/${name}.tmp`);
        renameSync(`${to}/${name}.tmp`, `${to}/${name}`);
      }
      utimesSync(`${to}/${name}`, now / 1000, now / 1000);
    }
    for (const name of readdirSync(to))
      if (now - statSync(`${to}/${name}`).mtimeMs > KEEP) rmSync(`${to}/${name}`, { force: true });
  } catch (e) {
    // Папка только для чтения или кончилось место: эфир идёт и без прошлых файлов
    console.log("Файлы страниц на полку не легли:", e instanceof Error ? e.message : e);
  }
}
