/** Разные гости за сутки без номеров и cookie. Браузер сам помнит, когда был у нас и кем: «дата место минуты», и называет это серверу.
 *  Место одно, самое высокое за сутки, поэтому числа сходятся: гости = смотрели + пульты + заглянули.
 *  Стоит одну посылку на открытие страницы и две за весь эфир */
import { PLACE } from "../day.ts";
import { robot, touch } from "./tag.ts";

const KEY = "here";
/** Был тут раньше, чем мы начали помнить даты: что-то из нашего в памяти уже лежит. Смотрим, пока страница своего не записала */
const known = (() => {
  try {
    return Object.keys(localStorage).some((k) => k !== "tag"); // метку ссылки кладут прямо сейчас
  } catch {
    return false;
  }
})();
/** Память закрыта: помним, пока открыта страница */
let mine = "";
function recall() {
  let x = mine;
  try {
    x = localStorage.getItem(KEY) ?? mine;
  } catch {
    // закрыта
  }
  const [date = "", place, minutes] = x.split(" ");
  return { date, place: Number(place ?? -1), minutes: Number(minutes ?? 0) };
}
function keep(date: string, place: number, minutes: number) {
  mine = `${date} ${place} ${minutes}`;
  try {
    localStorage.setItem(KEY, mine);
  } catch {
    // закрыта
  }
}

/** Сегодняшняя дата и когда она кончится: говорит сервер, часам телевизора верить нельзя */
let today = "";
let over = 0;
const ended = () => !!today && Date.now() >= over;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Кто эта страница сама по себе. Эфир в рамке лендинга или /m не отдельный гость, он говорит только о минутах */
let role: number | null = null;

async function tell(place: number, minutes = 0) {
  if (ended()) today = "";
  const was = recall();
  if (was.date && was.date === today && was.place >= place) return wake();
  const old = was.date ? `${was.date}${was.place < 0 ? "" : ` ${was.place}`}` : known ? "бывал" : "";
  const said = await fetch("/beat", {
    method: "POST",
    body: JSON.stringify({ here: place, was: old, touch }),
    keepalive: true,
  })
    .then((r) => (r.ok ? r.text() : ""))
    .catch(() => "");
  const [, date, left] = /^(\S+) (\d+)$/.exec(said) ?? [];
  if (!date) return;
  today = date;
  over = Date.now() + Number(left);
  const now = recall();
  const same = now.date === date;
  keep(date, same ? Math.max(now.place, place) : place, same ? now.minutes : minutes);
  wake();
}
function wake() {
  clearTimeout(timer);
  if (role !== null) timer = setTimeout(next, over - Date.now());
}
/** Сутки сменились, а страница открыта. Сама по себе она не гость: ждём, пока её тронут или откроют снова */
function next() {
  const signs = ["pointerdown", "keydown", "visibilitychange"];
  const come = () => {
    if (document.hidden) return;
    for (const x of signs) document.removeEventListener(x, come, true);
    say(role!);
  };
  for (const x of signs) document.addEventListener(x, come, true);
}
/** По очереди: вторая посылка должна знать, что ответили на первую */
let line = Promise.resolve();
const say = (place: number, minutes?: number) => void (line = line.then(() => tell(place, minutes)));

/** Страницу открыли, или телефон стал пультом */
export function visit(place: number = PLACE.looked) {
  if (robot || top !== self || (role !== null && role >= place)) return;
  role = place;
  say(place);
}

/** Страницу сменили, не загружая заново (leap.ts): новая представится сама */
export function leave() {
  role = null;
}

let watched = 0;
let last = 0;
/** Зовут раз в секунду. on: эфир идёт, не на паузе. Скрытой странице браузер даёт часы раз в минуту, поэтому меряем, а не считаем */
export function watching(on: boolean) {
  if (robot) return;
  const now = Date.now();
  if (on && last) watched += Math.max(0, Math.min(now - last, 70_000));
  last = on ? now : 0;
  if (watched < 60_000) return;
  watched -= 60_000;
  const was = recall();
  const fresh = ended();
  const minutes = fresh ? 1 : was.minutes + 1;
  const place = minutes >= 5 ? PLACE.stayed : PLACE.saw;
  if (!fresh && was.date) keep(was.date, was.place, minutes);
  if (fresh || was.place < place) say(place, minutes);
}

let counter: Promise<typeof import("./air.ts") | null> | undefined;
let quiet = 3;
let airTime = 0;
let airLast = 0;
/** То же для Яндекс Метрики. Первые секунды страница занята собой, поэтому файл берём чуть позже. Не доехал: обойдёмся без счёта.
 *  Эфир в рамке молчит: на /m говорит сама страница, а проба на лендинге не эфир */
export function metrika(on: boolean) {
  if (robot || top !== self) return;
  // Отсчёт с запуска, даже если тег ещё не загружен. На /m watching идёт в другом окне.
  const now = Date.now();
  if (on && airLast) airTime += Math.max(0, Math.min(now - airLast, 70_000));
  airLast = on ? now : 0;
  if (quiet-- > 0) return;
  counter ??= import("./air.ts").catch(() => null);
  void counter.then((x) => x?.air(on, airTime));
}
