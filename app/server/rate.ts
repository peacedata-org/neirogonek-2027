/** Частота звука. Приставка Яндекс ТВ (Android 9) роняет плеер на AAC 48 кГц, поэтому все ролики для показа 44,1 кГц */
import { open } from "node:fs/promises";
import { boxes, contents, find } from "./keyframes.ts";

export const RATE = 44_100;

type Sound = { codec_name?: string; sample_rate?: string };
/** Звук клипа гостя для ffmpeg. Три часа фильма пережимаем минуты, поэтому длинный с годным звуком копируем */
export const sound = (long: boolean, { codec_name, sample_rate }: Sound = {}) =>
  long && codec_name === "aac" && Number(sample_rate) === RATE
    ? ["-c:a", "copy"]
    : ["-c:a", "aac", "-b:a", "128k", "-ar", `${RATE}`];

/** Частота из оглавления mp4, без ffprobe: на шестьсот клипов уходит доля секунды. Не mp4, битый или без AAC: null */
export async function rateOf(path: string): Promise<number | null> {
  const f = await open(path);
  try {
    for (const trak of boxes((await contents(f)).moov, "trak")) {
      const about = find(trak, "mdia", "minf", "stbl", "stsd");
      if (about?.toString("latin1", 12, 16) === "mp4a") return about.readUInt16BE(40);
    }
    return null;
  } catch (e) {
    if (e instanceof RangeError) return null;
    throw e;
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
