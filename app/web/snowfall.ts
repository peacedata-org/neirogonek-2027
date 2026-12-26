/** Снег на лендинге: мышка и палец разгоняют хлопья и сметают сугробы с телевизора, пульта и кнопок.
 *  Хлопья летят на неподвижном слое, а каждый сугроб лежит на своём холсте внутри полки и едет вместе с ней. */
type Flake = { x: number; y: number; vx: number; vy: number; r: number; way: number; loose: boolean };
/** Шапка на кнопке, которую задели: left это сколько снега осталось в каждом столбике, от 0 до 1 */
type Cap = {
  on: HTMLElement;
  left: Float32Array;
  cx: CanvasRenderingContext2D;
  whole: HTMLCanvasElement;
  w: number;
  h: number;
  /** Верх кнопки внутри шапки: к этой линии снег и оседает */
  base: number;
};
type Heap = { on: HTMLElement; h: Float32Array; cx: CanvasRenderingContext2D; w: number; round: number };

/** Ширина столбика сугроба и его предел, пиксели */
const STEP = 6;
const TOP = 26;
/** Как далеко от указателя чувствуется ветер */
const REACH = 130;
/** Холст сугроба: столько над краем полки и столько ниже, на скруглённые углы */
const OVER = 40;
const UNDER = 44;

/** На переключателе одна шапка на все режимы, у меню — на каждой кнопке своя. */
const MENU = ".hats a, .ways";
const CAPPED = `.key, .btn, ${MENU}`;
/** Во сколько раз холст плотнее точек страницы */
const FINE = 2;
let cover: HTMLImageElement | undefined;

/** Пока шапку не тронули, её рисует CSS. Задели: подменяем такой же картинкой на холсте, её можно сметать */
function cap(on: HTMLElement): Cap | null {
  const look = getComputedStyle(on, "::before");
  const url = /^url\("(.*)"\)$/.exec(look.backgroundImage)?.[1]?.replace(/\\"/g, '"');
  if (!url) return null;
  if (!cover) {
    cover = new Image();
    cover.src = url;
  }
  if (!cover.complete || !cover.naturalWidth) return null; // ещё не прочиталась: сметём со следующего движения
  const [w, h] = [parseFloat(look.width), parseFloat(look.height)];
  if (!w || !h) return null;
  const own = document.createElement("canvas");
  const whole = document.createElement("canvas");
  own.width = whole.width = w * FINE;
  own.height = whole.height = h * FINE;
  whole.getContext("2d")!.drawImage(cover, 0, 0, whole.width, whole.height);
  own.className = "heap";
  own.style.cssText = `left:${look.left};top:${look.top};width:${w}px;height:${h}px`;
  own.setAttribute("aria-hidden", "true");
  on.append(own);
  on.classList.add("swept");
  const left = new Float32Array(Math.max(4, Math.round(w / 4))).fill(1);
  return { on, left, cx: own.getContext("2d")!, whole, w, h, base: -parseFloat(look.top) };
}

export function snowfall(canvas: HTMLCanvasElement, shelves: HTMLElement[], hole: HTMLElement) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cx = canvas.getContext("2d")!;
  let w = 0;
  let h = 0;
  const flakes: Flake[] = [];
  const heaps: Heap[] = shelves.map((on) => {
    const own = document.createElement("canvas");
    own.className = "heap";
    own.style.cssText = `top:${-OVER}px;height:${OVER + UNDER}px`;
    on.append(own);
    return {
      on,
      h: new Float32Array(0),
      cx: own.getContext("2d")!,
      w: 0,
      round: parseFloat(getComputedStyle(on).borderTopLeftRadius) || 0,
    };
  });
  const pointer = { x: -999, y: -999, vx: 0, vy: 0, at: 0 };

  const fresh = (y = -10): Flake => ({
    x: Math.random() * w,
    y,
    vx: 0,
    vy: 0,
    r: 1.2 + Math.random() ** 2 * 3.6,
    way: Math.random() * 7,
    loose: false,
  });
  function resize() {
    // На телефоне при листании прячется адресная строка: ради неё снег не пересоздаём
    if (innerWidth === w && innerHeight <= h) return;
    const dense = Math.min(1.5, devicePixelRatio || 1);
    w = innerWidth;
    h = innerHeight;
    canvas.width = w * dense;
    canvas.height = h * dense;
    canvas.style.height = `${h}px`;
    cx.setTransform(dense, 0, 0, dense, 0, 0);
    const want = Math.min(65, Math.round((w * h) / 19000));
    while (flakes.length < want) flakes.push(fresh(Math.random() * h));
    flakes.length = want;
  }
  /** Первый снег уже лежит волнами, дальше его приносят хлопья */
  function measure(heap: Heap, width: number) {
    const n = Math.max(2, Math.round(width / STEP));
    if (heap.h.length === n) return;
    heap.h = Float32Array.from({ length: n }, (_, i) => 13 + 5 * Math.sin(i / 9) + 3 * Math.sin(i / 3.7 + 1));
  }
  function moved(x: number, y: number) {
    const now = performance.now();
    if (now - pointer.at < 120) {
      pointer.vx = pointer.vx * 0.5 + (x - pointer.x) * 0.5;
      pointer.vy = pointer.vy * 0.5 + (y - pointer.y) * 0.5;
    }
    Object.assign(pointer, { x, y, at: now });
  }
  window.addEventListener("pointermove", (e) => moved(e.clientX, e.clientY), { passive: true });
  window.addEventListener("touchmove", (e) => moved(e.touches[0]!.clientX, e.touches[0]!.clientY), { passive: true });

  function sweep(heap: Heap, box: DOMRect, radius: number) {
    const n = heap.h.length;
    const speed = Math.hypot(pointer.vx, pointer.vy);
    const windy = speed > 1 && pointer.y > box.top - TOP - 14 && pointer.y < box.top + 26;
    // Телевизор при листании уменьшен целиком, сугроб на нём считаем в его собственных точках
    const k = box.width / heap.on.offsetWidth || 1;
    const at = (pointer.x - box.left) / k / STEP;
    for (let i = 0; i < n; i++) {
      if (windy && Math.abs(i - at) < 5 && heap.h[i]! > 1) {
        const off = Math.min(heap.h[i]!, 3 + speed * 0.25);
        heap.h[i]! -= off;
        if (flakes.length < 420 && Math.random() < 0.7)
          flakes.push({
            x: box.left + i * STEP * k,
            y: box.top - heap.h[i]! * k,
            vx: pointer.vx * (0.3 + Math.random() * 0.5),
            vy: Math.min(0, pointer.vy) * 0.4 - 1 - Math.random() * 3,
            r: 1.4 + Math.random() * 2.6,
            way: Math.random() * 7,
            loose: true,
          });
      }
      // Осыпается к соседям, края скруглены
      const side = ((heap.h[i - 1] ?? 0) + (heap.h[i + 1] ?? 0)) / 2;
      heap.h[i]! += (side - heap.h[i]!) * 0.08 + (heap.h[i]! < 12 ? 0.05 : 0);
    }
    const { cx } = heap;
    const wide = heap.on.offsetWidth;
    if (heap.w !== wide) {
      const dense = Math.min(2, devicePixelRatio || 1);
      heap.w = wide;
      cx.canvas.width = wide * dense;
      cx.canvas.height = (OVER + UNDER) * dense;
      cx.setTransform(dense, 0, 0, dense, 0, 0);
    }
    cx.clearRect(0, 0, wide, OVER + UNDER);
    const base = (x: number) => {
      const d = Math.min(x, wide - x);
      return OVER + (d < radius ? radius - Math.sqrt(Math.max(0, radius ** 2 - (radius - d) ** 2)) : 0);
    };
    const inset = 3 + radius * 0.25;
    const last = wide - inset;
    // К краям сугроб сходит на нет округло, а не углом
    const soft = (x: number) => Math.sqrt(Math.max(0, Math.min(1, (x - inset) / 30, (last - x) / 30)));
    const top: [number, number][] = [[inset, base(inset)]];
    const low: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * STEP;
      if (x <= inset || x >= last) continue;
      const tall = heap.h[i]! * soft(x);
      top.push([x, base(x) - tall]);
      // Снизу снег свисает на рамку неровно, но на экран не заходит
      const drip = 2.5 + 2.5 * Math.sin(i / 2.9) + 1.5 * Math.sin(i / 1.3 + 2);
      low.unshift([x, base(x) + Math.max(0, drip) * Math.min(1, tall / 8)]);
    }
    top.push([last, base(last)]);
    /** Линия через середины отрезков: без углов */
    const curve = (points: [number, number][]) => {
      points.forEach(([x, y], i) => {
        const [nx, ny] = points[i + 1] ?? [x, y];
        cx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
      });
    };
    // Голубая тень снизу, белый снег поверх неё чуть выше
    for (const [color, up] of [
      ["#a9c9ee", 0],
      ["#fff", 2.5],
    ] as const) {
      cx.fillStyle = color;
      cx.beginPath();
      cx.moveTo(...top[0]!);
      curve(top);
      curve(low.map(([x, y]) => [x, y - up]));
      cx.closePath();
      cx.fill();
    }
  }

  const caps = new Map<HTMLElement, Cap>();
  /** Курсор пронёсся по снегу на кнопке: снег летит вслед за ним, а потом понемногу намерзает снова */
  function brush(turn: number) {
    const speed = Math.hypot(pointer.vx, pointer.vy);
    if (speed > 1.5)
      for (const on of document.querySelectorAll<HTMLElement>(CAPPED)) {
        const box = on.getBoundingClientRect();
        if (!box.width || pointer.x < box.left - 8 || pointer.x > box.right + 8) continue;
        const k = box.width / on.offsetWidth || 1;
        // По меню обычно проводят на уровне надписей, чуть ниже самого снега.
        if (pointer.y < box.top - 20 * k || pointer.y > (on.matches(MENU) ? box.bottom : box.top + 18 * k)) continue;
        const own = caps.get(on) ?? cap(on);
        if (!own) continue;
        caps.set(on, own);
        const n = own.left.length;
        const at = ((pointer.x - box.left) / box.width) * n;
        for (let i = Math.max(0, Math.floor(at - 4)); i < Math.min(n, at + 4); i++) {
          if (own.left[i]! < 0.05) continue;
          own.left[i] = Math.max(0, own.left[i]! - 0.12 - speed * 0.02);
          if (flakes.length < 420 && Math.random() < 0.6)
            flakes.push({
              x: box.left + ((i + 0.5) / n) * box.width,
              y: box.top - 6 * k,
              vx: pointer.vx * (0.3 + Math.random() * 0.5),
              vy: Math.min(0, pointer.vy) * 0.4 - 1 - Math.random() * 3,
              r: 1.2 + Math.random() * 2.2,
              way: Math.random() * 7,
              loose: true,
            });
        }
      }
    if (turn % 2 && speed < 1.5) return;
    for (const [on, { left, cx, whole, w, h, base }] of caps) {
      const n = left.length;
      let full = cx.canvas.isConnected; // надпись на кнопке сменили, и холст пропал вместе с ней
      if (full)
        for (let i = 0; i < n; i++) {
          const side = ((left[i - 1] ?? left[i]!) + (left[i + 1] ?? left[i]!)) / 2;
          left[i] = Math.min(1, left[i]! + (side - left[i]!) * 0.12 + 0.0016);
        }
      if (!full || left.every((x) => x > 0.985)) {
        cx.canvas.remove();
        on.classList.remove("swept");
        caps.delete(on);
        continue;
      }
      cx.clearRect(0, 0, w * FINE, h * FINE);
      const wide = (w * FINE) / n;
      for (let i = 0; i < n; i++) {
        const tall = left[i]!;
        if (tall < 0.04) continue;
        const from = Math.floor(i * wide);
        const width = Math.floor((i + 1) * wide) - from;
        cx.drawImage(whole, from, 0, width, h * FINE, from, base * FINE * (1 - tall), width, h * FINE * tall);
      }
    }
  }

  let turn = 0;
  function draw() {
    requestAnimationFrame(draw);
    if (document.hidden) return;
    cx.clearRect(0, 0, w, h);
    cx.fillStyle = "#fff";
    pointer.vx *= 0.9;
    pointer.vy *= 0.9;
    const boxes = heaps.map(({ on }) => on.getBoundingClientRect());
    cx.beginPath();
    for (let i = flakes.length - 1; i >= 0; i--) {
      const f = flakes[i]!;
      const dx = f.x - pointer.x;
      const dy = f.y - pointer.y;
      const far = Math.hypot(dx, dy);
      if (far < REACH) {
        const push = (1 - far / REACH) * 0.22;
        f.vx += pointer.vx * push + (dx / (far + 1)) * push;
        f.vy += pointer.vy * push + (dy / (far + 1)) * push;
      }
      f.vx *= 0.955;
      f.vy *= 0.955;
      f.way += 0.012;
      const before = f.y;
      f.x += f.vx + Math.sin(f.way) * 0.35;
      f.y += f.vy + 0.35 + f.r * 0.24;
      let gone = f.y > h + 8 || f.x < -8 || f.x > w + 8;
      heaps.forEach((heap, n) => {
        const box = boxes[n]!;
        const k = box.width / heap.on.offsetWidth || 1;
        const at = Math.floor((f.x - box.left) / k / STEP);
        const top = box.top - (heap.h[at] ?? 0) * k;
        if (gone || heap.h[at] === undefined || before > top || f.y < top) return;
        heap.h[at] = Math.min(TOP, heap.h[at]! + f.r * 0.8);
        gone = true;
      });
      if (gone) {
        if (f.loose) {
          flakes.splice(i, 1);
          continue;
        }
        Object.assign(f, fresh());
      }
      cx.moveTo(f.x + f.r, f.y);
      cx.arc(f.x, f.y, f.r, 0, 7);
    }
    cx.globalAlpha = 0.85;
    cx.fill();
    cx.globalAlpha = 1;
    turn++;
    brush(turn);
    heaps.forEach((heap, k) => {
      const box = boxes[k]!;
      // Перед пультом снег не идёт: его надо видеть
      if (k) cx.clearRect(box.left, box.top, box.width, box.height);
      if (!box.width || box.bottom < 0 || box.top > h + TOP) return;
      // Сам по себе сугроб растёт медленно, а под рукой осыпается сразу
      if (turn % 6 && Math.hypot(pointer.vx, pointer.vy) < 1 && heap.w === heap.on.offsetWidth) return;
      measure(heap, heap.on.offsetWidth);
      sweep(heap, box, heap.round);
    });
    const seen = hole.getBoundingClientRect();
    cx.clearRect(seen.left, seen.top, seen.width, seen.height);
  }
  addEventListener("resize", resize);
  resize();
  draw();
}
