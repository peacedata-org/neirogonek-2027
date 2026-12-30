/** Начала следующих песен, по мегабайту: у обычного клипа это больше десяти секунд. Листнули, и Chrome берёт начало из
 *  своего кэша, а у сервера просит продолжение. Готовым клипом начало не считаем: без связи песню с ним не сыграть.
 *  Firefox и Safari начало из кэша плееру не отдают, им это был бы лишний трафик */

/** Столько просим у каждого клипа */
export const HEAD = "bytes=0-999999";
/** Столько секунд впереди у песни, которая играет: канал можно занять */
const ENOUGH = 15;
/** А меньше стольких, и он нужен ей самой: закачку бросаем */
const LOW = 5;
/** Начало едет дольше: связь слабая, до следующей песни его не трогаем */
const LATE = 10_000;

/** Адреса, начала которых уже в кэше */
const here = new Set<string>();
/** А с этими не вышло. Забываем вместе с песней */
const failed = new Set<string>();
let song = 0;
let busy: { url: string; stop: AbortController } | null = null;

export const has = (url: string) => here.has(url);
export const cut = () => busy && busy.stop.abort();

/** Сколько секунд впереди у песни. Играет из запаса или догружена до конца: сеть ей уже не нужна */
export function lead({ src, buffered, currentTime: at, duration }: HTMLMediaElement) {
  if (/^blob:/.test(src)) return Infinity;
  for (let i = 0; i < buffered.length; i++) {
    const end = buffered.end(i);
    if (buffered.start(i) <= at + 0.5 && end >= at) return end >= duration - 0.5 ? Infinity : end - at;
  }
  return 0;
}

/** Раз в секунду. want: чьи начала нужны, по порядку очереди. n: номер песни, left: сколько у неё впереди. may: можно ли
 *  начинать новое. true: начало едет, целым клипам подождать. На слабой связи до начал не дойдёт, и целые их не ждут */
export function step(want: string[], n: number, left: number, may: boolean) {
  if (song !== n) failed.clear();
  song = n;
  if (busy && (left < LOW || !want.includes(busy.url))) cut();
  const url = want.filter((x) => !here.has(x) && !failed.has(x))[0];
  if (url && may && !busy && left >= ENOUGH) void take(url);
  return !!busy;
}

/** Песню переключили, а её начала нет. Прежняя ещё стихает: берём, сколько успеем, остальное плеер попросит сам */
export function hurry(url: string) {
  if (busy && busy.url === url) return;
  cut();
  if (!here.has(url) && !failed.has(url)) void take(url);
}

async function take(url: string) {
  const stop = new AbortController();
  busy = { url, stop };
  const timer = setTimeout(() => {
    failed.add(url);
    stop.abort();
  }, LATE);
  try {
    const r = await fetch(url, { headers: { Range: HEAD }, signal: stop.signal });
    // Без ETag Chrome начало плееру не отдаст: так приходят клипы гостей по ссылке. Зеркало ETag шлёт, но страница с
    // чужого адреса его не видит
    if (r.status !== 206 || (r.type !== "cors" && !r.headers.get("etag"))) throw new Error("no use");
    await r.arrayBuffer();
    here.add(url);
  } catch {
    if (!stop.signal.aborted) failed.add(url);
  } finally {
    clearTimeout(timer);
    stop.abort(); // ответ не подошёл: остальное не нужно
    if (busy && busy.stop === stop) busy = null; // а то уже едет следующее
  }
}
