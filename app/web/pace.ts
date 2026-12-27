/** Секунды песни на пульте. Между отчётами экрана считаем сами. На плохой связи отчёт опаздывает и рассказывает о том, что
 *  уже прошло: за ним не прыгаем, а плавно сходимся. */

/** Разошлись меньше чем на столько секунд: сходимся. Больше: верим экрану сразу */
const NEAR = 2.5;
/** За столько секунд сходимся. Разошлись сильнее: дольше, поэтому время ни разу не пойдёт назад */
const EASE = 5;
/** Перемотали сами. Мы считаем сразу, а экран трогается, когда нажатие дошло: на столько секунд дороги сходимся */
const ROAD = 8;
/** Новостей нет: сами считаем не дольше. Экран отчитывается раз в пять секунд */
const ALONE = 8;

/** Что известно о песне. n: какая, seek: сколько раз перематывали, going: время должно идти.
 *  still: клип у экрана встал. Эфир узнаёт об этом через пару секунд и возвращает время туда, где экран */
export type News = { n: number; seek: number; pos: number; going: boolean; still?: boolean };

export class Pace {
  private was: News = { n: -1, seek: 0, pos: 0, going: false };
  private pos = 0;
  private at = 0;
  /** На сколько мы впереди отчёта. Тает само */
  private off = 0;
  /** Перемотали сами, и сервер ещё не ответил: старые отчёты в пути нас не сбивают */
  private own = false;
  /** Последняя новость, пока ждали ответа, и когда она пришла */
  private late: (News & { at: number }) | null = null;

  constructor(private now = () => performance.now() / 1000) {}

  /** Сколько секунд прошло с последней новости */
  private get gone() {
    return this.was.going ? Math.min(ALONE, this.now() - this.at) : 0;
  }
  get(): number {
    const ease = Math.max(EASE, Math.abs(this.off) * 1.5);
    return this.pos + this.gone + this.off * Math.max(0, 1 - this.gone / ease);
  }
  private put(pos: number, off = 0) {
    Object.assign(this, { pos, off, at: this.now() });
  }

  tell(x: News) {
    const { was } = this;
    const ours = this.get();
    if (this.own && x.n === was.n) {
      this.late = { ...x, at: this.now() };
      if (x.going !== was.going) this.put(ours);
      was.going = x.going;
      return;
    }
    this.own = false;
    this.was = { ...x };
    const fresh = x.n !== was.n || x.seek !== was.seek;
    if (fresh || x.still) return this.put(x.pos);
    if (x.pos === was.pos) return x.going === was.going ? undefined : this.put(ours);
    // Ещё сходимся с прошлым отчётом, а новый с ним заодно: это не новое расхождение
    const near = Math.min(Math.abs(ours - x.pos), Math.abs(this.pos + this.gone - x.pos)) < NEAR;
    this.put(x.pos, near ? ours - x.pos : 0);
  }
  /** Перемотали с этого пульта */
  set(pos: number) {
    if (!this.own) this.late = null;
    this.put(pos);
    this.own = true;
  }
  /** Перемотка дошла или потерялась: снова верим экрану */
  free() {
    if (!this.own) return;
    this.own = false;
    const { late, was } = this;
    if (!late) return;
    const pos = late.pos + (late.going ? this.now() - late.at : 0);
    // Не дошла: возвращаемся туда, где экран
    if (late.seek === was.seek) {
      was.pos = NaN;
      return this.tell({ ...late, pos });
    }
    const off = this.get() - pos;
    this.was = { ...late };
    this.put(pos, !late.still && Math.abs(off) < ROAD ? off : 0);
  }
}
