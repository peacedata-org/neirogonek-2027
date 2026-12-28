import { orbit } from "./orbit.js";
import { cassette } from "./cassette.js";
import { recolor } from "./palettes.js";

// Три печатные формы. Один тайл повторяется как фон, никакого движения внутри SVG.
const spark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 270">
<path fill="#101015" d="M92 159l67-26-47-57 71 14-13-61 57 34 32-54 16 48 53-23-8 47 64-7-43 50 61 24-75 21 24 65-68-30-10 55-42-37-54 28 5-53-66 14 27-37Z"/>
<path fill="#653aea" d="m140 158 51-19-42-41 64 10-17-47 60 41 61-48-23 56 52-13-32 31 48 22-67 3 35 49-58-32-3 50-42-31-31 34 6-49-49 10 26-21Z"/>
<path fill="#ff4488" d="m218 13 95 16-61 79 56 4-118 146 20-96-52-5Z"/>
<path fill="#fff9e9" stroke="#101015" stroke-width="5" d="m220 10 88 12-61 79 56 4-121 144 32-101-52-5Z"/>
<path fill="#e2ff39" d="m227 22 60 7-67 79 62 4-75 90 23-63-51-7Z"/>
<path d="m102 143-43 1m53-18-47-16m53 3-29-24m284 22 35-40m-23 48 44-19m-58 66 44 14" stroke="#101015" stroke-width="5" fill="none"/>
<path d="m135 41 3 15 16 3-16 3-4 18-3-18-17-4 18-2zm209 127 4 20 20 4-20 4-5 24-3-24-26-5 26-4z" fill="#fff9e9"/>
</svg>`;
const cuts = {
  orbit: {
    art: orbit,
    base: "#653aea",
    edge: "#51eee0",
    tilt: -11,
    sign: 1,
    pattern: `<g transform="rotate(18 25 24)"><ellipse cx="22" cy="27" rx="13" ry="17" stroke="#4a24c1" stroke-width="7" fill="none"/><path fill="#4a24c1" d="M28 11Q29 0 46 2 44 12 28 11Z"/></g><path fill="#9370ff" d="m55 13 1 4 5 1-5 1-1 6-1-6-4-1 4-1z"/>`,
  },
  cassette: {
    art: cassette,
    base: "#ff4488",
    edge: "#e2ff39",
    tilt: 9,
    sign: -1,
    pattern: `<path fill="#d92b6d" d="M5 11 26 24 5 37zM26 11 47 24 26 37z"/><path fill="#ff85ae" d="M50 11h3v26h-3z"/>`,
  },
  spark: {
    art: spark,
    base: "#e2ff39",
    edge: "#ff4488",
    tilt: -14,
    sign: 1,
    pattern: `<path fill="#bfd629" d="M22 1h22L29 20h15L13 47l8-21H9Z"/><circle fill="#a9bf14" cx="54" cy="10" r="2"/>`,
  },
};
function tile(shape) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 96"><g id="unit">' +
    shape +
    '</g><use href="#unit" x="64"/><use href="#unit" x="-32" y="48"/><use href="#unit" x="32" y="48"/><use href="#unit" x="96" y="48"/></svg>';
  return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
}
for (const cut of Object.values(cuts)) cut.tile = tile(cut.pattern);

// Плитка — самостоятельный SVG в data URL, поэтому переменные кадра в неё не попадают.
// Готовим печатные формы один раз для каждого набора красок, отдельно от «Нулевых».
const editions = new Map();
function edition(palette) {
  if (editions.has(palette)) return editions.get(palette);
  const { ink, paper } = palette;
  const paint = (svg) => recolor(svg, palette);
  const result = {};
  for (const [name, cut] of Object.entries(cuts)) {
    // Последняя группа «Орбиты» — сам знак канала. Не меняем ни заливку, ни обводку.
    const logo = name === "orbit" ? cut.art.lastIndexOf("<g ") : cut.art.length;
    const art = paint(cut.art.slice(0, logo)) + cut.art.slice(logo);
    const pattern = cut.pattern.replace(/(stroke|fill)="#([\da-f]{6})"/g, (_, attr, hex) => {
      const light = hex === "9370ff" || hex === "ff85ae";
      const color = light || name === "orbit" ? paper : ink;
      const opacity = light ? 0.34 : name === "orbit" ? 0.15 : 0.21;
      return `${attr}="${color}" opacity="${opacity}"`;
    });
    result[name] = { ...cut, art, tile: tile(pattern), base: paint(cut.base), edge: paint(cut.edge), ink };
  }
  editions.set(palette, result);
  return result;
}

// Две фазы: даже при задержке главного потока кадр меняется только под закрытой шторкой.
// Полотно чуть шире кадра — наклонные края не откроют углы при смене сцены.
export function playCut(box, name, reverse, swap, signal, onStart, palette) {
  const cut = (palette ? edition(palette) : cuts)[name];
  if (!cut || !box.animate || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    swap();
    return;
  }
  const sheet = document.createElement("div");
  const sign = reverse ? -cut.sign : cut.sign;
  const { ink = "#101015", edge: stripe } = cut;
  const edge = `linear-gradient(to right,${ink} 0.6%,${stripe} 0.6% 2.4%,${ink} 2.4% 2.8%,transparent 2.8% 97.2%,${ink} 97.2% 97.6%,${stripe} 97.6% 99.4%,${ink} 99.4%)`;
  sheet.style.cssText = "position:absolute;left:-12%;top:0;width:124%;height:100%;pointer-events:none";
  sheet.style.background = edge + "," + cut.tile + " center/18% auto repeat " + cut.base;
  sheet.setAttribute("aria-hidden", "true");
  sheet.innerHTML = cut.art;
  sheet.firstChild.style.cssText =
    "position:absolute;width:55%;height:auto;left:50%;top:50%;transform:translate(-50%,-50%) skewX(" +
    -cut.tilt +
    "deg)";
  box.appendChild(sheet);
  const pose = (x, easing = "linear") => ({
    transform: "translate3d(" + x * sign + "%,0,0) skewX(" + cut.tilt + "deg)",
    easing,
  });
  const quick = name === "spark";
  return new Promise((resolve) => {
    let motion;
    function done() {
      motion.cancel();
      document.removeEventListener("visibilitychange", finish);
      if (signal) signal.removeEventListener("abort", finish);
      sheet.remove();
      resolve();
    }
    function finish() {
      if (swap) swap();
      done();
    }
    document.addEventListener("visibilitychange", finish);
    if (signal) signal.addEventListener("abort", finish);
    onStart?.(name, signal);
    motion = sheet.animate([pose(-103, "cubic-bezier(.39,0,.1,1)"), pose(-2)], {
      duration: quick ? 245 : 345,
      fill: "both",
    });
    motion.onfinish = () => {
      if (!sheet.isConnected) return;
      swap();
      swap = null;
      motion.cancel();
      motion = sheet.animate([pose(-2), { ...pose(2, "cubic-bezier(.76,0,.61,1)"), offset: 0.38 }, pose(103)], {
        duration: quick ? 335 : 480,
        fill: "both",
      });
      motion.onfinish = done;
    };
  });
}
