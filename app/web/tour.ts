/** Туториал. Короткий, семь шагов, идёт на лендинге и в первый раз на телефоне. Полный, по всем кнопкам, ждёт в «Ещё».
 *  Остальное подсказываем по одному разу, когда гость сам открыл вкладку. */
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
  /** Кнопка пульта от телевизора: когда эфир идёт на самом телефоне, её нет */
  tv?: boolean;
  /** Продолжение прошлого шага: номер у них общий */
  part?: boolean;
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
/** Песня, которую ещё не заказали */
const FREE = "#list .row:not(.on):not(.q) button";
/** Песню заказали с этого телефона. Заказов прибавляют и сосед, и перестановка, и «Назад», но у «Назад» другая песня */
const ordered = (p: View, old: View) => p.n === old.n && !!p.orders?.some((id) => !old.orders?.includes(id));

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
    // Он ответит вслух на весь вечер.
    loud: true,
    look: true,
    prep() {
      const field = $<HTMLInputElement>("text");
      if (!field.value) field.value = "Как получить тайную миссию?";
    },
    done: (p, old) => p.thinking && !old.thinking,
    here: away,
  },
  {
    at: "#aid",
    text: "Аркадий говорит с экрана, а точный ответ появится здесь",
    page: "host",
    loud: true,
    look: true,
    here: away,
  },
  screen("#vol", "Ведите пальцем: громкость", (p, old) => p.vol !== old.vol),
  screen("#screen [data-a=mute]", "«Без звука»: если зазвонил телефон", (p) => p.mute),
  screen("#screen [data-a=mute]", "Поговорили? Верните звук", (p, old) => old.mute && !p.mute),
  screen("#screen .side [data-a=menu]", "«Меню»: игры и передачи", (p) => p.mode === "menu", { tv: true }),
  screen(go("studio"), "«Студия»: Аркадий без песен", (p) => p.mode === "studio"),
  screen(go("rest"), "«Мы едим»: тише, в эфире кошка Соня", (p) => p.mode === "rest"),
  screen(go("tv"), "«На ТВ»: эфир молчит, пока смотрите обычный канал", (p) => p.mode === "tv"),
  screen(go("clip"), "«Клип»: и снова песни", (p, old) => old.mode === "tv" && p.mode === "clip"),
  screen("#screen [data-a=qr]", "«Код пульта»: позвать ещё один телефон", (p) => p.qr, { tv: true }),
  screen("#screen [data-a=qr]", "Ещё раз: спрятать код", (p, old) => old.qr && !p.qr, { tv: true }),
  { at: ".dock [data-t=music]", text: "«Музыка»: все песни и очередь", here: shown("music") },
  { at: "#finder", text: "Здесь ищут песню. Сюда же вставляют ссылку на клип", page: "music", look: true },
  {
    at: "#lists [data-l=all]",
    text: "Откройте «Все песни»",
    page: "music",
    here: () => !!document.querySelector("#lists [data-l=all][aria-selected=true]"),
  },
  {
    at: FREE,
    text: "Нажмите на песню: встанет в очередь",
    page: "music",
    done: ordered,
  },
  { at: ".dock [data-t=home]", text: "«Игры»: здесь игры и передачи", here: shown("home") },
  { at: "#plays", text: "Нажали на плитку, и она уже на телевизоре", page: "home", look: true },
  { at: ".dock [data-t=more]", text: "«Ещё»: справка, ролики, код вечера, связь с нами", here: shown("more") },
  { at: "#toGuests", text: "«Гости»: всё про вашу компанию", page: "more", here: shown("guests") },
  {
    at: "#party .add",
    text: "Впишите всех за столом: по именам раздаются миссии и награды",
    page: "guests",
    look: true,
  },
  { at: "#news form", text: "Ваша новость: Аркадий объявит её в эфире", page: "guests", look: true },
  { at: "#own", text: "«Вопросы от своих»: для игры нужно хотя бы три вопроса", page: "guests", look: true },
];

/** Спросить Аркадия и увидеть ответ: шаги у обоих туториалов общие */
const [say, answer] = ["#ask button:not(#whisper)", "#aid"].map((at) => TOUR.find((x) => x.at === at)!);
const part = { part: true };
/** Первые шаги: от каждого сразу что-то происходит */
export const QUICK: Stop[] = [
  { ...TOUR[0]! },
  { at: ".dock [data-t=music]", text: "Закажите песню: откройте «Музыка»", here: shown("music") },
  {
    at: "#lists [data-l=all]",
    text: "Здесь все песни",
    page: "music",
    here: () => !!document.querySelector("#lists [data-l=all][aria-selected=true]"),
    ...part,
  },
  {
    at: FREE,
    text: "Нажмите на любую: она встанет в очередь",
    page: "music",
    done: (p, old) => ordered(p, old) || (p.n > old.n && !$("music").hidden),
    ...part,
  },
  screen(
    pad("right"),
    "Теперь ▶ два раза: и ваша песня в эфире",
    (p, old) => p.n > old.n && (!old.intro || p.q < old.q),
    player,
  ),
  screen(".pad .ok", "«Пауза»: если зовут к столу", (p) => p.on && p.paused, player),
  screen(".pad .ok", "И ещё раз: поехали дальше", (p, old) => old.paused && !p.paused, { tv: true, ...part }),
  { at: ".dock [data-t=home]", text: "Сыграем? Откройте «Игры»", here: shown("home") },
  {
    at: "#plays",
    text: "Нажали на плитку, и игра уже на телевизоре",
    page: "home",
    look: true,
    done: (p) => p.mode === "game" || p.mode === "story",
    ...part,
  },
  {
    at: "#home .w[data-open=host]",
    text: "Не нашли кнопку? Спросите Аркадия",
    page: "home",
    here: shown("host"),
  },
  { ...say!, ...part },
  { ...answer!, ...part },
  {
    at: "#home [data-a=qr]",
    text: "Позовите остальных: код появится на телевизоре",
    page: "home",
    done: (p) => p.qr,
    loud: true,
    tv: true,
  },
  {
    at: "#home [data-a=qr]",
    text: "Все зашли? Нажмите ещё раз, код спрячется",
    page: "home",
    done: (p, old) => old.qr && !p.qr,
    loud: true,
    tv: true,
    ...part,
  },
];
/** Какой по счёту шаг и сколько их всего */
export function count(tour: Stop[], stop: Stop): [number, number] {
  const heads = (list: Stop[]) => list.filter((x) => !x.part).length;
  return [heads(tour.slice(0, tour.indexOf(stop) + 1)), heads(tour)];
}
/** Подсказки вкладок: один раз, когда гость сам её открыл */
export const NOTES: Record<string, { at: string; text: string }> = {
  screen: {
    at: "#screen [data-go=rest]",
    text: "Сели за стол? «Мы едим» сделает тише. «На ТВ»: эфир молчит, пока смотрите обычный канал",
  },
  guests: { at: "#party .add", text: "Впишите всех за столом: по именам раздаются миссии и награды" },
  more: { at: "#teach", text: "Здесь справка и ролики. А ещё можно пройти по всем кнопкам подряд" },
};

const TABS: Record<string, string> = { screen: "Пульт", music: "Музыка", home: "Игры", more: "Ещё" };
/** Куда показать прямо сейчас: гость мог уйти на другую вкладку, в игру или поставить паузу */
export function aimAt(stop: Stop, p: View): { at: string; text: string } {
  if (stop.page && $(stop.page).hidden) {
    // «Гости» открывают из «Ещё»
    if (stop.page === "guests" && !$("more").hidden) return { at: "#toGuests", text: "Нажмите «Гости»" };
    const page = stop.page === "guests" ? "more" : stop.page;
    return { at: `.dock [data-t=${page}]`, text: `Откройте внизу «${TABS[page]}»` };
  }
  if (stop.page !== "screen") return stop;
  if (p.on && p.paused && p.mode !== "tv")
    return { at: ".pad .ok, #screen .acts [data-a=play], #hold", text: "Снимите с паузы, поедем дальше" };
  if (p.mode === "game" || p.mode === "story") return { at: "#stop", text: "Идёт передача. Можно закончить её здесь" };
  if (stop.player && (p.panel !== null || (p.mode !== "clip" && p.mode !== "rest")))
    return { at: go("clip"), text: "«Клип»: вернуться к песне" };
  return stop;
}
