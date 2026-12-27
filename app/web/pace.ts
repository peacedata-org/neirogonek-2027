/** Секунды песни на пульте. Между отчётами экрана считаем сами. На плохой связи отчёт опаздывает и рассказывает о том, что
 *  уже прошло: за ним не прыгаем, а плавно сходимся. */

/** Разошлись меньше чем на столько секунд: сходимся. Больше: верим экрану сразу */
const NEAR = 2.5;
/** За столько секунд сходимся. Больше NEAR, поэтому время ни разу не пойдёт назад */
const EASE = 5;
/** Новостей нет: сами считаем не дольше. Экран отчитывается раз в пять секунд */
const ALONE = 8;

/** Что известно о песне. n: какая, seek: сколько раз перематывали, going: время должно идти.
 *  old: секунда пришла вместе с чужим нажатием, она из прошлого отчёта и отстаёт до пяти секунд */
export type News = { n: number; seek: number; pos: number; going: boolean; old?: boolean };

export class Pace {
  private was: News = { n: -1, seek: 0, pos: 0, going: false };
  private pos = 0;
  private at = 0;
  /** На сколько мы впереди отчёта. Тает само */
  private off = 0;
  /** Перемотали сами, и сервер ещё не ответил: старые отчёты в пути нас не сбивают */
  private own = false;
  private late: News | null = null;

  constructor(private now = () => performance.now() / 1000) {}

  get(): number {
    const t = this.was.going ? Math.min(ALONE, this.now() - this.at) : 0;
    return this.pos + t + this.off * Math.max(0, 1 - t / EASE);
  }
  private put(pos: number, off = 0) {
    Object.assign(this, { pos, off, at: this.now() });
  }

  tell(x: News) {
    const { was } = this;
    const ours = this.get();
    if (this.own && x.n === was.n) {
      this.late = x;
      if (x.going !== was.going) this.put(ours);
      was.going = x.going;
      return;
    }
    this.own = false;
    this.was = { ...x };
    const fresh = x.n !== was.n || x.seek !== was.seek;
    if (fresh) return this.put(x.pos);
    if (x.pos === was.pos || (x.old && x.pos < ours)) return x.going === was.going ? undefined : this.put(ours);
    const off = ours - x.pos;
    this.put(x.pos, Math.abs(off) < NEAR ? off : 0);
  }
  /** Перемотали с этого пульта */
  set(pos: number) {
    this.put(pos);
    this.own = true;
  }
  /** Перемотка дошла или потерялась: снова верим экрану */
  free() {
    if (!this.own) return;
    this.own = false;
    const { late, was } = this;
    this.late = null;
    if (!late) return;
    was.seek = late.seek;
    was.pos = NaN;
    this.tell(late);
  }
}
