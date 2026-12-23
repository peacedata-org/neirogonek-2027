/** Кадр «Особого момента». Один и тот же на телевизоре и в репетиции на телефоне; размеры в --u, сотых долях ширины. */
import type { Slide } from "../../shared.ts";
import "./moment.css";

/** Звёзды рисуем один раз двумя картинками, дальше у слоёв меняется только прозрачность. */
function sky(count: number, seed: number) {
  let x = seed;
  const next = () => (x = (x * 48271) % 2147483647) / 2147483647;
  let dots = "";
  for (let i = 0; i < count; i++) {
    const r = (0.9 + next() ** 3 * 2.6).toFixed(1);
    const y = (next() ** 1.4 * 900).toFixed(0); // выше звёзд больше
    dots += `<circle cx="${(next() * 1600).toFixed(0)}" cy="${y}" r="${r}" opacity="${(0.35 + next() * 0.65).toFixed(2)}"/>`;
  }
  return `<svg viewBox="0 0 1600 900" preserveAspectRatio="none"><g fill="#fff3d9">${dots}</g></svg>`;
}
/** Один залп: лучи с искрой на конце. Разлетаются все вместе, движется целый слой */
function burst(color: string) {
  let rays = "";
  let sparks = "";
  for (const [from, to, count, r] of [
    [62, 92, 20, 2.2],
    [30, 54, 12, 1.7],
  ] as const)
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 2 * Math.PI + from;
      const at = (d: number) => `${(100 + d * Math.cos(a)).toFixed(1)} ${(100 + d * Math.sin(a)).toFixed(1)}`;
      const [x, y] = at(to).split(" ");
      rays += `M${at(from)}L${at(to)}`;
      sparks += `<circle cx="${x}" cy="${y}" r="${r}"/>`;
    }
  return `<svg class="burst" viewBox="0 0 200 200"><path d="${rays}" stroke="${color}" stroke-width="1.3" stroke-linecap="round" opacity=".55"/><g fill="${color}">${sparks}</g></svg>`;
}
const HTML = `<div class="sky">${sky(70, 11)}</div><div class="sky two">${sky(34, 5)}</div><div class="glow"></div>
<div class="shots">${["#ffd98a", "#ff9db0", "#fff3d9", "#9fc4ff", "#ffd98a"].map(burst).join("")}</div>
<div class="say"><span></span><h1></h1><i>и</i><h1></h1><p></p></div>`;

/** Чем длиннее текст, тем мельче: границы проверены на самых широких буквах */
function size(kind: Slide["kind"], text: string) {
  const n = Array.from(text).length;
  const [s, m] = kind === "words" ? [90, 180] : kind === "ask" ? [22, 44] : [9, 15];
  return n <= s ? "s" : n <= m ? "m" : "l";
}

export type Frame = { box: HTMLElement; draw: (slide: Omit<Slide, "say"> | null, now?: boolean) => void };
export function makeFrame(): Frame {
  const box = document.createElement("div");
  box.className = "vow";
  box.innerHTML = HTML;
  const [tag, first, and, second, text] = box.lastElementChild!.children as unknown as HTMLElement[];
  let was = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fill = (s: Omit<Slide, "say">) => {
    const kind = s.kind ?? "";
    const yes = kind === "yes";
    box.dataset.k = kind;
    box.dataset.s = size(
      s.kind,
      kind === "words" ? (s.text ?? "") : yes && (s.note ?? "").length > s.title.length ? s.note! : s.title,
    );
    tag!.textContent = s.tag;
    first!.textContent = kind === "words" ? "" : s.title;
    and!.hidden = !yes;
    second!.textContent = yes ? (s.note ?? "") : "";
    text!.textContent = s.text ?? "";
    box.classList.add("in");
  };
  return {
    box,
    /** now: сразу, без затухания прежнего кадра */
    draw(slide, now = false) {
      const key = JSON.stringify(slide);
      if (!slide || key === was) return;
      clearTimeout(timer);
      const wait = was && !now ? 700 : 30;
      was = key;
      box.classList.remove("in");
      timer = setTimeout(fill, wait, slide);
    },
  };
}
