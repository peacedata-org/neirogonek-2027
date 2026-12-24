/** Короткие вести серверу для страницы хозяина: гость пришёл, туториал бросили, на странице ошибка.
 *  Ни номеров, ни имён, ни cookies. Телевизору это почти ничего не стоит: одна посылка, и только когда есть о чём */
import { QUICK } from "./tour.ts";
import { fails, send } from "./fail.ts";
import { robot } from "./tag.ts";

fails();

/** Одна вкладка считается один раз, сколько бы её ни обновляли */
export function came() {
  if (robot) return;
  try {
    if (sessionStorage.getItem("came")) return;
    sessionStorage.setItem("came", "1");
  } catch {
    // память вкладки закрыта: посчитаем как нового
  }
  send({ come: 1 });
}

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
addEventListener("pagehide", () => tourEnd(false));
