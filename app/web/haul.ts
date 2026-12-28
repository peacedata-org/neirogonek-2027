/** Качает клип для запаса. Работает и в воркере (stock.ts), и в самой странице (ahead.ts) */

/** Сервер не сказал, сколько клип весит, а он всё едет и едет */
export const HEAVY = "clip is too heavy";
/** Как часто воркер отзывается, пока занят. Клип едет и десять минут, а молчит только сломанный воркер */
export const PULSE = 3000;

/** Открывает клип. size: сколько он весит, 0: сервер не сказал. take: забрать целиком. room: больше стольких байт не берём */
export async function haul(url: string, room: number, signal?: AbortSignal) {
  const r = await fetch(url, { signal });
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
