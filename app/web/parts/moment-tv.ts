/** «Особый момент» на телевизоре: слой поверх эфира, своя музыка и голос. Живёт, только пока идёт момент. */
import type { View } from "../../shared.ts";
import { type Frame, makeFrame } from "./moment-frame.ts";
import finaleFile from "./moment/finale.mp3";
import themeFile from "./moment/theme.mp3";
import { voiceAt } from "../ahead.ts";
import { source } from "../sound.ts";

/** Круг темы в секундах, из tools/moment/music.py. Дальше в файле только затухание: на него ложится следующий круг */
const LOOP = 68.571;
/** Музыка под кадр: пока человек говорит сам, она тише всего */
const LEVEL: Record<string, number> = { host: 0.8, name: 0.55, words: 0.4, ask: 0.55, yes: 1 };
const FADE = 1800;

type Volume = { music: () => number; voice: () => number };
type Scene = { frame: Frame; keys: HTMLElement; theme: HTMLAudioElement[]; finale: HTMLAudioElement };

export function makeMoment(tv: HTMLElement, volume: Volume) {
  let on = false;
  let scene: Scene | null = null;
  let kind = "";
  let paused = false;
  /** Какая из двух копий темы ведёт */
  let lead = 0;
  let speaking = false;
  let blocked = false;
  let said = -1;
  const voice = source("moment");
  const [first, second, last] = [source("theme1"), source("theme2"), source("finale")];
  let speech: ReturnType<typeof setTimeout> | undefined;
  let cover: ReturnType<typeof setTimeout> | undefined;
  /** Кончившийся момент ещё тает на экране: чем всё убрать */
  let fading: { timer: ReturnType<typeof setTimeout>; end: () => void } | null = null;

  const play = (a: HTMLAudioElement) =>
    a.play().catch((e: Error) => {
      if (e.name === "NotAllowedError") blocked = true; // после перезагрузки звук ждёт нажатия, кадры идут и без него
    });
  const track = (a: HTMLAudioElement, src: string) => {
    a.src = src;
    a.preload = "auto";
    a.volume = 0;
    return a;
  };
  function build(): Scene {
    const frame = makeFrame();
    frame.box.id = "moment-tv";
    const keys = document.createElement("p");
    keys.className = "keys";
    keys.textContent = "ОК: дальше   Назад: к музыке";
    frame.box.append(keys);
    tv.append(frame.box);
    const theme = [track(first, themeFile), track(second, themeFile)];
    theme.forEach((a, k) => {
      // Обычно вторая копия уже играет. Если таймер проспал стык, начинаем круг здесь
      a.onended = () => {
        if (lead === k && kind !== "yes" && !paused) turn();
      };
    });
    return { frame, keys, theme, finale: track(last, finaleFile) };
  }
  function turn() {
    lead = 1 - lead;
    const next = scene!.theme[lead]!;
    next.currentTime = 0;
    next.volume = scene!.theme[1 - lead]!.volume;
    void play(next);
  }
  /** Что должно звучать на этом кадре */
  function music() {
    if (!scene || paused || kind === "dark") return; // первые секунды тишина
    const a = kind === "yes" ? scene.finale : scene.theme[lead]!;
    if (a.paused && !a.ended) void play(a);
  }
  function quiet() {
    clearTimeout(speech);
    voice.pause();
    speaking = false;
  }
  function say(file: string) {
    quiet();
    voice.src = voiceAt(file);
    // На «Да» сначала салют, потом слова
    speech = setTimeout(
      () => {
        speaking = true;
        voice.volume = volume.voice();
        voice.onended = voice.onerror = () => (speaking = false);
        voice.play().catch(() => (speaking = false));
      },
      kind === "yes" ? 3200 : 2000,
    );
  }
  function close() {
    on = false;
    quiet();
    clearTimeout(cover);
    tv.classList.remove("vowed");
    const old = scene!;
    old.frame.box.classList.remove("on");
    const end = () => {
      if (fading && fading.end === end) fading = null;
      old.frame.box.remove();
      if (scene !== old) return; // уже идёт следующий, источники заняты им
      for (const a of [...old.theme, old.finale]) {
        a.onended = null;
        a.pause();
        a.removeAttribute("src"); // отдаём память сразу
        a.load();
      }
      scene = null;
    };
    fading = { timer: setTimeout(end, FADE), end };
  }

  return {
    get on() {
      return on;
    },
    /** true: экран занят моментом, остальной эфир не рисуем */
    show(p: View): boolean {
      const story = p.on && p.mode === "story" && p.story && p.story.name === "moment" ? p.story : null;
      if (!story || !story.slide) {
        if (on) close();
        return false;
      }
      const fresh = !on;
      if (fresh) {
        on = true;
        lead = 0;
        kind = "";
        scene = build();
        scene.frame.box.getBoundingClientRect(); // отсюда начинается плавное затемнение
        scene.frame.box.classList.add("on");
        cover = setTimeout(() => tv.classList.add("vowed"), 3100);
      }
      const now = story.slide.kind || "";
      if (now !== kind) quiet();
      kind = now;
      paused = p.paused;
      scene!.frame.draw(story.slide);
      scene!.keys.classList.toggle("on", !!story.help);
      // После перезагрузки телевизора реплику не повторяем: она на экране
      if (!fresh && p.say && p.voice && p.sayn !== said) say(p.voice);
      said = p.sayn;
      if (speaking) voice.volume = volume.voice();
      music();
      return true;
    },
    /** Плееры отдают другой странице: прибираемся сразу. Потом остановили бы музыку уже у неё */
    clear() {
      if (!fading) return;
      clearTimeout(fading.timer);
      fading.end();
    },
    /** Нажали что-то на самом телевизоре: теперь браузер разрешает звук */
    poke() {
      if (!on || !blocked) return;
      blocked = false;
      music();
    },
    /** Громкость едет плавно, стык темы сводим сами: у <audio loop> на стыке слышна пауза */
    step() {
      if (!scene) return;
      const { theme, finale } = scene;
      const level = on && !paused ? volume.music() * (LEVEL[kind] ?? 0.6) * (speaking ? 0.15 : 1) : 0;
      const yes = kind === "yes";
      const ease = (a: HTMLAudioElement, to: number, speed: number) => {
        if (Math.abs(a.volume - to) > 0.002) a.volume = Math.max(0, Math.min(1, a.volume + (to - a.volume) * speed));
        if (!to && a.volume < 0.01 && !a.paused) a.pause();
      };
      for (const a of theme) ease(a, yes ? 0 : level, yes ? 0.2 : on && !speaking ? 0.07 : 0.16);
      ease(finale, yes ? level : 0, on ? 0.35 : 0.16);
      const a = theme[lead]!;
      if (on && !yes && !paused && !a.paused && a.currentTime >= LOOP) turn();
    },
  };
}
