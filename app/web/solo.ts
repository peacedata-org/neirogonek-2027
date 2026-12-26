/** Эфир внутри телефона: разрешение на звук, громкость на iPhone, подписи, экономия трафика.
 *  Телевизор этот файл не скачивает: его берёт только страница с адресом «#solo-…» */
import "./solo.css";
import type { View } from "../shared.ts";
import { TILES } from "../tiles.ts";
import { CHANNELS } from "./channels.ts";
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
  skip: () => boolean;
  trouble: () => string;
  again: (sure: boolean) => boolean;
  /** Чем сейчас звучит песня: клип или его звуковая дорожка */
  player: () => HTMLMediaElement;
  listen: (radio: HTMLMediaElement | null) => boolean;
};
/** Чем пульт управляет напрямую: сообщением нельзя, iPhone разрешает звук только внутри самого нажатия */
export type Screen = {
  unlock: () => void;
  /** Экран погас: песни идут дальше одним звуком. false: сейчас в эфире то, на что надо смотреть */
  listen: (on: boolean) => boolean;
  /** Экран погас или телефон убрали, а вечер идёт дальше на телевизоре */
  away: (on: boolean) => void;
  opening: () => boolean;
  playing: () => boolean;
  /** Пропустить опенинг, если он идёт */
  skip: () => boolean;
  /** Песня должна идти, но стоит: браузер не дал звук, позвонили, вынули наушники */
  stuck: () => boolean;
  /** Клипы не открываются: что сказать. Пусто: всё идёт */
  trouble: () => string;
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

export function mount(all: Tv) {
  const { tv, video, voice, state, run, unblock, freeze, master, skip, trouble, again, player, listen } = all;
  document.body.classList.add("solo");
  /** Плеер без картинки: видео при погасшем экране телефон останавливает, а звук нет */
  const radio = new Audio();
  const fixed = pinVolume((e, volume) => {
    if (e !== video && e !== radio) return volume < 0.01;
    const s = state();
    const gain = (s?.mode === "game" && s.game?.media ? s.game.media : s?.song)?.gain ?? 1;
    return volume < 0.35 * master() * gain || !master();
  });

  // Подпись: те же части реплики, что на телевизоре, но крупнее и на своём месте
  const cap = document.createElement("div");
  cap.id = "cap";
  const line = document.createElement("span");
  cap.append(line);
  tv.append(cap);
  const sub = document.querySelector("#sub")!;
  function caption() {
    const text = tv.classList.contains("talk") ? (sub.textContent ?? "") : "";
    cap.classList.toggle("on", !!text);
    if (text && line.textContent !== text) line.textContent = text;
  }
  setInterval(caption, 200);

  /** Телевизор в студии, когда телефон стоит. Вопрос и новость читают под кадром, а здесь счёт или заставка передачи */
  const wall = document.createElement("div");
  wall.id = "wall";
  document.getElementById("game")!.before(wall);
  let drawn = "";
  function drawWall(p: View) {
    const g = p.mode === "game" ? p.game : null;
    const s = p.mode === "story" ? p.story : null;
    const k = TILES.findIndex((x) => (g ? g.phase === "rules" && x.game === g.name : !!s && x.story === s.name));
    const key = k >= 0 ? `${k}` : g ? JSON.stringify([g.kind, g.phase === "end", g.score, g.teams]) : "";
    if (key === drawn) return;
    drawn = key;
    wall.className = key && "on";
    // Те же картинки стоят на плитках меню, а оно на телефоне спрятано вместе со своими градиентами: имена меняем
    const art = k >= 0 ? CHANNELS[k]!.art.replace(/(id="|url\(#)/g, "$1w-") : "";
    wall.innerHTML = art
      ? `<svg viewBox="0 0 200 112.5" preserveAspectRatio="xMidYMin slice" aria-hidden="true">${art}</svg>`
      : g
        ? "<b></b><div><strong></strong><i>:</i><strong></strong><small></small><span></span><small></small></div>"
        : "";
    if (art || !g) return;
    const end = g.phase === "end";
    wall.firstElementChild!.textContent = end ? "Итоги" : g.kind;
    const score = wall.querySelectorAll("strong");
    const names = wall.querySelectorAll("small");
    for (const i of [0, 1] as const) {
      score[i]!.textContent = String(g.score[i]);
      score[i]!.classList.toggle("won", end && g.score[i] > g.score[1 - i]!);
      names[i]!.textContent = g.teams[i];
    }
  }

  /** Сколько секунд песня стоит, хотя должна идти */
  let still = 0;
  let at = -1;
  setInterval(() => {
    const s = state();
    // В полночь песня молчит по делу, а запись обращения тоже видео: она стоять не должна
    const eve = tv.dataset.eve;
    const due = s?.on && (eve ? eve === "film" : !s.paused && plain(s));
    const now = player();
    const moved = now.currentTime !== at;
    at = now.currentTime;
    still = due && now.paused && !now.ended && !moved ? still + 0.5 : 0;
  }, 500);

  const small = makeSmall(video);
  /** В играх клип бывает подсказкой или ответом: в окошке ему не место */
  const plain = (s: View | null) => s?.mode === "clip" || s?.mode === "studio" || s?.mode === "rest";
  try {
    // Новый Chrome сам предлагает окошко, когда уходят со страницы
    navigator.mediaSession.setActionHandler("enterpictureinpicture" as MediaSessionAction, () => {
      if (plain(state())) void small.set(true).catch(() => {});
    });
  } catch {
    // остальные такого действия не знают
  }

  let unlocked = false;
  /** Телефон убрали, а смотрят на телевизоре: здесь тишина, что бы ни пришло из эфира */
  let idle = false;
  const screen: Screen = {
    fixed,
    small,
    silent: () => real.get!.call(video) as boolean,
    listen: (on) => (!on || plain(state())) && listen(on ? radio : null),
    unlock() {
      if (!unlocked) {
        unlocked = true;
        keepSound();
        if (voice.paused) {
          // С главной опенинг мог начаться сам. Не подменяем уже готовое приветствие тишиной
          // и не даём ему зазвучать до студии: как и видео, отпираем запись внутри нажатия.
          const prepared = !!voice.src;
          if (!prepared) voice.src = SILENCE;
          void voice.play().catch(() => {});
          if (prepared) voice.pause();
        }
        // Этому плееру нажатие тоже нужно сейчас: когда экран погаснет, спросить будет некого
        radio.src = SILENCE;
        void radio.play().catch(() => {});
        // Запускаем видео внутри нажатия, дальше эфир сам решит, играть ли ему
        void video.play().catch(() => {});
        if (!state()?.on) video.pause();
      }
      unblock();
      if (!again(true)) run();
    },
    away(on) {
      idle = on;
      freeze(on);
      run();
    },
    opening: () => tv.classList.contains("opener"),
    skip,
    playing: () => !video.paused && video.currentTime > 0,
    stuck: () => still >= 2.5 || (!!trouble() && !!state()?.on),
    trouble,
  };
  Object.assign(window, { screenApi: screen });
  /** Включён режим экономии: следующий клип заранее не качаем */
  const saver = !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  let ready = false;
  return {
    fixed,
    idle: () => idle,
    silent: () => parent.postMessage("silent", location.origin),
    show(p: View) {
      if (!ready) parent.postMessage("ready", location.origin);
      ready = true;
      if (small.on() && !plain(p)) void small.set(false).catch(() => {});
      drawWall(p);
    },
    /** В запасе один клип вместо двух, и берём его со второй половины песни: листают часто, трафик жалко */
    spare: (next: View["song"][]) => (saver ? [] : next.slice(0, 1)),
    calm: () => !document.hidden && video.currentTime > video.duration / 2,
  };
}
