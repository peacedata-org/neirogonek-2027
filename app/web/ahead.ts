import type { Line, View } from "../shared.ts";
import { complain } from "./fail.ts";

type Song = View["song"];
type Ready = { url: string; lines: Line[] };
/** Больше на слабом телевизоре не держим: обычный клип весит 17 МБ, самые длинные до 110 */
const ROOM = 120e6;
/** Место, которое заняла запись к полуночи */
let taken = 0;
export const reserve = (bytes: number) => (taken = bytes);

/** Запас на случай обрыва интернета: два следующих клипа целиком, вместе со словами. */
const kept = new Map<string, Ready & { size: number }>();
let busy: { clip: string; url: string; stop: AbortController } | null = null;
let rest = 0;
/** Эти клипы в запас не влезли, пойдут из сети */
const huge = new Set<string>();

/** Версии файлов с сервера. Клип заменили: адрес другой, и старая копия из памяти браузера не встретится с новыми словами */
const versions: Record<string, string> = {};
export function note(list: ({ clip: string; v?: string } | null | undefined)[]) {
  for (const x of list) if (x && x.v) versions[x.clip] = x.v;
}
export const address = (clip: string, path = `/clip/${clip}`) =>
  versions[clip] ? `${path}?v=${versions[clip]}` : path;

/** Зеркало: те же клипы на другой машине. Называет его сервер, когда гостей много, но дойдёт до него не каждый провайдер.
 *  Поэтому сначала тихо берём кусок клипа сами, и только потом верим. Подвело хоть раз: до закрытия страницы его не трогаем */
let mirror: View["mirror"];
/** Какое зеркало пробовали последним и годится ли оно */
let tried = "";
let good = false;
/** Столько байт пробуем: некоторые провайдеры пропускают первые килобайты, а потом связь замирает */
const PIECE = 200_000;

/** Что про зеркало говорит сервер. Пусто: его нет */
export function guide(to: View["mirror"]) {
  mirror = to;
  // Зеркало пропало, пока с него качали в запас: начинаем заново с главного сервера
  if (busy && foreign(busy.url) && busy.url !== nearest(busy.clip)) busy.stop.abort();
  if (!to || !to.clips[0] || tried === to.host) return;
  good = false;
  tried = to.host;
  void taste(to.host, to.clips[0]);
}
async function taste(host: string, clip: string) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 6000);
  let size = 0;
  try {
    const headers = { Range: `bytes=0-${PIECE - 1}` };
    const r = await fetch(host + address(clip), { headers, cache: "no-store", signal: stop.signal });
    if (r.status === 206) size = (await r.arrayBuffer()).byteLength;
  } catch {
    // не дошли: ничего и не меняется
  }
  clearTimeout(timer);
  stop.abort();
  if (tried !== host) return;
  good = size === PIECE;
  if (!good) complain("mirror is out of reach", "", "clip");
}
const foreign = (url: string) => /^https?:/.test(url) && url.indexOf(`${location.origin}/`) !== 0;
/** Откуда брать песню эфира: с зеркала, если оно проверено и песня там есть, иначе с главного сервера */
export const nearest = (clip: string) =>
  (good && mirror && mirror.host === tried && mirror.clips.includes(clip) ? tried : "") + address(clip);
/** Клип не пошёл. true: он был с зеркала, теперь его стоит открыть заново, уже с главного сервера */
export function leave(url: string) {
  if (!foreign(url)) return false;
  if (good && url.indexOf(`${tried}/`) === 0) {
    good = false;
    complain("mirror let us down", "", "clip");
  }
  if (busy && foreign(busy.url)) busy.stop.abort();
  return true;
}
/** Просит у главного сервера два байта того же клипа. Его ответ или 0, если связи нет: тогда песня ни при чём */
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

export const ready = (clip: string): Ready | undefined => kept.get(clip);

export async function lyrics(song: Song): Promise<Line[]> {
  if (!song.words) return [];
  const r = await fetch(`/words/${song.clip}`).catch(() => null);
  const words = r && r.ok ? ((await r.json()) as { status: string; lines?: Line[] }) : null;
  return words && words.status !== "none" ? words.lines || [] : [];
}

/** Запись не открылась: забываем, следующая попытка пойдёт из сети. */
export function forget(clip: string) {
  const x = kept.get(clip);
  if (x) URL.revokeObjectURL(x.url);
  kept.delete(clip);
}

/** Убирает лишнее и, если `calm`, докачивает недостающее, по одному клипу за раз. */
export function stock(playing: string[], next: Song[], calm: boolean) {
  const want = next.slice(0, 2).filter((s) => !playing.includes(s.clip));
  const needed = (clip: string) => want.some((s) => s.clip === clip);
  kept.forEach((_, clip) => playing.includes(clip) || needed(clip) || forget(clip));
  if (busy && !needed(busy.clip)) busy.stop.abort();
  const song = want.filter((s) => !kept.has(s.clip) && !huge.has(s.clip))[0];
  if (song && calm && !busy && Date.now() > rest) void fetchClip(song, playing);
}

async function fetchClip(song: Song, playing: string[]) {
  const { clip } = song;
  const stop = new AbortController();
  const url = nearest(clip);
  busy = { clip, url, stop };
  try {
    const r = await fetch(url, { signal: stop.signal });
    if (!r.ok) throw new Error(String(r.status));
    let size = Number(r.headers.get("content-length"));
    kept.forEach((x, k) => playing.includes(k) || (size += x.size));
    if (size > ROOM - taken) {
      if (size > ROOM || !taken) huge.add(clip);
      else rest = Date.now() + 60_000;
      return stop.abort();
    }
    const [blob, lines] = await Promise.all([r.blob(), lyrics(song)]);
    if (!stop.signal.aborted) kept.set(clip, { url: URL.createObjectURL(blob), lines, size: blob.size });
  } catch {
    rest = Date.now() + 5000; // сеть пропала или очередь сменилась
    if (stop.signal.aborted) rest = 0;
    // Главный сервер отвечает, значит дело не в связи: берём у него, и сразу
    else if (foreign(url) && (await reach(clip)) && leave(url)) rest = 0;
  } finally {
    busy = null;
  }
}
