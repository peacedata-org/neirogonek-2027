import type { Line, View } from "../shared.ts";
import { complain } from "./fail.ts";
import { blank, haul, HEAVY, type Part, PULSE, side, SOLID, SPOILED } from "./haul.ts";
import { cut, has, hurry, step } from "./heads.ts";
import { night } from "./ripe.ts";
import type { Answer, Ask } from "./stock.ts";

type Song = View["song"];
/** Нет lines: слова не дошли, спросим ещё раз, когда песня откроется */
type Ready = { url: string; lines: Line[] | null };
/** Клип лежит в воркере (stock.ts), а нет его, то у самой страницы: тогда здесь blob */
type Kept = Ready & { size: number; worker?: Carrier; blob?: Blob };
/** Клип из запаса, который прежняя страница отдаёт новой. Сам файл остаётся у браузера, копии нет. Клип в воркере новая
 *  находит по ссылке. Страница, которая про воркеры не знает, ищет blob, не находит и качает сама */
export type Stocked = { clip: string; lines: Line[] | null; blob?: Blob; url?: string; size?: number };
/** Больше на слабом телевизоре не держим, вместе с клипом, который играет. Обычный весит 17 МБ, самые длинные до 110 */
const ROOM = 120e6;
/** Место, которое заняла запись к полуночи */
let taken = 0;
export const reserve = (bytes: number) => (taken = bytes);

/** Запас на случай обрыва интернета: два следующих клипа целиком, вместе со словами. */
const kept = new Map<string, Kept>();
/** Страница уходит из эфира: больше ничего не качаем и не держим */
let over = false;
let busy: { clip: string; url: string; stop: AbortController } | null = null;
let rest = 0;
/** Эти клипы в запас не влезли, и сколько они весят. Сервер веса не сказал: здесь место, которого точно мало.
 *  Освободится больше, попробуем снова */
const heavy = new Map<string, number>();
function room() {
  let left = ROOM - taken;
  kept.forEach((x) => (left -= x.size));
  return left;
}
const fits = (clip: string) => (heavy.get(clip) || 0) <= room();
/** Сервер клип отдаёт, а в запас не ложится ни байта. На Android запас лежит на диске, места ему отведено 6% раздела, и
 *  без воркеров отпущенные клипы освобождают его не сразу, а после сборки мусора. Ждём всё дольше, но не больше двух
 *  минут. Секунды */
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
  kept.forEach((x) => (size += x.size));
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
/** Эти адреса кусками не взять (SOLID в haul.ts). Берём целиком */
const solid = new Set<string>();
/** У этих файл однажды сменился посреди закачки, и мы начали заново. Сменится снова: кусками больше не берём, иначе
 *  первый же кусок каждый раз обнулял бы счёт, и клип качался бы по кругу без пауз */
const swapped = new Set<string>();
/** Клип, который сорвался на полпути: куски лежат в его воркере, а без него у самой страницы. Следующая попытка продолжит
 *  отсюда. byHand: воркер на этом клипе уже ломался */
type Begun = { clip: string; url: string; worker?: Carrier; part: Part; byHand: boolean };
let begun: Begun | null = null;
function drop() {
  if (begun && begun.worker) begun.worker.terminate();
  begun = null;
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
/** Запись голоса. Больному браузеру (skewed ниже) и ей нужен особый адрес: начало он берёт верно, а с четвёртой секунды
 *  Аркадий замолкал на полуслове */
export const voiceAt = (name: string) => address(name, `/voice/${name}`);

/** Браузер, который сам пересылает запросы страницы (Яндекс Браузер lite на телевизорах), берёт кусок клипа не с того
 *  места: просим с байта N, а WebView отсчитывает начало ещё раз и отдаёт то, что лежит с 2N. Первый запрос идёт с нуля и
 *  цел, а перемотка приводит в мусор, и клип падает. Такому браузеру сервер по адресу со skew=1 шлёт тело с нуля
 *  (ranged в server/index.ts): лишнее он отрежет сам, и всё встанет на место */
let skewed = false;
/** А этот проверен и берёт верно */
let straight = false;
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
    if ((await sample(SAMPLE)) === "ftyp") return void (straight = true);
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
/** Откуда брать песню эфира или ролик викторины: с зеркала, если оно проверено и клип там есть, иначе с главного сервера */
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

/** null: слова не дошли, стоит спросить ещё раз. Связь рвётся и посреди ответа, тогда падает уже чтение, а не запрос */
export async function lyrics(song: Song, signal?: AbortSignal): Promise<Line[] | null> {
  if (!song.words) return [];
  try {
    const r = await fetch(`/words/${song.clip}`, { signal });
    if (!r.ok) return r.status < 500 ? [] : null;
    const words = (await r.json()) as { status: string; lines?: Line[] };
    return words.status !== "none" ? words.lines || [] : [];
  } catch {
    return null;
  }
}
/** Слова к песне, которая уже идёт. Не дошли: просим ещё через 2, 4, 8 и 16 секунд, а то караоке не было бы до конца
 *  песни. still: она ещё в эфире? */
export async function karaoke(song: Song, still: () => boolean): Promise<Line[]> {
  for (let wait = 2000; ; wait *= 2) {
    const lines = await lyrics(song);
    if (lines || wait > 16_000) return lines || [];
    await new Promise((ok) => setTimeout(ok, wait));
    if (!still()) return [];
  }
}

/** Этот клип сейчас возьмёт из сети сам плеер. Пока его же качает запас, Chrome держит плеер у кэша: пусть сначала бросит.
 *  Начало бросаем любое: у новой песни впереди ещё пусто, канал нужен ей */
export function yieldTo(clip: string) {
  cut();
  if (busy && busy.clip === clip) busy.stop.abort();
}

/** master: какая страница выключает этот воркер */
type Carrier = Worker & { master?: number };
type World = Window & typeof globalThis;
declare global {
  interface Window {
    /** Воркеры с клипами, по ссылке на клип. Их видят страницы разных версий, поэтому смысл не меняем */
    stock?: Map<string, Carrier>;
  }
}
/** Воркеры заводит внешнее окно (home.ts): рамка с прежней страницей уйдёт, а клип доиграет. Пусто: качаем по-старому */
let world: World | null = null;
let script = "";
export function carry(home: World, url: string) {
  if (typeof home.Worker !== "function") return;
  // Список тоже от внешнего окна: свой держал бы в памяти всю ушедшую рамку
  home.stock = home.stock || new home.Map<string, Carrier>();
  [world, script] = [home, url];
}
const me = Math.random();
/** Эфир теперь у этой страницы, и воркеры выключает она */
export const claim = () => kept.forEach(({ worker }) => worker && (worker.master = me));

const BROKEN = "worker is broken";
/** Столько воркеров подряд сломалось, хотя клип сервер отдавал. После второго до конца жизни страницы качаем только сами */
let broken = 0;
/** Воркер сломался: следующий клип качаем сами */
let refused = false;
/** Столько раз по PULSE воркер молчит, прежде чем считать его сломанным. Считаем проверки, а не время: телевизор проснулся
 *  или подвис, и время прошло, а слова воркера ещё ждут очереди. Раньше срока зеркала: иначе виноватым вышло бы оно */
const MUTE = 3;
/** Спрашивает воркер и ждёт ответа, сколько понадобится, пока он отзывается. Сломался или клип больше не нужен: воркер
 *  выключен, и закачки нет. Сорвался сам клип: воркер ещё жив, что с ним делать, решает fetchClip. grew: лёг кусок */
const say = (worker: Carrier, ask: Ask, signal: AbortSignal, grew = () => {}) =>
  new Promise<Answer>((ok, no) => {
    let mute = 0;
    const watch = setInterval(() => ++mute >= MUTE && fail(BROKEN), PULSE);
    const fail = (why: string) => {
      clearInterval(watch);
      signal.onabort = null; // уже выключен, второй раз незачем
      worker.terminate();
      no(new Error(why));
    };
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      if (data.alive) {
        mute = 0;
        return void (data.grew && grew());
      }
      clearInterval(watch);
      if (data.why) no(new Error(data.why));
      else ok(data);
    };
    worker.onerror = (e) => {
      e.preventDefault(); // гость ничего не заметил, журналу это ни к чему
      fail(BROKEN);
    };
    signal.onabort = () => fail("cut");
    worker.postMessage(ask);
  });
type Load = { size: number; take: () => Promise<Omit<Kept, "lines">> };
/** space: больше стольких байт не берём. pieces: берём кусками, grew: лёг ещё один */
type Way = (url: string, space: number, pieces: boolean, signal: AbortSignal, grew: () => void) => Promise<Load>;
/** Запускает воркер под один клип */
async function hire({ Worker }: World, signal: AbortSignal) {
  let worker: Carrier;
  try {
    worker = new Worker(script);
  } catch {
    throw new Error(BROKEN);
  }
  await say(worker, null, signal);
  return worker;
}
const his =
  (worker: Carrier): Way =>
  async (from, space, pieces, signal, grew) => {
    const { size = 0 } = await say(worker, { url: from, room: space, pieces }, signal);
    const take = async () => {
      const { url = "", size = 0 } = await say(worker, true, signal, grew);
      worker.onmessage = worker.onerror = signal.onabort = null;
      worker.master = me;
      world!.stock!.set(url, worker);
      return { url, size, worker };
    };
    return { size, take };
  };
/** Прежний способ: клип держит сама страница */
const own =
  (part: Part): Way =>
  async (from, space, pieces, signal, grew) => {
    const { size, take } = await haul(from, space, signal, pieces ? part : undefined, grew);
    return { size, take: () => take().then(lay) };
  };
const lay = (blob: Blob) => ({ url: URL.createObjectURL(blob), size: blob.size, blob });

/** Место возвращается сразу, поэтому сначала плееру дают другой клип, и только потом отпускают этот: без воркера клип,
 *  который ещё играет, молча замирает на первой перемотке. Чужой воркер не трогаем: он нужен другой странице */
function free({ url, worker }: Omit<Kept, "lines">) {
  if (!worker) return URL.revokeObjectURL(url);
  if (worker.master !== me) return;
  worker.terminate();
  world!.stock!.delete(url);
}
/** Клип больше не нужен, и в плеере его уже нет */
export function forget(clip: string) {
  const x = kept.get(clip);
  if (x) free(x);
  kept.delete(clip);
}

/** Кусок в мегабайт едет дольше: эта связь не лучше прежней. Выходит 1 Мбит/с, клипу хватает половины */
const PATIENCE = 8000;
/** Столько связей пробуем за один раз. Канал и правда узкий: больше не отнимаем его у клипа, который стоит */
const LINKS = 4;
/** Обход помог: следующие клипы в запас тоже берём мимо общей связи */
let shunned = false;
/** Клип, который играет, стоит: забирает его целиком по новым связям. needed: он ещё нужен. true: лежит в запасе */
export async function detour(clip: string, needed: () => boolean) {
  const url = side(address(clip));
  const part = blank();
  for (let i = 0; i < LINKS && needed() && !over && !skewed && fits(clip); i++) {
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), PATIENCE);
      if (!needed()) stop.abort();
    };
    wait();
    try {
      const { size, take } = await haul(url, room(), stop.signal, part, wait);
      if (size > room()) return false;
      const blob = await take();
      // Пока ехал обход, в запас мог лечь следующий клип или запись к полуночи.
      if (over || !needed() || blob.size > room()) return false;
      if (!kept.has(clip)) kept.set(clip, { ...lay(blob), lines: null });
      return (shunned = true);
    } catch (e) {
      if (String(e).includes(SPOILED)) return false; // кусками этот клип не взять
    } finally {
      clearTimeout(timer);
      stop.abort(); // не оставляем тело ответа в пути, если файл не влез или сервер не понял Range
    }
  }
  return false;
}

/** Запас прежней страницы. Она бывает и старше, и новее: чего не узнали, скачаем сами. Воркеры пока её, до claim() */
export function inherit(list: unknown) {
  if (!Array.isArray(list)) return;
  for (const x of list as Partial<Stocked>[]) {
    if (!x || typeof x.clip !== "string") continue;
    const lines = Array.isArray(x.lines) ? x.lines : null;
    const worker = world && x.url ? world.stock!.get(x.url) : undefined;
    if (x.blob instanceof Blob) kept.set(x.clip, { ...lay(x.blob), lines });
    else if (worker) kept.set(x.clip, { url: x.url!, size: Number(x.size) || 0, worker, lines });
  }
}
export function bequeath() {
  cut(); // следующую песню откроет уже новая страница
  return [...kept].map(([clip, { url, size, blob, lines }]): Stocked =>
    blob ? { clip, blob, lines } : { clip, url, size, lines },
  );
}
export function closeStock() {
  over = true;
  cut();
  drop();
  if (busy) busy.stop.abort();
  kept.forEach((_, clip) => forget(clip));
}

/** Впрок ничего больше не качаем: клип уже здесь, в запас не влезает или не ложится раз за разом. Пара обрывов не в счёт */
export const enough = (clip: string) => kept.has(clip) || !fits(clip) || row >= PAUSES.length;

/** Убирает лишнее и, если `calm`, докачивает недостающее, по одному клипу за раз. playing: эти клипы стоят в плеерах */
export function stock(playing: string[], next: Song[], calm: boolean) {
  const want = next.slice(0, 2).filter((s) => !playing.includes(s.clip));
  const needed = (clip: string) => want.some((s) => s.clip === clip);
  kept.forEach((_, clip) => playing.includes(clip) || needed(clip) || forget(clip));
  if (begun && !needed(begun.clip)) drop();
  if (busy && !needed(busy.clip)) busy.stop.abort();
  const song = want.filter((s) => !kept.has(s.clip) && fits(s.clip))[0];
  if (song && calm && !busy && Date.now() > rest) void fetchClip(song);
}

/** n: номер песни, которая играет, left: сколько секунд у неё впереди. goes: идёт на глазах. at: часы вечера */
type Air = { n: number; left: number; goes: boolean; at: Date };
/** Для какой песни уже переспросили, здоров ли браузер: страницу могли открыть на плохой связи */
let again = 0;
/** Раз в секунду: начала следующих песен (heads.ts). true: они ещё едут, целым клипам подождать. Около полуночи новых не
 *  берём: канал сервера нужен всем сразу */
export function heads(playing: string[], next: Song[], { n, left, goes, at }: Air) {
  if (goes && !straight && again !== n) void weigh();
  if (goes) again = n;
  const want = next.filter((s) => !playing.includes(s.clip) && !kept.has(s.clip)).map((s) => nearest(s.clip));
  return step(want, n, left, goes && straight && !busy && !night(at));
}
/** Песню переключили, прежняя ещё стихает (hurry в heads.ts). Клип здесь или едет целиком: чужое начало только мешало бы */
export function rush(clip: string) {
  if (kept.has(clip) || (busy && busy.clip === clip)) cut();
  else if (straight) hurry(nearest(clip));
}
/** Плеер возьмёт начало этой песни из кэша */
export const headed = (clip: string) => !kept.has(clip) && has(nearest(clip));

async function fetchClip(song: Song) {
  const { clip } = song;
  const stop = new AbortController();
  const near = nearest(clip);
  const url = shunned && !foreign(near) ? side(near) : near;
  busy = { clip, url, stop };
  // Сменился клип или перешли на зеркало: старые куски занимают место и к этой попытке не относятся
  if (begun && begun.url !== url) drop();
  const was = begun;
  begun = null;
  const byHand = was ? was.byHand : refused;
  refused = false;
  const helper = broken < 2 && !byHand && !was && world;
  let worker = was ? was.worker : undefined;
  const part = was ? was.part : blank();
  // skewed: кусок с середины такой браузер принёс бы не тот
  const pieces = frail && !skewed && !foreign(url) && !solid.has(url);
  /** Куски от этого клипа есть. more: и в этот раз прибавились */
  let some = !!was;
  let more = false;
  /** Эту попытку следующая продолжит */
  let left = false;
  const grew = () => {
    row = 0;
    some = more = true;
  };
  let space = 0;
  // Провайдер бывает заморозит связь с зеркалом посреди клипа, и ошибки не будет никогда. Срок с запасом: тянет хотя бы
  // 1 Мбит/с, успеет. Главному серверу срока нет, другого места взять клип тоже нет
  let late = false;
  /** Клип пошёл: сорвётся теперь, и дело может быть не в связи */
  let came = false;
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
    if (helper) worker = await hire(helper, stop.signal);
    const way = worker ? his(worker) : own(part);
    until(10_000);
    space = room();
    const { size, take } = await way(url, space, pieces, stop.signal, grew);
    came = true;
    until(10_000 + (size || ROOM) / 125);
    if (size > room()) {
      heavy.set(clip, size);
      return stop.abort();
    }
    // Слова идут с главного сервера и видео не держат: клип на месте, а их всё нет, ждём ещё десять секунд и берём его без них
    const words = lyrics(song, stop.signal).then((lines) => (stop.signal.aborted ? null : lines));
    const file = await take();
    row = 0;
    if (byHand) broken++;
    else if (worker) broken = 0;
    clearTimeout(timer);
    let alone = false;
    timer = setTimeout(() => {
      alone = true;
      stop.abort();
    }, 10_000);
    const lines = await words;
    if (!over && file.size <= room() && (!stop.signal.aborted || alone)) kept.set(clip, { ...file, lines });
    else free(file);
  } catch (e) {
    const why = String(e);
    if (why.indexOf(BROKEN) >= 0) return void (refused = true); // через секунду возьмёмся сами
    if (why.indexOf(HEAVY) >= 0) return void heavy.set(clip, space + 1);
    const spoiled = why.indexOf(SPOILED) >= 0;
    if (why.indexOf(SOLID) >= 0 || (spoiled && swapped.has(url))) solid.add(url);
    else if (spoiled) swapped.add(url);
    rest = Date.now() + 5000; // сеть пропала
    /** Очередь сменилась или страница ушла из эфира. Бывает и пока ждём ответа сервера: клип уже не нужен, и это не срыв */
    const cut = () => stop.signal.aborted && !late;
    if (!cut() && more && !spoiled) {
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
    else left = some && !spoiled;
  } finally {
    if (left) {
      begun = { clip, url, worker, part, byHand };
      stop.signal.onabort = null; // этот воркер ещё пригодится
    }
    stop.abort(); // клип не лёг, а он или слова могли ехать и дальше
    clearTimeout(timer);
    busy = null;
  }
}
