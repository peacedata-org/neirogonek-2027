/** «Показать кнопку»: дорога к настоящей кнопке пульта для тем справки (help.ts, поле show). Общие с лендингом лежат в legend.ts. */
import { game, GUESTS, LEGENDS, type Legend, type Step, tab } from "./legend.ts";

const screen = tab("screen", "Пульт");
const music = tab("music", "Музыка");
const more = tab("more", "Ещё");
const host: Step[] = [
  tab("home", "Игры"),
  { at: "#home .w[data-open=host]", name: "Аркадий", text: "Нажмите «Аркадий»" },
];
const early = (how: string, ...steps: Step[]): Legend => ({ how, steps, early: true });
const question = { at: "#own", name: "Вопрос", text: "Впишите вопрос и ответ" };
export const prepareQuestions = early("Как добавить вопрос", ...GUESTS, question);
const tile = (how: string, k: number, name: string) =>
  early(how, tab("home", "Игры"), { at: `#shows button:nth-child(${k})`, name, text: `Нажмите «${name}»` });

/** solo: эфир на этом же телефоне. Плеер там переехал из «Музыки» на «Пульт» */
export function paths(solo: boolean): Record<string, Legend | undefined> {
  const player = solo ? screen : music;
  return {
    ...LEGENDS,
    start: { ...LEGENDS.start!, song: true },
    code: early("Где код", screen, {
      at: "#screen [data-a=qr]",
      name: solo ? "Позвать экран" : "Код пульта",
      text: solo ? "Нажмите «Позвать экран»" : "Нажмите «Код пульта»: он появится на экране",
    }),
    evening: early(
      "Где код и пароль",
      more,
      { at: "#evening summary", name: "Код вечера", text: "Откройте эту строку" },
      { at: "#evening[open] .pass", name: "Цифры", text: "Вот код и пароль этого вечера" },
    ),
    renew: early("Как начать новый вечер", more, {
      at: "#renew",
      name: "Новый вечер",
      text: "Начинает новый вечер, а потом 10 минут возвращает прошлый",
    }),
    volume: {
      how: "Где громкость",
      steps: [
        screen,
        solo
          ? { at: "#vol, #screen [data-a=mute]", name: "Громкость", text: "Полоска или кнопки сбоку телефона" }
          : { at: "#vol", name: "Громкость", text: "Ведите пальцем. Ниже «Без звука»" },
      ],
    },
    pause: {
      how: "Где пауза",
      steps: [
        screen,
        {
          at: solo ? "#screen .acts [data-a=play], #hold" : ".pad .ok, #hold",
          name: "Пауза",
          text: "Эта же кнопка и продолжает",
        },
      ],
    },
    learn: early(
      "Где уроки",
      more,
      { at: "#teach", name: "Как это работает", text: "Нажмите «Как это работает»" },
      { at: "#tour", name: "Все кнопки", text: "Рука проведёт по всему пульту" },
    ),
    queue: early("Где очередь", music, {
      at: "#lists [data-l=up]",
      name: "Очередь",
      text: "«Очередь»: что дальше. Крестик убирает заказ",
    }),
    link: early("Как добавить клип", music, {
      at: "#finder",
      name: "Поле",
      text: "Вставьте ссылку и нажмите «Добавить в очередь»",
    }),
    tune: early(
      "Как выбрать песни",
      music,
      { at: "#tune", name: "Настроение", text: "Нажмите «Какое настроение?»" },
      { at: "#moods button", name: "Карточки", text: "Выбирайте сколько угодно" },
    ),
    midnight: early("Что будет в полночь", more, {
      at: "#eve-remote .picks",
      name: "В полночь",
      text: "Выберите, как встретить",
    }),
    words: early(
      "Где слова песен",
      music,
      { at: "#words summary", name: "Слова", text: "Нажмите «Слова песен»" },
      {
        at: "#words[open] [data-a=kar]",
        name: "Включить",
        text: "Переключите «Слова на экране». Сдвинуть слова можно ниже",
      },
    ),
    seek: {
      how: "Как перемотать",
      song: true,
      steps: [player, { at: "#seek", name: "Полоска", text: "Ведите пальцем по полоске" }],
    },
    hush: {
      how: "Как унять Аркадия",
      // На самом телефоне вместо плеера в игре стоят её кнопки
      song: solo,
      steps: [
        player,
        { at: "#hush", name: "Аркадий, тихо!", text: "Нажмите, и он замолчит. Ещё раз: снова заговорит" },
      ],
    },
    facts: early("Что он помнит", ...host, { at: "#facts, #memo", name: "Память", text: "Крестик стирает запись" }),
    texting: {
      ...early(
        "Как написать в СМС-чат",
        screen,
        { at: "#texts", name: "СМС-чат", text: "Нажмите «СМС-чат»" },
        { at: "#sms", name: "Сообщение", text: "Напишите и нажмите «Отправить»" },
      ),
      song: !solo, // в игре на месте круга стоят её кнопки
    },
    whisper: early("Как прошептать", ...host, {
      at: "#whisper",
      name: "Прошептать",
      text: "Напишите выше и нажмите сюда",
    }),
    potter: { how: "Как начать игру", steps: game("potter", "Нажмите «Гарри Поттер»") },
    frame: { how: "Как начать игру", steps: game("frame", "Нажмите «Что за кадром?»") },
    art: { how: "Как начать игру", steps: game("art", "Нажмите «Нейросеть сошла с ума»") },
    movies: { how: "Как начать игру", steps: game("movies", "Нажмите «Кино наоборот»") },
    karaoke: tile("Как включить караоке", 1, "Караоке"),
    news: early("Как прислать новость", ...GUESTS, {
      at: "#news form",
      name: "Новость",
      text: "Напишите и нажмите «Прислать»",
    }),
    missions: early(
      "Как получить задание",
      ...GUESTS,
      { at: "#party .add", name: "Имена", text: "Впишите имена всех за столом" },
      { at: "#party .free button", name: "Своё имя", text: "Нажмите на своё имя" },
    ),
    awards: early("Как вручить премию", ...GUESTS, {
      at: "#party .add",
      name: "Имена",
      text: "Впишите имена, потом плитка «Премия»",
    }),
    own: early(
      "Как добавить вопрос",
      tab("home", "Игры"),
      { at: "#mine", name: "Свои вопросы", text: "Нажмите «Вопросы от своих»" },
      question,
    ),
    contact: early("Куда написать", more, {
      at: "#evening ~ .talk summary",
      name: "Обратная связь",
      text: "Здесь почта и Телеграм",
    }),
  };
}
