import { palettes } from "./palette.js";
export { palettes };

export function themeOf(key) {
  return key.split(":")[2] || "classic";
}

// SVG в data URL не наследуют переменные CSS кадра.
export function recolor(source, palette) {
  if (!palette) return source;
  const keys = {
    101015: "ink",
    fff9e9: "paper",
    e2ff39: "lime",
    ff4488: "pink",
    "51eee0": "aqua",
    "653aea": "violet",
    "42384e": "violet",
  };
  return source.replace(/(#|%23)([\da-f]{6})/gi, (original, prefix, hex) => {
    const color = palette[keys[hex.toLowerCase()]];
    return color ? prefix + color.slice(1) : original;
  });
}
