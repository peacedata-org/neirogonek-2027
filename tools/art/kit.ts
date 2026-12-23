/** Кисти и натурщики: из этих деталей собраны все картины. Холст 1280×720. */
const defs = new Map<string, string>();
let salt = 0;

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export function mix(a: string, b: string, t: number) {
  const [x, y] = [hex(a), hex(b)];
  return `#${x
    .map((v, i) =>
      Math.round(v + (y[i]! - v) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}
/** Любой цвет превращаем в объёмный мазок: свет слева сверху, тень по краю */
export function vol(c: string) {
  if (!c.startsWith("#") || c.length !== 7) return c;
  const id = `v${c.slice(1)}`;
  defs.set(
    id,
    `<radialGradient id="${id}" cx=".36" cy=".26" r=".85"><stop offset="0" stop-color="${mix(c, "#fff0cf", 0.3)}"/><stop offset=".5" stop-color="${c}"/><stop offset="1" stop-color="${mix(c, "#1a0d1c", 0.42)}"/></radialGradient>`,
  );
  return `url(#${id})`;
}
export function down(...stops: string[]) {
  const id = `d${stops.join("").replace(/#/g, "")}`;
  defs.set(
    id,
    `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map((s, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${s}"/>`).join("")}</linearGradient>`,
  );
  return `url(#${id})`;
}
export const takeDefs = () => {
  const out = [...defs.values()].join("");
  defs.clear();
  return out;
};
export function seeded(seed: number) {
  let x = seed + 7;
  return () => (x = (x * 48271) % 2147483647) / 2147483647;
}

type Extra = string;
export const e = (x: number, y: number, rx: number, ry: number, f: string, rot = 0, more: Extra = "") =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${vol(f)}" transform="rotate(${rot} ${x} ${y})" ${more}/>`;
export const c = (x: number, y: number, r: number, f: string, more: Extra = "") => e(x, y, r, r, f, 0, more);
export const r = (x: number, y: number, w: number, h: number, rx: number, f: string, more: Extra = "") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${vol(f)}" ${more}/>`;
export const p = (d: string, f: string, more: Extra = "") => `<path d="${d}" fill="${vol(f)}" ${more}/>`;
export const l = (d: string, s: string, w: number, more: Extra = "") =>
  `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
/** Толстая линия с бликом: руки, лапы, канаты */
export const limb = (d: string, s: string, w: number) =>
  l(d, mix(s, "#1a0d1c", 0.3), w) + l(d, s, w * 0.78) + l(d, mix(s, "#fff0cf", 0.22), w * 0.3, 'opacity=".7"');
export const g = (x: number, y: number, s: number, body: string, rot = 0, flip = false) =>
  `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${flip ? -s : s} ${s})">${body}</g>`;
export const shade = (x: number, y: number, rx: number, ry = rx * 0.16, o = 0.38) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#12081a" opacity="${o}" filter="url(#soft)"/>`;
export const glow = (x: number, y: number, rad: number, f = "#ffe3a0", o = 0.6) =>
  `<circle cx="${x}" cy="${y}" r="${rad}" fill="${f}" opacity="${o}" filter="url(#haze)"/>`;

// Лица и люди

export type Mouth = "smile" | "flat" | "o" | "sad" | "sing" | "smirk";
export type Look = {
  skin?: string;
  hair?: string;
  style?: "short" | "bald" | "bun" | "long" | "curls";
  hat?: "cap" | "ushanka" | "straw" | "chef" | "scarf" | "crown" | "top" | "beret" | "goggles" | "prince" | "turban";
  hatColor?: string;
  beard?: string;
  mous?: string;
  mouth?: Mouth;
  look?: [number, number];
  brow?: number;
  glasses?: boolean;
  shut?: boolean;
  noEars?: boolean;
};
const INK = "#2a1720";
export function eyes(dx: number, y: number, size: number, look: [number, number] = [0, 0], shut = false) {
  return [-dx, dx]
    .map((x) =>
      shut
        ? l(`M${x - size},${y} Q${x},${y + size} ${x + size},${y}`, INK, size * 0.35)
        : `<ellipse cx="${x}" cy="${y}" rx="${size}" ry="${size * 1.1}" fill="#fffaf0"/><circle cx="${x + look[0] * size * 0.45}" cy="${y + look[1] * size * 0.45}" r="${size * 0.55}" fill="${INK}"/><circle cx="${x + look[0] * size * 0.45 - size * 0.18}" cy="${y + look[1] * size * 0.45 - size * 0.2}" r="${size * 0.17}" fill="#fff"/>`,
    )
    .join("");
}
export function mouth(kind: Mouth, y: number, w: number) {
  if (kind === "o") return e(0, y + 2, w * 0.4, w * 0.5, "#5d1f27");
  if (kind === "sing") return e(0, y + 5, w * 0.75, w * 0.85, "#5d1f27") + e(0, y + 5 + w * 0.4, w * 0.45, w * 0.3, "#c2545a");
  const bend = { smile: w * 0.8, flat: 0, sad: -w * 0.7, smirk: w * 0.4 }[kind];
  const tilt = kind === "smirk" ? -w * 0.4 : 0;
  return l(`M${-w},${y} Q0,${y + bend} ${w},${y + tilt}`, "#7a2c30", Math.max(3, w * 0.24));
}
/** Голова с центром в нуле, полуширина 40 */
export function head(o: Look = {}) {
  const skin = o.skin ?? "#eeb992";
  const hair = o.hair ?? "#6b4028";
  const hat = o.hatColor;
  const style = o.style ?? "short";
  let s = "";
  if (style === "long") s += p("M-46,-20 Q-50,-58 0,-58 Q50,-58 46,-20 L54,62 Q42,74 30,64 L26,20 H-26 L-30,64 Q-42,74 -54,62Z", hair);
  if (style === "bun") s += c(0, -58, 21, hair) + e(0, -8, 47, 48, hair);
  if (style === "curls")
    for (const [x, y] of [[-42, -8], [-46, 16], [-36, -32], [42, -8], [46, 16], [36, -32], [-18, -48], [18, -48]] as const)
      s += c(x, y, 18, hair);
  if (!o.noEars) s += e(-40, 4, 8, 12, skin) + e(40, 4, 8, 12, skin);
  s += e(0, 0, 40, 47, skin);
  if (style === "short") s += p("M-41,-6 Q-46,-52 0,-52 Q46,-52 41,-6 Q34,-30 10,-32 Q-24,-30 -41,-6Z", hair);
  if (style === "bald") s += p("M-42,8 Q-48,-20 -36,-26 Q-37,-6 -36,10Z", hair) + p("M42,8 Q48,-20 36,-26 Q37,-6 36,10Z", hair);
  if (style === "bun" || style === "long" || style === "curls")
    s += p("M-40,-2 Q-44,-50 0,-50 Q44,-50 40,-2 Q28,-26 0,-34 Q-28,-26 -40,-2Z", hair);
  s += e(-24, 15, 10, 7, "#e2816c", 0, 'opacity=".55"') + e(24, 15, 10, 7, "#e2816c", 0, 'opacity=".55"');
  if (o.beard) s += p("M-38,8 Q-44,66 0,86 Q44,66 38,8 Q26,24 0,20 Q-26,24 -38,8Z", o.beard);
  s += eyes(15, -4, 7.5, o.look, o.shut);
  const b = o.brow ?? 0;
  s += l(`M-24,${-19 + b} L-8,${-19 - b}`, mix(hair, INK, 0.4), 4) + l(`M24,${-19 + b} L8,${-19 - b}`, mix(hair, INK, 0.4), 4);
  s += e(0, 9, 6.5, 8.5, mix(skin, "#d9705a", 0.28));
  s += mouth(o.mouth ?? "smile", 27, 12);
  if (o.mous) s += p("M0,17 Q-14,12 -28,24 Q-12,31 0,23 Q12,31 28,24 Q14,12 0,17Z", o.mous);
  if (o.glasses)
    s += `<g fill="none" stroke="#3b2a20" stroke-width="3.5"><circle cx="-15" cy="-4" r="13"/><circle cx="15" cy="-4" r="13"/><path d="M-2,-4h4"/></g>`;
  if (o.hat === "cap") s += p("M-44,-20 Q-46,-60 4,-60 Q46,-58 44,-22Z", hat ?? "#54606e") + p("M-50,-20 Q0,-36 50,-20 Q30,-10 0,-14 Q-30,-10 -50,-20Z", mix(hat ?? "#54606e", INK, 0.35));
  if (o.hat === "ushanka") s += p("M-46,-14 Q-50,-68 0,-68 Q50,-68 46,-14Z", "#5b4636") + r(-50, -40, 100, 24, 12, "#a48b70") + e(-46, 6, 12, 32, "#a48b70") + e(46, 6, 12, 32, "#a48b70");
  if (o.hat === "straw") s += e(0, -26, 72, 14, "#dcb35c") + p("M-36,-28 Q-34,-66 0,-66 Q34,-66 36,-28Z", "#e8c673") + l("M-36,-32 Q0,-24 36,-32", hat ?? "#a83232", 7);
  if (o.hat === "chef") s += r(-34, -62, 68, 36, 6, "#f4efe4") + c(-26, -72, 24, "#faf6ec") + c(26, -72, 24, "#faf6ec") + c(0, -82, 28, "#fffaf0");
  if (o.hat === "scarf") s += p("M-46,24 Q-58,-60 0,-60 Q58,-60 46,24 Q42,-26 0,-32 Q-42,-26 -46,24Z", hat ?? "#b03a3a") + p("M-20,54 L20,54 L10,76 L-12,74Z", hat ?? "#b03a3a") + l("M-44,20 Q-30,52 0,56 Q30,52 44,20", mix(hat ?? "#b03a3a", INK, 0.2), 9);
  if (o.hat === "crown") s += p("M-36,-30 L-42,-74 L-20,-54 L0,-82 L20,-54 L42,-74 L36,-30 Q0,-20 -36,-30Z", "#e0ab35") + c(0, -44, 7, "#b52840") + c(-22, -42, 5, "#2d6bb0") + c(22, -42, 5, "#2d6bb0");
  if (o.hat === "top") s += r(-32, -100, 64, 72, 6, hat ?? "#2b2733") + e(0, -30, 58, 10, hat ?? "#2b2733") + r(-32, -48, 64, 12, 2, "#8f2c37");
  if (o.hat === "beret") s += e(6, -44, 54, 20, hat ?? "#8f2c37", -8) + l("M8,-62 L12,-72", INK, 6);
  if (o.hat === "goggles") s += `<path d="M-42,-6 H42" stroke="#33292b" stroke-width="7"/><g stroke="#a4572e" stroke-width="6" fill="#bfe4ea" fill-opacity=".55"><circle cx="-16" cy="-4" r="16"/><circle cx="16" cy="-4" r="16"/></g>`;
  if (o.hat === "prince") s += p("M-44,-22 Q-40,-74 0,-78 Q40,-74 44,-22Z", hat ?? "#b03043") + r(-48, -38, 96, 22, 11, "#e6d3b5") + c(0, -58, 7, "#e6b93f");
  return s;
}
export type Person = Look & {
  top?: string;
  bottom?: string;
  dress?: boolean;
  L?: [number, number];
  R?: [number, number];
  EL?: [number, number];
  ER?: [number, number];
  apron?: string;
  tie?: string;
  belly?: number;
  tilt?: number;
  legs?: boolean;
  back?: boolean;
  trim?: string;
};
/** Человек: пояс в нуле, макушка около −200, подошвы 130. L и R: где кисти рук */
export function person(o: Person) {
  const top = o.top ?? "#37508a";
  const bottom = o.bottom ?? "#3b3340";
  const skin = o.skin ?? "#eeb992";
  const belly = o.belly ?? 40;
  const arm = (x: number, hand: [number, number] = [x * 1.5, 34], elbow?: [number, number]) => {
    const el = elbow ?? [(x + hand[0]) / 2 + Math.sign(x) * 20, (-78 + hand[1]) / 2 + 20];
    return limb(`M${x},-76 Q${el[0]},${el[1]} ${hand[0]},${hand[1]}`, top, 28) + c(hand[0], hand[1], 14, skin);
  };
  let s = "";
  if (o.legs !== false)
    s += o.dress
      ? p(`M-34,10 Q-60,80 -82,132 Q0,152 82,132 Q60,80 34,10Z`, top) + (o.trim ? l("M-78,124 Q0,144 78,124", o.trim, 9) : "")
      : limb("M-19,30 L-22,118", bottom, 34) + limb("M19,30 L22,118", bottom, 34) + e(-28, 130, 25, 11, "#2c1f22") + e(28, 130, 25, 11, "#2c1f22");
  s += r(-13, -112, 26, 28, 8, mix(skin, "#8c4a3a", 0.25));
  s += p(`M-50,-84 Q-24,-104 0,-102 Q24,-104 50,-84 Q${belly + 8},-20 ${belly},36 Q0,54 ${-belly},36 Q${-belly - 8},-20 -50,-84Z`, top);
  if (!o.back) {
    s += p("M-18,-101 L0,-70 L18,-101 Q0,-94 -18,-101Z", o.trim ?? "#f3e8d4");
    if (!o.dress && !o.apron) for (const y of [-48, -22, 4]) s += c(0, y, 4, o.trim ?? "#d9b45b");
    if (o.apron) s += p(`M-28,-60 L28,-60 L36,50 Q0,${o.dress ? 110 : 62} -36,50Z`, o.apron);
    if (o.tie) s += p("M0,-84 L-22,-96 L-22,-72Z M0,-84 L22,-96 L22,-72Z", o.tie) + c(0, -84, 6, o.tie);
  }
  s += arm(-42, o.L, o.EL) + arm(42, o.R, o.ER);
  const face = o.back
    ? e(-40, 4, 8, 12, skin) + e(40, 4, 8, 12, skin) + e(0, 0, 41, 47, o.hair ?? "#6b4028")
    : head(o);
  return s + `<g transform="translate(0 -146) rotate(${o.tilt ?? 0})">${face}</g>`;
}

// Декорации

export const sky = (...stops: string[]) => r(0, 0, 1280, 720, 0, down(...stops));
export function room(wall: string, floor: string, y = 500) {
  const boards = Array.from({ length: 9 }, (_, i) => l(`M${640 + (i - 4) * 110},${y} L${640 + (i - 4) * 270},720`, mix(floor, INK, 0.35), 3, 'opacity=".6"')).join("");
  const damask = Array.from({ length: 40 }, (_, i) => {
    const [x, k] = [(i % 10) * 140 + (Math.floor(i / 10) % 2) * 70, Math.floor(i / 10)];
    return `<path d="M${x},${30 + k * 125} q22,30 0,60 q-22,-30 0,-60" fill="${mix(wall, "#ffe0a0", 0.35)}" opacity=".28"/>`;
  }).join("");
  return (
    r(0, 0, 1280, y, 0, down(mix(wall, INK, 0.45), wall, mix(wall, "#ffd891", 0.12))) +
    damask +
    r(0, y - 26, 1280, 26, 0, mix(floor, "#ffe0a0", 0.2)) +
    r(0, y, 1280, 720 - y, 0, down(floor, mix(floor, INK, 0.35))) +
    boards
  );
}
export function curtain(color: string, flip = false) {
  const folds = [30, 75, 120].map((x) => l(`M${x},0 Q${x + 26},260 ${x - 14},560`, mix(color, INK, 0.45), 12, 'opacity=".45"')).join("");
  return g(flip ? 1280 : 0, 0, 1, p("M0,0 H230 Q200,270 80,400 Q110,520 70,620 H0Z", color) + folds + l("M10,404 Q60,424 96,392", "#e0ab35", 16), 0, flip);
}
export function flakes(seed: number, n = 70, top = 0, bottom = 720) {
  const rnd = seeded(seed);
  return Array.from({ length: n }, () => `<circle cx="${rnd() * 1280}" cy="${top + rnd() * (bottom - top)}" r="${2 + rnd() * 4}" fill="#fffaf0" opacity="${0.45 + rnd() * 0.5}"/>`).join("");
}
export const fir = (x: number, y: number, s: number, f = "#2f6b4a", snow = false) =>
  g(
    x,
    y,
    s,
    r(-9, -20, 18, 26, 3, "#5e3b26") +
      [0, 1, 2].map((i) => p(`M0,${-175 + i * 42} Q${26 + i * 12},${-120 + i * 45} ${50 + i * 17},${-88 + i * 38} Q0,${-68 + i * 38} ${-50 - i * 17},${-88 + i * 38} Q${-26 - i * 12},${-120 + i * 45} 0,${-175 + i * 42}Z`, f)).reverse().join("") +
      (snow ? [0, 1, 2].map((i) => l(`M${-36 - i * 15},${-92 + i * 38} Q0,${-78 + i * 38} ${20 + i * 12},${-86 + i * 38}`, "#f2f4f6", 9, 'opacity=".9"')).join("") : ""),
  );
export const cloud = (x: number, y: number, s: number, f = "#f7e6cf", o = 0.85) =>
  `<g opacity="${o}">${g(x, y, s, e(0, 0, 80, 26, f) + c(-34, -16, 28, f) + c(8, -28, 38, f) + c(46, -12, 26, f))}</g>`;
export function table(x: number, y: number, w: number, h: number, cloth: string) {
  const n = Math.round(w / 60);
  const hem = Array.from({ length: n }, (_, i) => `q${-w / n / 2},22 ${-w / n},0`).join(" ");
  return shade(x + w / 2, y + h + 14, w * 0.55, 20) + p(`M${x},${y} H${x + w} L${x + w},${y + h} ${hem}Z`, cloth) + e(x + w / 2, y, w / 2, 24, mix(cloth, "#ffffff", 0.16));
}
export const sparkle = (x: number, y: number, s: number, f = "#fff3c4") =>
  p(`M${x},${y - s} Q${x},${y} ${x + s},${y} Q${x},${y} ${x},${y + s} Q${x},${y} ${x - s},${y} Q${x},${y} ${x},${y - s}Z`, f, 'stroke="#fff3c4" stroke-width="2"');

// Звери

const ear = (x: number, y: number, rot: number, f: string, inner: string, w = 14, h = 30) => e(x, y, w, h, f, rot) + e(x, y + 3, w * 0.5, h * 0.65, inner, rot);
export const muzzle = (y: number, w: number, f: string) => e(0, y, w, w * 0.72, f) + e(0, y - w * 0.38, w * 0.36, w * 0.26, "#2a1720");
export type Mood = { look?: [number, number]; mouth?: Mouth; shut?: boolean };
/** Морды с центром в нуле, полуширина около 50 */
export const bearHead = (f = "#7a4a2b", o: Mood = {}) =>
  c(-40, -38, 19, f) + c(40, -38, 19, f) + c(-40, -36, 10, "#c99a6b") + c(40, -36, 10, "#c99a6b") + e(0, 0, 56, 50, f) + muzzle(18, 26, "#d8ae80") + eyes(20, -10, 7, o.look, o.shut) + g(0, 16, 1, mouth(o.mouth ?? "smile", 14, 11));
export const wolfHead = (o: Mood = {}) =>
  p("M-46,-20 L-44,-76 L-12,-44Z", "#77808c") + p("M46,-20 L44,-76 L12,-44Z", "#77808c") + p("M-39,-34 L-38,-60 L-21,-44Z", "#c79a92") + p("M39,-34 L38,-60 L21,-44Z", "#c79a92") + p("M-54,-4 Q-46,-52 0,-52 Q46,-52 54,-4 L66,20 L42,22 Q22,58 0,60 Q-22,58 -42,22 L-66,20Z", "#838d99") + p("M-34,14 Q0,-10 34,14 Q22,54 0,57 Q-22,54 -34,14Z", "#dcdcd6") + eyes(19, -9, 8, o.look, o.shut) + e(0, 20, 12, 9, "#2a1720") + mouth(o.mouth ?? "flat", 40, 12);
export const foxHead = (o: Mood = {}) =>
  p("M-46,-16 L-46,-76 L-10,-42Z", "#d06a26") + p("M46,-16 L46,-76 L10,-42Z", "#d06a26") + p("M-39,-32 L-40,-60 L-20,-42Z", "#3a2320") + p("M39,-32 L40,-60 L20,-42Z", "#3a2320") + p("M-56,2 Q-44,-48 0,-48 Q44,-48 56,2 Q30,26 0,62 Q-30,26 -56,2Z", "#dc7a30") + p("M-56,2 Q-26,2 0,30 Q26,2 56,2 Q30,26 0,62 Q-30,26 -56,2Z", "#f7ead6") + eyes(19, -8, 7.5, o.look, o.shut) + e(0, 50, 9, 7, "#2a1720") + mouth(o.mouth ?? "smile", 26, 11);
export const hareHead = (o: Mood = {}, f = "#b9ab9c") =>
  ear(-17, -72, -10, f, "#e2a69c", 13, 42) + ear(17, -72, 10, f, "#e2a69c", 13, 42) + e(0, 0, 38, 42, f) + e(-13, 17, 16, 13, "#f2e9dc") + e(13, 17, 16, 13, "#f2e9dc") + eyes(15, -9, 7.5, o.look, o.shut) + e(0, 7, 7, 5, "#c0605e") + r(-6, 22, 12, 13, 2, "#fffaf0") + l("M0,23 V34", "#a89a8c", 2);
export const catHead = (f = "#d58b3c", o: Mood = {}) =>
  p("M-42,-14 L-44,-62 L-10,-38Z", f) + p("M42,-14 L44,-62 L10,-38Z", f) + e(0, 0, 47, 41, f) + l("M-10,-38 V-24 M0,-40 V-22 M10,-38 V-24", mix(f, INK, 0.45), 5) + eyes(18, -5, 9, o.look, o.shut) + e(0, 9, 6, 4.5, "#b8545a") + l("M-9,18 Q-4,24 0,15 Q4,24 9,18", INK, 3) + l("M-20,12 L-56,6 M-20,17 L-55,21 M20,12 L56,6 M20,17 L55,21", "#fff3df", 2.5);
export const mouse = (f = "#8d8a94") =>
  l("M34,6 Q70,18 84,-14 Q92,-34 112,-28", "#c98f8c", 6) + e(0, 0, 40, 25, f) + e(-36, -6, 24, 18, f) + c(-28, -25, 13, f) + c(-28, -25, 7, "#dba5a0") + c(-44, -10, 3.5, INK) + c(-60, -3, 4, "#c0605e") + l("M-16,24 v8 M16,24 v8", "#c98f8c", 6);
/** Птица боком, клюв влево */
export const crow = () =>
  p("M34,-6 L96,22 L88,34 L22,18Z", "#23212b") + e(0, 0, 46, 28, "#2c2a37", 12) + e(14, -2, 32, 16, "#3b3a4c", 20) + c(-36, -24, 21, "#2c2a37") + p("M-52,-32 L-88,-18 L-50,-14Z", "#6e6257") + c(-41, -28, 6, "#fffaf0") + c(-43, -28, 3, INK) + l("M-6,26 V46 M10,26 V46", "#6e6257", 5);
export const pigeon = (f = "#f3efe8") =>
  p("M30,-2 L84,-10 L88,12 L26,16Z", mix(f, "#8d93a5", 0.2)) + e(0, 2, 42, 27, f) + e(12, 0, 30, 15, mix(f, "#8d93a5", 0.25), -10) + e(-30, -18, 14, 22, f, -20) + c(-35, -34, 16, f) + p("M-48,-38 L-64,-30 L-48,-28Z", "#d89242") + c(-39, -37, 3.5, INK) + l("M-6,26 V40 M8,26 V40", "#cd5f4b", 5);
/** Летящий голубь */
export const dove = () => e(0, 0, 32, 16, "#f7f3ea") + p("M-6,-6 Q-20,-52 24,-58 Q26,-22 14,-4Z", "#fffaf0") + p("M4,4 Q30,36 50,24 Q34,4 14,-4Z", "#e4dfd6") + p("M26,-4 L58,-14 L56,8Z", "#eee9df") + c(-32, -8, 12, "#f7f3ea") + p("M-42,-10 L-54,-5 L-42,-3Z", "#d89242") + c(-35, -10, 2.5, INK);
/** Заяц в прыжке, мордой влево */
export const leap = (f = "#b9ab9c") =>
  limb("M34,8 Q74,8 96,38", f, 24) + limb("M30,14 Q62,26 74,52", f, 20) + limb("M-34,12 Q-66,16 -88,34", f, 16) + limb("M-28,16 Q-54,32 -74,46", f, 15) + e(0, 0, 62, 32, f, -6) + c(62, -16, 14, "#fffaf0") + e(-34, -62, 10, 36, f, 48) + e(-26, -52, 10, 36, mix(f, INK, 0.12), 62) + e(-66, -26, 30, 25, f, 10) + c(-76, -32, 6.5, "#fffaf0") + c(-78, -32, 3.5, INK) + e(-94, -22, 5, 4, "#c0605e") + e(-80, -12, 12, 9, "#f2e9dc");
export const pike = () =>
  p("M80,-4 L150,-46 L140,0 L150,42Z", "#5c7a45") + p("M-150,2 Q-90,-44 10,-38 Q80,-30 104,0 Q70,36 0,36 Q-90,36 -150,14 L-96,8Z", "#7d9a55") + p("M-140,12 Q-80,40 0,36 Q60,32 96,8 Q0,18 -140,12Z", "#dfe0b0") + l("M-150,6 Q-110,14 -84,4", INK, 4) + p("M20,-36 Q50,-66 72,-28Z", "#5c7a45") + c(-84, -14, 11, "#ffeeb0") + c(-86, -14, 5.5, INK) + [-30, 0, 30, 58].map((x) => c(x, -10 + (x % 20) / 3, 7, "#a8c07c")).join("");
export const goldfish = () =>
  p("M60,0 Q120,-70 140,-34 Q112,-4 140,36 Q116,70 60,8Z", "#f0962e") + p("M-30,-42 Q10,-92 48,-34Z", "#f0962e") + e(0, 0, 76, 48, "#f6b53a") + [-10, 16, 40].flatMap((x) => [-16, 6, 26].map((y) => l(`M${x},${y - 8} q10,8 0,16`, "#d9812a", 3.5))).join("") + p("M0,16 Q30,56 46,30Z", "#f0962e") + c(-42, -10, 14, "#fffaf0") + c(-45, -9, 7, INK) + l("M-74,12 Q-60,18 -52,14", "#9d3f22", 5);
export const crown = (s = 1) => g(0, 0, s, p("M-30,0 L-36,-40 L-16,-22 L0,-48 L16,-22 L36,-40 L30,0Z", "#e8b83c") + c(0, -12, 6, "#b52840") + c(-36, -42, 5, "#fff0c0") + c(0, -50, 5, "#fff0c0") + c(36, -42, 5, "#fff0c0"));

/** Последний слой: мазки, кракелюр, лак и золотая рама */
export function paint(body: string, seed: number) {
  salt = seed;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs>
<filter id="soft" x="-30%" y="-100%" width="160%" height="300%"><feGaussianBlur stdDeviation="9"/></filter>
<filter id="haze" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="38"/></filter>
<filter id="oil" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".03" numOctaves="3" seed="${salt}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="9" xChannelSelector="R" yChannelSelector="G" result="a"/><feTurbulence type="fractalNoise" baseFrequency=".012 .11" numOctaves="3" seed="${salt + 3}" result="b"/><feDisplacementMap in="a" in2="b" scale="8" xChannelSelector="G" yChannelSelector="B"/></filter>
<filter id="strokes" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".011 .13" numOctaves="4" seed="${salt + 5}"/><feDiffuseLighting surfaceScale="5" diffuseConstant="1.05" lighting-color="#fff"><feDistantLight azimuth="70" elevation="52"/></feDiffuseLighting></filter>
<radialGradient id="vign" cx=".5" cy=".46" r=".72"><stop offset=".45" stop-color="#2b1208" stop-opacity="0"/><stop offset="1" stop-color="#1c0a08" stop-opacity=".62"/></radialGradient>
<linearGradient id="gilt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f8dc8c"/><stop offset=".35" stop-color="#b57a24"/><stop offset=".6" stop-color="#f0c863"/><stop offset="1" stop-color="#80501a"/></linearGradient>
${takeDefs()}</defs>
<g filter="url(#oil)">${body}</g>
<g style="mix-blend-mode:soft-light" opacity=".62"><rect x="-300" y="-500" width="1900" height="1700" transform="rotate(-24 640 360)" filter="url(#strokes)"/></g>
<rect width="1280" height="720" fill="#e09a3a" opacity=".07"/><rect width="1280" height="720" fill="url(#vign)"/>
<rect x="9" y="9" width="1262" height="702" fill="none" stroke="url(#gilt)" stroke-width="18"/><rect x="20" y="20" width="1240" height="680" fill="none" stroke="#5c3512" stroke-width="4"/><rect x="2" y="2" width="1276" height="716" fill="none" stroke="#6d4317" stroke-width="4"/></svg>`;
}
