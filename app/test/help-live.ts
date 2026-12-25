/** Разовая проверка подсказок с НАСТОЯЩЕЙ моделью: тратит ключ, поэтому запускает владелец.
 *  Запуск: bun run test help-live. Другой ключ: bun test/help-live.ts --real ФАЙЛ.env
 *  Десять вопросов о приложении и четыре обычные реплики, по одному запросу на каждую, четыре за раз. */
import { parseEnv } from "node:util";
import { topic } from "../help.ts";
import { Brain } from "../server/brain.ts";
import { type Aid, chosen, type Now, pickTopics, spoken } from "../server/help.ts";

if (process.argv[2] !== "--real") {
  console.log("Проверка идёт с настоящей моделью и тратит ключ. Согласны: bun test/help-live.ts --real");
  process.exit(1);
}
const file = Bun.file(process.argv[3] ?? process.env.HOME_ENV ?? `${import.meta.dir}/../../data/.env`);
if (!(await file.exists())) throw new Error("Нет файла с ключом, назовите его вторым словом");
const env = parseEnv(await file.text()) as Record<string, string>;

const base: Now = { on: true, mode: "clip", paused: false, mute: false, doing: "", solo: false, tvs: 1 };
/** Вопрос, что в эфире, какую тему ждём (null: обычный разговор) и какое слово обязано прозвучать */
const CASES: [text: string, now: Partial<Now>, want: string | null, word?: RegExp][] = [
  ["где поменять песню", {}, "sleduyushchaya", /дальше|стрелк/i],
  ["где поменять песню", { mode: "game", doing: "Музыкальная битва" }, "sleduyushchaya", /игр/i],
  ["как подключть тилефон", {}, "telefon-pult", /код/i],
  ["Нету звука!!", { mute: true }, "zvuk", /без звука/i],
  ["нет звука", { paused: true }, "zvuk", /пауз/i],
  ["что будет в полночь", {}, "polnoch", /ещё/i],
  ["как убрать субтитры", {}, "slova", /музык/i],
  ["как заказать песню", { solo: true }, "zakaz", /музык/i],
  ["как поставить на паузу", { on: false }, "pauza", /поехали/i],
  ["где в приложении кнопка заказа пиццы", {}, "napisat-nam"],
  ["Скажи тост за бабушку", {}, null],
  ["Расскажи короткий новогодний анекдот.", {}, null],
  ["Коля играет на гитаре", {}, null],
  ["что подарить тёще", {}, null],
];
const song = { id: "x", artist: "Группа «Майонез»", title: "Тает салат" } as Parameters<Brain["answer"]>[2];
const brain = new Brain(env);
let bad = 0;
async function ask([text, more, want, word]: (typeof CASES)[number]) {
  const topics = pickTopics(text);
  const aid: Aid | undefined = topics.length ? { topics, now: { ...base, ...more } } : undefined;
  const from = performance.now();
  const { say, help } = await brain.answer(text, [], song, [], "22:15", aid);
  const ms = Math.round(performance.now() - from);
  const got = aid ? (chosen(aid, help)?.id ?? null) : null;
  const notes = [
    got === want ? "" : `тема ${got}, ждали ${want}`,
    aid && say === spoken(aid) ? "модель промолчала, ответила справка" : "",
    word && !word.test(say) ? "нет главного слова" : "",
    /https?:|dorblu|\/help|#/.test(say) ? "прочитал адрес" : "",
    want && help !== undefined && help !== null && !topic(help) ? `придумал номер ${help}` : "",
  ].filter(Boolean);
  if (notes.length) bad++;
  console.log(
    `${notes.length ? "СМОТРИ" : "ок"} ${ms} мс | ${text}\n   ${say}${notes.length ? `\n   ! ${notes.join("; ")}` : ""}`,
  );
}
for (let i = 0; i < CASES.length; i += 4) await Promise.all(CASES.slice(i, i + 4).map(ask));
console.log(bad ? `\nПосмотрите глазами: ${bad} из ${CASES.length}` : `\nВсе ${CASES.length} хорошо`);
process.exit(bad ? 1 : 0);
