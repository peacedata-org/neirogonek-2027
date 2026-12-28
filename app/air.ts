import { palettes } from "./web/air/palette.ts";

const palette = Object.entries(palettes.chrome)
  .map(([k, v]) => "--" + k + ":" + v)
  .join(";");

// Поля с рамкой внутри исходных кадров 1280×720. Пара «загадка / ответ»
// получает один и тот же кадр без повторного сжатия и замеров на телевизоре.
const borders: Record<string, [number, number]> = {
  21: [336, 18],
  22: [201, 18],
  25: [135, 18],
  33: [18, 18],
  71: [411, 18],
  104: [358, 18],
  202: [117, 18],
  208: [18, 73],
  209: [89, 18],
  211: [18, 54],
  212: [18, 97],
  213: [47, 18],
  214: [145, 18],
  215: [18, 90],
  219: [54, 18],
  220: [23, 18],
  221: [18, 53],
  222: [18, 131],
  225: [74, 18],
  228: [18, 18],
  308: [131, 0],
  318: [160, 0],
  354: [394, 0],
  372: [155, 0],
};
const framing = Object.entries(borders)
  .map(([id, [x, y]]) => {
    const scale = Math.min(720 / (720 - 2 * y), ((58 / 49.78) * 1280) / (1280 - 2 * x));
    return `#pic[src$="frame${id}.webp"],#pic[src$="scene${id}.webp"]{
    --mat-x:${x / 12.8}%;--mat-y:${y / 7.2}%;--zoom:${scale.toFixed(4)}
  }`;
  })
  .join("\n");

/** Цвета редактора и размеры кадров раскрываем до обработки CSS, а не в браузере телевизора. */
export function airCss(code: string, id: string) {
  if (id.endsWith("/air/screen.css")) return code + framing + `\n:root[data-skin="chrome"]{${palette}}`;
  if (id.endsWith("/air/chrome-overlay.css")) return code + `\n#air,#off.connecting{${palette}}`;
}
