/** Пауза между клипами: сколько её было всего и сколько ждали сам клип. Меряет экран: только он видит, когда клип правда
 *  пошёл. Своих таймеров нет, двенадцать раз в секунду зовёт step() из tv.ts, поэтому точность около 0,1 с.
 *  Серверу пауза уходит вместе с обычным отчётом о песне, считает её server/gaps.ts */
import type { Gap } from "../shared.ts";
import { heir, home } from "./home.ts";

/** Клип сменили, а он так и не пошёл. Раньше стольких секунд не успел бы и здоровый: так листают несколько песен подряд */
const SOON = 1;
/** Столько секунд страница молчит, только когда спало само устройство */
const SLEPT = 30;
/** За столько секунд нажатие доходит до сервера и возвращается новой песней */
const PRESSED = 3;
/** Стрелка листает песню, только когда её нажали дважды за это время, мс. Столько же ждёт сервер (TWICE в show.ts) */
const TWICE = 2500;
/** Сколько пауз ждёт связи */
const KEEP = 20;

/** Где сейчас эфир. off: вечер не включён. show: опенинг или заставка. away: полночь и «Особый момент», они приходят сами.
 *  left: зритель ушёл в меню, игру или передачу. hold: пауза с пульта, погас экран телефона или браузер ждёт нажатия.
 *  clip: клипы */
export type Place = "off" | "show" | "away" | "left" | "hold" | "clip";
/** О чём говорит Аркадий. answer: песня кончилась, а он договаривает ответ, и следующая ждёт его. song: объявляет песню,
 *  которая уже должна идти под его голос */
export type Talk = "" | "answer" | "song";
/** n: какой клип ждём. 0: прежний кончился, а новую песню сервер ещё не назвал */
type Wait = {
  n: number;
  all: number;
  wait: number;
  talk?: number;
  kept: boolean;
  head?: boolean;
  first: boolean;
  swap: boolean;
};
/** Счёт лежит в окне, которое держит эфир: сменится страница посреди паузы, и новая досчитает её с того же места.
 *  last: какой клип здесь шёл. 0: ещё никакой, -1: до песни были игра, меню или пауза, и мерить не от чего */
type Box = { v: 1; last: number; open: Wait | null; at: number; pressed: number; news: Gap[] };
declare global {
  interface Window {
    gap?: Box;
  }
}

export function makeGap() {
  const now = () => home.performance.now();
  // Прежняя страница бывает из выкладки, где пауз ещё не считали: какая песня шла до нас, тогда не знаем
  const none: Box = { v: 1, last: heir ? -1 : 0, open: null, at: now(), pressed: -Infinity, news: [] };
  const box = home.gap && home.gap.v === 1 ? home.gap : (home.gap = none);
  /** Файл, который стоит в плеере, и место, откуда он пойдёт */
  let src = "";
  let from = 0;
  /** Стрелка, которую нажали один раз */
  let first = { a: "", at: 0 };

  /** Сколько секунд назад клип сдвинулся с места. -1: ещё стоит */
  function moved(player: HTMLMediaElement) {
    const { currentTime } = player;
    if (player.src === src && !player.seeking) return currentTime > from ? currentTime - from : -1;
    src = player.src;
    from = currentTime;
    return -1;
  }
  function done(x: Wait, lost: boolean) {
    const round = (s: number) => Math.round(Math.max(0, s) * 100) / 100;
    box.news = box.news.slice(1 - KEEP);
    box.news.push({
      all: round(x.all),
      wait: round(x.wait),
      kept: x.kept,
      ...(x.head ? { head: true } : {}),
      ...(x.first ? { first: true } : {}),
      ...(x.swap ? { swap: true } : {}),
      ...(lost ? { lost: true } : {}),
      ...(x.talk ? { talk: round(x.talk) } : {}),
    });
  }
  /** Клипа не дождались. Это худший случай, из счёта он не пропадает */
  function give() {
    if (box.open && box.open.wait >= SOON) done(box.open, true);
    box.open = null;
  }

  return {
    /** Кнопку a нажали здесь, на телевизоре. player: она досталась плееру, а не меню или настройкам, где стрелки делают
     *  громче. intro: Аркадий объявляет песню, и «дальше» прервёт только его. Сменит ли она песню, решаем здесь */
    press(a: string, player: boolean, intro: boolean) {
      const at = now();
      const arrow = player && (a === "left" || a === "right");
      const again = arrow && first.a === a && at - first.at < TWICE;
      first = { a: arrow && !again ? a : "", at };
      const back = a === "prev" || (again && a === "left");
      const next = a === "next" || (again && a === "right");
      if (back || (next && !intro)) box.pressed = at;
    },
    /** Эфир уходит новой странице: досчитает она */
    pass: () => void (box.open && (box.open.swap = true)),
    /** n: номер песни вечера. set: она уже в плеере. kept: клип в запасе, head: взято его начало */
    step(
      place: Place,
      n: number,
      set: boolean,
      talk: Talk,
      player: HTMLMediaElement,
      kept: () => boolean,
      head: () => boolean,
    ) {
      const at = now();
      const dt = (at - box.at) / 1000;
      box.at = at;
      if (document.hidden || dt > SLEPT) {
        box.open = null;
        box.last = -1;
        return;
      }
      if (place === "hold") {
        // Стоим, потому что так велели: этого времени в счёте нет, а начатое ожидание досчитаем, когда паузу снимут.
        // Место в клипе тем временем могли перемотать: откуда он пойдёт, посмотрим заново
        box.pressed += dt * 1000;
        src = "";
        return;
      }
      if (place === "off") box.last = 0;
      if (place === "left") give();
      if (place === "left" || place === "away") box.last = -1;
      if (place !== "clip") return void (box.open = null);

      if (box.open && box.open.n && box.open.n !== n) give();
      if (!box.open) {
        if (box.last === n && !player.ended) return;
        if (box.last < 0) {
          if (set && moved(player) >= 0) box.last = n;
          return;
        }
        // Нажали на телефоне: экран узнаёт об этом только вместе с новой песней
        const ago = box.last && box.last !== n ? (at - box.pressed) / 1000 : Infinity;
        box.open = { n: 0, all: ago < PRESSED ? ago : 0, wait: 0, kept: false, first: !box.last, swap: false };
        src = "";
      } else {
        const { open } = box;
        // Первого клипа ждём, только когда он уже в плеере: до этого были опенинг и студия
        if (!open.first || set) open.all += dt;
        // Прежняя песня ещё стихает или Аркадий договаривает: новой пока не время
        if (open.swap || (open.n ? set : talk !== "answer")) {
          open.wait += dt;
          if (talk === "song") open.talk = (open.talk || 0) + dt;
        }
      }
      const { open } = box;
      if (!open.n && box.last !== n) {
        open.n = n;
        open.kept = kept();
        open.head = head();
        box.pressed = -Infinity; // нажатие сработало, к следующей песне оно не относится
      }
      const went = open.n && set ? moved(player) : -1;
      if (went < 0) return;
      // Между двумя взглядами клип уже сколько-то прошёл
      const late = Math.min(went, dt);
      open.all -= late;
      open.wait -= late;
      if (open.talk) open.talk = Math.min(open.talk, open.wait);
      done(open, false);
      box.open = null;
      box.last = n;
    },
    /** Что добавить к отчёту о песне */
    news: (): { gap?: Gap } => (box.news.length ? { gap: box.news[0] } : {}),
    /** Отчёт ушёл */
    sent: () => void box.news.shift(),
  };
}
