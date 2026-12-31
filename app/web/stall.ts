/** Клип не открылся или встал: почему и виновата ли связь. В причине только то, что сказал сам браузер, без номеров и адресов.
 *  Номер клипа идёт рядом: песню по нему называет сервер, и только свою */
import { complain } from "./fail.ts";

/** Через сколько секунд пробуем снова. Дальше раз в минуту */
export const WAITS = [5, 10, 20, 40, 60];
const CODES = ["NONE", "ABORTED", "NETWORK", "DECODE", "SOURCE"];
/** Когда страница последний раз вернулась на экран */
let back = 0;
document.addEventListener("visibilitychange", () => document.hidden || (back = Date.now()));

/** Наши клипы это H.264 и AAC. Браузер без них не покажет ни одного */
export const able = (video: HTMLMediaElement) => !!video.canPlayType('video/mp4; codecs="avc1.4d401e, mp4a.40.2"');

/** Стоит ли клип, хотя пора играть. Зовём раз в полсекунды и считаем свои взгляды, а не часы: телевизор задумался, и это ещё
 *  не остановка. Едет медленно, но едет: не стоит. still: сколько секунд стоит. goes: сдвинулся, а не ищет место перемотки */
export function makeStill() {
  let still = 0;
  let at = 0;
  let src = "";
  return (player: HTMLMediaElement, due: boolean) => {
    const same = player.src === src;
    const goes = same && !player.seeking && player.currentTime !== at;
    still = due && same && !goes ? still + 0.5 : 0;
    at = player.currentTime;
    src = player.src;
    return { still, goes };
  };
}

/** Клип стоит, потому что впереди пусто, то есть ждёт сеть. Данные есть, а он не играет: задумался сам телевизор. После
 *  перемотки пусто и на хорошей связи, а клип с ошибкой уже ничего не ждёт: их не считаем */
export function empty({ buffered, currentTime: at, duration, seeking, error, readyState }: HTMLMediaElement) {
  if (seeking || error) return false;
  // Chrome бывает ждёт с 2,5 с впереди. При большом запасе readyState падает и от медленного декодера.
  const ahead = readyState < 3 ? 5 : 1;
  for (let i = 0; i < buffered.length; i++)
    // Первый кадр бывает не в самом нуле, а у конца песни секунды впереди уже нет
    if (buffered.start(i) <= at + 0.5 && buffered.end(i) >= Math.min(at + ahead, duration - 0.2)) return false;
  return true;
}

/** Сколько секунд тишины терпим, прежде чем просить клип заново. Не помогло: в следующий раз ждём дольше */
export const NUDGE = [20, 40, 60];
/** Заголовка клипа ещё нет: терпим во столько раз дольше. Safari о том, что он едет, молчит, и тишина тут не доказана */
const BLIND = 3;
/** Ответ с клипом замолчал, а связь не закрылась: браузер ждёт его без конца, и ошибки нет. Так 30 декабря 2026 вечер простоял
 *  27 минут. true: пора просить клип заново. Зовём раз в полсекунды. waits: клип стоит, а впереди пусто, fed: с прошлого
 *  взгляда что-то приехало, goes: клип сдвинулся, blind: заголовка ещё нет. Едет хоть по капле: не трогаем, начатое
 *  пропало бы. Вслепую сроки растут без предела: сколько бы заголовок ни ехал, однажды он успеет */
export function makeNudge() {
  let quiet = 0;
  let tries = 0;
  return (waits: boolean, fed: boolean, goes: boolean, blind = false) => {
    if (goes) tries = 0;
    quiet = waits && !fed ? quiet + 0.5 : 0;
    const patience = blind ? NUDGE[0]! * BLIND * 2 ** tries : NUDGE[Math.min(tries, NUDGE.length - 1)]!;
    if (quiet < patience) return false;
    quiet = 0;
    tries++;
    return true;
  };
}

/** Сколько секунд клип должен простоять, чтобы мы забрали его в обход. Не вышло: следующий раз нескоро, канал, похоже, узкий */
export const DETOURS = [15, 120, 300];
/** Клип едет по капле, и makeNudge его не трогает, а играть нечего: так 30 декабря 2026 вечер дважды простоял по 27 минут.
 *  true: пора забирать его в обход (detour в ahead.ts). Зовём раз в полсекунды. waits: клип стоит, а впереди пусто.
 *  Капля то и дело двигает клип. Раньше счёт от этого начинался с нуля. 31 декабря 2026 телевизор 17 минут стоял по 50 секунд
 *  из 60, а записи об обходе от него нет. Поэтому, пока клип идёт, счёт только убывает, вдвое медленнее, чем растёт */
export function makeDetour() {
  let still = 0;
  let tries = 0;
  return (waits: boolean) => {
    still = waits ? still + 0.5 : Math.max(0, still - 0.25);
    if (still < DETOURS[Math.min(tries, DETOURS.length - 1)]!) return false;
    still = 0;
    tries++;
    return true;
  };
}

/** Chrome называет пакет, на котором споткнулся декодер, но длинно: до размера журнал не дочитывал, а секунду прятал. По ним
 *  видно, что виновато. Первый пакет после перемотки, и со свежей закачкой он же: сам декодер. Каждый раз другой: байты */
export const brief = (message: string) =>
  message.replace(
    /Failed to send (\w+) packet for decoding: \{timestamp=(-?\d+)\D+\d+ size=(\d+).*/,
    (_, kind: string, at: string, size: string) => `${kind} packet at ${(Number(at) / 1e6).toFixed(2)} s, size ${size}`,
  );

/** Что сказал браузер. Звать сразу: после новой попытки ответ другой */
export function cause(video: HTMLMediaElement) {
  const { code = 0, message = "" } = video.error || {};
  const words = [CODES[code] || CODES[0], video.src.startsWith("blob:") ? "blob" : "address"];
  words.push(`net ${video.networkState}`, `ready ${video.readyState}`);
  if (document.hidden) words.push("hidden");
  else if (Date.now() - back < 15_000) words.push("just back");
  if (!navigator.onLine) words.push("offline");
  if (!able(video)) words.push("no codec");
  // У Chrome и WebKit тут причина словами, у старых телевизоров пусто
  return `${words.join(", ")}${message ? ` (${brief(message).slice(0, 120)})` : ""}`;
}
export const tell = (what: string, clip?: string, sec?: number) => complain(what, "", "clip", clip, sec);
