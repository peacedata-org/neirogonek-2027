/** Монитор за спиной Аркадия, пока главное видео занято отрывком из вопроса: песня идёт дальше.
 *  Второе видео есть лишь эти секунды и всегда немое. Не тянет телевизор два клипа сразу: на мониторе заставка.
 *  Немой отрывок звук песни не перебивает: её ведёт отдельный источник звука */
import { address } from "./ahead.ts";

type Song = { clip: string };
/** Samsung второй плеер не роняет, а запускает, и ошибка достаётся главному видео. Журнал 30 декабря 2026: днём после
 *  отрывков не открывались песни, вечером кино споткнулось, едва под ним начала грузиться песня. По отзывам разработчиков,
 *  плеер там работает только один. Второго видео и песни отдельным звуком не заводим: на мониторе заставка, немой отрывок
 *  идёт в тишине, песня вступает после кино. Голос Аркадия пока остаётся вторым плеером: одна реплика в тот вечер тоже
 *  сорвалась, её дочитали субтитры.
 *  LG сама пишет, что <audio> и <video> вместе у неё не играют. 31 декабря 2026 на «Немом клипе» зрители слышали песню, а
 *  вместо клипа видели чёрный экран. Браузер LG называет себя NetCast, приложения на webOS Web0S */
export const LONE = /tizen|netcast|web0s|webos/i.test(navigator.userAgent);
/** Столько миллисекунд после второго видео главное может споткнуться из-за него */
const TRAIL = 10_000;
type Playing = HTMLVideoElement & { getVideoPlaybackQuality?: () => VideoPlaybackQuality };

/** Заставка вместо чёрного прямоугольника */
export const holder = (text = "") =>
  `<div class="hold"><svg viewBox="0 0 120 120" aria-hidden="true"><use href="#zero"/></svg>${text}</div>`;

export function makeMonitor(main: Playing, url: (clip: string) => string, sound: HTMLAudioElement) {
  const box = document.createElement("div");
  box.id = "back";
  const still = document.createElement("canvas");
  still.width = 512;
  still.height = 288;
  box.appendChild(still);
  box.insertAdjacentHTML("beforeend", holder());
  document.getElementById("clip")!.insertAdjacentElement("afterend", box);

  let clip = "";
  let from = 0;
  let small: HTMLVideoElement | null = null;
  /** Сколько раз телевизор не потянул два видео. Первый раз прощаем до следующего отрывка, дальше не пробуем */
  let falls = LONE ? 2 : 0;
  /** Когда второе видео убрали */
  let gone = 0;
  let weak = false;
  /** Когда отрывок кончился: монитор ждёт первого кадра песни в главном видео */
  let left = 0;
  let closing: ReturnType<typeof setTimeout> | undefined;
  /** За кем и с какого момента следим */
  let mark = { at: 0, time: 0, total: 0, dropped: 0 };

  /** Звук песни сейчас ведёт отдельный источник */
  let sings = false;
  /** С какой секунды песни начинается его запись */
  let base = 0;
  const heard = () => base + sound.currentTime;
  function hushSong() {
    if (!sings) return;
    if (sound.currentTime) from = heard();
    sings = false;
    sound.pause();
    sound.removeAttribute("src");
    sound.load();
  }

  function drop() {
    if (!small) return;
    small.removeAttribute("src");
    small.load(); // без этого декодер остаётся занят
    small.remove();
    small = null;
    gone = Date.now();
  }
  function clear() {
    drop();
    hushSong();
    clip = "";
    box.classList.remove("on");
  }
  /** Последний кадр: он виден, пока немой клип не пошёл */
  function shoot(v: HTMLVideoElement) {
    const c = still.getContext("2d");
    if (!c || !v.videoWidth) return;
    const k = Math.min(still.width / v.videoWidth, still.height / v.videoHeight);
    const [w, h] = [v.videoWidth * k, v.videoHeight * k];
    c.fillStyle = "#000";
    c.fillRect(0, 0, still.width, still.height);
    c.drawImage(v, (still.width - w) / 2, (still.height - h) / 2, w, h);
  }
  const measure = () => {
    const q = main.getVideoPlaybackQuality?.();
    const { totalVideoFrames: total = 0, droppedVideoFrames: dropped = 0 } = q ?? {};
    mark = { at: Date.now(), time: main.currentTime, total, dropped };
  };
  function giveUp() {
    // Декодер в телевизоре один: пробовать ещё раз незачем
    falls += small && small.error && small.error.code === 3 ? 2 : 1;
    weak = true;
    box.classList.add("dull");
    if (small && small.currentTime > from) from = small.currentTime;
    drop();
  }
  function start() {
    const v = document.createElement("video");
    small = v;
    v.muted = true;
    v.setAttribute("playsinline", "");
    v.onplaying = () => {
      v.classList.add("on");
      box.classList.remove("dull");
    };
    v.onerror = () => small === v && giveUp();
    v.src = url(clip);
    v.currentTime = sings ? heard() : from;
    box.appendChild(v);
    measure();
  }

  return {
    /** Начался отрывок. live: в главном видео сейчас эта самая песня, снимаем её кадр */
    show(song: Song, at: number, live: boolean) {
      if (clip === song.clip && !left) return;
      clearTimeout(closing);
      closing = undefined;
      left = 0;
      drop();
      hushSong();
      clip = song.clip;
      weak = falls > 1;
      from = at;
      still.getContext("2d")?.clearRect(0, 0, still.width, still.height);
      if (live) shoot(main);
      box.classList.toggle("dull", weak || !live);
      box.classList.add("on");
    },
    /** Где песня сейчас. Главное видео подхватит её отсюда */
    at(song: Song) {
      if (clip !== song.clip) return null;
      return sings && sound.currentTime ? heard() : small && small.readyState > 0 ? small.currentTime : from;
    },
    /** Немой отрывок: песня звучит с этой громкостью. 0: отрывок звучит сам, песня стихает */
    sing(want: number) {
      if (LONE) return;
      if (!clip || left || want <= 0) {
        if (!sings) return;
        sound.volume *= 0.55;
        return void (sound.volume < 0.02 && hushSong());
      }
      if (!sings) {
        sings = true;
        base = Math.floor(small && small.readyState > 0 ? small.currentTime : from);
        sound.src = address(clip, `/tune/${clip}/${base}`); // не сам клип: он отнял бы у отрывка единственный видеодекодер
        sound.volume = 0.02;
      }
      if (sound.paused && !sound.ended && !sound.error) sound.play().catch(() => {});
      sound.volume = Math.min(1, sound.volume + (want - sound.volume) * 0.2);
    },
    /** Отрывок кончился. Сразу не убираем: главному видео нужно время на первый кадр */
    leave() {
      if (!clip || left) return;
      if (small && small.readyState > 0) from = small.currentTime;
      hushSong(); // место звука точнее места картинки
      if (small && small.readyState > 1) shoot(small);
      drop();
      left = Date.now();
    },
    /** Главное видео споткнулось. true: второе видео ещё идёт или только что было, и причиной могло быть оно.
     *  starved: ему не достался декодер. Сразу после второго видео это значит, что декодер один: второго больше не заводим */
    fail(starved: boolean) {
      if (small) giveUp();
      else if (Date.now() - gone >= TRAIL) return false;
      else if (starved) falls = 2;
      return true;
    },
    /** Зовётся вместе с остальным ходом эфира. on: отрывок на экране, эфир не на паузе; ready: главное видео показывает кадр */
    step(on: boolean, ready: boolean) {
      if (!clip) return;
      if (left) {
        // Чуть позже первого кадра: под нами ещё тает чёрная заслонка
        if (!closing && (ready || Date.now() - left > 8000)) closing = setTimeout(clear, 700);
        return;
      }
      if (!on) {
        if (small && !small.paused) small.pause();
        return measure();
      }
      // Сначала вопрос, потом фон: место в декодере первым занимает главное видео
      if (!small) return void (!weak && !main.paused && !main.seeking && main.readyState > 2 && start());
      if (small.paused && !small.ended) small.play().catch(() => {});
      if (main.paused || Date.now() - mark.at < 3000) return;
      const was = mark;
      measure();
      const frames = mark.total - was.total;
      const stuck = !main.ended && mark.time - was.time < 1 && mark.time >= was.time;
      if (stuck || (frames > 20 && mark.dropped - was.dropped > frames * 0.35)) giveUp();
    },
  };
}
