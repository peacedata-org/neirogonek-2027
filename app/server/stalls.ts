/** Клип встал и ждёт данных из сети. Считаем двумя способами: сколько раз, один на песню и экран, и сколько секунд он
 *  стоял. Секунды вместе с ожиданием между клипами складывает idle.ts */
import type { Report } from "../shared.ts";
import { sane } from "./gaps.ts";
import type { Place } from "./geo.ts";
import { stood } from "./idle.ts";
import { pulse } from "./pulse.ts";

/** Клип, который браузер не открыл, сначала тоже просто стоит. Что дело не в сети, экран говорит через несколько секунд:
 *  ещё раз пробует сам и спрашивает сервер */
const SURE = 8000;
/** Пока клип стоит, экран повторяет это раз в пять секунд. Молчит дольше: связь с ним уже оборвалась, а сервер ещё не знает */
const ALIVE = 8000;
/** Экран говорит об остановке, когда клип простоял уже столько */
const TOLD = 2000;
/** Короче секунды ожидание между клипами зритель не замечает */
const SHORT = 1;
/** Дальше этой секунды клип уже шёл: он встал посреди песни, а не опоздал к её началу */
const MIDDLE = 0.5;

type Screen = { place?: Place | null; demo?: boolean; robot?: boolean; mark?: string; screen?: string };
/** since: с какого времени клип стоит, а решать рано. over: с этой песней на этом экране всё ясно. broken: клип не открылся.
 *  till: до какого времени эту остановку уже сложили в секунды, 0: клип идёт.
 *  pos: на какой секунде песни стоит */
type Seen = { since: number; heard: number; over: boolean; broken: boolean; till: number; pos: number };

/** Одна комната */
export class Stalls {
  private n = -1;
  private seen = new Map<Screen, Seen>();
  /** Откуда были посчитанные экраны этой песни. Обрыв часто приходит вместе с остановкой, и вернувшийся экран говорит
   *  о ней снова, уже как новый: считаем не больше, чем экранов оттуда сейчас на связи */
  private done: string[] = [];
  /** Докуда простой этого вечера уже сложен. Два телевизора в одном вечере стоят вместе: это одно ожидание, а не два */
  private till = 0;
  /** На этих экранах клип хоть раз шёл. Номер экрана переживает обрыв связи и смену страницы */
  private went = new Set<string>();
  /** На каком номере песни клип у этого экрана не открылся: его пауза это не сеть */
  private spoiled = new WeakMap<Screen, number>();
  /** Сколько секунд этот экран уже простоял, пока ждал клип этой песни. Отчёт о паузе между клипами назовёт их ещё раз */
  private waited = new WeakMap<Screen, { n: number; s: number }>();
  constructor(
    private room = "",
    private clock: () => number = Date.now,
  ) {}

  /** Экран рассказал о песне. n: какая песня в комнате. talk: Аркадий её как раз объявляет, и паузы зритель не замечает */
  hear(who: Screen, r: Report, n: number, talk = false) {
    const now = this.clock();
    if (n !== this.n) {
      // Песню сменили, не дождавшись клипа: он всё-таки стоял
      for (const [x, its] of this.seen) this.end(x, its);
      this.seen.clear();
      this.done = [];
      this.n = n;
    }
    if (r.n === n) this.look(who, r, talk, now);
    const gap = r.gap && sane(r.gap);
    if (!gap) return;
    const its = this.waited.get(who);
    this.waited.delete(who);
    if ((this.spoiled.get(who) ?? -2) >= r.n - 1) return;
    // Ожидание кончилось только что. Пока оно длилось, экран мог говорить, что стоит: дважды одно время не сложим.
    // Посреди ожидания бывает и пауза с пульта, поэтому вычитаем секунды, а не смотрим на часы
    const wait = gap.wait - gap.talk;
    if (wait >= SHORT) this.spend(who, now - (wait - (its && its.n >= r.n - 1 ? its.s : 0)) * 1000, now);
  }
  /** Что с клипом этой песни на этом экране */
  private look(who: Screen, r: Report, talk: boolean, now: number) {
    const its = this.seen.get(who) ?? { since: 0, heard: now, over: false, broken: false, till: 0, pos: 0 };
    this.seen.set(who, its);
    its.heard = now;
    if (r.broken) {
      Object.assign(its, { since: 0, over: true, broken: true, till: 0 });
      this.spoiled.set(who, this.n);
    }
    if (its.broken) return;
    if (r.stuck) {
      its.pos = r.pos ?? 0;
      its.till ||= now - TOLD;
      if (!its.over) its.since ||= now;
    }
    if (talk) its.till &&= now;
    // Пока не ясно, что дело в сети, ничего не считаем
    const sure = its.over || !r.stuck || now - its.since >= SURE;
    if (its.since && sure) this.count(who, its);
    if (its.till && sure) {
      this.stand(who, its, now);
      its.till = r.stuck ? now : 0;
    }
    if (r.stuck || !r.pos) return;
    if (this.went.size > 50) this.went.clear(); // столько экранов в одном вечере не бывает
    this.went.add(who.screen ?? "");
  }
  /** Экран закрыли или потеряли */
  leave(who: Screen) {
    const its = this.seen.get(who);
    if (its) this.end(who, its);
    this.seen.delete(who);
  }

  /** Больше об этой песне экран не расскажет. Стоял ли он после последнего слова, не знаем: верим недолго */
  private end(who: Screen, its: Seen) {
    if (its.since) this.count(who, its);
    if (its.till) this.stand(who, its, Math.min(this.clock(), its.heard + ALIVE));
    its.till = 0;
  }
  private stand(who: Screen, its: Seen, to: number) {
    this.spend(who, its.till, to);
    if (its.pos > MIDDLE) return;
    const was = this.waited.get(who);
    this.waited.set(who, { n: this.n, s: (was?.n === this.n ? was.s : 0) + Math.max(0, to - its.till) / 1000 });
  }
  private spend(who: Screen, from: number, to: number) {
    from = Math.max(from, this.till);
    if (to <= from || who.demo || who.robot) return;
    this.till = to;
    stood(this.room, who, (to - from) / 1000);
  }
  private count(who: Screen, its: Seen) {
    Object.assign(its, { since: 0, over: true });
    if (!who.demo && !who.robot) {
      const first = !this.went.has(who.screen ?? "");
      if (first || its.pos > MIDDLE) pulse.count(`halt:${first ? "first" : "stop"}:${pulse.own(who.mark)}`);
    }
    if (!who.place) return;
    const from = ({ place }: Screen) => `${place?.area}|${place?.net}`;
    const here = from(who);
    const fresh = this.clock() - ALIVE;
    const screens = [...this.seen].filter(([x, { heard }]) => from(x) === here && (x === who || heard > fresh));
    if (this.done.filter((x) => x === here).length >= screens.length) return;
    this.done.push(here);
    pulse.placed("stall", who.place);
  }
}
