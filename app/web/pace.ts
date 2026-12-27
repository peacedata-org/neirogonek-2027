/** Секунды песни на пульте. Между отчётами экрана считаем сами. На плохой связи отчёт опаздывает и рассказывает о том, что
 *  уже прошло: за ним не прыгаем, а плавно сходимся. Вперёд встаём сразу: экран там уже был. */

/** Ушли вперёд меньше чем на столько секунд: сходимся. Больше: верим экрану сразу */
const NEAR = 2.5;
/** За столько секунд сходимся. Разошлись сильнее: дольше, поэтому время ни разу не пойдёт назад */
const EASE = 5;
/** Перемотали сами. Мы считаем сразу, а экран трогается, когда нажатие дошло: на столько секунд дороги сходимся */
const ROAD = 8;
/** Новостей нет: сами считаем не дольше. Экран отчитывается раз в пять секунд */
const ALONE = 8;

/** Что известно о песне. n: какая, seek: сколько раз перематывали, going: время должно идти.
 *  still: клип у экрана стоит или ещё не открылся. Эфир узнаёт об этом через пару секунд и возвращает время туда, где экран */
export type News = { n: number; seek: number; pos: number; going: boolean; still?: boolean };

export class Pace {
  private was: News = { n: -1, seek: 0, pos: 0, going: false };
  private pos = 0;
  private at = 0;
  /** На сколько мы впереди отчёта. Тает само, меньше нуля не бывает */
  private off = 0;
  /** Перемотали сами, и сервер ещё не ответил: старые отчёты в пути нас не сбивают */
  private own = false;
  /** Где песня в эфире, пока ждём ответа: последняя новость и когда она пришла */
  private late: (News & { at: number }) | null = null;

  constructor(private now = () => performance.now() / 1000) {}

  /** Сколько секунд прошло с последней новости */
  private get gone() {
    return this.was.going ? Math.min(ALONE, this.now() - this.at) : 0;
  }
  get(): number {
    const ease = Math.max(EASE, this.off * 1.5);
    return this.pos + this.gone + this.off * Math.max(0, 1 - this.gone / ease);
  }
  private put(pos: number, off = 0) {
    Object.assign(this, { pos, off, at: this.now() });
  }

  tell(x: News) {
    const { was } = this;
    const ours = this.get();
    /** Где была бы песня по прошлому отчёту */
    const due = this.pos + this.gone;
    if (this.own && x.n === was.n) {
      this.late = { ...x, at: this.now() };
      if (x.going !== was.going) this.put(ours);
      was.going = x.going;
      return;
    }
    this.own = false;
    this.was = { ...x };
    const fresh = x.n !== was.n || x.seek !== was.seek;
    if (fresh || x.still || (was.still && x.pos !== was.pos)) return this.put(x.pos);
    if (x.pos === was.pos) return x.going === was.going ? undefined : this.put(ours);
    // Ещё сходимся с прошлым отчётом, а новый с ним заодно: это не новое расхождение
    const near = Math.min(ours - x.pos, Math.abs(due - x.pos)) < NEAR;
    this.put(x.pos, near ? Math.max(0, ours - x.pos) : 0);
  }
  /** Перемотали с этого пульта */
  set(pos: number) {
    if (!this.own) this.late = { ...this.was, pos: this.get(), at: this.now() };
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
    const off = this.get() - pos;
    this.was = { ...late };
    // Не дошла: возвращаемся туда, где экран
    const reached = late.seek !== was.seek && !late.still;
    this.put(pos, reached && off > 0 && off < ROAD ? off : 0);
  }
}
