/** Клип не открылся или встал: почему и виновата ли связь. В причине только то, что сказал сам браузер, без номеров и адресов.
 *  Номер клипа идёт рядом: песню по нему называет сервер, и только свою */
import { address } from "./ahead.ts";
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
  return `${words.join(", ")}${message ? ` (${message.slice(0, 120)})` : ""}`;
}
/** Просит у сервера два байта того же клипа. Ответ сервера или 0, если связи нет: тогда песня ни при чём */
export async function reach(clip: string) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 4000);
  const r = await fetch(address(clip), {
    headers: { Range: "bytes=0-1" },
    cache: "no-store",
    signal: stop.signal,
  }).catch(() => null);
  clearTimeout(timer);
  stop.abort(); // сервер, который не понял про два байта, прислал бы клип целиком
  return r ? r.status : 0;
}
export const tell = (what: string, clip?: string, sec?: number) => complain(what, "", "clip", clip, sec);
