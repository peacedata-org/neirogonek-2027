/** Звук песни без картинки. У слабых телевизоров видеодекодер один, и mp4 занимает его, даже когда просят только звук */
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { run } from "./spawn.ts";

/** Дольше пяти минут на одном вопросе не сидят */
const LENGTH = 300;
/** Звук копируем как есть, это доли секунды. Больше разом не берёмся: в игре обойдутся и без фона */
const ROOM = 4;
let busy = 0;
let count = 0;

export async function tune(file: string, from: number, length = LENGTH) {
  if (busy >= ROOM) return null;
  busy++;
  const out = `${tmpdir()}/tune-${process.pid}-${count++}.m4a`;
  try {
    const cut = ["-ss", `${from}`, "-i", file, "-t", `${length}`, "-vn", "-c:a", "copy", "-movflags", "+faststart"];
    const { code } = await run(["ffmpeg", "-loglevel", "error", "-y", ...cut, out], { ms: 10_000 });
    return code ? null : await Bun.file(out).arrayBuffer();
  } catch {
    return null;
  } finally {
    busy--;
    rmSync(out, { force: true });
  }
}

/** Песни целиком: телефон с погасшим экраном слушает их вместо клипа и просит кусками. Режем один раз, помним последние */
const KEEP = 6;
const whole = new Map<string, Promise<Blob | null>>();
export function song(file: string) {
  const made = whole.get(file) ?? tune(file, 0, 3600).then((x) => (x ? new Blob([x]) : (whole.delete(file), null)));
  whole.delete(file);
  whole.set(file, made); // свежая в конце, лишняя уходит с начала
  if (whole.size > KEEP) whole.delete(whole.keys().next().value!);
  return made;
}
