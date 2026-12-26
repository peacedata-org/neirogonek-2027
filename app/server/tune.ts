/** Звук песни без картинки. У слабых телевизоров видеодекодер один, и mp4 занимает его, даже когда просят только звук */
import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { run } from "./spawn.ts";

/** Дольше пяти минут на одном вопросе не сидят */
const LENGTH = 300;
/** Звук копируем как есть, это доли секунды. Больше разом не берёмся: в игре обойдутся и без фона */
const ROOM = 4;
let busy = 0;
/** На сервере /tmp лежит в памяти, а песен и концертов набирается много: там это папка на диске. Прошлый запуск не убрал, убираем мы */
const FOLDER = process.env.SOUND_DIR ?? tmpdir();
if (process.env.SOUND_DIR) {
  rmSync(FOLDER, { recursive: true, force: true });
  mkdirSync(FOLDER, { recursive: true });
}
let count = 0;

async function cut(what: string[], ms: number) {
  busy++;
  const out = `${FOLDER}/tune-${process.pid}-${count++}.m4a`;
  const command = [
    "ffmpeg",
    "-loglevel",
    "error",
    "-y",
    ...what,
    "-vn",
    "-c:a",
    "copy",
    "-movflags",
    "+faststart",
    out,
  ];
  try {
    if (!(await run(command, { ms })).code) return out;
  } catch {
    // не успел или не запустился
  } finally {
    busy--;
  }
  rmSync(out, { force: true });
  return null;
}

export async function tune(file: string, from: number) {
  if (busy >= ROOM) return null;
  const out = await cut(["-ss", `${from}`, "-i", file, "-t", `${LENGTH}`], 10_000);
  if (!out) return null;
  const audio = await Bun.file(out).arrayBuffer();
  rmSync(out, { force: true });
  return audio;
}

/** Песни целиком: телефон с погасшим экраном слушает их вместо клипа и просит кусками. Режем один раз, последние лежат
 *  на диске: по ссылке бывают и концерты на три часа */
const KEEP = 12;
const whole = new Map<string, Promise<string | null>>();
async function make(file: string) {
  // Экраны гаснут у многих сразу: здесь лучше подождать своей очереди, чем остаться без звука
  for (let i = 0; busy >= ROOM && i < 80; i++) await Bun.sleep(50 + Math.random() * 50);
  return busy < ROOM ? cut(["-i", file], 60_000) : null;
}
export async function song(file: string) {
  const key = `${file} ${statSync(file).mtimeMs}`; // клип заменили: прежний звук не годится
  let made = whole.get(key);
  whole.delete(key);
  if (!made) {
    made = make(file);
    void made.then((x) => x || (whole.get(key) === made && whole.delete(key)));
  }
  whole.set(key, made); // свежая в конце, лишняя уходит с начала
  if (whole.size > KEEP) {
    const [old, gone] = whole.entries().next().value!;
    whole.delete(old);
    // Кто-то мог только что спросить именно её: пусть дочитает
    void gone.then((x) => x && setTimeout(rmSync, 60_000, x, { force: true }));
  }
  const out = await made;
  return out ? Bun.file(out) : null;
}
