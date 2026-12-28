import { fillClock } from "../../app/web/air/snow-clock.ts";
import { countdown } from "../../app/web/clock.ts";
import { GLYPHS } from "../../app/web/digits.ts";
import { $ } from "../../app/web/dom.ts";
import { LEDGES } from "../../app/web/ledges.ts";
import { makeFlakes } from "../../app/web/snow.ts";
import { local } from "../../app/web/zone.ts";

/** В «Классике» на цифрах нарастает шапка, а при смене цифр осыпается. */
type Point = [x: number, y: number];
type Flake = { x: number; y: number; vx: number; vy: number; r: number; t: number };

const canvas = $<HTMLCanvasElement>("cl");
const cx = canvas.getContext("2d")!;
let text = "";
let tops: Point[][] = [];
let flakes: Flake[] = [];
let born = 0;
let drawn = -1;
/** Цифры на своих местах, одним контуром */
let digits = new Path2D();

const wave = (x: number) => 0.62 + 0.2 * Math.sin(x * 0.11) + 0.18 * Math.sin(x * 0.27 + 1.3);

/** Шаг между точками кромки, в тысячных кегля */
const STEP = 10;
/** Кромки знака, на которых лежит снег */
const ledges = (sign: string) =>
  LEDGES[sign]!.map(([from, ...tops]) => tops.map((y, i): Point => [(from + i + 0.5) * STEP, y]));

/** Расставляет цифры и снежные кромки на холсте. */
function place() {
  const size = (canvas.height * 0.62) / 1000;
  const base = canvas.height * 0.72;
  let left = canvas.width * 0.955;
  canvas.setAttribute("aria-label", text);
  for (const c of text) left -= GLYPHS[c]![0] * size;
  digits = new Path2D();
  tops = [];
  for (const c of text) {
    const from = left;
    digits.addPath(new Path2D(GLYPHS[c]![1]), { a: size, b: 0, c: 0, d: size, e: from, f: base });
    for (const line of ledges(c)) tops.push(line.map(([x, y]): Point => [from + x * size, base + y * size]));
    left += GLYPHS[c]![0] * size;
  }
}

function shed(H: number, t: number) {
  for (const line of tops)
    for (let i = 0; i < line.length; i += 5) {
      const [x, y] = line[i]!;
      const vx = (Math.random() - 0.5) * H * 0.25;
      flakes.push({ x, y, vx, vy: -Math.random() * H * 0.15, r: H * (0.012 + Math.random() * 0.022), t });
    }
}

/** Без toLocaleTimeString: на телевизоре он один занимает десятую секунды при запуске */
const two = (n: number) => String(n).padStart(2, "0");
const hhmm = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;

function drawClassic() {
  const t = performance.now();
  const W = Math.round(canvas.clientWidth * devicePixelRatio);
  const H = Math.round(canvas.clientHeight * devicePixelRatio);
  if (!W) return;
  const now = hhmm(local());
  if (now !== text || canvas.width !== W || canvas.height !== H) {
    if (text && now !== text) shed(H, t);
    born = text ? t : t - 30_000;
    canvas.width = W;
    canvas.height = H;
    text = now;
    place();
    drawn = -1;
  }
  flakes = flakes.filter((f) => t - f.t < 1300);
  // Шапка растёт полминуты, потом до смены минуты рисовать нечего
  if (!flakes.length && drawn > 0 && (t - drawn < 3000 || drawn - born > 30_000)) return;
  drawn = t;

  const full = H * 0.1 * Math.min(1, 0.15 + (t - born) / 30_000);
  cx.clearRect(0, 0, W, H);
  cx.shadowColor = "#000";
  cx.shadowBlur = H * 0.09;
  cx.shadowOffsetY = H * 0.02;
  const ice = cx.createLinearGradient(0, H * 0.25, 0, H * 0.75);
  ice.addColorStop(0, "#cfe4ff");
  ice.addColorStop(1, "#6fa3e6");
  cx.fillStyle = ice;
  cx.fill(digits);

  cx.shadowColor = "rgba(11,28,58,0.6)";
  cx.shadowBlur = H * 0.025;
  cx.shadowOffsetY = H * 0.012;
  cx.fillStyle = "#fff";
  const gap = (STEP * H * 0.62) / 1000;
  for (const line of tops) {
    const n = line.length;
    const h = line.map(
      ([x], i) =>
        full * wave((x * 200) / H) * Math.sqrt(Math.min(1, ((Math.min(i, n - 1 - i) + 1) * gap) / (H * 0.07))),
    );
    cx.beginPath();
    line.forEach(([x, y], i) => cx.lineTo(x, y - h[i]!));
    for (let i = n - 1; i >= 0; i--) {
      const [x, y] = line[i]!;
      cx.lineTo(x, y + h[i]! * (0.45 + 0.3 * Math.sin((x * 40) / H)));
    }
    cx.closePath();
    cx.fill();
  }
  cx.shadowBlur = cx.shadowOffsetY = 0;
  for (const f of flakes) {
    const s = (t - f.t) / 1000;
    cx.globalAlpha = 1 - s / 1.3;
    cx.beginPath();
    cx.arc(f.x + f.vx * s, f.y + f.vy * s + H * 0.55 * s * s, f.r, 0, 7);
    cx.fill();
  }
  cx.globalAlpha = 1;
  if (flakes.length) requestAnimationFrame(drawClassic);
}

// Плавное движение и ускоренная демонстрация — только в редакторе.
let motion: Animation | undefined;
function animateSnow(snow: SVGGElement, y: number, duration: number, shed: boolean) {
  motion?.cancel();
  if (!duration || !snow.animate) return;
  const pose = (height: number): Keyframe => ({ transform: "translateY(" + height + "px)" });
  const start = pose(y);
  const frames = [start, pose(-5)];
  if (shed) {
    start.offset = Math.min(0.35, 380 / duration);
    frames.unshift({ ...pose(-5), easing: "cubic-bezier(.5,0,.8,.42)" });
  }
  motion = snow.animate(frames, { duration, fill: "forwards" });
}

makeFlakes();
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let timer: number,
  minute = -1,
  demoStart = 0;
const preview = 6000;
function tick() {
  clearTimeout(timer);
  if (document.hidden) return;
  const now = local();
  const till = document.querySelector("#till.live");
  if (till) {
    const { title, text } = countdown(now);
    const heading = till.querySelector("span")!;
    const left = till.querySelector("b")!;
    if (heading.textContent !== title) heading.textContent = title;
    if (left.textContent !== text) left.textContent = text;
  }
  const dial = document.querySelector("#clock .dial");
  if (!dial) {
    drawClassic();
    timer = window.setTimeout(tick, 3000);
    return;
  }
  const elapsed = now.getTime() - demoStart;
  const demo = elapsed < preview + 1200;
  const duration = demo ? preview : 60000;
  const shown = demo ? Math.floor(demoStart / 60000) * 60000 + (elapsed * 60000) / preview : now.getTime();
  const current = Math.floor(shown / 60000);
  const progress = (shown % 60000) / 60000;
  const remaining = duration * (1 - progress);
  const step = reduced.matches || !Element.prototype.animate;
  const shed = minute + 1 === current && progress < 0.05;
  const { snow, y } = fillClock(dial, new Date(shown), progress);
  animateSnow(snow, y, step ? 0 : remaining, shed);
  minute = current;
  const wait = demo ? Math.min(remaining, preview + 1200 - elapsed) : remaining;
  timer = window.setTimeout(tick, Math.ceil(step ? Math.min(1000, wait) : wait));
}
tick();
document.addEventListener("clockboard", tick);
document.addEventListener("minute-preview", () => {
  if (document.documentElement.dataset.shot !== "D3") return;
  minute = -1;
  demoStart = local().getTime();
  tick();
});
document.addEventListener("visibilitychange", () => {
  minute = -1;
  demoStart = 0;
  tick();
});
reduced.addListener(tick);
