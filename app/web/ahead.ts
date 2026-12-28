import type { Line, View } from "../shared.ts";
import { complain } from "./fail.ts";

type Song = View["song"];
/** Нет lines: слова не дошли, спросим ещё раз, когда песня откроется */
type Ready = { url: string; lines: Line[] | null };
/** Клип из запаса, который прежняя страница отдаёт новой. Сам файл остаётся у браузера, копии нет */
export type Stocked = { clip: string; blob: Blob; lines: Line[] | null };
/** Больше на слабом телевизоре не держим: обычный клип весит 17 МБ, самые длинные до 110 */
const ROOM = 120e6;
/** Место, которое заняла запись к полуночи */
let taken = 0;
export const reserve = (bytes: number) => (taken = bytes);

/** Запас на случай обрыва интернета: два следующих клипа целиком, вместе со словами. */
const kept = new Map<string, Ready & { blob: Blob }>();
/** Страница уходит из эфира: больше ничего не качаем и не держим */
let over = false;
let busy: { clip: string; url: string; stop: AbortController } | null = null;
let rest = 0;
/** Эти клипы в запас не влезли, пойдут из сети */
const huge = new Set<string>();
/** Сервер клип отдаёт, а в запас не ложится ни байта. На Android запас лежит на диске, места ему отведено 6% раздела, и
 *  отпущенные клипы освобождают его не сразу, а после сборки мусора. Ждём всё дольше, но не больше двух минут. Секунды */
const PAUSES = [5, 5, 5, 30, 60, 120];
let slips = 0;
/** Сколько раз подряд */
let row = 0;
function slip(url: string) {
  // Целиком клип каждый раз едет с нуля, и быстрых попыток у него одна
  if (solid.has(url)) row = Math.max(row, 3);
  rest = Date.now() + PAUSES[Math.min(row, PAUSES.length - 1)]! * 1000;
  slips++;
  row++;
}
/** Что с запасом и сколько места на диске занял и может занять сайт, для журнала. Сам запас браузер в занятое не считает,
 *  но по пределу видно, велик ли диск. Не сказал: нули. Слова всегда одни и те же, по ним журнал узнаёт ту же беду */
export async function stocked() {
  let size = 0;
  kept.forEach((x) => (size += x.blob.size));
  const mb = (bytes = 0) => Math.round(bytes / 1e6);
  const shelf = `stock ${kept.size} clips, ${mb(size)} MB, slipped ${slips}`;
  // На старых телевизорах и без https этого нет
  const { storage } = navigator as { storage?: Partial<StorageManager> };
  const asked = storage && storage.estimate ? storage.estimate().catch(() => null) : null;
  const disk = await Promise.race([asked, new Promise<null>((ok) => setTimeout(() => ok(null), 1000))]);
  return `${shelf}, disk ${mb(disk?.usage)} of ${mb(disk?.quota)} MB`;
}

/** Закачка однажды сорвалась: дальше берём клипы кусками, и пропадает только последний кусок, а не весь клип.
 *  Обрыв связи и полный диск страница не различит: в обоих случаях клип срывается посередине, а сервер на связи. Зато
 *  после обрыва куски прибавляются, а на полный диск не лёг бы ни один */
let frail = false;
/** Эти адреса кусками не взять: сервер их не отдаёт, прислал не тот или не сказал, от какого они файла. Берём целиком */
const solid = new Set<string>();
/** Байт в куске. На 1 Мбит/с, пополам с клипом, который играет, это секунд пятнадцать */
const STEP = 1e6;
/** Клип, который берём кусками: что уже здесь. Следующая попытка продолжит отсюда */
type Part = { clip: string; url: string; mark: string; size: number; got: number; blobs: Blob[] };
let part: Part | null = null;
type Load = { size: number; take: () => Promise<Blob> };
async function whole(url: string, signal: AbortSignal): Promise<Load> {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(String(r.status));
  return { size: Number(r.headers.get("content-length")), take: () => r.blob() };
}
async function pieces(clip: string, url: string, signal: AbortSignal): Promise<Load> {
  const p = part || (part = { clip, url, mark: "", size: 0, got: 0, blobs: [] });
  const ask = async () => {
    const r = await fetch(url, { headers: { Range: `bytes=${p.got}-${p.got + STEP - 1}` }, signal });
    // Временная ошибка сервера ничего не говорит о файле: уже взятое пригодится
    if (r.status >= 500) throw new Error(`piece ${r.status}`);
    const [, from, to, size] = (/^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers.get("content-range") || "") || []).map(
      Number,
    );
    const mark = r.headers.get("etag");
    // Склеить куски разных файлов хуже любой паузы. Файл заменили: начинаем заново
    const next = r.status === 206 && from === p.got && to! >= from && to! < size!;
    if (!next || !mark || (p.mark && (p.mark !== mark || p.size !== size))) {
      part = null;
      if (!next || !mark) solid.add(url);
      throw new Error(`piece ${r.status}`);
    }
    Object.assign(p, { size, mark });
    return { r, bytes: to! - from + 1 };
  };
  let first: Awaited<ReturnType<typeof ask>> | null = await ask();
  const take = async () => {
    for (; p.got < p.size; first = null) {
      const { r, bytes } = first || (await ask());
      const blob = await r.blob();
      if (blob.size !== bytes) {
        part = null;
        solid.add(url);
        throw new Error("wrong piece");
      }
      p.blobs.push(blob);
      p.got += blob.size;
      row = 0;
    }
    part = null;
    return new Blob(p.blobs, { type: "video/mp4" });
  };
  return { size: p.size, take };
}

/** Версии файлов с сервера. Клип заменили: адрес другой, и старая копия из памяти браузера не встретится с новыми словами */
const versions: Record<string, string> = {};
export function note(list: ({ clip: string; v?: string } | null | undefined)[]) {
  for (const x of list) if (x && x.v) versions[x.clip] = x.v;
}
export function address(clip: string, path = `/clip/${clip}`) {
  const query = [versions[clip] && `v=${versions[clip]}`, skewed && "skew=1"].filter(Boolean).join("&");
  return query ? `${path}?${query}` : path;
}

/** Браузер, который сам пересылает запросы страницы (Яндекс Браузер lite на телевизорах), берёт кусок клипа не с того
 *  места: просим с байта N, а WebView отсчитывает начало ещё раз и отдаёт то, что лежит с 2N. Первый запрос идёт с нуля и
 *  цел, а перемотка приводит в мусор, и клип падает. Такому браузеру сервер по адресу со skew=1 шлёт тело с нуля
 *  (ranged в server/index.ts): лишнее он отрежет сам, и всё встанет на место */
let skewed = false;
let asking: Promise<void> | null = null;
/** Этот клип лежит рядом с кодом и есть всегда. Байты с 4-го по 7-й у любого mp4 одни и те же */
const SAMPLE = "/clip/toon.ask";
async function sample(url: string) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 3000);
  try {
    const r = await fetch(url, { headers: { Range: "bytes=4-7" }, cache: "no-store", signal: stop.signal });
    return r.status === 206 ? await r.text() : "";
  } catch {
    return ""; // нет связи или больной браузер отказал: различит второй запрос
  } finally {
    clearTimeout(timer);
  }
}
/** Верно ли браузер берёт куски. Здоровому по ошибке skew=1 не достанется: у него там вышло бы восемь байт вместо четырёх.
 *  Не дозвонились: спросим в следующий раз */
export function weigh() {
  const ask = async () => {
    if ((await sample(SAMPLE)) === "ftyp") return;
    skewed = (await sample(`${SAMPLE}?skew=1`)) === "ftyp";
    if (skewed) complain("clip parts are shifted", "", "clip");
    else asking = null;
  };
  return asking || (asking = ask());
}
/** Клип открыт по обычному адресу, а этому браузеру нужен особый */
export const bent = (url: string) => skewed && !/^blob:|\/tune\/|[?&]skew=1/.test(url);

/** Зеркала: те же клипы на других машинах. Называет их сервер, когда гостей много, но дойдёт до них не каждый провайдер.
 *  Поэтому сначала тихо берём кусок клипа сами, и только потом верим. Подвело: не трогаем, пока сервер не скажет, что оно
 *  пропадало и вернулось, это видно по since */
let mirrors: NonNullable<View["mirrors"]> = [];
const known: Record<string, { since: number; good: boolean }> = {};
/** Столько байт пробуем: некоторые провайдеры пропускают первые килобайты, а потом связь замирает */
const PIECE = 200_000;

/** Что про зеркала говорит сервер. Пусто: их нет */
export function guide(to: View["mirrors"]) {
  mirrors = to || [];
  // Зеркало пропало, пока с него качали в запас: начинаем заново. Песню отдали другому, а это живо: пусть докачает
  const from = busy && foreign(busy.url) ? busy.url : "";
  if (busy && from && !mirrors.some((m) => from.indexOf(`${m.host}/`) === 0)) busy.stop.abort();
  for (const { host, since, clips } of mirrors) {
    if (!clips.length) continue; // этому вечеру оно сейчас ни к чему
    const was = known[host];
    if (was && (was.good || was.since === since)) was.since = since;
    else {
      known[host] = { since, good: false };
      // Новое зеркало все экраны видят в один миг: пробуют его вразнобой. Только что открытому ждать некогда, ему скоро играть
      setTimeout(() => void taste(host), performance.now() < 60_000 ? 0 : Math.random() * 60_000);
    }
  }
}
const holder = (clip: string) => mirrors.filter((m) => m.clips.includes(clip))[0];
async function taste(host: string) {
  const it = known[host];
  const m = mirrors.filter((x) => x.host === host)[0];
  // Пока ждали очереди, зеркало убрали или песен вечера на нём не осталось. Появятся: начнём сначала
  if (!it || !m || !m.clips[0]) return void delete known[host];
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 6000);
  let size = 0;
  try {
    const headers = { Range: `bytes=0-${PIECE - 1}` };
    const r = await fetch(host + address(m.clips[0]), { headers, cache: "no-store", signal: stop.signal });
    if (r.status === 206) size = (await r.arrayBuffer()).byteLength;
  } catch {
    // не дошли: ничего и не меняется
  }
  clearTimeout(timer);
  stop.abort();
  it.good = size === PIECE;
  if (!it.good) complain("mirror is out of reach", "", "clip");
}
const foreign = (url: string) => /^https?:/.test(url) && url.indexOf(`${location.origin}/`) !== 0;
/** Откуда брать песню эфира: с зеркала, если оно проверено и песня там есть, иначе с главного сервера */
export function nearest(clip: string) {
  const m = skewed ? undefined : holder(clip); // зеркало отдаёт файлы как есть
  const it = m && known[m.host];
  return (m && it && it.good ? m.host : "") + address(clip);
}
/** Клип не пошёл. true: он был с зеркала, теперь его стоит открыть заново, уже с главного сервера */
export function leave(url: string) {
  if (!foreign(url)) return false;
  for (const host in known) {
    const it = known[host]!;
    if (url.indexOf(`${host}/`) !== 0) continue;
    if (it.good) complain("mirror let us down", "", "clip");
    it.good = false;
    if (busy && busy.url.indexOf(`${host}/`) === 0) busy.stop.abort();
  }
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

export async function lyrics(song: Song, signal?: AbortSignal): Promise<Line[]> {
  if (!song.words) return [];
  const r = await fetch(`/words/${song.clip}`, { signal }).catch(() => null);
  const words = r && r.ok ? ((await r.json()) as { status: string; lines?: Line[] }) : null;
  return words && words.status !== "none" ? words.lines || [] : [];
}

/** Этот клип сейчас возьмёт из сети сам плеер. Пока его же качает запас, Chrome держит плеер у кэша: пусть сначала бросит */
export function yieldTo(clip: string) {
  if (busy && busy.clip === clip) busy.stop.abort();
}

/** Запись не открылась: забываем, следующая попытка пойдёт из сети. */
export function forget(clip: string) {
  const x = kept.get(clip);
  if (x) URL.revokeObjectURL(x.url);
  kept.delete(clip);
}

function keep({ clip, blob, lines }: Stocked) {
  if (!over) kept.set(clip, { url: URL.createObjectURL(blob), lines, blob });
}
/** Запас прежней страницы. Она бывает и старше, и новее: чего не узнали, скачаем сами */
export function inherit(list: unknown) {
  if (!Array.isArray(list)) return;
  for (const x of list as Partial<Stocked>[])
    if (x && typeof x.clip === "string" && x.blob instanceof Blob)
      keep({ clip: x.clip, blob: x.blob, lines: Array.isArray(x.lines) ? x.lines : null });
}
export const bequeath = () => [...kept].map(([clip, { blob, lines }]): Stocked => ({ clip, blob, lines }));
export function closeStock() {
  over = true;
  part = null;
  if (busy) busy.stop.abort();
  kept.forEach((_, clip) => forget(clip));
}

/** Впрок ничего больше не качаем: клип уже здесь, в запас не влезает или не ложится раз за разом. Пара обрывов не в счёт */
export const enough = (clip: string) => kept.has(clip) || huge.has(clip) || row >= PAUSES.length;

/** Убирает лишнее и, если `calm`, докачивает недостающее, по одному клипу за раз. */
export function stock(playing: string[], next: Song[], calm: boolean) {
  const want = next.slice(0, 2).filter((s) => !playing.includes(s.clip));
  const needed = (clip: string) => want.some((s) => s.clip === clip);
  kept.forEach((_, clip) => playing.includes(clip) || needed(clip) || forget(clip));
  if (part && !needed(part.clip)) part = null;
  if (busy && !needed(busy.clip)) busy.stop.abort();
  const song = want.filter((s) => !kept.has(s.clip) && !huge.has(s.clip))[0];
  if (song && calm && !busy && Date.now() > rest) void fetchClip(song, playing);
}

async function fetchClip(song: Song, playing: string[]) {
  const { clip } = song;
  const stop = new AbortController();
  const url = nearest(clip);
  busy = { clip, url, stop };
  // Провайдер бывает заморозит связь с зеркалом посреди клипа, и ошибки не будет никогда. Срок с запасом: тянет хотя бы
  // 1 Мбит/с, успеет. Главному серверу срока нет, другого места взять клип тоже нет
  let late = false;
  /** Клип пошёл: сорвётся теперь, и дело может быть не в связи */
  let came = false;
  // Сменился клип или перешли на зеркало: старые куски занимают место и к этой попытке не относятся
  if (part && part.url !== url) part = null;
  const had = part ? part.got : 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const until = (ms: number) => {
    clearTimeout(timer);
    if (!foreign(url)) return;
    timer = setTimeout(() => {
      late = true;
      stop.abort();
    }, ms);
  };
  try {
    until(10_000);
    const load = await (frail && !skewed && !foreign(url) && !solid.has(url)
      ? pieces(clip, url, stop.signal)
      : whole(url, stop.signal));
    came = true;
    let { size } = load;
    until(10_000 + (size || ROOM) / 125);
    kept.forEach((x, k) => playing.includes(k) || (size += x.blob.size));
    if (size > ROOM - taken) {
      if (size > ROOM || !taken) huge.add(clip);
      else rest = Date.now() + 60_000;
      part = null;
      return stop.abort();
    }
    // Слова идут с главного сервера и видео не держат: клип на месте, а их всё нет, ждём ещё десять секунд и берём его без них
    const words = lyrics(song, stop.signal).then(
      (lines) => (stop.signal.aborted ? null : lines),
      () => null,
    );
    const blob = await load.take();
    row = 0;
    clearTimeout(timer);
    let alone = false;
    timer = setTimeout(() => {
      alone = true;
      stop.abort();
    }, 10_000);
    const lines = await words;
    if (!stop.signal.aborted || alone) keep({ clip, blob, lines });
  } catch {
    rest = Date.now() + 5000; // сеть пропала
    /** Очередь сменилась или страница ушла из эфира. Бывает и пока ждём ответа сервера: клип уже не нужен, и это не срыв */
    const cut = () => stop.signal.aborted && !late;
    if (!cut() && part && part.got > had) {
      rest = 0; // часть клипа прибавилась: это связь, продолжаем сразу
    } else if (!cut() && (foreign(url) || came)) {
      if (!foreign(url)) frail = true;
      // Главный сервер молчит: это связь. Отвечает, а качали с зеркала: берём у него, и сразу
      const answer = await reach(clip);
      if (foreign(url)) {
        if (answer && leave(url)) rest = 0;
      } else if (!cut() && (answer === 200 || answer === 206)) slip(url);
    }
    if (cut()) rest = 0;
    stop.abort(); // клип не лёг, а качаться он мог и дальше
  } finally {
    clearTimeout(timer);
    busy = null;
  }
}
