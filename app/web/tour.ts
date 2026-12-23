/** Туториал: проходит по всем кнопкам пульта, рука показывает каждую. Идёт на лендинге и в первый раз на телефоне. */
import type { View } from "../shared.ts";
import { $ } from "./dom.ts";

export type Stop = {
  at: string;
  text: string;
  /** На какой вкладке кнопка. Пусто: на любой */
  page?: string;
  /** Кнопка плеера, нужна играющая песня */
  player?: boolean;
  /** Меняет эфир у всех. Гостю, пришедшему посреди вечера, такое не предлагаем */
  loud?: boolean;
  /** Нажимать не обязательно: показали, рассказали, «Понятно» */
  look?: boolean;
  /** На лендинге этой кнопки нет */
  real?: boolean;
  /** Кнопка пульта от телевизора: когда эфир идёт на самом телефоне, её нет */
  tv?: boolean;
  /** Перед шагом: подготовить поле */
  prep?: () => void;
  /** Получилось. Засчитываем, даже если гость забежал вперёд */
  done?: (p: View, old: View) => boolean;
  /** Получилось, но смотрим только на своём шаге: вкладка открыта, список показан */
  here?: () => boolean;
};

const pad = (a: string) => `.pad [data-a=${a}]`;
const go = (mode: string) => `#screen [data-go=${mode}]`;
const shown = (page: string) => () => !$(page).hidden;
/** Ушёл от Аркадия сам: обратно не тянем, идём к следующей кнопке */
const away = () => !!$("host").hidden;
const screen = (at: string, text: string, done: Stop["done"], more: Partial<Stop> = {}): Stop => ({
  at,
  text,
  done,
  page: "screen",
  loud: true,
  ...more,
});
const player = { player: true, tv: true };
const real = { real: true };

export const TOUR: Stop[] = [
  { at: "#start, .pad .ok, #begin", text: "Начинаем эфир: нажмите сюда", done: (p) => p.on, loud: true },
  screen(pad("right"), "▶ два раза: следующая песня", (p, old) => p.n > old.n && !old.intro, player),
  screen(pad("right"), "Подержите ▶: перемотка", (p, old) => p.seek > old.seek && p.pos > 1, player),
  screen(pad("left"), "◀: песня с начала. Два раза: прошлая", (p) => p.again?.a === "left", player),
  screen(".pad .ok", "«Пауза»: всё замерло", (p) => p.on && p.paused, player),
  screen(".pad .ok", "И ещё раз: поехали дальше", (p, old) => old.paused && !p.paused, { tv: true }),
  screen(pad("up"), "«Настройки»: слова, голос, громкость", (p) => p.panel !== null, player),
  screen(
    "#screen .side [data-a=back]",
    "«Назад»: закрыть настройки",
    (p, old) => old.panel !== null && p.panel === null,
    { tv: true },
  ),
  {
    at: "#chat",
    text: "«Аркадий»: спросите о чём угодно, даже где какая кнопка",
    page: "screen",
    here: shown("host"),
  },
  {
    at: "#ask button:not(#whisper)",
    text: "Вопрос уже написан. Нажмите «Сказать»",
    page: "host",
    // Он ответит вслух на весь вечер. На лендинге не спрашиваем: там эфир для показа
    loud: true,
    real: true,
    look: true,
    prep() {
      const field = $<HTMLInputElement>("text");
      if (!field.value) field.value = "Где поменять песню?";
    },
    done: (p, old) => p.thinking && !old.thinking,
    here: away,
  },
  {
    at: "#aid",
    text: "Аркадий говорит с экрана, а точный ответ появится здесь",
    page: "host",
    loud: true,
    real: true,
    look: true,
    here: away,
  },
  screen("#vol", "Ведите пальцем: громкость", (p, old) => p.vol !== old.vol),
  screen("#screen [data-a=mute]", "«Без звука»: если зазвонил телефон", (p) => p.mute, real),
  screen("#screen [data-a=mute]", "Поговорили? Верните звук", (p, old) => old.mute && !p.mute, real),
  screen("#screen .side [data-a=menu]", "«Меню»: игры и передачи", (p) => p.mode === "menu", { tv: true }),
  screen(go("studio"), "«Студия»: Аркадий без песен", (p) => p.mode === "studio"),
  screen(go("rest"), "«Мы едим»: тише, в эфире кошка Соня", (p) => p.mode === "rest"),
  screen(go("tv"), "«На ТВ»: эфир молчит, пока смотрите обычный канал", (p) => p.mode === "tv"),
  screen(go("clip"), "«Клип»: и снова песни", (p, old) => old.mode === "tv" && p.mode === "clip"),
  screen("#screen [data-a=qr]", "«Код пульта»: позвать ещё один телефон", (p) => p.qr, { real: true, tv: true }),
  screen("#screen [data-a=qr]", "Ещё раз: спрятать код", (p, old) => old.qr && !p.qr, { real: true, tv: true }),
  { at: ".dock [data-t=music]", text: "«Музыка»: все песни и очередь", here: shown("music") },
  {
    at: "#lists [data-l=all]",
    text: "Откройте «Все песни»",
    page: "music",
    here: () => !!document.querySelector("#lists [data-l=all][aria-selected=true]"),
  },
  {
    at: "#list .row button",
    text: "Нажмите на песню: встанет в очередь",
    page: "music",
    done: (p, old) => p.q > old.q,
  },
  { at: ".dock [data-t=guests]", text: "«Гости»: всё про вашу компанию", here: shown("guests") },
  {
    at: "#party .add",
    text: "Впишите всех за столом: по именам раздаются миссии и награды",
    page: "guests",
    look: true,
  },
  { at: "#news form", text: "Ваша новость: Аркадий объявит её в эфире", page: "guests", look: true },
  { at: "#own", text: "Вопросы о своих: из них выйдет игра про вас", page: "guests", look: true },
  { at: ".dock [data-t=home]", text: "«Игры»: здесь игры и передачи", here: shown("home") },
  { at: "#plays", text: "Нажали на плитку, и она уже на телевизоре", page: "home", look: true },
  { at: ".dock [data-t=more]", text: "«Ещё»: справка, ролики, код вечера, связь с нами", here: shown("more") },
];

const TABS: Record<string, string> = { screen: "Пульт", music: "Музыка", home: "Игры", guests: "Гости" };
/** Куда показать прямо сейчас: гость мог уйти на другую вкладку, в игру или поставить паузу */
export function aimAt(stop: Stop, p: View): { at: string; text: string } {
  if (stop.page && $(stop.page).hidden) {
    const text = `Откройте внизу «${TABS[stop.page]}»`;
    return { at: `.dock [data-t=${stop.page}]`, text };
  }
  if (stop.page !== "screen") return stop;
  if (p.on && p.paused && p.mode !== "tv") return { at: ".pad .ok, #hold", text: "Снимите с паузы, поедем дальше" };
  if (p.mode === "game" || p.mode === "story") return { at: "#stop", text: "Идёт передача. Можно закончить её здесь" };
  if (stop.player && (p.panel !== null || (p.mode !== "clip" && p.mode !== "rest")))
    return { at: go("clip"), text: "«Клип»: вернуться к песне" };
  return stop;
}
