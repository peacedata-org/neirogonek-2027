/** Убирает из клипов ложные опорные кадры, на которых перемотка в Chrome падает. ffmpeg возвращает их при каждой пересборке, даже с -c copy.
 *  Запуск из корня: bun tools/playlist/keyframes.ts ФАЙЛ [ФАЙЛ...]. Правит файл на месте, кадры и звук не меняются */
import { fixKeyframes } from "../../app/server/keyframes.ts";

for (const file of process.argv.slice(2)) {
  const { n } = await fixKeyframes(file);
  console.log(n === null ? "Оглавление не разобрал, файл не тронут:" : `Убрал ложных: ${n}`, file);
  if (n === null) process.exitCode = 1;
}
