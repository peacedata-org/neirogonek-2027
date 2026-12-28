/** Ставит пометку о цвете клипам, на которых телевизор теряет кадры (правило в app/server/tint.ts). Кадры и звук не меняются.
 *  Запуск из корня: bun tools/playlist/color.ts НОМЕР [НОМЕР...]. Готовое ложится в cache/color основной копии.
 *  С --replace ставит на место, прежний файл остаётся в data/clips-old */
import { execFileSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { fixKeyframes } from "../../app/server/keyframes.ts";
import { run } from "../../app/server/spawn.ts";
import { LOOKS, type Looks, tint } from "../../app/server/tint.ts";

const root = dirname(
  execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    cwd: import.meta.dir,
    encoding: "utf8",
  }).trim(),
);
const [ready, old] = [`${root}/cache/color`, `${root}/data/clips-old`];
for (const x of [ready, old]) mkdirSync(x, { recursive: true });
async function ask(...command: string[]) {
  const { out, err, code } = await run(command, { ms: 120_000 });
  if (code) throw new Error(err.slice(-300));
  return out;
}
/** Всё, что не должно измениться: каждый кадр, звук, время */
const essence = async (file: string) =>
  (await ask(
    "ffprobe",
    "-v",
    "error",
    "-show_entries",
    "stream=codec_type,start_time,duration,nb_frames,width,height",
    "-of",
    "csv=p=0",
    file,
  )) +
  (await ask(
    "ffmpeg",
    "-v",
    "error",
    "-threads",
    "2",
    "-i",
    file,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0",
    "-c:a",
    "copy",
    "-fps_mode",
    "passthrough",
    "-f",
    "streamhash",
    "-hash",
    "md5",
    "-",
  ));
/** Пометку читаем из первого кадра: телевизор берёт её из самого видео, а ffprobe у потока показывает ту, что в обёртке MP4 */
const looks = async (file: string) =>
  (
    JSON.parse(
      await ask(
        "ffprobe",
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-read_intervals",
        "%+#1",
        "-show_entries",
        `frame=${LOOKS}`,
        "-of",
        "json",
        file,
      ),
    ) as { frames: Looks[] }
  ).frames[0]!;

const replace = process.argv.includes("--replace");
const ids = process.argv.slice(2).filter((x) => x !== "--replace");
async function work() {
  for (let id = ids.shift(); id; id = ids.shift()) {
    const file = `${root}/data/clips/${id}.mp4`;
    const out = `${ready}/${id}.mp4`;
    try {
      const add = tint(await looks(file));
      if (!add.length) {
        console.log("здоров", id);
        continue;
      }
      const part = `${ready}/${id}.part.mp4`;
      if (!existsSync(out)) {
        await ask(
          "ffmpeg",
          "-v",
          "error",
          "-y",
          "-i",
          file,
          "-map",
          "0:v:0",
          "-map",
          "0:a:0",
          "-c",
          "copy",
          ...add,
          "-movflags",
          "+faststart",
          part,
        );
        renameSync(part, out);
      }
      // ffmpeg и при -c copy возвращает ложные опорные кадры, а essence их не видит
      if ((await fixKeyframes(out)).n === null) throw new Error("оглавление не разобрал");
      const [was, now] = await Promise.all([essence(file), essence(out)]);
      if (was !== now || tint(await looks(out)).length) throw new Error(`не совпало\n${was}\n${now}`);
      if (replace) {
        linkSync(file, `${old}/${id}.mp4`); // копия уже есть: ошибка, прежнюю не затираем
        renameSync(out, file);
      }
      console.log("готов", id, add[1]!.slice(-1));
    } catch (e) {
      rmSync(out, { force: true });
      console.error("ОШИБКА", id, String(e));
      process.exitCode = 1;
    }
  }
}
await Promise.all(Array.from({ length: 6 }, work));
