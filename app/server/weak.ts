/** Подсказка о слабой связи. Клип раз за разом ждёт данных, у остальных в это время всё идёт гладко, а экран молчит, и
 *  зритель думает, что сломались мы. Когда пора, решает сервер, на вечер. Экран только рисует готовые слова */
import { HOUR, MINUTE } from "../day.ts";
import type { Kind } from "./device.ts";
import { makeIdle } from "./idle.ts";
import { pulse } from "./pulse.ts";
import type { Stalls } from "./stalls.ts";

/** Все пороги здесь.
 *  window и enough: за три последние минуты просмотра экран прождал сеть полминуты. Из 19 вечеров с остановками за шесть
 *  часов 29 декабря 2026 столько набрал один, и связь там правда была плохая: 181 секунда ожидания за пять минут.
 *  neighbor: сколько секунд за это же время ждали в другом вечере, чтобы считать его пострадавшим.
 *  crowd: такая доля остальных вечеров стоит, значит, дело в нас. Просто «двое» не годится: плохой интернет хоть у кого-то
 *  есть всегда, и в большую ночь такие дома глушили бы друг друга
 *  shown: столько мс плашка на экране, хватит оторваться от стола и прочитать две строки.
 *  rest и most: совет либо помог, либо помочь нечем, и дальше это уже ворчание. evening: комната живёт трое суток,
 *  а вечер это полсуток, завтра можно подсказать снова */
export const WEAK = {
  window: 3 * MINUTE,
  enough: 30,
  neighbor: 10,
  crowd: 0.1,
  shown: 15_000,
  rest: 30 * MINUTE,
  most: 2,
  evening: 12 * HOUR,
};

/** Две строки плашки. Наверняка мы не знаем, поэтому «похоже» */
export const WORDS: Record<Kind, string> = {
  tv: "Друзья, похоже, спотыкается интернет, а не я! Роутер бы поближе к телевизору, а закачки на паузу",
  pc: "Похоже, спотыкается интернет, а не я! Сядьте поближе к роутеру или остановите закачки",
  phone: "Похоже, спотыкается интернет, а не я! Включите Wi-Fi вместо мобильного или подойдите к роутеру",
};

const look = makeIdle(pulse);
/** Клипы стоят сразу у нескольких вечеров: дело, похоже, в нас, и валить на интернет зрителя нечестно */
const ours = () => look(0, "").level !== null;

/** Сравниваем с другими вечерами, не с экранами. Минутная статистика может ещё не видеть общий сбой. Отдаёт тех, кому о
 *  связи не говорим, и сбрасывает их счёт. Перебирает все вечера, поэтому зовём раз в секунду и перед самой подсказкой, а не
 *  на каждый отчёт: в общий сбой отчётов больше всего, и сервер лёг бы от одного этого счёта */
export function compare(rooms: Stalls[], busy = ours()) {
  const others = rooms.length - 1;
  const slow = new Set(rooms.filter((s) => s.waitedRecently(WEAK.window, WEAK.neighbor)));
  const common = new Set<Stalls>();
  for (const room of rooms) {
    const n = slow.size - Number(slow.has(room));
    const many = (n >= 2 && n >= others * WEAK.crowd) || (n > 0 && n * 2 >= others);
    if (!busy && !many) continue;
    room.forget();
    common.add(room);
  }
  return common;
}

type Who = { screen?: string; kind: Kind; demo?: boolean; robot?: boolean };

/** Один вечер */
export class Weak {
  private live = { screen: "", till: 0 };
  constructor(
    /** Когда уже подсказывали. Лежит в файле вечера: выкладка посреди вечера счёт не обнуляет */
    public told: number[] = [],
    private clock: () => number = Date.now,
    private busy = ours,
  ) {}

  /** Этот экран долго ждал сеть. true: подсказываем */
  offer({ screen = "", demo, robot }: Who) {
    const now = this.clock();
    const told = this.told.filter((at) => at > now - WEAK.evening);
    if (demo || robot || told.length >= WEAK.most || told.some((at) => at > now - WEAK.rest) || this.busy())
      return false;
    this.told = [...told, now];
    this.live = { screen, till: now + WEAK.shown };
    pulse.count("halt:hint");
    return true;
  }
  /** Что сказать этому экрану сейчас */
  words = ({ screen = "", kind }: Who) =>
    this.clock() < this.live.till && this.live.screen === screen ? WORDS[kind] : undefined;
  /** Время вышло или подсказали зря (now), пора убрать. Говорит об этом один раз */
  over(now = false) {
    if (!this.live.till || (!now && this.clock() < this.live.till)) return false;
    this.live.till = 0;
    return true;
  }
}
