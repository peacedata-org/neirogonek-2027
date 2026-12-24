/** Монитор за спиной Аркадия, пока главное видео занято отрывком из вопроса: песня идёт дальше, только немая.
 *  Второе видео есть лишь эти секунды. Не тянет телевизор два клипа сразу: на мониторе остаётся стоп-кадр */
type Song = { clip: string };
type Playing = HTMLVideoElement & { getVideoPlaybackQuality?: () => VideoPlaybackQuality };

export function makeMonitor(main: Playing, url: (clip: string) => string) {
  const box = document.createElement("div");
  box.id = "back";
  const still = document.createElement("canvas");
  still.width = 512;
  still.height = 288;
  box.appendChild(still);
  document.getElementById("clip")!.insertAdjacentElement("afterend", box);

  let clip = "";
  let from = 0;
  let small: HTMLVideoElement | null = null;
  /** Сколько раз телевизор не потянул два видео. Первый раз прощаем до следующего отрывка, дальше не пробуем */
  let falls = 0;
  let weak = false;
  /** Когда отрывок кончился: монитор ждёт первого кадра песни в главном видео */
  let left = 0;
  let closing: ReturnType<typeof setTimeout> | undefined;
  /** За кем и с какого момента следим */
  let mark = { at: 0, time: 0, total: 0, dropped: 0 };

  function drop() {
    if (!small) return;
    small.removeAttribute("src");
    small.load(); // без этого декодер остаётся занят
    small.remove();
    small = null;
  }
  function clear() {
    drop();
    clip = "";
    box.classList.remove("on");
  }
  /** Последний кадр: он виден, пока немой клип не пошёл, и вместо него на слабом телевизоре */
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
    falls++;
    weak = true;
    if (small && small.readyState > 1) shoot(small);
    drop();
  }
  function start() {
    const v = document.createElement("video");
    small = v;
    v.muted = true;
    v.setAttribute("playsinline", "");
    v.onplaying = () => v.classList.add("on");
    v.onerror = () => small === v && giveUp();
    v.src = url(clip);
    v.currentTime = from;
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
      clip = song.clip;
      weak = falls > 1;
      from = at;
      still.getContext("2d")?.clearRect(0, 0, still.width, still.height);
      if (live) shoot(main);
      box.classList.add("on");
    },
    /** Где песня сейчас. Главное видео подхватит её отсюда */
    at: (song: Song) => (clip === song.clip ? (small && small.readyState > 0 ? small.currentTime : from) : null),
    /** Отрывок кончился. Сразу не убираем: главному видео нужно время на первый кадр */
    leave() {
      if (!clip || left) return;
      if (small && small.readyState > 0) from = small.currentTime;
      if (small && small.readyState > 1) shoot(small);
      drop();
      left = Date.now();
    },
    /** Главное видео споткнулось. Второй декодер мог быть причиной */
    fail: () => small && giveUp(),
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
