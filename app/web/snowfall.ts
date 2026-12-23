/** Снег на лендинге: мышка и палец разгоняют хлопья и сметают сугробы с телевизора и пульта.
 *  Хлопья летят на неподвижном слое, а каждый сугроб лежит на своём холсте внутри полки и едет вместе с ней. */
type Flake = { x: number; y: number; vx: number; vy: number; r: number; way: number; loose: boolean };
type Heap = { on: HTMLElement; h: Float32Array; cx: CanvasRenderingContext2D; w: number };

/** Ширина столбика сугроба и его предел, пиксели */
const STEP = 6;
const TOP = 26;
/** Как далеко от указателя чувствуется ветер */
const REACH = 130;
/** Холст сугроба: столько над краем полки и столько ниже, на скруглённые углы */
const OVER = 40;
const UNDER = 44;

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
    return { on, h: new Float32Array(0), cx: own.getContext("2d")!, w: 0 };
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
    const want = Math.min(130, Math.round((w * h) / 9500));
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
    const at = (pointer.x - box.left) / STEP;
    for (let i = 0; i < n; i++) {
      if (windy && Math.abs(i - at) < 5 && heap.h[i]! > 1) {
        const off = Math.min(heap.h[i]!, 3 + speed * 0.25);
        heap.h[i]! -= off;
        if (flakes.length < 420 && Math.random() < 0.7)
          flakes.push({
            x: box.left + i * STEP,
            y: box.top - heap.h[i]!,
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
    const wide = Math.round(box.width);
    if (heap.w !== wide) {
      const dense = Math.min(2, devicePixelRatio || 1);
      heap.w = wide;
      cx.canvas.width = wide * dense;
      cx.canvas.height = (OVER + UNDER) * dense;
      cx.setTransform(dense, 0, 0, dense, 0, 0);
      cx.fillStyle = "#fff";
    }
    cx.clearRect(0, 0, wide, OVER + UNDER);
    cx.beginPath();
    const base = (x: number) => {
      const d = Math.min(x, box.width - x);
      return OVER + 2 + (d < radius ? radius - Math.sqrt(Math.max(0, radius ** 2 - (radius - d) ** 2)) : 0);
    };
    const inset = radius * 0.3;
    const last = box.width - inset;
    cx.moveTo(inset, base(inset));
    for (let i = 0; i < n; i++) {
      const x = Math.max(inset, Math.min(last, (i + 0.5) * STEP));
      const soft = Math.min(1, (x - inset) / 40, (last - x) / 40);
      cx.lineTo(x, base(x) - heap.h[i]! * Math.sqrt(Math.max(0, soft)));
    }
    for (let x = last; x > inset; x -= STEP) cx.lineTo(x, base(x) + 2);
    cx.closePath();
    cx.fill();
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
      if (f.x < -8) f.x = w + 6;
      else if (f.x > w + 8) f.x = -6;
      let gone = f.y > h + 8;
      heaps.forEach((heap, k) => {
        const box = boxes[k]!;
        const at = Math.floor((f.x - box.left) / STEP);
        const top = box.top - (heap.h[at] ?? 0);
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
    heaps.forEach((heap, k) => {
      const box = boxes[k]!;
      // Перед пультом снег не идёт: его надо видеть
      if (k) cx.clearRect(box.left, box.top, box.width, box.height);
      if (!box.width || box.bottom < 0 || box.top > h + TOP) return;
      // Сам по себе сугроб растёт медленно, а под рукой осыпается сразу
      if (turn % 6 && Math.hypot(pointer.vx, pointer.vy) < 1 && heap.w === Math.round(box.width)) return;
      measure(heap, box.width);
      sweep(heap, box, Math.min(40, box.width / 8));
    });
    const seen = hole.getBoundingClientRect();
    cx.clearRect(seen.left, seen.top, seen.width, seen.height);
  }
  addEventListener("resize", resize);
  resize();
  draw();
}
