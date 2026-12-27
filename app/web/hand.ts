/** Рука в «Очереди»: смахнуть песню вбок или поднять и переставить. За ручку сразу, за саму строку после долгого
 *  нажатия. Пальцем и мышью. */

/** Место, куда песня может встать. after: после какой песни, order: каким тогда будет весь список */
export type Place = { after: string; order: HTMLElement[] };
type Tools = {
  list: HTMLElement;
  /** Можно ли взять эту строку */
  free: (row: HTMLElement) => boolean;
  places: (row: HTMLElement) => Place[];
  /** Что на экране не занято вкладками и меню: верх и низ */
  view: () => [top: number, bottom: number];
  took: () => void;
  /** gone: строка улетает за край, null: вернулась на место */
  swept: (row: HTMLElement, gone: Animation | null) => void;
  /** after = null: осталась, где была. was: где строки были на глазах */
  placed: (row: HTMLElement, after: string | null, was: Map<Element, number>) => void;
};

const FAR = 90;
const LONG = 300;
/** Полоса у края, в которой список подкручивается, и самая большая скорость, точек в мс */
const EDGE = 70;
const FAST = 0.8;

export function mountHand({ list, free, places, view, took, swept, placed }: Tools) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const kids = () => [...list.children] as HTMLElement[];
  let grip: { row: HTMLElement; id: number; x: number; y: number; handle: boolean } | null = null;
  let mode: "" | "swipe" | "lift" = "";
  let ended = 0;
  let long: ReturnType<typeof setTimeout> | undefined;

  // ——— Вбок ———

  const pull = (row: HTMLElement, by: number) => {
    row.style.transform = by ? `translateX(${by}px)` : "";
    row.classList.toggle("far", Math.abs(by) > FAR);
  };
  function sweep(row: HTMLElement, done: boolean) {
    const by = new DOMMatrix(getComputedStyle(row).transform).m41;
    const to = done && Math.abs(by) > FAR ? Math.sign(by) * innerWidth : 0;
    pull(row, 0);
    const move = row.animate([{ transform: `translateX(${by}px)` }, { transform: `translateX(${to}px)` }], {
      duration: calm.matches ? 0 : 180,
      easing: "ease-out",
      fill: to ? "forwards" : "none",
    });
    swept(row, to ? move : null);
  }

  // ——— Вверх и вниз ———

  /** Куда сдвинуть каждую строку, если песня встанет сюда */
  type Spot = { after: string; shift: Map<HTMLElement, number> };
  let spots: Spot[] = [];
  let at: Spot | undefined;
  let y = 0;
  let from = 0;
  let frame = 0;
  let clock = 0;
  function lift(row: HTMLElement) {
    clearTimeout(long);
    // Пока ждали долгого нажатия, песня могла заиграть или уйти
    if (!grip || !row.isConnected || !free(row)) return void (grip = null);
    const top = kids()[0]!.offsetTop;
    spots = places(row).map(({ after, order }) => {
      const shift = new Map<HTMLElement, number>();
      let next = top;
      for (const e of order) {
        shift.set(e, next - e.offsetTop);
        next += e.offsetHeight;
      }
      return { after, shift };
    });
    mode = "lift";
    from = y + scrollY;
    at = nearest(row, 0);
    clock = performance.now();
    list.setPointerCapture(grip.id);
    list.classList.add("lift");
    row.classList.add("held");
    took();
    carry(row);
    frame = requestAnimationFrame(roll);
  }
  const nearest = (row: HTMLElement, by: number) => {
    const far = (x: Spot) => Math.abs(x.shift.get(row)! - by);
    return spots.reduce((a, b) => (far(b) < far(a) ? b : a), spots[0]!);
  };
  function carry(row: HTMLElement) {
    const ends = spots.map((x) => x.shift.get(row)!);
    const by = Math.max(Math.min(...ends) - 16, Math.min(Math.max(...ends) + 16, y + scrollY - from));
    row.style.transform = `translateY(${by}px)`;
    const now = nearest(row, by);
    if (now === at) return;
    at = now;
    for (const e of kids()) {
      const shift = now.shift.get(e);
      if (e === row) continue;
      e.style.transform = shift ? `translateY(${shift}px)` : "";
      e.style.opacity = shift === undefined ? "0" : ""; // заголовок, под которым никого не останется
    }
  }
  /** Держат у края: список едет под рукой */
  function roll(time: number) {
    if (mode !== "lift" || !grip) return;
    const [top, bottom] = view();
    const over = Math.min(0, y - top - EDGE) + Math.max(0, y - bottom + EDGE);
    const { top: first } = list.getBoundingClientRect();
    const last = list.lastElementChild!.getBoundingClientRect().bottom;
    const room = over < 0 ? first < top : last > bottom;
    const step = Math.round(Math.max(-1, Math.min(1, over / EDGE)) * FAST * Math.min(40, time - clock));
    clock = time;
    if (room && step) {
      scrollBy(0, step);
      carry(grip.row);
    }
    frame = requestAnimationFrame(roll);
  }
  function put(row: HTMLElement, done: boolean) {
    cancelAnimationFrame(frame);
    const was = new Map(kids().map((e) => [e, e.getBoundingClientRect().top]));
    list.classList.remove("lift");
    row.classList.remove("held");
    for (const e of kids()) e.style.transform = e.style.opacity = "";
    placed(row, done && at?.shift.get(row) ? at.after : null, was);
  }

  // ——— Рука ———

  function release(done: boolean) {
    clearTimeout(long);
    const row = grip?.row;
    const was = mode;
    grip = null;
    mode = "";
    if (!row || !was) return;
    ended = Date.now();
    if (was === "swipe") sweep(row, done);
    else put(row, done);
  }
  list.addEventListener("pointerdown", (e) => {
    const target = e.target as Element;
    const row = target.closest<HTMLElement>(".row[data-id]");
    if (grip || !row || !free(row) || !e.isPrimary || e.button) return;
    y = e.clientY;
    grip = { row, id: e.pointerId, x: e.clientX, y, handle: !!target.closest(".grip") };
    long = setTimeout(() => {
      lift(row);
      if (mode) navigator.vibrate?.(15);
    }, LONG);
  });
  window.addEventListener("pointermove", (e) => {
    if (!grip || e.pointerId !== grip.id) return;
    const { row } = grip;
    const by = e.clientX - grip.x;
    y = e.clientY;
    if (mode === "lift") return carry(row);
    if (mode === "swipe") return pull(row, by);
    const down = Math.abs(y - grip.y);
    if (grip.handle && down > 4 && down > Math.abs(by)) return lift(row);
    if (Math.hypot(by, down) > 8) clearTimeout(long);
    if (down > 12 && down > Math.abs(by)) grip = null;
    if (!grip || Math.abs(by) < 12) return;
    mode = "swipe";
    list.setPointerCapture(e.pointerId);
    pull(row, by);
  });
  window.addEventListener("pointerup", (e) => e.pointerId === grip?.id && release(true));
  window.addEventListener("pointercancel", (e) => e.pointerId === grip?.id && release(false));
  // Палец отпустили на кнопке: он двигал строку, а не нажимал
  list.addEventListener("click", (e) => Date.now() - ended < 350 && (e.stopPropagation(), e.preventDefault()), true);
  // Долгое нажатие открыло бы меню браузера
  list.addEventListener("contextmenu", (e) => grip && e.preventDefault());

  /** Строка поднята: страница под пальцем не листается. Слушаем только в «Очереди», чтобы не мешать длинному списку */
  const still = (e: TouchEvent) => mode === "lift" && e.cancelable && e.preventDefault();
  let on = false;
  return {
    /** Песню держат: список под ней не перерисовываем */
    held: () => !!mode,
    drop: () => release(false),
    listen(want: boolean) {
      if (want === on) return;
      on = want;
      if (on) list.addEventListener("touchmove", still, { passive: false });
      else list.removeEventListener("touchmove", still);
    },
  };
}
