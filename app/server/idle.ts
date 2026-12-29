/** Простой: сколько клип стоял, хотя ему пора идти. Складываем оба вида, зрителю всё равно, какой из них: клипа ждали
 *  между песнями (web/gap.ts) или он встал посреди песни (stalls.ts). По доле простоя решаем, пора ли будить хозяина.
 *  Счётчики с меткой страницы: halt:sec секунды, halt:min минуты, когда на экране смотрели клип, halt:stop клип встал
 *  посреди песни, halt:first встал самый первый клип на странице. halt:eve:ОТПЕЧАТОК:МЕТКА секунды одного вечера, живут
 *  только в минутах. halt:hint сколько раз сказали зрителю, что у него, похоже, слабая связь (weak.ts) */
import { dateOf, dayOf, HOUR, MINUTE } from "../day.ts";
import { MOSCOW } from "../shared.ts";
import { type Pulse, pulse, type Row, shortRoom, SPAN } from "./pulse.ts";

/** Когда зрителям правда плохо. Все пороги здесь.
 *  BAD: из ста минут клип стоит восемь, то есть секунд семнадцать на каждую песню. 28 декабря 2026 было пять остановок на
 *  сто минут, при десятке секунд на каждую это один процент. Дома с плохим Wi-Fi стоят и по десять-сорок минут из ста, но
 *  их мало: в прикидке, где такой каждый двадцатый, порог в 5% зря будил бы раз в пару дней, а 8% почти никогда.
 *  Живых чисел простоя пока сутки не наберётся. Поправить по «Простою» в разделе «Сервер» на /admin: порог держим раза
 *  в три выше обычного вечернего часа.
 *  CALM: пока выше, беда ещё не прошла. Ниже BAD с запасом, чтобы «Наладилось» пришло один раз.
 *  HOMES и EACH: стояли хотя бы в трёх вечерах, в каждом не меньше двадцати секунд. Самый плохой вечер в долю не берём:
 *  один телевизор за двумя стенами от роутера никого не будит.
 *  WINDOW и FRESH: смотрим десять последних минут и пять. Тревога, только если плохо и там, и там: началась не одной
 *  минутой и ещё не кончилась. Прошла, когда хорошо и там, и там */
const BAD = 0.08;
const CALM = 0.03;
const HOMES = 3;
const EACH = 20;
const WINDOW = 10 * MINUTE;
const FRESH = 5 * MINUTE;
/** Так далеко назад ищем начало беды */
const BACK = 3 * HOUR;
/** Столько после выкладки думаем на неё */
const NEW = HOUR;

type Who = { demo?: boolean; robot?: boolean; mark?: string };
/** Клип в этом вечере простоял ещё столько секунд */
export function stood(room: string, who: Who, seconds: number, to = pulse) {
  const mark = to.own(who.mark);
  to.count(`halt:sec:${mark}`, seconds);
  to.brief(`halt:eve:${shortRoom(room)}:${mark}`, seconds);
}
/** В этом вечере ещё столько минут смотрели клипы. Меню, игры и передачи сюда не входят: простоя там тоже не считаем */
export const watched = (who: Who, minutes = 1, to = pulse) => to.count(`halt:min:${to.own(who.mark)}`, minutes);

/** level: bad это тревога, warn: пора взглянуть или беда ещё не прошла. share: доля простоя, homes: в скольких вечерах
 *  стояли, of: сколько вечеров шло. since: когда началось. where: с какой версии страницы */
export type Idle = {
  level: "bad" | "warn" | null;
  share: number;
  homes: number;
  of: number;
  since: number;
  where: string;
};
export const CALMLY: Idle = { level: null, share: 0, homes: 0, of: 0, since: 0, where: "" };

/** started: когда запустили сервер, version: его версия */
export function idle(pulse: Pulse, now: number, started = 0, version = ""): Idle {
  const rows = pulse.read(SPAN.minute, now - WINDOW, ["halt:eve:", "halt:min:"]);
  const spent = (since: number) => {
    const eves = new Map<string, number>();
    const rooms = new Map<number, number>();
    let seen = 0;
    for (const r of rows) {
      if (r.at < now - since) continue;
      const eve = /^halt:eve:(\w+):/.exec(r.name)?.[1];
      if (eve) {
        eves.set(eve, (eves.get(eve) ?? 0) + r.sum);
        continue;
      }
      seen += r.sum * 60;
      rooms.set(r.at, (rooms.get(r.at) ?? 0) + r.sum); // за минуту вечер смотрят не дольше минуты
    }
    const list = [...eves.values()];
    const all = list.reduce((a, b) => a + b, 0);
    const part = (s: number) => (seen ? Math.min(1, s / seen) : 0);
    return {
      share: part(all),
      others: part(all - Math.max(0, ...list)),
      homes: list.filter((s) => s >= EACH).length,
      of: Math.round(Math.max(0, ...rooms.values())),
    };
  };
  const [long, short] = [spent(WINDOW), spent(FRESH)];
  const { share, homes } = long;
  const bad = homes >= HOMES && Math.min(long.others, short.others) >= BAD;
  const near = homes >= HOMES - 1 && Math.max(long.others, short.others) >= CALM;
  if (!bad && !near) return CALMLY;
  const { since, first } = began(pulse, now);
  return {
    level: bad ? "bad" : "warn",
    share,
    homes,
    of: Math.max(long.of, homes),
    since,
    where: whence(pulse, rows, since, first, started, version),
  };
}

/** Когда началось: минута, с которой до сих пор набралось больше всего простоя сверх обычного. first: с какой минуты
 *  вообще есть числа */
function began(pulse: Pulse, now: number) {
  const over = new Map<number, number>();
  for (const r of pulse.read(SPAN.minute, now - BACK, ["halt:sec:", "halt:min:"]))
    over.set(r.at, (over.get(r.at) ?? 0) + (r.name.startsWith("halt:sec:") ? r.sum : -r.sum * 60 * CALM));
  let [sum, most, at, first] = [0, 0, now, now];
  for (const [t, x] of [...over].sort(([a], [b]) => b - a)) {
    if ((sum += x) > most) [most, at] = [sum, t];
    first = t;
  }
  return { since: at, first };
}

const clock = (at: number, now: number) => {
  const time = new Date(at + MOSCOW * MINUTE).toISOString().slice(11, 16);
  return dayOf(at) === dayOf(now) ? time : `${dateOf(dayOf(at)).split("-").reverse().slice(0, 2).join(".")} ${time}`;
};
/** Словами: на какой версии страницы началось и не выкладка ли виновата */
function whence(pulse: Pulse, rows: Row[], since: number, first: number, started: number, version: string) {
  const by = new Map<string, number>();
  for (const { name, sum } of rows) {
    const mark = /^halt:eve:\w+:(\w+)$/.exec(name)?.[1];
    if (mark) by.set(mark, (by.get(mark) ?? 0) + sum);
  }
  const [[mark, most] = ["", 0], ...rest] = [...by].sort(([, a], [, b]) => b - a);
  const page = pulse.pages().get(mark);
  const short = (x: string) => x.split(" ")[0]!;
  /** Сколько минут прошло от выкладки до беды. null: она ни при чём */
  const after = (at: number) =>
    since > at - 2 * MINUTE && since < at + NEW ? Math.max(0, Math.round((since - at) / MINUTE)) : null;
  const about = () => {
    if (!page) return "Версия страницы неизвестна: её открыли до прошлых выкладок";
    const name = `Версия страницы ${short(page.version)}`;
    if (since - first < FRESH)
      return `${name}. Сравнить не с чем: до этого никто не смотрел или простой ещё не считали`;
    const minutes = after(page.last);
    if (minutes === null) return `${name}, она работает с ${clock(page.last, since)}: похоже, дело не в ней`;
    const soon = `${name}, началось ${minutes ? `через ${minutes} мин после` : "сразу после"} её выкладки`;
    const old = rest.reduce((s, [, x]) => s + x, 0) > most / 2;
    return old ? `${soon}, но стоит и на прежних: похоже, дело не в ней` : `${soon}: похоже, дело в ней`;
  };
  const out = [about()];
  if (after(started) !== null && short(version) !== short(page?.version ?? ""))
    out.push(`Сервер перезапустили в ${clock(started, since)}, версия ${short(version)}`);
  return out.join(". ");
}
/** Чтобы не считать на каждый запрос: страница хозяина спрашивает раз в секунду */
export function makeIdle(pulse: Pulse, clock = Date.now) {
  let last = { at: -Infinity, idle: CALMLY };
  return (started: number, version: string) => {
    const now = clock();
    if (now - last.at >= 5000 || now < last.at) last = { at: now, idle: idle(pulse, now, started, version) };
    return last.idle;
  };
}
