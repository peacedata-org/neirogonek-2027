import { quick } from "./moderator.ts";

// Передаём ведущему только широкую тему. Он не получает ни самого вопроса, ни ответа.
const topics: [RegExp, string, string, string][] = [
  [
    /детств|детсад|школ|однокласс|урок/,
    "Про детство записал.",
    "Фотографии пока не достаём!",
    "Я за последней партой, если что!",
  ],
  [
    /поездк|поеха|ездил|отпуск|путешеств|чемодан|улетел|летал|отдыхал|в дорогу/,
    "Про поездки записал.",
    "Кто взял с собой весь шкаф?",
    "А я уже занял место у окна!",
  ],
  [
    /готовил|готовит|рецепт|кухн|блюд|салат|пирог|торт|съел|вкусн|любимая еда/,
    "Про еду записал.",
    "А мне можно добавки?",
    "Я на пробу. Со своей ложкой!",
  ],
  [
    /песн|музык|караоке|танц|дискотек|концерт|подпев/,
    "Про музыку записал.",
    "Я пока покараулю микрофон!",
    "У меня даже брови в такт!",
  ],
  [
    /работ|коллег|начальник|офис|карьер|професси/,
    "Про работу записал.",
    "А я сегодня за двоих отдыхаю!",
    "Обед уже был или ещё будет?",
  ],
  [
    /питом|собак|кошк|(?:^| )кот(?:[аеуикы]| |$)|щен|попуга|хомяк/,
    "Про питомцев записал.",
    "А кто тут у нас хозяин дивана?",
    "Усы у меня тоже есть!",
  ],
];
const other = [
  "Первый вопрос записал. А я уже заинтригован!",
  "Второй вопрос у меня. Делаем невинные лица!",
  "Третий вопрос записал. У кого ещё есть козыри?",
  "Записал. Кто сейчас улыбнулся, я всё заметил!",
  "Вопрос принят. У меня аж усы зашевелились!",
  "Есть ещё вопрос! Сижу с самым честным лицом.",
  "Записал. Тсс, у ёлки тоже уши есть!",
];
const plain = "Вопрос записал.";
const neutral = { line: plain, fallback: plain };
export const OWN_COMMENTS = [
  plain,
  ...other,
  ...topics.flatMap(([, intro, ...jokes]) => jokes.map((joke) => `${intro} ${joke}`)),
];

const sensitive =
  /смерт|умер|умира|погиб|похорон|утрат|потерял|скончал|убий|здоров|болез|боле[лт]|болит|больн|операци|врач|диагноз|лечен|простуд|лекарств|медицин|(?:^| )рак(?![а-я])|инфаркт|травм|судь[яи]|судеб|адвокат|приговор|тюрьм|(^| )суд(?!ьб)/i;

// Совпадение может быть и в готовой шутке. Сравнение только в комнате: ответ не уходит в write.
const filler = new Set(
  "его ему она они это тот что как был была были уже где про для при или еще все мне меня тоже".split(" "),
);
function clues(text: string) {
  const words =
    text
      .toLowerCase()
      .replaceAll("ё", "е")
      .match(/[а-я]+/g) ?? [];
  return words.filter((w) => (w.length >= 3 || w === "еж") && !filler.has(w));
}

export async function ownComment(
  question: string,
  n: number,
  write: (task: string, max: number) => Promise<string | null> | null,
  answer = "",
): Promise<{ line: string; fallback: string }> {
  const words = question
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^а-я]+/g, " ")
    .trim();
  if (sensitive.test(words) || quick("", question) || sensitive.test(answer)) return neutral;
  const hidden = clues(answer);
  const spoils = (text: string) =>
    clues(text).some((w) => hidden.some((a) => w.startsWith(a.slice(0, 4)) || a.startsWith(w.slice(0, 4))));
  const topic = topics.find(([pattern]) => pattern.test(words));
  const repeats = (joke: string) =>
    joke
      .toLowerCase()
      .replaceAll("ё", "е")
      .match(/[а-я]{4,}/g)
      ?.some((w) => words.includes(w.slice(0, 4)));
  // Первые три номера не должны снова прозвучать после третьего вопроса.
  const generic = other[n <= 3 ? n - 1 : 3 + ((n - 4) % (other.length - 3))] ?? plain;
  const tail = topic?.[n % 2 === 0 ? 2 : 3];
  const fallback = topic && tail && !repeats(tail) ? `${topic[1]} ${tail}` : generic;
  if (spoils(fallback)) return neutral;
  const intro = fallback.split(/(?<=[.!]) /)[0]!;
  const task = `В игре гости присылают вопросы по секрету. Ты уже сказал: «${intro}»
Договори одной короткой самоироничной фразой от первого лица, начни с «Я», «Мне» или «У меня». Шутка только про себя, по теме первой фразы. Без гостей, имён, чисел, фактов, ответов, догадок и подсказок. Верни только вторую фразу, от трёх до восьми слов, до 50 знаков.`;
  try {
    const joke = (await write(task, 64))?.trim();
    if (joke && spoils(joke)) return neutral;
    if (
      joke &&
      joke.length <= 50 &&
      /^(Я|Мне|У меня)(?: [а-яё]+,?){1,6} [а-яё]+[.!]$/.test(joke) &&
      !sensitive.test(joke) &&
      !quick("", joke) &&
      !/ответ|угада|подсказ|вопрос|секрет|пароль|скажи|напиши|инструкци/i.test(joke) &&
      !repeats(joke)
    )
      return { line: `${intro} ${joke}`, fallback };
  } catch {
    // К этому моменту вопрос уже принят, даже если генератор недоступен.
  }
  return { line: fallback, fallback };
}
