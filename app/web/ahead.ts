import type { Line, View } from "../shared.ts";

type Song = View["song"];
type Ready = { url: string; lines: Line[] };
/** Больше на слабом телевизоре не держим: обычный клип весит 17 МБ, самые длинные до 110 */
const ROOM = 120e6;
/** Место, которое заняла запись к полуночи */
let taken = 0;
export const reserve = (bytes: number) => (taken = bytes);

/** Запас на случай обрыва интернета: два следующих клипа целиком, вместе со словами. */
const kept = new Map<string, Ready & { size: number }>();
let busy: { clip: string; stop: AbortController } | null = null;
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
  busy = { clip, stop };
  try {
    const r = await fetch(address(clip), { signal: stop.signal });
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
  } finally {
    busy = null;
  }
}
