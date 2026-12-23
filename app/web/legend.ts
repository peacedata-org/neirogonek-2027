import type { View } from "../shared.ts";

/** Шаг подсказки: где кнопка, как она называется, что сделать и когда этот шаг уместен */
type Step = { at: string; name: string; text: string; when?: (p: View) => boolean };
type Legend = { how: string; steps: Step[] };

const tab = (page: string, name: string): Step => ({
  at: `.dock [data-t=${page}]`,
  name,
  text: `Откройте внизу «${name}»`,
});
const inMenu = (p: View) => p.mode === "menu";
const inGame = (p: View) => p.mode === "game";
const game = (choose: string): Step[] => [
  tab("screen", "Пульт"),
  { at: "#screen .side [data-a=menu]", name: "Меню", text: "Нажмите «Меню»", when: (p) => !inGame(p) },
  { at: ".pad .ok", name: "Окей", text: choose, when: inMenu },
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
      tab("music", "Эфир"),
      { at: "#lists [data-l=all]", name: "Все песни", text: "Откройте «Все песни»" },
      {
        at: "#lists:has([data-l=all][aria-selected=true]) ~ #list .row button",
        name: "Песня",
        text: "Нажмите песню: в очередь. ▶: сразу",
      },
    ],
  },
  battle: { how: "Как начать битву", steps: game("Битва первая в меню: жмите «Окей»") },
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
  guess: { how: "Как начать угадайку", steps: game("Стрелками выберите игру, потом «Окей»") },
  ask: {
    how: "Как спросить Аркадия",
    steps: [
      tab("home", "Главная"),
      { at: "#home .w[data-open=host]", name: "Аркадий", text: "Нажмите «Аркадий»" },
      { at: "#ask #text", name: "Вопрос", text: "Напишите и нажмите «Сказать»" },
    ],
  },
  moment: {
    how: "Как устроить момент",
    steps: [
      tab("guests", "Гости"),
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
  { at: ".pad .ok", name: "Окей", text: "Сначала «Окей»: включить эфир" },
];
