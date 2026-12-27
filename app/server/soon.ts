/** Частую работу делаем реже: первый раз сразу, остальные сливаются в один раз спустя `gap` мс. */
export class Soon {
  private last = -Infinity;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private work: () => void,
    private gap: () => number,
  ) {}

  ask() {
    if (this.timer) return;
    const wait = this.last + this.gap() - performance.now();
    if (wait <= 0) this.run();
    else this.timer = setTimeout(() => this.run(), wait);
  }

  /** Работа отложена и ещё впереди */
  get waiting() {
    return this.timer !== undefined;
  }

  /** Отложенное делаем сейчас: например, сервер выключается */
  finish() {
    if (this.timer) this.run();
  }

  private run() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.last = performance.now();
    this.work();
  }
}
