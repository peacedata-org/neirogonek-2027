/** Полночь на телевизоре. Всё идёт по точному времени, поэтому связь может пропасть, а страницу можно перезагрузить. */
import {
  alertText,
  noAddress,
  unavailable,
  type Plan,
  plan,
  reminder,
  type Said,
  type Scene,
  sceneAt,
  STROKES,
  warning,
} from "../../server/parts/midnight-plan.ts";
import type { Media, View } from "../../shared.ts";
import { local } from "../zone.ts";
import { audio, source } from "../sound.ts";
import { now } from "../time.ts";
import { byAddress } from "../tape.ts";
import { makeStore } from "./midnight-store.ts";
import "./midnight.css";

type Hooks = {
  video: HTMLVideoElement;
  /** Громкость эфира и голоса прямо сейчас */
  music: () => number;
  voice: () => number;
  /** Можно ли занимать сеть */
  calm: () => boolean;
  /** Экран занят «Особым моментом»: его не перебиваем */
  taken: () => boolean;
  /** Сменилась картинка: пусть экран перерисуется */
  changed: () => void;
  /** done: какая доля реплики уже прозвучала */
  subtitle: (text: string, done: number) => void;
  leave: () => void;
  hud: (text: string) => void;
};

const marks = Array.from({ length: 12 }, (_, i) => `<path d="M0-88v${i % 3 ? 8 : 16}" transform="rotate(${i * 30})"/>`);
const HTML = `<div class="dial"><svg viewBox="-100 -100 200 200" aria-hidden="true"><circle r="97" fill="#f3c465"/><circle r="91" fill="#0b1c3a"/><g stroke="#f3c465" stroke-width="5">${marks.join("")}</g><path d="M0 8V-46" stroke="#fff3d9" stroke-width="8" stroke-linecap="round"/><path d="M0 10V-68" stroke="#fff3d9" stroke-width="5" stroke-linecap="round"/><path d="M0 16V-76" stroke="#e52320" stroke-width="2.500"/><circle r="6" fill="#f3c465"/></svg></div><div class="say"><span></span><b></b></div><i></i><i></i><i></i>`;
const RAYS = Array.from({ length: 16 }, (_, i) => {
  const a = (i * Math.PI) / 8;
  const at = (r: number) => `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
  return `<path d="M${at(i % 2 ? 30 : 42)}L${at(i % 2 ? 78 : 96)}"/>`;
}).join("");

function make(cls: string, parent: HTMLElement) {
  const e = document.createElement("div");
  e.id = cls;
  parent.append(e);
  return e;
}
const put = (e: Element, text: string) => {
  if (e.textContent !== text) e.textContent = text;
};

export function makeEve(tv: HTMLElement, hooks: Hooks) {
  const { video } = hooks;
  const store = makeStore(hooks.calm);
  const notice = make("eve-notice", tv);
  const credit = make("eve-credit", tv);
  let box: HTMLElement | null = null;
  let S: View | null = null;
  let p: Plan | null = null;
  let scene: Scene = "";
  /** Запись, которая здесь не открылась */
  let broken = "";
  /** Вышли, а связи нет: сервер узнает потом */
  let left = 0;
  let pressed = 0;
  let line: Said | null = null;
  const voice = source("midnight");
  let ctx: AudioContext | null = null;
  let out: GainNode | null = null;
  let rung = new Set<number>();
  let moved = { pos: 0, at: 0, sought: 0 };
  let seconds = 0;
  let previousNotice = "";
  let noticeUntil = 0;

  /** Колокол: удар и долгий гул из нескольких тонов */
  function toll(at: number, low: number, long: number, gain: number) {
    for (const [ratio, level, length] of [
      [0.5, 0.5, 1],
      [1, 1, 0.9],
      [1.19, 0.6, 0.6],
      [1.5, 0.35, 0.5],
      [2, 0.6, 0.45],
      [2.74, 0.35, 0.25],
      [5.4, 0.12, 0.08],
    ] as const) {
      const osc = ctx!.createOscillator();
      const env = ctx!.createGain();
      osc.frequency.value = low * ratio;
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(gain * level, at + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, at + long * length);
      osc.connect(env).connect(out!);
      osc.start(at);
      osc.stop(at + long * length);
    }
  }
  /** Каждый удар ставим за полсекунды до него, точно на своё место */
  function ring(t: number) {
    if (!S || !S.midnight || !p || p.film !== null || t < S.midnight.at - 11_000 || t > p.party + 4000) return;
    if (!ctx) {
      ctx = audio();
      if (!ctx) return; // без ударов, но полночь идёт дальше
      out = ctx.createGain();
      out.connect(ctx.destination);
    }
    out!.gain.value = hooks.music();
    if (ctx.state !== "running") return void ctx.resume().catch(() => {});
    for (let k = -10; k < 12; k++) {
      const wait = S.midnight.at + (k < 0 ? k : STROKES[k]!) * 1000 - t;
      if (rung.has(k) || wait > 500 || wait < 0) continue;
      rung.add(k);
      const at = ctx.currentTime + wait / 1000;
      if (k < 0) toll(at, 880, 0.12, 0.06);
      else toll(at, 131, 6, 0.3);
    }
  }
  const subtitle = ({ from, said }: Plan["lines"][number], t: number) =>
    hooks.subtitle(said.text, (t - from) / 1000 / said.seconds);
  function speak(t: number) {
    const cur = p!.lines.find((x) => t >= x.from && t < x.from + x.said.seconds * 1000);
    if ((cur && cur.said.text) === (line && line.text)) {
      voice.volume = hooks.voice();
      if (cur) subtitle(cur, t);
      return;
    }
    line = cur ? cur.said : null;
    voice.pause();
    tv.classList.toggle("talk", !!line);
    if (!line) return tv.classList.remove("open");
    subtitle(cur!, t);
    if (!line.voice) return;
    voice.src = store.voice(line.voice);
    play(line, line.voice, cur!.from);
  }
  function play(said: Said, name: string, from: number) {
    // Открыли посреди фразы: продолжаем с этого же места
    const past = now() - from;
    if (past > 1000) voice.currentTime = past / 1000;
    voice.volume = hooks.voice();
    voice.play().catch(() => {
      if (line === said && byAddress(voice, name)) play(said, name, from);
    });
  }
  /** Держит запись вровень с часами: далеко отстала, перематываем, чуть-чуть, догоняем скоростью. */
  function follow(t: number) {
    const want = (t - p!.film!) / 1000;
    const at = video.currentTime;
    if (Math.abs(at - moved.pos) > 0.01 || !moved.at) Object.assign(moved, { pos: at, at: t });
    else if (t - moved.at > 8000 && !video.ended) return fail();
    if (video.readyState < 2 || video.seeking || video.ended) return;
    const late = want - at;
    if (Math.abs(late) > 0.7) {
      if (t - moved.sought < 3000) return;
      moved.sought = t;
      video.currentTime = want + (video.src.startsWith("blob:") ? 0.05 : 0.4);
    }
    const rate = Math.abs(late) > 0.7 || Math.abs(late) < 0.03 ? 1 : 1 + Math.max(-0.05, Math.min(0.05, late / 3));
    if (Math.abs(video.playbackRate - rate) > 0.004) video.playbackRate = rate;
  }
  function fail() {
    broken = (S && S.midnight && S.midnight.rec && S.midnight.rec.id) || "";
    replan();
    step();
  }
  function replan() {
    const e = S && S.midnight;
    p = e && e.at !== left ? plan(e, !!e.rec && e.rec.id === broken) : null;
    if (!p) store.rest(); // ушли к обычному ТВ или выключили полночь: tick больше никто не зовёт
  }
  function draw() {
    const wide = scene === "clock" || scene === "party";
    if (wide && !box) {
      box = make("eve", tv);
      box.innerHTML = HTML;
      for (const e of box.querySelectorAll("i"))
        e.innerHTML = `<svg viewBox="-100 -100 200 200" aria-hidden="true">${RAYS}</svg>`;
      box.getBoundingClientRect();
      box.classList.add("on");
    } else if (!wide && box) {
      box.remove();
      box = null;
    }
    tv.classList.toggle("eve", !!scene);
    tv.classList.toggle("eve-film", scene === "film");
  }
  function clock(t: number) {
    if (!box || !S || !S.midnight) return;
    const left = Math.ceil((S.midnight.at - t) / 1000);
    const come = left <= 0;
    const [title, big] = box.querySelector(".say")!.children;
    put(title!, come ? "С Новым" : "До Нового года");
    // Полгода вперёд: в саму полночь год тот же, а на репетиции в декабре уже следующий
    const year = new Date(S.midnight.at + 180 * 24 * 3600_000).getUTCFullYear();
    put(
      big!,
      come ? `${year} годом!` : left > 10 ? `${Math.floor(left / 60)}:${`0${left % 60}`.slice(-2)}` : String(left),
    );
    box.classList.toggle("come", come);
    box.classList.toggle("plain", p!.film !== null);
    box.classList.toggle("last", !come && left <= 10);
    // На репетиции стрелки тоже показывают полночь
    const d = S.midnight.drill ? new Date(2027, 0, 1, 0, 0, -left) : local();
    const [h, m, s] = [d.getHours(), d.getMinutes(), d.getSeconds()];
    const hands = box.querySelectorAll("svg > path");
    [(h % 12) * 30 + m / 2, m * 6 + s / 10, s * 6].forEach((a, i) => {
      const turn = `rotate(${a})`;
      if (hands[i]!.getAttribute("transform") !== turn) hands[i]!.setAttribute("transform", turn);
    });
  }
  function second(t: number) {
    if (!S || !S.midnight) return;
    const e = S.midnight;
    const free = S.on && S.mode !== "tv" && !hooks.taken();
    const minutes = (e.at - t) / 60_000;
    const offer = !e.picked && e.rec && !e.drill && minutes <= 60 && minutes > 59.75;
    const kind = free && !scene ? reminder(e, t) : undefined;
    const repeat = kind === "missing" && noAddress(e);
    const key = kind ? `${kind}:${e.country}:${e.at}` : "";
    if (previousNotice !== key) {
      previousNotice = key;
      noticeUntil = t + (repeat ? 10_000 : 20_000);
    }
    const how = S.remotes ? "На пульте: «Ещё», «В полночь»" : "Стрелка ▲ во время клипа, строка «В полночь»";
    const text = scene
      ? scene === "film" && minutes <= 0 && minutes > -0.2
        ? "К поздравлению Аркадия: → на телевизоре или «Дальше» на пульте"
        : e.drill && scene !== "film"
          ? "Репетиция"
          : ""
      : free && !e.off && e.at !== left
        ? repeat && (t < noticeUntil || (t - e.at + 30 * 60_000) % 60_000 < 10_000)
          ? unavailable(e.country!) + " В полночь вас поздравит Аркадий."
          : !repeat && kind && t < noticeUntil
            ? alertText(e, kind) + (kind === "choose" ? " " + how : "")
            : offer
              ? `Включено обращение президента России. Изменить выбор можно в настройках. ${how}`
              : warning(e, t, S.mode === "game" || S.mode === "story")
        : "";
    if (text) put(notice, text);
    notice.classList.toggle("on", !!text);
    const start = p && p.film;
    credit.classList.toggle("on", scene === "film" && t - start! < 12_000);
    if (e.rec) put(credit, `${e.drill ? "Репетиция. " : ""}${e.rec.source}`);
    if (p) store.tick(e, p, t);
    clock(t);
  }
  /** quiet: экран и так сейчас перерисуют */
  function step(quiet = false) {
    const t = now();
    const next: Scene = S && S.on && S.mode !== "tv" && !hooks.taken() ? sceneAt(p, t) : "";
    if (next !== scene) {
      const was = scene;
      scene = next;
      moved = { pos: 0, at: 0, sought: 0 };
      if (!was) rung = new Set();
      draw();
      if (!next) {
        voice.pause();
        line = null;
        video.playbackRate = 1;
        tv.classList.remove("talk", "open");
        if (ctx) void ctx.close().catch(() => {});
        ctx = out = null;
      }
      if (!quiet) hooks.changed();
      second(t);
    }
    const secondIndex = Math.floor((t - (S?.midnight?.at ?? 0)) / 1000);
    if (secondIndex !== seconds) {
      seconds = secondIndex;
      second(t);
    }
    if (!scene) return;
    speak(t);
    ring(t);
    if (scene === "film") follow(t);
  }

  return {
    get scene() {
      return scene;
    },
    show(v: View) {
      S = v;
      replan();
      step(true);
    },
    step: () => step(),
    fail,
    /** Что поставить в видео */
    piece(): Media | null {
      const rec = scene === "film" && p && S && S.midnight ? S.midnight.rec : null;
      return rec && { clip: rec.id, at: Math.max(0, (now() - p!.film!) / 1000), gain: rec.gain, mute: false };
    },
    url: store.film,
    close: () => store.close(),
    /** «Назад» с пульта телевизора: выходим со второго раза, случайным нажатием праздник не сорвать */
    back() {
      const t = now();
      if (t - pressed > 3000) {
        pressed = t;
        return hooks.hud("Ещё раз «Назад»: выйти к музыке");
      }
      hooks.hud("");
      if (!S!.midnight!.announcement) left = S!.midnight!.at;
      hooks.leave();
      replan();
      step();
    },
    /** Нажатие на самом телевизоре: браузер разрешил звук */
    poke() {
      if (scene && line && line.voice && voice.paused) line = null;
    },
  };
}
