/** СМС-чат: значок под часами, под ним облако с сообщением. Облако стоит на месте и двигается, только когда
 *  появляется и уходит: на слабом телевизоре едущая строка заставляла без конца перерисовывать весь экран. */
import type { Sms } from "../shared.ts";
import { $ } from "./dom.ts";

type Line = Sms["list"][number];
/** Номер сообщения, сколько раз и когда показали в последний раз */
export type Shown = [id: string, n: number, at: number];
/** Каждое сообщение этот экран показывает столько раз и не чаще, чем раз в REST */
const TIMES = 3;
const REST = 5 * 60_000;
/** Отмеченное хозяином показываем и дальше, но изредка */
const STAR = 20 * 60_000;
/** Клип начался: сначала даём прочитать название песни */
const DELAY = 10_000;
/** Между сообщениями остаётся один значок */
const PAUSE = 6000;
/** Сколько висит облако: время на взгляд и на каждую букву */
const hold = (line: Line) => 4500 + (line.name.length + line.text.length) * 65;
/** Писать некому: изредка зовём */
const CALL: Line = { id: "", name: "", text: "Здесь может быть ваше сообщение. На пульте нажмите «СМС-чат»" };
const INVITE = 15 * 60_000;

export function makeBubble() {
  const box = $("sms");
  const cloud = box.querySelector("p")!;
  let list: Line[] = [];
  const seen = new Map<string, { n: number; at: number }>();
  /** Написанное в этой комнате: человек смотрит на экран и ждёт */
  const own = new Set<string>();
  let live: { line: Line; till: number } | null = null;
  let ready = 0;

  /** Сначала своё, потом новое по порядку, как писали, потом то, что показывали реже, и отмеченное хозяином */
  function pick(now: number): Line | null {
    for (const x of list) if (own.has(x.id)) return x;
    let best: Line | null = null;
    let least = TIMES;
    for (const x of list) {
      const was = seen.get(x.id);
      if (!was) return x;
      if (was.n < least && now - was.at > REST) [best, least] = [x, was.n];
    }
    if (best) return best;
    let old = now - STAR;
    for (const x of list) {
      const { at } = seen.get(x.id)!;
      if (x.star && at < old) [best, old] = [x, at];
    }
    if (best) return best;
    const called = seen.get(CALL.id);
    return !called || now - called.at > INVITE ? CALL : null;
  }
  function open(line: Line, now: number) {
    const who = document.createElement("b");
    who.textContent = line.boss ? line.name : line.name && `${line.name}: `;
    if (line.boss) who.className = "boss";
    cloud.textContent = line.text;
    cloud.prepend(who);
    cloud.classList.add("on");
    live = { line, till: now + hold(line) };
    seen.set(line.id, { n: (seen.get(line.id)?.n ?? 0) + 1, at: now });
  }
  /** Текст не стираем: облако ещё сворачивается */
  function close(now: number) {
    cloud.classList.remove("on");
    live = null;
    ready = now + (pick(now) ? PAUSE : 0);
  }

  return {
    /** Что здесь уже показали. Новая версия страницы продолжает с этого места, а не с начала */
    shown: () => [...seen].map(([id, { n, at }]): Shown => [id, n, at]),
    recall(list: unknown) {
      if (!Array.isArray(list)) return;
      for (const x of list as unknown[]) {
        const [id, n, at] = Array.isArray(x) ? (x as Partial<Shown>) : [];
        if (typeof id === "string" && n && at) seen.set(id, { n, at });
      }
    },
    news({ on, list: fresh }: Sms) {
      list = fresh;
      // Чат выключили у всех: список пуст, но что уже показали, помним. Иначе после включения всё пошло бы заново
      if (on) {
        for (const id of [...seen.keys()]) if (id && !fresh.some((f) => f.id === id)) seen.delete(id);
        for (const id of [...own]) if (!fresh.some((f) => f.id === id)) own.delete(id);
      }
      // Хозяин убрал сообщение: с экрана оно пропадает сразу
      if (live && live.line.id && !fresh.some((f) => f.id === live!.line.id)) close(Date.now());
    },
    /** Приходит сразу вслед за новым списком */
    mine(id: string) {
      if (list.some((x) => x.id === id) && !seen.has(id)) own.add(id);
    },
    /** Раз в секунду: свободен ли экран. asked: чат только что переключили с пульта */
    step(free: boolean, asked = false) {
      const now = Date.now();
      if (!free) {
        if (live) {
          // Недочитанное покажем ещё раз
          const was = seen.get(live.line.id)!;
          if (now < live.till) seen.set(live.line.id, { n: was.n - 1, at: 0 });
          else own.delete(live.line.id);
          close(now);
        }
        ready = now + DELAY;
        box.classList.remove("on");
        return;
      }
      if (asked) {
        // Включили и смотрят на экран: выходим сразу, хотя бы с приглашением
        ready = 0;
        seen.delete(CALL.id);
      }
      if (live && now >= live.till) {
        own.delete(live.line.id); // дочитали: дальше оно наравне с чужими
        return close(now);
      }
      if (live || now < ready) return;
      const next = pick(now);
      box.classList.toggle("on", !!next);
      if (next) open(next, now);
    },
  };
}
