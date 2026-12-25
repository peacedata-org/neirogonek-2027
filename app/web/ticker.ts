/** СМС-чат: тонкая бегущая строка внизу клипа. Одно сообщение это один слой, двигаем его целиком. */
import type { Sms } from "../shared.ts";
import { $ } from "./dom.ts";

type Line = Sms["list"][number];
const SPEED = 7; // сотых ширины кадра в секунду
const GAP = 9;
/** Каждое сообщение этот экран показывает столько раз и не чаще, чем раз в REST */
const TIMES = 3;
const REST = 5 * 60_000;
/** Клип начался: сначала даём прочитать название песни */
const DELAY = 10_000;
/** Столько сообщений подряд, потом пауза: и глаза отдыхают, и слабый телевизор */
const SERIES = 5;
const BREAK = 45_000;
/** За столько строка уезжает вниз, в tv.css столько же */
const LEAVE = 900;
/** Писать некому: изредка зовём */
const CALL: Line = { id: "", name: "", text: "Здесь может быть ваше сообщение. На пульте: «Музыка», «СМС-чат»" };
const INVITE = 15 * 60_000;

export function makeTicker() {
  const box = $("sms");
  const road = box.firstElementChild as HTMLElement;
  let list: Line[] = [];
  const seen = new Map<string, { n: number; at: number }>();
  let live: { line: Line; e: HTMLElement; move: Animation; clear: number }[] = [];
  let ready = 0;
  let open = false;
  let run = 0;
  let leaving: ReturnType<typeof setTimeout> | undefined;

  /** Свежее вперёд, потом то, что показывали реже */
  function pick(now: number): Line | null {
    let best: Line | null = null;
    let least = TIMES;
    for (const x of list) {
      const was = seen.get(x.id);
      if (!was) return x;
      if (was.n < least && now - was.at > REST) [best, least] = [x, was.n];
    }
    if (best) return best;
    const called = seen.get(CALL.id);
    return !called || now - called.at > INVITE ? CALL : null;
  }
  function start(line: Line, now: number) {
    const e = document.createElement("p");
    if (line.name) {
      const who = document.createElement("b");
      who.textContent = `${line.name}: `;
      e.append(who);
    }
    e.append(line.text);
    road.append(e);
    // В сотых ширины: развернули экран посреди строки, и она едет дальше как ехала
    const width = (e.offsetWidth / road.offsetWidth) * 100;
    if (!(width > 0)) return e.remove();
    const time = (way: number) => (way / SPEED) * 1000;
    const move = e.animate([{ transform: "translateX(100rem)" }, { transform: `translateX(${-width}rem)` }], {
      duration: time(100 + width),
      fill: "both",
    });
    const one = { line, e, move, clear: time(width + GAP) };
    live.push(one);
    seen.set(line.id, { n: (seen.get(line.id)?.n ?? 0) + 1, at: now });
    move.onfinish = () => take(one);
    run++;
  }
  function take(one: (typeof live)[number]) {
    one.move.onfinish = null;
    one.move.cancel();
    one.e.remove();
    live = live.filter((x) => x !== one);
  }
  function show(on: boolean) {
    if (on === open) return;
    open = on;
    run = 0;
    box.classList.toggle("on", on);
    $("tv").classList.toggle("texting", on);
  }

  return {
    news({ list: fresh }: Sms) {
      list = fresh;
      // Хозяин убрал сообщение: с экрана оно пропадает сразу
      for (const x of [...live]) if (x.line.id && !fresh.some((f) => f.id === x.line.id)) take(x);
      for (const id of [...seen.keys()]) if (id && !fresh.some((f) => f.id === id)) seen.delete(id);
    },
    /** Раз в секунду: можно ли сейчас ехать. asked: строку только что переключили с пульта */
    step(free: boolean, asked = false) {
      const now = Date.now();
      if (asked && free) {
        // Включили и смотрят на экран: выезжаем сразу, хотя бы с приглашением
        ready = run = 0;
        seen.delete(CALL.id);
      }
      if (!free) {
        ready = now + DELAY;
        if (!open) return;
        // Недоехавшее покажем ещё раз. Пока строка уезжает вниз, сообщения в ней едут дальше
        for (const { line } of live) {
          const was = seen.get(line.id);
          if (was) seen.set(line.id, { n: was.n - 1, at: 0 });
        }
        const old = live;
        leaving = setTimeout(() => old.forEach(take), LEAVE);
        return show(false);
      }
      if (now < ready) return;
      // Ждём, пока прошлое проедет на самом деле: в свёрнутом браузере часы идут, а движение стоит
      const last = live[live.length - 1];
      if (last && Number(last.move.currentTime) < last.clear) return;
      const next = run < SERIES ? pick(now) : null;
      if (next) {
        // Включили обратно, пока уезжала
        clearTimeout(leaving);
        if (!open) for (const x of [...live]) take(x);
        show(true);
        start(next, now);
      } else if (!last) {
        if (run >= SERIES) ready = now + BREAK;
        show(false);
      }
    },
  };
}
