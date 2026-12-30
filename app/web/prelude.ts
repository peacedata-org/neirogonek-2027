/** Песня вечера вступает ещё в кино: в кадре загорелась лампа проектора, и тихо пошла музыка. Это отдельный звук без
 *  картинки, видеодекодер в телевизоре один. Кончилось кино: клип догоняет песню за спиной Аркадия и подхватывает её.
 *  Не загрузилась, не дали звук или плеер в телевизоре один (LONE): кино звучит целиком, песня начинается после него с нуля */
import { address } from "./ahead.ts";
import { LONE } from "./monitor.ts";

/** Секунды кино: загорается лампа, вступают позывные канала, камера наезжает на студию. Собрали новое кино: сверяем */
const LAMP = 8.1;
const JINGLE = 10.9;
const ZOOM = 12.2;
const part = (t: number, from: number, long: number) => Math.max(0, Math.min(1, (t - from) / long));
/** Какая доля обычной громкости песни звучит под кино */
const rise = (t: number) => 0.3 * part(t, LAMP, 2.5) + 0.2 * part(t, ZOOM, 2.6);

export function makePrelude(film: HTMLVideoElement, sound: HTMLAudioElement, run: () => void) {
  let clip = "";
  /** В этом кино уже пробовали или пробовать нельзя */
  let tried = false;
  let level = 0;
  /** Сколько песни уже ведёт сам клип, от 0 до 1 */
  let share = 0;
  /** Откуда клип стартовал, когда пошёл и перематывали ли его вдогонку */
  let from = 0;
  let since = 0;
  let started = 0;
  let travel = 0;
  let matches = 0;
  let ahead = false;
  let chased = false;
  let runner: HTMLMediaElement = film;

  function release() {
    if (!ahead) return;
    ahead = false;
    run();
  }
  function drop() {
    if (!clip) return;
    runner.playbackRate = 1;
    clip = "";
    sound.pause();
    sound.removeAttribute("src");
    sound.load();
    release();
  }
  const at = (x: string) => (x === clip && sound.currentTime ? sound.currentTime : null);
  /** Ставит клип чуть впереди песни: пока он откроется, она дойдёт до того же места */
  function meet(player: HTMLMediaElement, lead: number) {
    started = sound.currentTime;
    from = player.currentTime = started + lead;
    player.volume = Math.min(level, 0.001);
    since = matches = share = 0;
  }

  /** Пока клип не слышно, подтягиваем его к песне */
  function sync(player: HTMLMediaElement) {
    if (ahead) {
      if (sound.currentTime >= player.currentTime - 0.04) release();
      return;
    }
    // Загрузить заголовок клипа нужно один раз: во вторую перемотку это ожидание не входит
    if (!player.readyState) started = sound.currentTime;
    if (player.paused || player.seeking || player.readyState < 3 || player.currentTime <= from) {
      since = matches = 0;
      return;
    }
    // Первые полсекунды часы Xiaomi врут. Время самой перемотки запоминаем до этой выдержки.
    const now = performance.now();
    if (!since) {
      since = now;
      travel = sound.currentTime - started;
    }
    if (now - since < 500) return;
    const late = sound.currentTime - player.currentTime;
    const apart = Math.abs(late);
    if (late > 0.8 && !chased) {
      // Телевизор может искать кадр несколько секунд. Второй раз оставляем столько же с небольшим запасом
      chased = true;
      meet(player, Math.min(4.2, travel + 0.2));
    } else if (late < -0.3) {
      ahead = true;
      since = matches = 0;
      player.pause();
    } else {
      // Подхватываем только после трёх совпадений подряд
      const close = apart < 0.025 || (apart < 0.1 && (sound.readyState < 3 || now - since > 4000));
      matches = close ? matches + 1 : 0;
      if (matches >= 3) share = 0.25;
    }
    player.playbackRate = matches || !since ? 1 : 1 + Math.max(-0.3, Math.min(0.2, late * 4));
  }

  return {
    drop,
    pause: () => sound.pause(),
    waiting: () => ahead,
    at,
    on: () => !!clip,
    start() {
      drop();
      tried = LONE;
    },
    /** Ход кино. song: чья песня, пусто: ничья. want: громкость кино, full: обычная у песни. Возвращает, как громко звучать кино */
    under(song: string, want: number, full: number) {
      const t = film.currentTime;
      // Кино уже надёжно идёт, а файл со звуком серверу ещё надо вырезать
      if (!tried && song && t > 1 && film.readyState > 3) {
        tried = true;
        sound.volume = Math.min(0.02, full);
        if (sound.volume > 0.5) return want; // iPad громкость не меняет: тихо не выйдет
        clip = song;
        sound.onerror = drop;
        sound.src = address(song, `/tune/${song}`);
      }
      if (clip !== song) drop();
      if (!clip) return want;
      // Буфер опустел: кино стоит, хотя paused по-прежнему false
      const waiting = !film.ended && (film.paused || film.readyState < 3);
      if (!sound.currentTime) {
        if (t > LAMP + 1) drop(); // опоздала, с лампой уже не совпадёт
        else if (t > LAMP && !waiting && sound.paused && sound.readyState > 1 && !film.muted) {
          sound.volume = Math.min(0.02, full);
          sound.play().catch(drop);
        }
        return want;
      }
      if (waiting) sound.pause();
      else if (sound.paused) sound.play().catch(drop);
      level = Math.max(Math.min(0.01, full), full * rise(t));
      sound.volume = Math.min(1, level);
      const sings = sound.currentTime > 0 && sound.readyState > 2;
      return sings ? want * Math.max(0.01, 1 - part(t, JINGLE, 0.5)) : want;
    },
    /** Песня в клипе. quick: он уже скачан целиком */
    open: (player: HTMLMediaElement, quick: boolean, slow: boolean) => {
      if (sound.paused) {
        player.currentTime = sound.currentTime; // пауза между последним кадром и открытием клипа
        return drop();
      }
      chased = false;
      meet(player, slow ? 0.8 : quick ? 0.15 : 0.5);
    },
    /** Кино кончилось. want: громкость песни, hold: её и правда пора слышать. Возвращает громкость клипа и можно ли
     *  поставить её сразу: пока песню ведём мы, он молчит, а подхватывает вровень */
    hand(player: HTMLMediaElement, want: number, hold: boolean): [volume: number, now: boolean] {
      if (runner !== player) runner.playbackRate = 1;
      runner = player;
      if (hold && (!want || (!share && level < want))) level = want;
      else level += ((hold ? want : 0) - level) * 0.25;
      if (!hold || sound.paused) {
        sound.volume = level;
        if (level < 0.01 || sound.paused) drop();
        return [want, false];
      }
      if (share) share += 0.25;
      else sync(player);
      sound.volume = level * Math.max(0, 1 - share);
      if (share >= 1) drop();
      // При полном нуле Chrome выключает вывод звука и в момент подхвата заводит его заново
      return [share ? level * share : Math.min(level, 0.001), true];
    },
  };
}
