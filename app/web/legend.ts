import type { GameName, View } from "../shared.ts";

/** Шаг подсказки: где кнопка, как она называется, что сделать и когда этот шаг уместен */
export type Step = { at: string; name: string; text: string; when?: (p: View) => boolean };
export type Legend = {
  how: string;
  steps: Step[];
  /** Путь есть и до начала эфира: сначала «Окей» не нужен */
  early?: boolean;
  /** Нужна играющая песня: из игры сначала выходим */
  song?: boolean;
};

export const tab = (page: string, name: string): Step => ({
  at: `.dock [data-t=${page}]`,
  name,
  text: `Откройте внизу «${name}»`,
});
/** «Гости» лежат внутри «Ещё» */
export const GUESTS: Step[] = [tab("more", "Ещё"), { at: "#toGuests", name: "Гости", text: "Нажмите «Гости»" }];
const inGame = (p: View) => p.mode === "game";
export const game = (id: GameName, choose: string): Step[] => [
  { ...tab("home", "Игры"), when: (p) => !inGame(p) },
  { at: `#plays [data-air=${id}]`, name: "Плитка", text: choose, when: (p) => !inGame(p) },
  { at: "#open", name: "Игра", text: "Кнопки игры появляются сами", when: inGame },
];

/** Что нажать на пульте, чтобы увидеть то, о чём рассказывает раздел лендинга. Ключи те же, что в data-say */
export const LEGENDS: Record<string, Legend> = {
  start: {
    how: "Как листать песни",
    steps: [
      tab("screen", "Пульт"),
      { at: ".pad [data-a=right]", name: "Дальше", text: "Нажмите ▶ два раза: следующая песня" },
    ],
  },
  music: {
    how: "Как заказать песню",
    steps: [
      tab("music", "Музыка"),
      { at: "#lists [data-l=all]", name: "Все песни", text: "Откройте «Все песни»" },
      {
        at: "#list.all .row:not(.on) button, #list.found .row:not(.on) button",
        name: "Песня",
        text: "Нажмите на песню: встанет в очередь",
      },
    ],
  },
  battle: { how: "Как начать битву", steps: game("battle", "Нажмите «Музыкальная битва»") },
  rest: {
    how: "Как позвать Соню",
    steps: [
      tab("screen", "Пульт"),
      { at: "#screen [data-go=rest]", name: "Мы едим", text: "Нажмите «Мы едим»" },
      {
        at: "#screen [data-go=clip]",
        name: "Клип",
        text: "Соня в эфире. «Клип» вернёт песню",
        when: (p) => p.mode === "rest",
      },
    ],
  },
  guess: { how: "Как начать угадайку", steps: game("reviews", "Нажмите «Пять звёзд, но…»") },
  ask: {
    how: "Как спросить Аркадия",
    steps: [
      tab("home", "Игры"),
      { at: "#home .w[data-open=host]", name: "Аркадий", text: "Нажмите «Аркадий»" },
      { at: "#ask #text", name: "Вопрос", text: "Напишите и нажмите «Сказать»" },
    ],
  },
  moment: {
    how: "Как устроить момент",
    steps: [
      ...GUESTS,
      { at: "#moment .quiet", name: "Особый момент", text: "Откройте «Особый момент»" },
      { at: "#moment [name=to]", name: "Имя", text: "Впишите имя, ниже есть репетиция" },
    ],
  },
  quiet: {
    how: "Как включить тишину",
    steps: [
      tab("screen", "Пульт"),
      { at: "#screen [data-go=tv]", name: "На ТВ", text: "Нажмите «На ТВ», эфир замолчит" },
      {
        at: "#screen [data-go=clip]",
        name: "Клип",
        text: "Тихо. «Клип» позовёт Аркадия обратно",
        when: (p) => p.mode === "tv",
      },
    ],
  },
};
/** Без эфира показывать нечего, поэтому сначала его включаем */
export const BEGIN: Step[] = [
  tab("screen", "Пульт"),
  { at: ".pad .ok, #begin", name: "Начать", text: "Сначала включите эфир: нажмите сюда" },
];
