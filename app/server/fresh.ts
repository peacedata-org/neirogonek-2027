/** Выкладка у тех, кто уже смотрит. Сервер называет страницам метки своей сборки (mark.ts), а страница сама решает, когда ей
 *  удобно смениться (web/fresh.ts). Метка другая, а не новее: откат тоже доезжает. */
import { existsSync, readFileSync } from "node:fs";
import { markOf } from "../mark.ts";
import { type Pages, swapPath } from "../shared.ts";

/** Рубильник: файл с этим именем лежит в data, и страницы никто не обновляет. Перезапуск не нужен */
export const OFF = "fresh-off";
/** Второй: страницы не меняются посреди вечера, а там, где терять нечего, обновляются как обычно */
export const SWAP_OFF = "swap-off";
/** Третий не о страницах, но доходит до них так же: начала следующих песен заранее не берут (web/heads.ts) */
export const HEADS_OFF = "heads-off";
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
  const has = (name: string) => existsSync(`${data}/${name}`);
  const look = () => ({ stopped: has(OFF), swap: !has(SWAP_OFF), heads: !has(HEADS_OFF) });
  let now = look();
  return {
    /** Метка страницы телевизора, какие бы рубильники ни стояли */
    mark: marks.tv,
    /** Страница для рамки по адресу /swap/ВЕРСИЯ/МЕТКА (web/swap.ts). Спросили не ту, что у нас, или менять не велено: её нет.
     *  Сборка, которая про рамку не знает, на этот адрес тоже ничего не отдаёт, а на /tv отдала бы второй эфир */
    gives: (path: string) => !now.stopped && now.swap && !!marks.tv && path === swapPath(marks.tv),
    pages: (): Pages => ({
      ...(now.stopped ? { tv: "", remote: "" } : marks),
      ...{ spread: SPREAD, swap: now.swap, heads: now.heads },
    }),
    /** changed: рубильник повернули, пора сказать всем */
    watch(changed: () => void) {
      setInterval(() => {
        const was = now;
        now = look();
        if (now.stopped === was.stopped && now.swap === was.swap && now.heads === was.heads) return;
        const on = (x: boolean) => (x ? "включено" : "выключено");
        console.log(
          `Обновление страниц у зрителей ${on(!now.stopped)}, посреди вечера ${on(!now.stopped && now.swap)}, начала песен заранее ${on(now.heads)}`,
        );
        changed();
      }, EVERY).unref();
    },
  };
}
