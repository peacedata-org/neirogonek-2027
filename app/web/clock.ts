/** Часы в снегу: за минуту на цифрах нарастает шапка, а при смене цифр осыпается. */
import { GLYPHS } from "./digits.ts";
import { $ } from "./dom.ts";
import { local } from "./zone.ts";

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

/** Шаг, с которым ощупываем контур, в тысячных кегля */
const STEP = 10;
const found = new Map<string, Point[][]>();
/** Ищет верхние кромки знака, где снег может лежать: крутые склоны рвут кромку.
 *  Спрашиваем сам контур, а не пиксели: их защищённые браузеры не показывают. */
function ledges(sign: string) {
  const old = found.get(sign);
  if (old) return old;
  const [width, d] = GLYPHS[sign]!;
  const path = new Path2D(d);
  cx.setTransform(1, 0, 0, 1, 0, 0);
  const solid = (x: number, y: number) => cx.isPointInPath(path, x, y);
  const lines: Point[][] = [];
  let open: Point[][] = [];
  for (let x = STEP / 2; x < width; x += STEP) {
    const next: Point[][] = [];
    let gap = Infinity;
    for (let y = -800; y < 20; y += STEP) {
      if (!solid(x, y)) {
        gap += STEP;
        continue;
      }
      if (gap > 210) {
        let top = y - STEP;
        let edge = y;
        for (let i = 0; i < 4; i++) {
          const mid = (top + edge) / 2;
          if (solid(x, mid)) edge = mid;
          else top = mid;
        }
        const run = open.find((o) => !next.includes(o) && Math.abs(o[o.length - 1]![1] - edge) <= STEP * 4);
        const line = run ?? [];
        line.push([x, edge]);
        if (!run) lines.push(line);
        next.push(line);
      }
      gap = 0;
    }
    open = next;
  }
  const good = lines.filter((o) => o.length * STEP > 97);
  found.set(sign, good);
  return good;
}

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

export function drawClock() {
  const t = performance.now();
  const W = Math.round(canvas.clientWidth * devicePixelRatio);
  const H = Math.round(canvas.clientHeight * devicePixelRatio);
  if (!W) return;
  const now = local().toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" });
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
  if (flakes.length) requestAnimationFrame(drawClock);
}

/** Отсчёт до Нового года: каждые 15 минут, в последний час каждые 5. */
export function countdown(d = local()) {
  const minutes = Math.ceil((new Date(d.getFullYear() + 1, 0, 1).getTime() - d.getTime()) / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  const party = d.getMonth() === 0 && d.getDate() < 15;
  const left = `${days ? `${days} дн. ` : ""}${days || hours ? `${hours} ч ` : ""}${minutes % 60} мин`;
  return {
    title: party ? "" : "До Нового года",
    text: party ? "С Новым годом!" : left,
    due: d.getMinutes() % (minutes <= 60 ? 5 : 15) === 0 && d.getSeconds() < 14,
  };
}
