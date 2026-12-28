/** Время гостя. Браузеры с защитой от слежки прячут пояс и отдают Гринвич: тогда пояс подсказывает сервер.
 *  Лондон зимой живёт по Гринвичу честно, поэтому смотрим и на название пояса. */
import { now } from "./time.ts";

const own = () => -new Date().getTimezoneOffset();
/** Название спрашиваем, только когда часы показали Гринвич: на телевизоре первый вызов Intl занимает 0,17 секунды */
const name = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const hidden = !own() && /^(UTC|GMT|Etc\/.*|Atlantic\/Reykjavik)$/.test(name());
let shift = hidden ? 180 : 0;

/** Сколько минут впереди Гринвича, для сервера. Пусто: браузер не говорит */
export const zone = hidden ? "" : String(own());
/** Пояс вечера: сервер сверил его с часами телевизора, поэтому он важнее нашего */
export function setZone(minutes = hidden ? 180 : own()) {
  shift = minutes - own();
}
export const local = () => new Date(now() + shift * 60_000);
