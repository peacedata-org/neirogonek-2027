/** Эфир в Яндекс Метрике: экран, где он идёт сам. Пульту и пробе на лендинге этот файл не нужен.
 *  Счётчик грузим через пару секунд после открытия, пока ждут «Начать вечер»: у слабого телевизора он занимает
 *  четверть секунды, в опенинге её было бы видно */
import { kindOf } from "../server/device.ts";
import { count, goal } from "./consent.ts";
import { touch } from "./tag.ts";

// Пороги в секундах. Имена минутных целей уже в Метрике: watch30 означает полчаса.
const MARKS = [
  [30, "watch_s30"],
  [60, "watch_s60"],
  [180, "watch_s180"],
  [300, "watch5"],
  [1800, "watch30"],
] as const;
let counted = false;
let started = false;
let passed = 0;

/** watched: сколько миллисекунд шёл эфир без пауз с открытия страницы */
export function air(on: boolean, watched: number) {
  if (!counted) {
    counted = true;
    count();
  }
  if (!on && !watched) return;
  if (!started) {
    started = true;
    // Устройства те же, что в /admin
    goal(`live_${kindOf(navigator.userAgent, location.pathname === "/m" ? "m" : "", touch)}`);
  }
  // Скрытую страницу браузер может разбудить сразу за двумя порогами.
  while (passed < MARKS.length && watched >= MARKS[passed]![0] * 1000) {
    goal(MARKS[passed++]![1]);
  }
}
