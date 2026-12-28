/** Площадки помечают опорными и такие кадры, с которых Chrome не может начать: на перемотке клип падает.
 *  Убираем их из оглавления mp4 (таблица stss). Само видео не трогаем. */
import { type FileHandle, open } from "node:fs/promises";
import { run } from "./spawn.ts";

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

/** Сколько ложных опорных кадров убрали. */
export async function fixKeyframes(file: string, signal?: AbortSignal): Promise<number> {
  const args = [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "packet=size,pos,flags",
    "-of",
    "csv=p=0",
    file,
  ];
  const { out } = await run(["ffprobe", ...args], { ms: 60_000, signal });
  // Строка на кадр: «размер,место,флаги». У трёхчасового фильма их триста тысяч, поэтому не JSON
  const packets = out.split("\n");
  const f = await open(file, "r+");
  try {
    const box = await find(f, 0, (await f.stat()).size, ["moov", "trak", "mdia", "minf", "stbl", "stss"]);
    if (!box) return 0;
    const table = Buffer.alloc(box.size);
    await f.read(table, 0, box.size, box.at);
    const samples = Array.from({ length: table.readUInt32BE(12) }, (_, i) => table.readUInt32BE(16 + i * 4));
    const good: number[] = [];
    for (const n of samples) {
      const [size, pos, flags] = (packets[n - 1] ?? "").split(",");
      if (!flags?.startsWith("K")) return 0; // нумерация не сошлась, такой файл не трогаем
      const frame = Buffer.alloc(Number(size));
      await f.read(frame, 0, frame.length, Number(pos));
      if (isIdr(frame)) good.push(n);
    }
    if (!good.length || good.length === samples.length) return 0;
    table.writeUInt32BE(good.length, 12);
    good.forEach((n, i) => table.writeUInt32BE(n, 16 + i * 4));
    await f.write(table, 0, box.size, box.at);
    return samples.length - good.length;
  } finally {
    await f.close();
  }
}
