/** Площадки помечают опорными и такие кадры, с которых Chrome не может начать: на перемотке клип падает.
 *  Убираем их из оглавления mp4 (таблица stss). Само видео не трогаем.
 *  Битый файл узнаём по RangeError: её бросает и сам Buffer, когда читают за его концом. */
import { type FileHandle, open } from "node:fs/promises";
import { stamp } from "./files.ts";

/** Больше ни оглавление, ни кадр не бывают: у трёхчасового фильма оглавление около 10 МБ */
const BIG = 64e6;

async function exact(f: FileHandle, at: number, size: number) {
  if (size > BIG) throw new RangeError("слишком большой кусок");
  const out = Buffer.alloc(size);
  if ((await f.read(out, 0, size, at)).bytesRead !== size) throw new RangeError("файл обрывается");
  return out;
}

/** Заголовок блока mp4: имя, длина заголовка и всего блока. room: сколько осталось в родителе, больше блок не бывает */
function header(b: Buffer, at: number, room: number) {
  const short = b.readUInt32BE(at);
  const [head, size] = short === 1 ? [16, Number(b.readBigUInt64BE(at + 8))] : [8, short];
  if (size < head || size > room) throw new RangeError("блок не умещается в родителе");
  return { name: b.toString("latin1", at + 4, at + 8), head, size };
}

/** Содержимое всех блоков с этим именем, по порядку. Это куски того же буфера: выйти за их край нельзя */
export function* boxes(b: Buffer, name: string) {
  for (let at = 0; at + 8 <= b.length;) {
    const box = header(b, at, b.length - at);
    if (box.name === name) yield b.subarray(at + box.head, at + box.size);
    at += box.size;
  }
}

export function find(b: Buffer, name: string, ...inside: string[]): Buffer | null {
  for (const box of boxes(b, name)) {
    const [next, ...rest] = inside;
    const found = next ? find(box, next, ...rest) : box;
    if (found) return found;
  }
  return null;
}

/** Оглавление файла (moov) целиком и его место в файле */
export async function contents(f: FileHandle) {
  const { size } = await f.stat();
  for (let at = 0; at + 8 <= size;) {
    const box = header(await exact(f, at, Math.min(16, size - at)), 0, size - at);
    if (box.name === "moov") return { at: at + box.head, moov: await exact(f, at + box.head, box.size - box.head) };
    at += box.size;
  }
  throw new RangeError("нет оглавления");
}

/** Есть ли в кадре IDR: только с него декодер начинает с чистого листа. */
export function isIdr(frame: Buffer) {
  let i = 0;
  for (; i + 4 < frame.length; i += 4 + frame.readUInt32BE(i)) if ((frame[i + 4]! & 31) === 5) return true;
  if (i !== frame.length) throw new RangeError("кадр не сошёлся");
  return false;
}

/** Опорные кадры, с которых и правда можно начать. Место каждого кадра считаем по таблицам: stsz размеры, stco куски файла,
 *  stsc с какого куска по сколько в нём кадров. ffprobe не спрашиваем: он возвращает ложным кадрам пометку, которую мы сняли,
 *  и на все песни эфира уходило бы десять секунд */
async function honest(f: FileHandle, stbl: Buffer, stss: Buffer, signal?: AbortSignal) {
  const { size: end } = await f.stat();
  const [sizes, chunks, rules] = ["stsz", "stco", "stsc"].map((name) => {
    const table = find(stbl, name);
    if (!table) throw new RangeError(`нет ${name}`); // stco нет у файлов больше 4 ГБ, таких у нас не бывает
    return (i: number) => table.readUInt32BE(4 + i * 4);
  }) as [(i: number) => number, (i: number) => number, (i: number) => number];
  const good: number[] = [];
  let [at, frames, rule, mark] = [0, 0, 0, 0];
  const marks = stss.readUInt32BE(4);
  for (let chunk = 0; chunk < chunks(0); chunk++) {
    signal?.throwIfAborted();
    if (rule + 1 < rules(0) && rules(4 + rule * 3) === chunk + 1) rule++;
    const start = chunks(1 + chunk);
    if (start < at) throw new RangeError("куски файла наехали друг на друга");
    at = start;
    for (let left = rules(2 + rule * 3); left > 0; left--) {
      if (++frames > sizes(1)) throw new RangeError("кадров больше, чем размеров");
      const size = sizes(0) || sizes(1 + frames);
      if (!size || at + size > end) throw new RangeError("кадр не умещается в файле");
      if (mark < marks && stss.readUInt32BE(8 + mark * 4) === frames) {
        mark++;
        if (isIdr(await exact(f, at, size))) good.push(frames);
      }
      at += size;
    }
  }
  // Номера опорных идут по возрастанию, и каждый должен был найтись
  if (rules(1) !== 1 || frames !== sizes(1) || mark !== marks) throw new RangeError("таблицы не сошлись");
  return good;
}

/** На сервере клипы закрыты от записи: читаем, а отказ вспоминаем, только если есть что чинить */
async function take(file: string) {
  try {
    return { f: await open(file, "r+") };
  } catch (locked) {
    if (!["EACCES", "EROFS", "EPERM"].includes((locked as NodeJS.ErrnoException).code ?? "")) throw locked;
    return { f: await open(file), locked };
  }
}

/** n: сколько ложных опорных кадров убрали, null: оглавление не разобрали и файл не трогали.
 *  v: версия того файла, что проверили, was: какой она была до починки.
 *  Файл открываем один раз: пока читаем, на его место могут положить новый, и тогда прежняя таблица испортила бы его */
export async function fixKeyframes(file: string, signal?: AbortSignal) {
  const { f, locked } = await take(file);
  const now = async () => stamp(await f.stat({ bigint: true }));
  let was = "";
  const result = async (n: number | null) => ({ n, v: await now(), was });
  try {
    was = await now();
    const { at, moov } = await contents(f);
    for (const trak of boxes(moov, "trak")) {
      const stbl = find(trak, "mdia", "minf", "stbl");
      const stss = stbl && find(stbl, "stss");
      if (!stss) continue; // у звука её нет
      const good = await honest(f, stbl, stss, signal);
      const extra = stss.readUInt32BE(4) - good.length;
      if (!good.length || !extra) return await result(0);
      if (locked) throw locked;
      stss.writeUInt32BE(good.length, 4);
      good.forEach((n, i) => stss.writeUInt32BE(n, 8 + i * 4));
      await f.write(stss, 0, stss.length, at + stss.byteOffset - moov.byteOffset);
      return await result(extra);
    }
    return await result(0);
  } catch (e) {
    if (e instanceof RangeError) return await result(null);
    throw e;
  } finally {
    await f.close();
  }
}
