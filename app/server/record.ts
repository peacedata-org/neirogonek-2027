/** Озвучивает постоянные реплики в data/phrases: `bun server/record.ts`, для пробы без записи `--count`. */
import { ROOT } from "./root.ts";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { library } from "./library.ts";
import { phrases } from "./phrases.ts";
import { Voice } from "./voice.ts";

const DATA = process.env.SHOW_DATA ?? `${ROOT}/../data`;
/** Другую папку берём, когда готовим новый голос, а в эфире ещё звучит прежний */
const KEPT = process.env.SHOW_PHRASES ?? `${DATA}/phrases`;
/** Место в очереди голоса оставляем живым гостям */
const TOGETHER = 6;

mkdirSync(KEPT, { recursive: true });
// Своя папка: живой дубль, прочитанный наспех, постоянной записью не станет
const DRAFT = `${KEPT}/../record`;
const voice = new Voice(DRAFT, KEPT);
const { quiz, songs } = await library(DATA);
const list = phrases(quiz, songs);
const todo = list.filter((x) => !existsSync(`${KEPT}/${voice.name(x)}.mp3`));
console.log(`Постоянных реплик: ${list.length}, осталось озвучить: ${todo.length}`);
if (process.argv.includes("--count")) process.exit();

let done = 0;
let failed = 0;
/** Голос выключен: столько отказов подряд */
let row = 0;
const worker = async () => {
  for (let x = todo.shift(); x; x = todo.shift()) {
    const name = await voice.say(x, true);
    row = name ? 0 : row + 1;
    if (name) renameSync(`${DRAFT}/${name}.mp3`, `${KEPT}/${name}.mp3`);
    else console.log(`Не вышло ${++failed}: ${x}`);
    if (row > 20) return;
    if (++done % 200 === 0) console.log(`Озвучено: ${done}`);
  }
};
await Promise.all(Array.from({ length: TOGETHER }, worker));
// Реплику переписали или убрали: старая запись не нужна. Есть пропуски: ничего не трогаем, вдруг новый голос лёг
const wanted = new Set(list.map((x) => `${voice.name(x)}.mp3`));
if (!failed) for (const f of readdirSync(KEPT)) if (!wanted.has(f)) rmSync(`${KEPT}/${f}`);
console.log(failed ? `Не получилось: ${failed}. Голос включён? Запустите ещё раз` : "Все реплики озвучены");
process.exit(failed ? 1 : 0);
