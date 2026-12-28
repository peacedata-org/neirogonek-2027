/** Эфир в Яндекс Метрике: экран, где он идёт сам. Пульту и пробе на лендинге этот файл не нужен.
 *  Счётчик грузим через пару секунд после открытия, пока ждут «Начать вечер»: у слабого телевизора он занимает
 *  четверть секунды, в опенинге её было бы видно */
import { kindOf } from "../server/device.ts";
import { count, goal } from "./consent.ts";
import { touch } from "./tag.ts";

const MARKS = [
  [5, "watch5"],
  [30, "watch30"],
] as const;
let counted = false;
let started = false;
let watched = 0;
let last = 0;
let passed = 0;

/** Зовут раз в секунду. on: эфир идёт, не на паузе. Скрытой странице часы дают раз в минуту, поэтому меряем, а не считаем */
export function air(on: boolean) {
  if (!counted) {
    counted = true;
    count();
  }
  const now = Date.now();
  if (on && last) watched += Math.max(0, Math.min(now - last, 70_000));
  last = on ? now : 0;
  if (!on) return;
  if (!started) {
    started = true;
    // Устройства те же, что в /admin
    goal(`live_${kindOf(navigator.userAgent, location.pathname === "/m" ? "m" : "", touch)}`);
  }
  const mark = MARKS[passed];
  if (!mark || watched < mark[0] * 60_000) return;
  passed++;
  goal(mark[1]);
}
