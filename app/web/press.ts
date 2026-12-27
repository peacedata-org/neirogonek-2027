/** Кнопки пульта и плохая связь. Нажали: любая сразу сжимается и вспыхивает. Сервер молчит: видно, что нажатие в пути, и
 *  та же кнопка второй раз не шлёт. Связь оборвалась: нажатие ждёт её и уходит само, если это безвредно. */
import type { Command, ToServer, View } from "../shared.ts";

// ——— Нажали ———

/** Столько мс кнопка остаётся нажатой, даже если палец уже убрали. Гаснет столько же, сколько в remote.css */
const LEAST = 140;
const FADE = 350;
/** Эти списки листают пальцем: кнопка под ним отвечает, только когда ясно, что её нажали */
const ROLLS = "#list, #sift, #moods, .ch, .ads";
const SURE = 80;
/** Кадр эфира тоже кнопка, но вспыхивать всему экрану ни к чему */
const PLAIN = "#tap";
/** Эти, пока их держат, заливаются сами */
const FILLS = "#who button, #moment .hold";

/** Кнопка, на которую нажали только что: от неё и пришла команда. «Точно?» спрашивает та, с которой начали */
let hot: { b: HTMLElement | null; at: number } = { b: null, at: 0 };
export const pressed = () => (Date.now() - hot.at < 100 ? hot.b : null);

const buttonAt = (e: Event) => (e.target as Element | null)?.closest?.<HTMLButtonElement>("button") ?? null;
const timers = new Map<HTMLElement, { since: number; timer?: ReturnType<typeof setTimeout> }>();
function down(b: HTMLElement) {
  clearTimeout(timers.get(b)?.timer);
  timers.set(b, { since: Date.now() });
  // Широкая кнопка сжимается на столько же точек, что и маленькая, а не прыгает на полэкрана
  b.style.setProperty("--press", String(Math.max(0.9, 1 - 14 / (b.offsetWidth || 1))));
  const gold = getComputedStyle(b).backgroundColor === "rgb(255, 221, 0)";
  b.style.setProperty("--hit", b.matches(FILLS) ? "transparent" : gold ? "#fff" : "#fd0");
  b.classList.remove("fade");
  b.classList.add("down");
}
function up(b: HTMLElement) {
  const x = timers.get(b);
  if (!x) return;
  clearTimeout(x.timer);
  x.timer = setTimeout(
    () => {
      b.classList.remove("down");
      b.classList.add("fade");
      x.timer = setTimeout(() => {
        b.classList.remove("fade");
        b.style.removeProperty("--press");
        b.style.removeProperty("--hit");
        timers.delete(b);
      }, FADE);
    },
    Math.max(0, x.since + LEAST - Date.now()),
  );
}
type Finger = { b: HTMLElement; x: number; y: number; soon?: ReturnType<typeof setTimeout> };
const fingers = new Map<number, Finger>();
function press(f: Finger) {
  f.soon = undefined;
  down(f.b);
}
function lift(id: number, tapped: boolean) {
  const f = fingers.get(id);
  if (!f) return;
  fingers.delete(id);
  clearTimeout(f.soon);
  if (tapped && f.soon) down(f.b);
  up(f.b);
}
window.addEventListener(
  "pointerdown",
  (e) => {
    lift(e.pointerId, false);
    const b = buttonAt(e);
    if (!b || b.disabled || e.button || b.matches(PLAIN)) return;
    const f: Finger = { b, x: e.clientX, y: e.clientY };
    fingers.set(e.pointerId, f);
    if (e.pointerType !== "mouse" && b.closest(ROLLS)) f.soon = setTimeout(press, SURE, f);
    else down(b);
  },
  true,
);
window.addEventListener("pointerup", (e) => lift(e.pointerId, true), true);
window.addEventListener("pointercancel", (e) => lift(e.pointerId, false), true);
// Строку потащили или список поехал: это уже не нажатие
window.addEventListener(
  "pointermove",
  (e) => {
    const f = fingers.get(e.pointerId);
    if (f?.b.closest(ROLLS) && Math.hypot(e.clientX - f.x, e.clientY - f.y) > 10) lift(e.pointerId, false);
  },
  { capture: true, passive: true },
);
window.addEventListener(
  "click",
  (e) => {
    const b = buttonAt(e);
    if (!b?.closest("dialog")) hot.b = b;
    hot.at = Date.now();
    // С клавиатуры и из программ для незрячих пальца не было
    if (e.detail || !e.isTrusted || !b || b.matches(PLAIN)) return;
    down(b);
    up(b);
  },
  true,
);

// ——— Нажатие в пути ———

/** Через столько мс без ответа видно, что кнопка ждёт */
const SLOW = 300;
/** Через столько говорим, что связь слабая */
const LONG = 1000;
/** Не дошло за столько при живой связи, значит, не дошло */
const LIMIT = 8000;
/** Старше этого нажатие после обрыва не повторяем */
const STALE = 15_000;

/** Выключатели шлют, чего хотят, а не «переключи»: два опоздавших нажатия друг друга не отменят */
const SWITCH: Record<string, (p: View) => boolean> = {
  play: (p) => !p.paused,
  mute: (p) => p.mute,
  kar: (p) => p.kar,
  sms: (p) => p.sms,
  qr: (p) => p.qr,
  talks: (p) => p.talks,
};
export const wish = (a: string, p: View) => (SWITCH[a] ? (SWITCH[a](p) ? 0 : 1) : undefined);

/** Здесь второе нажатие подряд это ещё один шаг, его не глотаем */
const REPEAT = new Set(["up", "down", "left", "right", "seek", "vol", "vp", "vm", "shift", "score"]);
/** Их можно послать второй раз: лишнего не сделают. Остальное, если уже ушло, не повторяем */
const SAFE = new Set(
  "next prev seek shift play mute kar sms qr talks vol add drop go playNow place later recall want eve".split(" "),
);
/** «Дальше», пока Аркадий говорит, обрывает только его. Песня та же, и второе такое нажатие сменило бы уже её */
const safe = ({ a, n }: Command, p: View) => (SAFE.has(a) || n !== undefined) && !(a === "next" && p.intro);
/** Что они сделают, зависит от того, что на экране. Пока не было связи, экран сменился: нажатие уже не о том */
const HERE = new Set("up down left right ok open score stop back menu".split(" "));
/** Пока не было связи, это сделал кто-то другой: посылать уже незачем */
const DONE = new Set([...Object.keys(SWITCH), "love", "next", "prev"]);

const keyOf = ({ a, x }: Command) => (SWITCH[a] || x === undefined ? a : `${a}:${x}`);
/** То в эфире, что меняет эта команда. Стало другим: она дошла, даже если ответ потерялся */
function mark({ a, x }: Command, p: View): string {
  const turn = SWITCH[a];
  if (turn) return String(turn(p));
  const id = String(x);
  switch (a) {
    case "next":
    case "prev":
      return `${p.n} ${p.intro}`;
    case "seek":
      return `${p.n} ${p.seek}`;
    case "shift":
      return `${p.n} ${p.song.moved}`;
    case "vol":
      return String(p.vol === x && !p.mute);
    case "add":
    case "drop":
      return String(p.song.id === id || p.up.slice(0, p.q).includes(id));
    case "love":
      return String(p.loved.includes(id));
    case "playNow":
      return String(p.song.id === id);
    case "place":
    case "later":
    case "recall":
      return `${p.up.indexOf(id)} ${p.up.indexOf(id) < p.q}`;
    case "shuffle":
      return p.up.join();
    case "want":
      return JSON.stringify([p.tuning?.pills.map((x) => x.want), p.tuning?.adult.on]);
    case "eve":
      return String(p.eve === x);
    case "go":
      return String(p.mode === x);
  }
  const { on, mode, panel, card, sel, again, n, wide, game: g, story } = p;
  return JSON.stringify([on, mode, panel, card, sel, again, n, wide, g && [g.phase, g.step, g.score], story?.step]);
}

type Press = {
  id: number;
  key: string;
  m: Command;
  on: HTMLElement[];
  mark: string;
  at: number;
  /** Когда ушло. 0: ещё ждёт связи */
  sent: number;
  /** Ушло, а ответа нет: можно ли послать ещё раз */
  safe: boolean;
  twice: boolean;
  slow: boolean;
  soon?: ReturnType<typeof setTimeout>;
  timer?: ReturnType<typeof setTimeout>;
  done?: (ok: boolean) => void;
};
type Tools = {
  post: (m: ToServer) => boolean;
  /** Когда сервер последний раз подавал голос */
  heard: () => number;
  /** Кнопка начала ждать или дождалась: подписи надо поправить */
  changed: () => void;
  missed: () => void;
};

export function mountPresses({ post, heard, changed, missed }: Tools) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let list: Press[] = [];
  let last = 0;
  let cut = false;
  /** Сервер умеет отвечать «did». Пока не знаем: прежняя версия не умела, и ответом считаем новое состояние эфира */
  let answers = false;

  function settle(p: Press, ok: boolean) {
    clearTimeout(p.soon);
    clearTimeout(p.timer);
    list = list.filter((x) => x !== p);
    for (const b of p.slow ? p.on : []) {
      if (list.some((x) => x.slow && x.on.includes(b))) continue;
      b.classList.remove("wait");
      const big = `scale(${Math.min(1.07, 1 + 10 / (b.offsetWidth || 1))})`;
      if (ok && !calm.matches)
        b.animate([{ transform: "none" }, { transform: big, offset: 0.4 }, { transform: "none" }], 320);
    }
    if (p.slow) changed();
    p.done?.(ok);
    if (!ok) missed();
  }
  function send(p: Press) {
    p.sent = !cut && post({ do: p.m, id: p.id }) ? Date.now() : 0;
  }
  function look(p: Press) {
    const now = Date.now();
    const alive = !cut && p.sent > 0 && heard() > p.sent;
    if (alive ? now - p.sent >= LIMIT : now - p.at >= STALE) return settle(p, false);
    p.timer = setTimeout(look, 500, p);
  }

  return {
    /** false: та же кнопка ещё ждёт ответа, второй раз не шлём. on: на каких кнопках видно ожидание */
    press(m: Command, now: View, on: HTMLElement[], done?: (ok: boolean) => void) {
      const key = keyOf(m);
      if (!REPEAT.has(m.a) && list.some((x) => x.key === key)) return false;
      const p: Press = {
        id: ++last,
        key,
        m,
        on: [...new Set(on)],
        mark: mark(m, now),
        at: Date.now(),
        sent: 0,
        safe: safe(m, now),
        twice: false,
        slow: false,
        done,
      };
      list.push(p);
      send(p);
      p.soon = setTimeout(() => {
        p.slow = true;
        for (const b of p.on) b.classList.add("wait");
        changed();
        p.soon = setTimeout(changed, LONG - SLOW);
      }, SLOW);
      p.timer = setTimeout(look, LIMIT, p);
      return true;
    },
    /** Ждёт ли эта команда ответа. long: уже так давно, что это видно */
    waits: (a: string, long = false) => list.some((x) => x.m.a === a && (!long || x.slow)),
    /** Чего просили: 1 включить, 0 выключить */
    asked: (a: string) => list.find((x) => x.m.a === a)?.m.x,
    /** Нажатие ушло, а ответа нет уже давно */
    far: () => !cut && list.some((x) => x.sent > 0 && Date.now() - x.at >= LONG),
    did(id: number) {
      answers = true;
      const p = list.find((x) => x.id === id);
      if (p) settle(p, true);
    },
    lost() {
      cut = true;
    },
    /** Пришло состояние эфира */
    state(p: View) {
      if (!cut) {
        if (!answers) for (const x of list) if (x.sent) settle(x, true);
        return;
      }
      cut = false;
      for (const x of list) {
        const moved = mark(x.m, p) !== x.mark;
        if (moved && (x.sent || DONE.has(x.m.a))) settle(x, true);
        else if (moved && HERE.has(x.m.a)) settle(x, false);
        else if (x.twice || Date.now() - x.at >= STALE || (x.sent && !x.safe)) settle(x, false);
        else {
          x.twice = x.sent > 0;
          send(x);
          clearTimeout(x.timer);
          x.timer = setTimeout(look, LIMIT, x);
        }
      }
    },
  };
}
