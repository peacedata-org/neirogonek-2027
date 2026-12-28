/** Частота звука. Приставка Яндекс ТВ (Android 9) роняет плеер на AAC 48 кГц, поэтому все ролики для показа 44,1 кГц */
import { open } from "node:fs/promises";
import { find } from "./keyframes.ts";

export const RATE = 44_100;

type Sound = { codec_name?: string; sample_rate?: string };
/** Звук клипа гостя для ffmpeg. Три часа фильма пережимаем минуты, поэтому длинный с годным звуком копируем */
export const sound = (long: boolean, { codec_name, sample_rate }: Sound = {}) =>
  long && codec_name === "aac" && Number(sample_rate) === RATE
    ? ["-c:a", "copy"]
    : ["-c:a", "aac", "-b:a", "128k", "-ar", `${RATE}`];

/** Частота из оглавления mp4, без ffprobe: на шестьсот клипов уходит доля секунды. Не mp4 или без AAC: null */
export async function rateOf(path: string): Promise<number | null> {
  const f = await open(path);
  try {
    const moov = await find(f, 0, (await f.stat()).size, ["moov"]);
    if (!moov) return null;
    const end = moov.at + moov.size;
    for (let at = moov.at + 8, trak; (trak = await find(f, at, end, ["trak"])); at = trak.at + trak.size) {
      const about = await find(f, trak.at + 8, trak.at + trak.size, ["mdia", "minf", "stbl", "stsd"]);
      const entry = Buffer.alloc(36);
      if (about) await f.read(entry, 0, 36, about.at + 16);
      if (entry.toString("latin1", 4, 8) === "mp4a") return entry.readUInt16BE(32);
    }
    return null;
  } finally {
    await f.close();
  }
}

/** Какие ролики на приставке упадут: пишем в консоль, она видна и при выкладке. Зовём без await, запуск этого не ждёт */
export async function checkRates(files: string[]) {
  const bad: string[] = [];
  for (const file of files) if ((await rateOf(file).catch(() => null)) !== RATE) bad.push(file.split("/").pop()!);
  if (bad.length) console.log(`Звук не 44,1 кГц, часть телевизоров их не сыграет: ${bad.length}. ${bad.join(" ")}`);
}
