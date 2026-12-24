/** Стрелки пульта телевизора на лендинге и в справке: переходим на ближайшую кнопку в эту сторону, а если её нет, листаем страницу.
 *  Кнопки пульта справа лежат в отдельной рамке, стрелки заходят и туда. */
/** Страницу открыли на телевизоре */
const agent = navigator.userAgent;
export const telly =
  /smart-?tv|tizen|web0s|webos|bravia|mitv|mibox|(google|android) ?tv|hbbtv|netcast|vidaa|\baft[a-z]/i.test(agent) ||
  // Браузер приставки часто называет себя просто Android. У планшета в этом случае есть сенсорный экран
  (/android/i.test(agent) && !/mobile/i.test(agent) && navigator.maxTouchPoints === 0);
type Spot = { e: HTMLElement; x: number; y: number; w: number; h: number };
const WHAT = "a[href], button, summary, input, textarea, select";
const WAYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

export function arrows(frame: () => HTMLIFrameElement | null) {
  let now: HTMLElement | null = null;
  const inside = () => frame()?.contentDocument ?? null;
  /** Где кнопка на экране. Рамка пульта сжата, поэтому пересчитываем */
  function spot(e: HTMLElement): Spot | null {
    let { left: x, top: y, width: w, height: h } = e.getBoundingClientRect();
    if (e.ownerDocument !== document) {
      const f = frame()!;
      const box = f.getBoundingClientRect();
      const k = box.width / f.clientWidth;
      [x, y, w, h] = [box.left + x * k, box.top + y * k, w * k, h * k];
      // Прокрученное под край рамки не видно
      if (y + h / 2 < box.top || y + h / 2 > box.bottom) return null;
    }
    if (w < 4 || h < 4 || y + h / 2 < 0 || y + h / 2 > innerHeight || x + w / 2 < 0 || x + w / 2 > innerWidth)
      return null;
    return { e, x, y, w, h };
  }
  const usable = (e: HTMLElement) =>
    !!e.offsetParent && !(e as HTMLButtonElement).disabled && getComputedStyle(e).visibility !== "hidden";
  function spots() {
    const found: Spot[] = [];
    for (const doc of [document, inside()])
      for (const e of doc ? doc.querySelectorAll<HTMLElement>(WHAT) : []) {
        const s = usable(e) ? spot(e) : null;
        if (s) found.push(s);
      }
    return found;
  }
  function go(to: HTMLElement) {
    now?.classList.remove("here");
    now = to;
    to.classList.add("here");
    to.ownerDocument.defaultView!.focus();
    to.focus({ preventScroll: true });
  }
  function move([dx, dy]: [number, number]) {
    const all = spots();
    const at = now && now.isConnected ? spot(now) : null;
    if (!at) {
      // Выбранная кнопка уехала за край: берём ближайшую на той же странице, а если её нет, листаем дальше
      const doc = now && now.isConnected ? now.ownerDocument : document;
      const near = all.filter((s) => s.e.ownerDocument === doc);
      near.sort((a, b) => (dy < 0 ? b.y - a.y : a.y - b.y) || a.x - b.x);
      const first = (now ? undefined : near.find((s) => s.e.id === "start")) ?? near[0];
      return first ? go(first.e) : scroll(dy || 1, doc);
    }
    let best: Spot | null = null;
    let cost = 1e9;
    for (const s of all) {
      if (s.e === at.e) continue;
      // Расстояние вперёд между краями и промах вбок
      const ahead = dx
        ? dx > 0
          ? s.x - at.x - at.w
          : at.x - s.x - s.w
        : dy > 0
          ? s.y - at.y - at.h
          : at.y - s.y - s.h;
      if (ahead < -6) continue;
      const side = dx
        ? Math.max(0, s.y - at.y - at.h, at.y - s.y - s.h)
        : Math.max(0, s.x - at.x - at.w, at.x - s.x - s.w);
      // Вверх и вниз между страницей и пультом не прыгаем: для этого есть влево и вправо
      if (dy && s.e.ownerDocument !== at.e.ownerDocument) continue;
      const c = ahead + side * 3;
      if (c < cost) [best, cost] = [s, c];
    }
    if (best) return go(best.e);
    if (dy) scroll(dy, at.e.ownerDocument);
  }
  function scroll(dy: number, doc: Document = document) {
    const w = doc.defaultView!;
    w.scrollBy({ top: dy * w.innerHeight * 0.6, behavior: "smooth" });
  }
  const onKey = (e: KeyboardEvent) => {
    const way = WAYS[e.key];
    const field = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as Element).tagName ?? "");
    if (!way || (field && way[0])) return;
    e.preventDefault();
    move(way);
  };
  addEventListener("keydown", onKey);
  /** Рамка пульта загрузилась: слушаем стрелки и в ней. Мигание гасим: из-за него слабый телевизор рисует страницу вдвое реже */
  return () => {
    const doc = inside();
    if (!doc) return;
    doc.addEventListener("keydown", onKey);
    const css = doc.createElement("style");
    css.textContent =
      ".here{outline:5px solid #ff6a00!important;outline-offset:2px} *,*::before,*::after{animation:none!important}";
    doc.head.append(css);
  };
}
