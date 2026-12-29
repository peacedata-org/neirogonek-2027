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
  const fills = b.matches(FILLS);
  b.classList.toggle("gold-hit", gold && !fills);
  b.style.setProperty("--hit", fills ? "transparent" : "var(--gold)");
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
        b.classList.remove("fade", "gold-hit");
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
/** Старше этого нажатие после обрыва не посылаем */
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
const STEP = new Set("up down left right vp vm shift score place vol seek".split(" "));
/** Только эти после обрыва посылаем второй раз, лишнего они не сделают. Об остальных честно говорим, что не дошли */
const SAFE = new Set([...Object.keys(SWITCH), "vol", "seek", "next", "prev", "playNow", "add", "drop"]);
/** Что отменяет прежнее нажатие. С песнями так же: важно последнее, что с ней сделали. Сердечко само по себе */
const LATER: Record<string, string> = { vol: "vol", mute: "vol", seek: "seek" };
const over = (was: Command, now: Command) =>
  typeof was.x === "string" ? now.x === was.x && (now.a === "love") === (was.a === "love") : now.a === LATER[was.a];
/** Что они сделают, зависит от того, что на экране. Пока не было связи, экран сменился: нажатие уже не о том */
const HERE = new Set("up down left right ok open score stop back menu".split(" "));

/** Что на экране. Номер песни важен, только пока на нём сама песня: в игре она всего лишь фон */
function scene({ on, mode, panel, card, sel, again, n, wide, game: g, story }: View) {
  const song = (mode === "clip" || mode === "rest") && panel === null && n;
  return JSON.stringify([on, mode, panel, card, sel, again, song, wide, g && [g.phase, g.step, g.score], story?.step]);
}
/** В эфире уже то, чего просили: команда дошла, а потерялся ответ, или это сделал кто-то другой.
 *  was: эфир, когда нажали. undefined: по эфиру этого не узнать */
function there({ m: { a, x, after }, was, seek }: Press, p: View): boolean | undefined {
  if (SWITCH[a]) return SWITCH[a](p) === !!x;
  const id = String(x);
  switch (a) {
    case "next":
      return was.intro && !p.intro;
    case "prev":
      return false;
    case "playNow":
      return p.song.id === id;
    case "seek":
      return p.seek >= seek;
    case "vol":
      return p.vol === x && !(p.mute && was.mute);
    case "add":
    case "drop":
      return (p.song.id === id || p.up.slice(0, p.q).includes(id)) === (a === "add");
    case "place": {
      const all = [p.song.id, ...p.up];
      return all[all.indexOf(id) - 1] === after;
    }
    case "love":
      return p.loved.includes(id) !== was.loved.includes(id);
  }
}

type Press = {
  id: number;
  m: Command;
  on: HTMLElement[];
  was: View;
  /** Сколько перемоток будет у песни, когда дойдёт эта */
  seek: number;
  at: number;
  /** Когда ушло. 0: ещё ждёт связи */
  sent: number;
  twice: boolean;
  slow: boolean;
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
  let cut = true;

  function settle(p: Press, ok: boolean) {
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
    p.sent = !cut && post({ do: p.m, id: p.id, era: p.was.era }) ? Date.now() : 0;
  }
  function look(p: Press) {
    const now = Date.now();
    const alive = !cut && p.sent > 0 && heard() > p.sent;
    if (alive ? now - p.sent >= LIMIT : now - p.at >= STALE) return settle(p, false);
    p.slow = true;
    for (const b of p.on) b.classList.add("wait");
    changed();
    p.timer = setTimeout(look, now - p.at < LONG ? LONG - SLOW : 500, p);
  }

  return {
    /** false: та же кнопка ещё ждёт ответа, второй раз не шлём. on: на каких кнопках видно ожидание */
    press(m: Command, was: View, on: HTMLElement[], done?: (ok: boolean) => void) {
      const { a, x } = m;
      // Последнее о том же. «Заказать», «Отменить» и снова «Заказать» это три нажатия, а два «Заказать» подряд одно
      const same = list.filter((p) => p.m.a === a || (typeof x === "string" && p.m.x === x)).pop();
      if (same?.m.a === a && !STEP.has(a) && (SWITCH[a] || same.m.x === x)) return false;
      const p: Press = {
        id: ++last,
        m,
        on: [...new Set(on)],
        was,
        seek: Math.max(was.seek, ...list.filter((p) => p.m.a === "seek").map((p) => p.seek)) + 1,
        at: Date.now(),
        sent: 0,
        twice: false,
        slow: false,
        done,
      };
      list.push(p);
      send(p);
      p.timer = setTimeout(look, SLOW, p);
      return true;
    },
    /** Ждёт ли эта команда ответа. long: уже так давно, что это видно */
    waits: (a: string, long = false) => list.some((p) => p.m.a === a && (!long || p.slow)),
    /** Чего просили: 1 включить, 0 выключить */
    asked: (a: string) => list.find((p) => p.m.a === a)?.m.x,
    /** Нажатие ушло, а ответа нет уже давно */
    far: () => !cut && list.some((p) => p.sent > 0 && Date.now() - p.at >= LONG),
    did(id: number) {
      const p = list.find((x) => x.id === id);
      if (p) settle(p, true);
    },
    lost() {
      cut = true;
    },
    /** Пришло состояние эфира. Само по себе оно ничего не подтверждает: его мог поменять кто угодно */
    state(p: View) {
      if (!cut) return;
      cut = false;
      for (const x of list) {
        if (p.era !== x.was.era) {
          settle(x, false); // просили в другом вечере
          continue;
        }
        const { a, n } = x.m;
        const moved = scene(p) !== scene(x.was);
        // Песня уже другая, и такую команду сервер не выполнит. «Дальше» и не нужно
        const gone = n !== undefined && n !== p.n;
        // Звук потом выключили, и он выключен: громкость включила бы его обратно
        const hushed = a === "vol" && p.mute && list.some((y) => y.id > x.id && y.m.a === "mute" && y.m.x === 1);
        const newer = hushed || list.some((y) => y.id > x.id && over(x.m, y.m));
        const done = newer || (gone ? x.sent > 0 || a === "next" : there(x, p));
        const lost = x.sent
          ? x.twice ||
            !SAFE.has(a) ||
            (a === "next" && x.was.intro) || // Аркадий уже замолчал бы, и второе сменило бы песню
            (a === "add" && x.was.n !== p.n) // заказ мог дойти, а песню уже пролистнули
          : gone || (moved && HERE.has(a));
        if (done || (done === undefined && moved && x.sent)) settle(x, true);
        else if (lost || Date.now() - x.at >= STALE) settle(x, false);
        else {
          x.twice = x.sent > 0;
          x.seek = p.seek + 1;
          send(x);
        }
      }
    },
  };
}
