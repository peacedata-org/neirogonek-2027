// Цвета эфира и перебивок. У «Нулевых» по-прежнему свои исходные значения в signal.css.
export const palettes = {
  chrome: {
    ink: "#100f15",
    paper: "#ffffff",
    lime: "#f8fa00",
    pink: "#f237f0",
    aqua: "#d4dae4",
    violet: "#31303d",
  },
};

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
