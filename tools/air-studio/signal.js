export { cornerKeys, printMark, fitTrack } from "./marks.js";
import { palettes, recolor } from "./palettes.js";

function styles(doc, sheets) {
  return Promise.all(
    sheets.map(
      (name) =>
        new Promise((resolve, reject) => {
          const link = doc.createElement("link");
          link.rel = "stylesheet";
          const sample = ["promo", "series-preview", "talk"].includes(name);
          link.href = (sample ? "/" : "/web/air/") + name + ".css";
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
  if (shot === "A5") sheets.push("promo");
  if (shot.startsWith("R")) sheets.push("series", "series-preview");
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
