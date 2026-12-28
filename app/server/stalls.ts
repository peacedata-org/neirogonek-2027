/** Клип встал и ждёт данных из сети: считаем один раз на песню и экран, на место этого экрана */
import type { Report } from "../shared.ts";
import type { Place } from "./geo.ts";
import { pulse } from "./pulse.ts";

/** Клип, который браузер не открыл, сначала тоже просто стоит. Что дело не в сети, экран говорит через несколько секунд:
 *  ещё раз пробует сам и спрашивает сервер */
const SURE = 8000;
/** Пока клип стоит, экран повторяет это раз в пять секунд. Молчит дольше: связь с ним уже оборвалась, а сервер ещё не знает */
const ALIVE = 8000;

type Screen = { place?: Place | null };
/** since: с какого времени клип стоит, а решать рано. over: с этой песней на этом экране всё ясно */
type Seen = { since: number; heard: number; over: boolean };

/** Одна комната */
export class Stalls {
  private n = -1;
  private seen = new Map<Screen, Seen>();
  /** Откуда были посчитанные экраны этой песни. Обрыв часто приходит вместе с остановкой, и вернувшийся экран говорит
   *  о ней снова, уже как новый: считаем не больше, чем экранов оттуда сейчас на связи */
  private done: string[] = [];
  constructor(private clock: () => number = Date.now) {}

  /** Экран рассказал о песне. n: какая песня в комнате */
  hear(who: Screen, r: Report, n: number) {
    if (n !== this.n) {
      // Песню сменили, не дождавшись клипа: он всё-таки стоял
      for (const [x, its] of this.seen) if (its.since) this.count(x, its);
      this.seen.clear();
      this.done = [];
      this.n = n;
    }
    if (!who.place || r.n !== n) return;
    const now = this.clock();
    const its = this.seen.get(who) ?? { since: 0, heard: now, over: false };
    this.seen.set(who, its);
    its.heard = now;
    if (r.broken) Object.assign(its, { since: 0, over: true });
    if (its.over) return;
    if (its.since && (!r.stuck || now - its.since >= SURE)) this.count(who, its);
    else if (r.stuck) its.since ||= now;
  }
  /** Экран закрыли или потеряли */
  leave(who: Screen) {
    const its = this.seen.get(who);
    if (its?.since) this.count(who, its);
    this.seen.delete(who);
  }

  private count(who: Screen, its: Seen) {
    Object.assign(its, { since: 0, over: true });
    const from = ({ place }: Screen) => `${place?.area}|${place?.net}`;
    const here = from(who);
    const fresh = this.clock() - ALIVE;
    const screens = [...this.seen].filter(([x, { heard }]) => from(x) === here && (x === who || heard > fresh));
    if (this.done.filter((x) => x === here).length >= screens.length) return;
    this.done.push(here);
    pulse.placed("stall", who.place);
  }
}
