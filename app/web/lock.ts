/** Карточка плеера на экране блокировки и в шторке телефона: что идёт в эфире, картинка и кнопки.
 *  Телевизор этот файл не скачивает: экрана блокировки у него нет, а кнопки его пульта читает tv.ts */
import type { View } from "../shared.ts";
import { TILES } from "../tiles.ts";
import { pin } from "./pins.ts";
import { tie } from "./players.ts";

type Tv = {
  video: HTMLVideoElement;
  /** Чем сейчас звучит песня: на телефоне с погасшим экраном это не видео */
  player: () => HTMLMediaElement;
  state: () => View | null;
  run: () => void;
  act: (a: string, x?: string | number) => void;
  /** Пропустить опенинг, если он идёт */
  skip: () => boolean;
  /** Экран занят не песней. film: опенинг или заставка. away: полночь или «Особый момент», кнопки там не действуют */
  busy: () => "" | "film" | "away";
  /** Экран погас, и то, на что надо смотреть, ждёт: сервер об этой паузе не знает */
  asleep: () => boolean;
};
/** next, prev: команда эфира, пусто: кнопки нет */
type Card = { title: string; artist: string; cover: string; next: string; prev: string; seek: boolean };

const PLAIN: Card = {
  title: "Нейрогонёк",
  artist: "с Аркадием Мандариновым",
  cover: "brand",
  next: "",
  prev: "",
  seek: false,
};
function describe(p: View | null, busy: string): Card {
  if (busy === "film") return { ...PLAIN, next: "skip" };
  if (!p || !p.on || busy) return PLAIN;
  if (p.mode === "tv") return { ...PLAIN, artist: "Эфир ждёт" };
  const g = p.mode === "game" ? p.game : null;
  if (g) {
    const score = `${g.teams[0]} ${g.score[0]} : ${g.score[1]} ${g.teams[1]}`;
    const artist =
      g.phase === "rules"
        ? "Аркадий объясняет правила"
        : g.phase === "end"
          ? `Итоги: ${score}`
          : `Вопрос ${g.step + 1} из ${g.total}, ${score}`;
    const title = TILES.find((t) => t.game === g.name)?.name ?? "Вопросы от своих";
    // На паузе ответ вслепую не открываем: сначала продолжаем
    return { ...PLAIN, title, artist, cover: g.name, next: p.paused ? "play" : "ok" };
  }
  const s = p.mode === "story" ? p.story : null;
  if (s) {
    const artist = s.total ? `${s.step + 1} из ${s.total}` : "Аркадий готовится";
    const [next, prev] = [s.total ? "right" : "", s.step ? "left" : ""];
    return { ...PLAIN, title: s.title, artist, cover: s.name, next, prev };
  }
  const { title, artist, clip } = p.song;
  return { title, artist, cover: clip, next: "next", prev: "prev", seek: true };
}

export type Lock = { (): void; watch: () => void; end: () => void };
/** Возвращает «перерисовать»: зовём, когда поменялся эфир */
export function mount({ video, player, state, run, act, skip, busy, asleep }: Tv): Lock {
  const media = navigator.mediaSession as MediaSession | undefined;
  if (!media || typeof MediaMetadata === "undefined") return Object.assign(() => {}, { watch() {}, end() {} });

  /** Одно нажатие часть браузеров отдаёт дважды: и карточке, и клавишей. Второй раз не считаем */
  let last = { from: "", at: 0 };
  const twice = (from: string) => {
    const same = last.from !== from && Date.now() - last.at < 400;
    if (!same) last = { from, at: Date.now() };
    return same;
  };
  pin(
    window,
    "keydown",
    (e: KeyboardEvent) => {
      if (/^Media(Play|Pause|Track)/.test(e.key) && twice("key")) e.stopImmediatePropagation();
    },
    true,
  );
  function on(key: MediaSessionAction, work: ((x: { seekTo?: number }) => void) | null) {
    try {
      media!.setActionHandler(key, work && ((x) => twice("card") || work(x as { seekTo?: number })));
    } catch {
      // старый браузер такой кнопки не знает
    }
  }

  const press = (side: "next" | "prev") => () => {
    const a = describe(state(), busy())[side];
    if (a === "skip" && skip()) return;
    if (a) act(a === "skip" ? "next" : a);
  };
  const toggle = (play: boolean) => () => {
    const p = state();
    if (!p) return;
    if (busy() === "away") return play ? run() : undefined;
    if (!p.on) return play ? act("ok") : undefined;
    if (p.mode === "tv") {
      if (play) act("go", "clip");
      if (play && p.paused) act("play", 1);
      return;
    }
    // Эфир и так идёт, а клип остановил сам браузер: позвонили, вынули наушники
    if (play !== p.paused) return run();
    // Звук при погасшем экране браузер пускает только внутри самого нажатия: ответа сервера не ждём
    if (play && player() !== video)
      void player()
        .play()
        .catch(() => {});
    act("play", play ? 1 : 0);
  };
  on("play", toggle(true));
  on("pause", toggle(false));

  /** Сколько секунд клип стоит, хотя должен идти */
  let still = 0;
  let drawn = "";
  let keys = "";
  function place() {
    const { duration, currentTime, playbackRate } = player();
    try {
      if (describe(state(), busy()).seek && duration > 0 && duration < Infinity)
        media!.setPositionState({ duration, position: Math.min(currentTime, duration), playbackRate });
      else media!.setPositionState();
    } catch {
      // перемотку на карточке понимают не все
    }
  }
  function draw() {
    const p = state();
    const hold = busy();
    const card = describe(p, hold);
    const { title, artist, cover, next, prev, seek } = card;
    // На паузе кино тоже говорим «пауза»: иначе телефон считает, что всё идёт, и кнопку «играть» не отдаёт
    const going =
      hold === "away" || (!!p && !p.paused && !asleep() && (!!hold || (p.on && p.mode !== "tv" && still < 3)));
    media!.playbackState = p && (p.on || hold) ? (going ? "playing" : "paused") : "none";
    const now = [!!next, !!prev, seek].join();
    if (keys !== now) {
      keys = now;
      on("nexttrack", next ? press("next") : null);
      on("previoustrack", prev ? press("prev") : null);
      on("seekto", seek ? ({ seekTo }) => seekTo !== undefined && act("seek", seekTo) : null);
    }
    const key = [title, artist, cover].join("\n");
    if (drawn === key) return;
    drawn = key;
    const artwork = [{ src: `/cover/${cover}`, sizes: "512x512", type: "image/jpeg" }];
    media!.metadata = new MediaMetadata({ title, artist, album: "Нейрогонёк", artwork });
    place();
  }
  const beat = setInterval(() => {
    const p = state();
    // В уроке без мультика песня молчит по делу
    const due =
      !!p && p.on && !p.paused && p.mode !== "tv" && !busy() && !(p.mode === "story" && p.story?.name === "guide");
    const now = player();
    still = due && now.paused && !now.ended ? still + 1 : 0;
    if (now !== shown) watch(now);
    else if (due && !now.paused && now.readyState < 3) place(); // клип ждёт сеть: сама полоска на карточке поехала бы дальше
    draw();
  }, 1000);
  /** За каким плеером следит полоска на карточке */
  let shown: HTMLMediaElement | null = null;
  let ties: (() => void)[] = [];
  function watch(now = player()) {
    for (const off of ties) off();
    ties = ["loadedmetadata", "seeked", "playing", "pause", "ratechange"].map((x) => tie(now, x, place));
    shown = now;
    place();
  }
  watch(video);
  draw();
  return Object.assign(draw, {
    /** Плеер побывал у новой страницы и вернулся */
    watch: () => watch(),
    /** Эфир ушёл новой странице, и карточка теперь её */
    end() {
      clearInterval(beat);
      for (const off of ties) off();
      for (const key of ["play", "pause", "nexttrack", "previoustrack", "seekto"] as const) on(key, null);
      media!.metadata = null;
      media!.playbackState = "none";
    },
  });
}
