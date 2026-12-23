/** Эфир внутри телефона: разрешение на звук, громкость на iPhone, подписи, экономия трафика.
 *  Телевизор этот файл не скачивает: его берёт только страница с адресом «#solo-…» */
import "./solo.css";
import type { View } from "../shared.ts";
import { pieces } from "./pieces.ts";
import { keepSound } from "./sound.ts";

type Tv = {
  tv: HTMLElement;
  video: HTMLVideoElement;
  voice: HTMLAudioElement;
  state: () => View | null;
  run: () => void;
  unblock: () => boolean;
  freeze: (on: boolean) => void;
  master: () => number;
  act: (a: string) => void;
};
/** Чем пульт управляет напрямую: сообщением нельзя, iPhone разрешает звук только внутри самого нажатия */
export type Screen = {
  unlock: () => void;
  /** Экран погас или телефон убрали, а вечер идёт дальше на телевизоре */
  away: (on: boolean) => void;
  playing: () => boolean;
  /** Песня должна идти, но стоит: браузер не дал звук, позвонили, вынули наушники */
  stuck: () => boolean;
  /** Громкость меняют только кнопки телефона */
  fixed: boolean;
  /** Песня сейчас без звука на самом деле, а не по расчёту эфира */
  silent: () => boolean;
  /** Клип в окошке поверх других программ. can: телефон это умеет */
  small: { can: boolean; on: () => boolean; set: (on: boolean) => Promise<void> };
};
export type Solo = ReturnType<typeof mount>;

/** У Safari на iPhone окошко называется по-своему */
type SafariVideo = HTMLVideoElement & {
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
};
const PIP = "picture-in-picture";
function makeSmall(video: SafariVideo): Screen["small"] {
  const safari = !document.pictureInPictureEnabled && !!video.webkitSupportsPresentationMode?.(PIP);
  const on = () => (safari ? video.webkitPresentationMode === PIP : document.pictureInPictureElement === video);
  const changed = () => parent.postMessage("small", location.origin);
  for (const x of ["enterpictureinpicture", "leavepictureinpicture", "webkitpresentationmodechanged"])
    video.addEventListener(x, changed);
  return {
    can: safari || document.pictureInPictureEnabled,
    on,
    async set(want) {
      if (want === on()) return;
      if (safari) video.webkitSetPresentationMode!(want ? PIP : "inline");
      else if (want) await video.requestPictureInPicture();
      else await document.exitPictureInPicture();
    },
  };
}

/** Тишина в пять сотых секунды: ею отпираем голос Аркадия */
const SILENCE = `data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACA${"gICA".repeat(133)}`;

/** Настоящий выключатель звука: на iPhone поверх него ложится подмена */
const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "muted")!;
/** iPhone не даёт странице менять громкость. Запоминаем, чего хотел эфир, и вместо «тише» выключаем звук совсем */
function pinVolume(quiet: (e: HTMLMediaElement, volume: number) => boolean) {
  const probe = document.createElement("video");
  probe.volume = 0.5;
  if (probe.volume === 0.5) return false;
  const wanted = new WeakMap<HTMLMediaElement, { volume: number; muted: boolean }>();
  const of = (e: HTMLMediaElement) => {
    const x = wanted.get(e) ?? { volume: 1, muted: false };
    wanted.set(e, x);
    return x;
  };
  const apply = (e: HTMLMediaElement) => {
    const x = of(e);
    const now = x.muted || quiet(e, x.volume);
    if (real.get!.call(e) !== now) real.set!.call(e, now);
  };
  for (const key of ["volume", "muted"] as const)
    Object.defineProperty(HTMLMediaElement.prototype, key, {
      configurable: true,
      get(this: HTMLMediaElement) {
        return of(this)[key];
      },
      set(this: HTMLMediaElement, x: never) {
        of(this)[key] = x;
        apply(this);
      },
    });
  return true;
}

export function mount({ tv, video, voice, state, run, unblock, freeze, master, act }: Tv) {
  document.body.classList.add("solo");
  const fixed = pinVolume((e, volume) => {
    if (e !== video) return volume < 0.01;
    const s = state();
    const gain = (s?.mode === "game" && s.game?.media ? s.game.media : s?.song)?.gain ?? 1;
    return volume < 0.35 * master() * gain || !master();
  });

  // Подписи: реплика длинная, а кадр маленький, поэтому показываем её по кускам в такт голосу
  const cap = document.createElement("div");
  cap.id = "cap";
  const line = document.createElement("span");
  cap.append(line);
  tv.append(cap);
  const sub = document.querySelector("#sub")!;
  let said = "";
  let parts: string[] = [];
  let since = 0;
  function caption() {
    const s = state();
    // Полночью речь ведёт сам телевизор по часам, а не сервер
    const night = tv.dataset.eve ? (sub.textContent ?? "") : "";
    const text = tv.classList.contains("talk") ? night || (s?.say ?? "") : "";
    if (text !== said) {
      said = text;
      parts = pieces(text);
      since = 0;
      cap.classList.toggle("on", !!text);
    }
    if (!text) return;
    if (night || (s && !s.paused)) since += 0.2;
    // Без записи голоса эфир держит реплику 1,8 с и ещё по 60 мс на знак
    const heard = !night && !!s?.voice && voice.duration > 0;
    const planned = s?.midnight && [...s.midnight.speech, s.midnight.cheer].find((x) => x.text === text)?.seconds;
    const long = heard ? voice.duration : (night && planned) || 1.8 + text.length * 0.06;
    const done = (heard ? voice.currentTime : since) / long;
    let at = done * text.length;
    const now = parts.find((x) => (at -= x.length + 1) < 0) ?? parts[parts.length - 1]!;
    if (line.textContent !== now) line.textContent = now;
  }
  setInterval(caption, 200);

  /** Сколько секунд песня стоит, хотя должна идти */
  let still = 0;
  let at = -1;
  setInterval(() => {
    const s = state();
    // В полночь песня молчит по делу, а запись обращения тоже видео: она стоять не должна
    const eve = tv.dataset.eve;
    const due = s?.on && (eve ? eve === "film" : !s.paused && plain(s));
    const moved = video.currentTime !== at;
    at = video.currentTime;
    still = due && video.paused && !video.ended && !moved ? still + 0.5 : 0;
  }, 500);

  // Кнопки наушников и карточка плеера на экране блокировки
  const media = navigator.mediaSession as MediaSession | undefined;
  for (const [key, a] of [
    ["play", "play"],
    ["pause", "play"],
    ["nexttrack", "next"],
    ["previoustrack", "prev"],
  ] as const)
    media?.setActionHandler(key, () => {
      const paused = !!state()?.paused;
      if ((key === "play" && !paused) || (key === "pause" && paused)) return run();
      act(a);
    });

  const small = makeSmall(video);
  /** В играх клип бывает подсказкой или ответом: в окошке ему не место */
  const plain = (s: View | null) => s?.mode === "clip" || s?.mode === "studio" || s?.mode === "rest";
  try {
    // Новый Chrome сам предлагает окошко, когда уходят со страницы
    media?.setActionHandler("enterpictureinpicture" as MediaSessionAction, () => {
      if (plain(state())) void small.set(true).catch(() => {});
    });
  } catch {
    // остальные такого действия не знают
  }

  let unlocked = false;
  const screen: Screen = {
    fixed,
    small,
    silent: () => real.get!.call(video) as boolean,
    unlock() {
      if (!unlocked) {
        unlocked = true;
        keepSound();
        if (voice.paused) {
          voice.src = SILENCE;
          void voice.play().catch(() => {});
        }
        // Запускаем видео внутри нажатия, дальше эфир сам решит, играть ли ему
        void video.play().catch(() => {});
        if (!state()?.on) video.pause();
      }
      unblock();
      run();
    },
    away(on) {
      freeze(on);
      if (on) video.pause();
      else run();
    },
    playing: () => !video.paused && video.currentTime > 0,
    stuck: () => still >= 2.5,
  };
  Object.assign(window, { screenApi: screen });
  /** Включён режим экономии: следующий клип заранее не качаем */
  const saver = !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  let ready = false;
  let song = "";
  return {
    show(p: View) {
      if (!ready) parent.postMessage("ready", location.origin);
      ready = true;
      if (small.on() && !plain(p)) void small.set(false).catch(() => {});
      if (!media || song === p.song.id) return;
      song = p.song.id;
      media.metadata = new MediaMetadata({ title: p.song.title, artist: p.song.artist, album: "Нейрогонёк" });
    },
    /** В запасе один клип вместо двух, и берём его со второй половины песни: листают часто, трафик жалко */
    spare: (next: View["song"][]) => (saver ? [] : next.slice(0, 1)),
    calm: () => !document.hidden && video.currentTime > video.duration / 2,
  };
}
