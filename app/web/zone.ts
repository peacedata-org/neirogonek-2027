/** Время гостя. Браузеры с защитой от слежки прячут пояс и отдают Гринвич: тогда пояс подсказывает сервер.
 *  Лондон зимой живёт по Гринвичу честно, поэтому смотрим и на название пояса. */
const name = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const hidden = !new Date().getTimezoneOffset() && /^(UTC|GMT|Etc\/.*|Atlantic\/Reykjavik)$/.test(name);
let shift = hidden ? 180 : 0;

/** Сколько минут впереди Гринвича, для сервера. Пусто: браузер не говорит */
export const zone = hidden ? "" : String(-new Date().getTimezoneOffset());
export function setZone(minutes = 180) {
  if (hidden) shift = minutes;
}
export const local = () => new Date(Date.now() + shift * 60_000);
