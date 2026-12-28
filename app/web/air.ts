/** Эфир в Яндекс Метрике: только компьютер и телефон, где он идёт сам. Телевизор этот файл не скачивает, пульту и пробе на лендинге он не нужен.
 *  Счётчик грузим, когда эфир уже пошёл: открыть и начать он не мешает */
import { count, goal } from "./consent.ts";

const MARKS = [
  [5, "watch5"],
  [30, "watch30"],
] as const;
let started = false;
let watched = 0;
let last = 0;
let passed = 0;

/** Зовут раз в секунду. on: эфир идёт, не на паузе. Скрытой странице часы дают раз в минуту, поэтому меряем, а не считаем */
export function air(on: boolean) {
  const now = Date.now();
  if (on && last) watched += Math.max(0, Math.min(now - last, 70_000));
  last = on ? now : 0;
  if (!on) return;
  if (!started) {
    started = true;
    count();
    goal("live");
  }
  const mark = MARKS[passed];
  if (!mark || watched < mark[0] * 60_000) return;
  passed++;
  goal(mark[1]);
}
