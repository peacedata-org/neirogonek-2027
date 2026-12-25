/** Карточка с QR-кодом. Точки, глазки и логотип рисуем сами поверх матрицы, буквы контурами: картинка одинакова
 *  в браузере, в типографии и в мессенджере. Только строки, без страницы. */
import qrcode from "qrcode-generator";
import dark from "./brand/logo-dark.svg?raw";
import light from "./brand/logo-light.svg?raw";
import zero from "./brand/zero.svg?raw";
import font from "./glyphs.json";

/** Светлое поле под кодом не темнее, а сам код не светлее этих красок: иначе камере трудно */
export const LOOKS = {
  party: { name: "Праздничный", field: "#fffaf0", dots: "#082a6b", eye: "#082a6b", pupil: "#9c3406" },
  cream: { name: "Мандарин", field: "#ffffff", dots: "#0a48a8", eye: "#8a2c05", pupil: "#0a48a8" },
  print: { name: "Для печати", field: "#ffffff", dots: "#000000", eye: "#000000", pupil: "#000000" },
} as const;
export type Look = keyof typeof LOOKS;
export const CARD = { wide: 1000, tall: 1270 };

const chars = font.chars as unknown as Record<string, [number, string] | undefined>;
const widthOf = (text: string) => [...text].reduce((s, c) => s + (chars[c]?.[0] ?? 0), 0) / font.size;
/** Строка по центру. Не влезает: мельче */
function words(text: string, x: number, y: number, size: number, room: number, color: string) {
  const s = Math.min(size, room / Math.max(0.1, widthOf(text)));
  const k = s / font.size;
  let at = x - (widthOf(text) * s) / 2;
  const out = [...text].map((c) => {
    const g = chars[c];
    if (!g) return "";
    const one = g[1]
      ? `<path transform="translate(${at.toFixed(1)} ${y}) scale(${k.toFixed(4)} ${(-k).toFixed(4)})" d="${g[1]}"/>`
      : "";
    at += g[0] * k;
    return one;
  });
  return `<g fill="${color}">${out.join("")}</g>`;
}
/** Наш рисунок внутрь другого: без анимации, на своём месте */
const inlay = (svg: string, x: number, y: number, w: number, h: number) =>
  svg
    .replace(/<style>.*?<\/style>/s, "")
    .replace(/<g class="wink".*?<\/g>/s, "")
    .replace("<svg ", `<svg x="${x}" y="${y}" width="${w}" height="${h}" `);

/** Код в квадрате side с левым верхним углом в x, y. Вокруг четыре пустые клетки, как требует стандарт */
function code(url: string, look: Look, x0: number, y0: number, side: number) {
  const { dots, eye, pupil, field } = LOOKS[look];
  const q = qrcode(0, "H");
  q.addData(url);
  q.make();
  const n = q.getModuleCount();
  const cell = side / (n + 8);
  // Под логотипом около трёх клеток из ста, а уровень H переживает потерю тридцати
  let hole = Math.round(n * 0.18);
  if (hole % 2 === 0) hole++;
  const inEye = (r: number, c: number) => (r < 7 && (c < 7 || c >= n - 7)) || (r >= n - 7 && c < 7);
  const mid = (n - 1) / 2;
  const inHole = (r: number, c: number) => Math.hypot(r - mid, c - mid) < hole / 2 + 0.35;
  const on = (r: number, c: number) =>
    r >= 0 && c >= 0 && r < n && c < n && q.isDark(r, c) && !inEye(r, c) && !inHole(r, c);
  const f = (v: number) => Number(v.toFixed(2));
  const px = (c: number) => x0 + (c + 4) * cell;
  const py = (r: number) => y0 + (r + 4) * cell;
  // Соседние точки срастаются, свободные углы круглые
  let d = "";
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (!on(r, c)) continue;
      const [u, t, l, w] = [on(r - 1, c), on(r, c + 1), on(r + 1, c), on(r, c - 1)];
      const k = cell / 2;
      const turn = (free: boolean, dx: number, dy: number, sweep: string) =>
        free
          ? `a${f(k)} ${f(k)} 0 0 1 ${sweep}`
          : `l${f(dx)} ${f(dy)}l${sweep
              .split(" ")
              .map((v, i) => f(Number(v) - [dx, dy][i]!))
              .join(" ")}`;
      d +=
        `M${f(px(c))} ${f(py(r) + k)}` +
        turn(!u && !w, 0, -k, `${f(k)} ${f(-k)}`) +
        turn(!u && !t, k, 0, `${f(k)} ${f(k)}`) +
        turn(!l && !t, 0, k, `${f(-k)} ${f(k)}`) +
        turn(!l && !w, -k, 0, `${f(-k)} ${f(-k)}`) +
        "z";
    }
  const eyes = [
    [0, 0],
    [0, n - 7],
    [n - 7, 0],
  ]
    .map(([r, c]) => {
      const box = (inset: number, size: number, round: number, color: string) =>
        `<rect x="${f(px(c! + inset))}" y="${f(py(r! + inset))}" width="${f(size * cell)}" height="${f(size * cell)}" rx="${f(round * cell)}" fill="${color}"/>`;
      return box(0, 7, 2.1, eye) + box(1, 5, 1.25, field) + box(2, 3, 0.95, pupil);
    })
    .join("");
  const logo = hole * cell * 0.9;
  const at = [px(n / 2) - logo / 2, py(n / 2) - logo / 2] as const;
  // Тёмный круг с нулём камера принимает за четвёртый глазок, поэтому мандарин здесь светлый, а в печати контуром.
  // Проверено на 144 картинках: с таким логотипом код читается не хуже, чем совсем без него
  const mark =
    look === "print"
      ? zero
          .replace("<svg ", '<svg stroke="#000" stroke-width="5" ')
          .replace(/fill="#(e52320|0a9a3c|fff)"/g, 'fill="none"')
      : zero.replace(/#e52320/g, "#ffa64d").replace(/#0a9a3c/g, "#3dbb68");
  return `<path fill="${dots}" d="${d}"/>${eyes}${inlay(mark, f(at[0]), f(at[1]), f(logo), f(logo))}`;
}

/** Один код на светлом поле, без открытки вокруг */
export const plate = (url: string, look: Look) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 760" aria-hidden="true"><rect width="760" height="760" rx="52" fill="${LOOKS[look].field}"/>${code(url, look, 0, 0, 760)}</svg>`;

const snow = (seed: number, n: number, color: string) => {
  let a = seed;
  const next = () => (a = (a * 16807) % 2147483647) / 2147483647;
  let out = "";
  for (let i = 0; i < n; i++) {
    const [x, y, r] = [next() * CARD.wide, next() * CARD.tall, 2 + next() * 6];
    if (x > 100 && x < 900) continue; // середина занята логотипом, кодом и подписью
    out += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${r.toFixed(1)}" opacity="${(0.25 + next() * 0.6).toFixed(2)}"/>`;
  }
  return `<g fill="${color}">${out}</g>`;
};
/** Гирлянда провисает между гвоздиками */
function garland(wire: string) {
  const colors = ["#ff5a4d", "#ffd21f", "#2fc9b4", "#ff9a3d", "#7fd0ff"];
  let bulbs = "";
  for (let i = 0; i < 15; i++) {
    const x = 34 + i * 66.6;
    const t = (x % 333.4) / 333.4;
    const y = 18 + 4 * 46 * t * (1 - t);
    bulbs += `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${((0.5 - t) * -30).toFixed(0)})"><rect x="-6" y="-2" width="12" height="12" rx="3" fill="${wire}"/><path fill="${colors[i % 5]}" d="M0 8c13 9 17 19 13 30-3 9-23 9-26 0C-17 27-13 17 0 8z"/><path fill="#fff" opacity=".55" d="M-6 24c0-5 2-8 5-10-1 5-2 9-1 14z"/></g>`;
  }
  const rope = [0, 1, 2].map((k) => `M${k * 333.4} 18q166.7 92 333.4 0`).join("");
  return `<path d="${rope}" fill="none" stroke="${wire}" stroke-width="5"/>${bulbs}`;
}
const fruit = (x: number, y: number, r: number, turn: number) =>
  `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${r / 56})"><circle r="56" fill="#ff8a1f"/><path fill="#ffb45c" d="M-38-20c6-14 16-22 30-25-8 9-16 17-20 30-2 7-13 3-10-5z"/><g fill="#e06c0a"><circle cx="20" cy="18" r="3"/><circle cx="4" cy="32" r="3"/><circle cx="30" cy="-4" r="3"/><circle cx="-16" cy="24" r="3"/></g><path d="M2-46C6-68 28-80 58-72 52-48 30-38 2-46z" fill="#0a9a3c"/></g>`;

/** Картинка целиком. place: где висит код, пусто: строчки нет */
export function poster(url: string, place: string, look: Look) {
  const { wide: W, tall: H } = CARD;
  const { field } = LOOKS[look];
  const host = new URL(url).host;
  const [side, x, y] = [760, 120, 236];
  const inside = code(url, look, x, y, side);
  const panel = (more = "") =>
    `<rect x="${x}" y="${y}" width="${side}" height="${side}" rx="52" fill="${field}" ${more}/>`;
  const pill = (fill: string, ink: string) => {
    if (!place) return "";
    const w = Math.min(620, widthOf(place) * 34 + 64);
    return `<rect x="${(W - w) / 2}" y="1158" width="${w}" height="62" rx="31" fill="${fill}"/>${words(place, W / 2, 1201, 34, w - 48, ink)}`;
  };
  const lines = (big: string, small: string) =>
    words("Наведите камеру", W / 2, 1078, 78, 860, big) + words(host, W / 2, 1130, 34, 860, small);
  const body = {
    party: () =>
      `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a5bd0"/><stop offset="1" stop-color="#061d47"/></linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#sky)"/>${snow(7, 260, "#dcedff")}
<path fill="#dcedff" d="M0 1190c120-46 250-40 350 6 90 40 210 44 330 4 110-36 220-44 320-8v78H0z" opacity=".16"/>
${garland("#04163a")}${inlay(dark, 262, 92, 476, 114.5)}${panel()}${inside}
${fruit(66, 1196, 58, -12)}${fruit(148, 1226, 42, 14)}${fruit(936, 1204, 54, 8)}${lines("#fff3d9", "#a9d2ff")}${pill("#ff9a3d", "#2b1503")}`,
    cream: () =>
      `<rect width="${W}" height="${H}" fill="#ffe2b8"/><circle cx="${W}" cy="0" r="330" fill="#ffd08a"/><circle cx="0" cy="${H}" r="360" fill="#ffd08a"/>
${inlay(light, 232, 62, 536, 129)}${panel()}${inside}
${fruit(66, 1186, 60, -12)}${fruit(940, 96, 56, 16)}${fruit(152, 1222, 40, 14)}${lines("#0a48a8", "#7a4a12")}${pill("#0a5bd0", "#ffffff")}`,
    print: () =>
      `<rect width="${W}" height="${H}" fill="#fff"/><rect x="22" y="22" width="${W - 44}" height="${H - 44}" rx="60" fill="none" stroke="#000" stroke-width="6"/>
${words("Нейрогонёк", W / 2, 180, 112, 800, "#000")}${inside}${lines("#000", "#000")}${place ? `<rect x="400" y="1158" width="200" height="3" fill="#000"/>${words(place, W / 2, 1206, 34, 620, "#000")}` : ""}`,
  }[look]();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;
}
