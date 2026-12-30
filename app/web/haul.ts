/** Качает клип для запаса. Работает и в воркере (stock.ts), и в самой странице (ahead.ts) */

/** Сервер не сказал, сколько клип весит, а он всё едет и едет */
export const HEAVY = "clip is too heavy";
/** Как часто воркер отзывается, пока занят. Клип едет и десять минут, а молчит только сломанный воркер */
export const PULSE = 3000;

/** Куски не сошлись, взятое выбрасываем и начинаем заново */
export const SPOILED = "pieces do not match";
/** Кусками этот адрес не взять: сервер их не отдаёт, прислал не тот или не сказал, от какого они файла */
export const SOLID = `${SPOILED}, take it whole`;
/** Клип, который берём кусками: что уже здесь. Следующая попытка продолжит отсюда */
export type Part = { mark: string; size: number; got: number; blobs: Blob[] };
export const blank = (): Part => ({ mark: "", size: 0, got: 0, blobs: [] });
/** Дорога бывает душит одну связь с сервером, а новая едет быстро. Запросы страницы браузер шлёт по общей связи HTTP/2, но
 *  те, что без cookie, по отдельной. А за ответом на side=1 Caddy связь закрывает: следующий такой запрос откроет новую */
export const side = (url: string) => `${url}${url.includes("?") ? "&" : "?"}side=1`;
const way = (url: string): RequestInit => (/[?&]side=1/.test(url) ? { credentials: "omit", cache: "no-store" } : {});
/** Байт в куске. На 1 Мбит/с, пополам с клипом, который играет, это секунд пятнадцать */
const STEP = 1e6;

/** Открывает клип. size: сколько он весит, 0: сервер не сказал. take: забрать целиком. room: больше стольких байт не берём.
 *  part: берём кусками и складываем сюда, grew: лёг ещё один */
export async function haul(url: string, room: number, signal?: AbortSignal, part?: Part, grew?: () => void) {
  if (part) return pieces(url, part, signal, grew);
  const r = await fetch(url, { ...way(url), signal });
  if (!r.ok) throw new Error(String(r.status));
  const size = Number(r.headers.get("content-length"));
  return { size, take: () => (size || !r.body ? r.blob() : measured(r, r.body, room)) };
}
/** Каждый кусок сразу отдаём браузеру: клип целиком в памяти не копим */
async function measured(r: Response, body: ReadableStream<Uint8Array<ArrayBuffer>>, room: number) {
  const reader = body.getReader();
  const parts: Blob[] = [];
  for (let got = 0; ;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(parts, { type: r.headers.get("content-type") || "video/mp4" });
    got += value.byteLength;
    if (got > room) {
      reader.cancel().catch(() => {});
      throw new Error(HEAVY);
    }
    parts.push(new Blob([value]));
  }
}

async function pieces(url: string, p: Part, signal?: AbortSignal, grew = () => {}) {
  const ask = async () => {
    const headers = { Range: `bytes=${p.got}-${p.got + STEP - 1}` };
    const r = await fetch(url, { ...way(url), headers, signal });
    // Временная ошибка сервера ничего не говорит о файле: уже взятое пригодится
    if (r.status >= 500) throw new Error(`piece ${r.status}`);
    const [, from, to, size] = (/^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers.get("content-range") || "") || []).map(
      Number,
    );
    const mark = r.headers.get("etag");
    // Склеить куски разных файлов хуже любой паузы. Файл заменили: начинаем заново
    const next = r.status === 206 && from === p.got && to! >= from && to! < size!;
    if (!next || !mark) throw new Error(SOLID);
    if (p.mark && (p.mark !== mark || p.size !== size)) throw new Error(SPOILED);
    Object.assign(p, { size, mark });
    return { r, bytes: to! - from + 1 };
  };
  let first: Awaited<ReturnType<typeof ask>> | null = await ask();
  const take = async () => {
    for (; p.got < p.size; first = null) {
      const { r, bytes } = first || (await ask());
      const blob = await r.blob();
      if (blob.size !== bytes) throw new Error(SOLID);
      p.blobs.push(blob);
      p.got += blob.size;
      grew();
    }
    return new Blob(p.blobs, { type: "video/mp4" });
  };
  return { size: p.size, take };
}
