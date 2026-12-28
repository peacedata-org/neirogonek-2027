/** Площадки помечают опорными и такие кадры, с которых Chrome не может начать: на перемотке клип падает.
 *  Убираем их из оглавления mp4 (таблица stss). Само видео не трогаем. */
import { type FileHandle, open } from "node:fs/promises";

type Box = { at: number; size: number };

export async function find(f: FileHandle, from: number, to: number, path: string[]): Promise<Box | null> {
  const head = Buffer.alloc(16);
  for (let at = from; at + 8 <= to;) {
    await f.read(head, 0, 16, at);
    let size = head.readUInt32BE(0);
    if (size === 1) size = Number(head.readBigUInt64BE(8));
    if (size < 8) return null;
    if (head.toString("latin1", 4, 8) === path[0]) {
      if (path.length === 1) return { at, size };
      const inside = await find(f, at + 8, at + size, path.slice(1));
      if (inside) return inside; // у звуковой дорожки таблицы stss нет, ищем в следующей
    }
    at += size;
  }
  return null;
}

/** Есть ли в кадре IDR: только с него декодер начинает с чистого листа. */
export function isIdr(frame: Buffer) {
  for (let i = 0; i + 4 < frame.length; i += 4 + frame.readUInt32BE(i)) if ((frame[i + 4]! & 31) === 5) return true;
  return false;
}

/** Дорожки файла по очереди */
export async function* traks(f: FileHandle) {
  const moov = await find(f, 0, (await f.stat()).size, ["moov"]);
  if (!moov) return;
  const end = moov.at + moov.size;
  for (let at = moov.at + 8, trak; (trak = await find(f, at, end, ["trak"])); at = trak.at + trak.size) yield trak;
}

/** Таблица дорожки целиком, вместе с заголовком */
async function read(f: FileHandle, trak: Box, name: string) {
  const box = await find(f, trak.at + 8, trak.at + trak.size, ["mdia", "minf", "stbl", name]);
  if (!box) return null;
  const table = Buffer.alloc(box.size);
  await f.read(table, 0, box.size, box.at);
  return { at: box.at, table, get: (i: number) => table.readUInt32BE(12 + i * 4) };
}

/** Сколько ложных опорных кадров убрали. Кадры ищем по таблицам самого файла: ffprobe возвращает ложным кадрам пометку,
 *  которую мы сняли, и на все песни эфира уходило бы десять секунд. Чистый файл только читаем: на сервере клипы закрыты от записи */
export async function fixKeyframes(file: string, signal?: AbortSignal): Promise<number> {
  const f = await open(file);
  try {
    for await (const trak of traks(f)) {
      const stss = await read(f, trak, "stss");
      if (!stss) continue; // у звука её нет
      const [stsz, stsc, stco] = await Promise.all(["stsz", "stsc", "stco"].map((x) => read(f, trak, x)));
      if (!stsz || !stsc || !stco) return 0; // stco нет у файлов больше 4 ГБ, таких у нас не бывает
      const marked = new Set(Array.from({ length: stss.get(0) }, (_, i) => stss.get(1 + i)));
      const good: number[] = [];
      // stsc: с какого куска файла и по сколько в нём кадров
      for (let n = 1, chunk = 0, rule = 0; chunk < stco.get(0); chunk++) {
        signal?.throwIfAborted();
        if (rule + 1 < stsc.get(0) && stsc.get(1 + (rule + 1) * 3) === chunk + 1) rule++;
        let at = stco.get(1 + chunk);
        for (let left = stsc.get(2 + rule * 3); left > 0; left--, n++) {
          const size = stsz.get(0) || stsz.get(1 + n);
          if (marked.has(n)) {
            const frame = Buffer.alloc(size);
            await f.read(frame, 0, size, at);
            if (isIdr(frame)) good.push(n);
          }
          at += size;
        }
      }
      if (!good.length || good.length === marked.size) return 0;
      stss.table.writeUInt32BE(good.length, 12);
      good.forEach((n, i) => stss.table.writeUInt32BE(n, 16 + i * 4));
      const out = await open(file, "r+");
      await out.write(stss.table, 0, stss.table.length, stss.at).finally(() => out.close());
      return marked.size - good.length;
    }
    return 0;
  } finally {
    await f.close();
  }
}
