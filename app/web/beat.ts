/** Короткие вести серверу для страницы хозяина: туториал бросили, на странице ошибка.
 *  Ни номеров, ни имён, ни cookies. Телевизору это почти ничего не стоит: одна посылка, и только когда есть о чём */
import { QUICK } from "./tour.ts";
import { fails, send } from "./fail.ts";
import { robot } from "./tag.ts";

/** Кнопка, которую показывает туториал. null: туториал не идёт */
let at: number | null = null;
const tell = (tour: string) =>
  !robot && send({ tour, of: QUICK.length, ...(tour === "quit" && at !== null ? { at } : {}) });
export function tourAt(stop: (typeof QUICK)[number]) {
  if (at === null) tell("start");
  at = QUICK.indexOf(stop);
}
export function tourEnd(done: boolean) {
  if (at !== null) tell(done ? "done" : "quit");
  at = null;
}
/** Ещё раз зовёт leap.ts: он меняет страницу, не загружая её заново */
export function watch() {
  fails();
  addEventListener("pagehide", () => tourEnd(false));
}
watch();
