/** Выкладка у тех, кто уже смотрит. Сервер называет страницам метки своей сборки (mark.ts), а страница сама решает, когда ей
 *  удобно смениться (web/fresh.ts). Метка другая, а не новее: откат тоже доезжает. */
import { existsSync, readFileSync } from "node:fs";
import { markOf } from "../mark.ts";
import type { Pages } from "../shared.ts";

/** Рубильник: файл с этим именем лежит в data, и страницы никто не обновляет. Перезапуск не нужен */
export const OFF = "fresh-off";
const EVERY = 5000;
/** За столько секунд страницы расходятся, чтобы не качать новую всем разом */
const SPREAD = Number(process.env.SHOW_FRESH ?? 300);

const read = (dist: string, name: string) => {
  try {
    return markOf(readFileSync(`${dist}/${name}.html`, "utf8"));
  } catch {
    return ""; // сборки нет: обновлять не на что
  }
};

export function makeFresh(dist: string, data: string) {
  const marks = { tv: read(dist, "index"), remote: read(dist, "p") };
  const off = () => existsSync(`${data}/${OFF}`);
  let stopped = off();
  return {
    pages: (): Pages => ({ ...(stopped ? { tv: "", remote: "" } : marks), spread: SPREAD }),
    /** changed: рубильник повернули, пора сказать всем */
    watch(changed: () => void) {
      setInterval(() => {
        const now = off();
        if (now === stopped) return;
        stopped = now;
        console.log(now ? "Обновление страниц у зрителей выключено" : "Обновление страниц у зрителей включено");
        changed();
      }, EVERY).unref();
    },
  };
}
