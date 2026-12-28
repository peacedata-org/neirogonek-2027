import { bauble } from "./bauble.js";
import { chromeBauble } from "./chrome-bauble.js";
import { palettes, recolor } from "./palettes.js";

function styles(doc, sheets) {
  return Promise.all(
    sheets.map(
      (name) =>
        new Promise((resolve, reject) => {
          const link = doc.createElement("link");
          link.rel = "stylesheet";
          link.href = "/" + name + ".css";
          link.onload = resolve;
          link.onerror = () => reject(new Error("Не загрузились стили: " + name));
          doc.head.append(link);
        }),
    ),
  );
}

function paint(node, palette) {
  for (const [key, color] of Object.entries(palette)) node.style.setProperty("--" + key, color);
}

// Сами кнопки остаются на месте: показ, таймер мыши и обработчики принадлежат плееру.
export function cornerKeys(doc, pc) {
  const keys = [
    ["again2", "R", "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h2v2h-2zM19 14h2v3M14 20h3M20 20h1"],
    ["full", "F", "M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6"],
  ];
  for (const [id, key, path] of keys) {
    const button = doc.getElementById(id);
    const name = button.textContent.replace(/ \([RF]\)$/, "");
    button.title = pc ? name + " (" + key + ")" : name;
    button.setAttribute("aria-label", name);
    if (pc) button.setAttribute("aria-keyshortcuts", key);
    button.classList.add("corner-key");
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg><kbd aria-hidden="true">${pc ? key : ""}</kbd>`;
  }
}

// Эфир поверх мобильного пульта: загрузка, запуск и плеер.
export function airOverlay(doc, shot) {
  doc.documentElement.dataset.shot = shot;
  doc.documentElement.dataset.skin = "chrome";
  for (const layer of doc.querySelectorAll("#air, #off.connecting")) paint(layer, palettes.chrome);
  return styles(doc, ["chrome-overlay"]);
}

// Графика канала в документах предпросмотра, без изменения исходных страниц эфира.
export async function skin(doc, shot, theme) {
  doc.documentElement.dataset.shot = shot;
  doc.documentElement.dataset.skin = theme;
  const sheets = ["signal", "broadcast", "station", "shows"];
  if (shot === "G1") sheets.push("talk");
  if (shot.startsWith("R")) sheets.push("series");
  if (palettes[theme]) {
    paint(doc.documentElement, palettes[theme]);
    sheets.push("remix", "chrome-interface");
    if (shot.startsWith("G")) sheets.push("chrome-games");
    if (/^[RZ]/.test(shot)) sheets.push("chrome-shows");
  }
  await styles(doc, sheets);
  if (palettes[theme] && shot === "A6") {
    const backing = doc.getElementById("still");
    const image = doc.defaultView.getComputedStyle(backing).backgroundImage;
    backing.style.backgroundImage = recolor(image, palettes[theme]);
  }
  // Используем то же местное время, что и на циферблате «Классики».
  const clock = doc.getElementById("cl");
  const face = doc.createElement("div");
  face.className = "dial";
  clock.before(face);
  doc.dispatchEvent(new Event("clockboard"));
}

// Лента из восьми рисунков. Двигаем её целиком внутри строки с overflow:hidden.
// На остановке остаётся первый кадр — столбики сложены ёлочкой.
function meter(bars, star) {
  const tree = [7, 14, 21, 14, 7];
  const frames = [
    tree,
    tree,
    [17, 25, 12, 8, 14],
    [9, 14, 23, 19, 25],
    [23, 10, 17, 26, 13],
    [14, 18, 8, 14, 22],
    [8, 16, 25, 19, 10],
    tree,
  ];
  const art = frames
    .map((heights, n) => {
      const d = heights.map((h, i) => `M${3 + i * 7} 33v-${h}h5v${h}z`).join("");
      const tip =
        heights === tree
          ? `<path fill="${star}" d="M19.5 0l2 4 5 .5-3.5 3.2 1 4.5-4.5-2.2-4.5 2.2 1-4.5-3.5-3.2 5-.5zM17 34h5v3h-5z"/>`
          : "";
      return `<g transform="translate(0 ${n * 40})"><path d="${d}"/>${tip}</g>`;
    })
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 39 320" preserveAspectRatio="none" fill="${bars}">${art}</svg>`;
  return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
}

// Проверяем реальную высоту набора после загрузки шрифтов и при правке текста.
// Вертикальные отступы меньше половины строки. Движение титра на замер не влияет.
export function fitTrack(doc) {
  const plate = doc.querySelector("[data-shot] #now.show");
  if (!plate) return;
  plate.classList.remove("compact");
  for (const line of plate.querySelectorAll("b, i")) {
    const height = parseFloat(doc.defaultView.getComputedStyle(line).lineHeight);
    if (line.offsetHeight > 2.5 * height) {
      plate.classList.add("compact");
      break;
    }
  }
}

export function printMark(doc, layers) {
  const label = doc.querySelector("#now.show > div");
  if (!label || label.querySelector(".scratch")) return;
  const theme = doc.documentElement.dataset.skin;
  const vars = doc.defaultView.getComputedStyle(doc.documentElement);
  const lime = vars.getPropertyValue("--lime").trim();
  const pink = vars.getPropertyValue("--pink").trim();
  // Готовим ленты обоих цветов один раз. При смене подписи их выбирает CSS.
  label.style.setProperty("--playing", meter(pink, lime));
  label.style.setProperty("--up-next", meter(lime, pink));
  if (doc.querySelector("#tv").dataset.m !== "clip") return;
  label.insertAdjacentHTML(
    "beforeend",
    `<svg class="powder" viewBox="0 0 170 34" aria-hidden="true">
    <path d="M3 28Q5 20 25 20Q35 11 54 16Q70 5 88 11Q109 0 126 12Q158 6 165 23Q162 34 150 29L137 27Q129 38 116 29L90 27Q77 34 69 28Z" fill="#51eee0" stroke="#101015" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M3 26Q8 17 24 18Q38 7 52 13Q69 1 88 9Q111-3 127 9Q159 2 165 21Q165 29 155 26Q129 18 123 26Q118 31 111 25Q101 21 86 23L73 27 68 23Z" fill="#fff9e9"/>
    <path d="m49 4 2 7 7 2-7 1-2 8-2-8-7-2 7-1zM136 12l1 4 4 1-4 1-1 4-1-4-4-1 4-1z" fill="#51eee0"/>
  </svg>`,
  );
  layers.push(["Снег на титре", label.lastElementChild]);
  label.insertAdjacentHTML("beforeend", theme === "chrome" ? chromeBauble : bauble);
  layers.push(["Ёлочный шар", label.lastElementChild]);
}
