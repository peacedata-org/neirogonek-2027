// S6. Газоразрядный отсчёт. Нити рисуем один раз, свечение — слои краски без SVG-фильтров.
const wires = [
  "M0-29C23-29 23 29 0 29S-23-29 0-29Z",
  "M-12-17 1-29V29",
  "M-16-15C-15-35 16-34 16-15Q16-5 5 5L-16 28H16",
  "M-15-28H14L-5-3C21-8 23 29 0 29Q-12 29-16 17",
  "M10 29V-29L-17 12H18",
  "M15-28H-12L-15-1C-5-12 17-8 17 11C17 32-10 35-16 18",
  "M11-29Q-15-9-16 11A16 17 0 1 0-15 6",
  "M-16-28H17L-8 29",
  "M0-1C-22-9-18-29 0-29S22-9 0-1C-24 7-21 29 0 29S24 7 0-1Z",
  "M-11 29Q15 9 16-11A16 17 0 1 0 15-6",
];
const strokes = [
  [15, "#ec2204", 0.18],
  [9, "#ff3806", 0.38],
  [5.5, "#ff6017", 1],
  [2.7, "#ffedb9", 1],
];
const bulbs = wires
  .map(
    (d, k) =>
      `<g id="filament-${k}">${strokes
        .map(([s, color, a]) => `<path d="${d}" stroke="${color}" stroke-width="${s}" opacity="${a}"/>`)
        .join("")}</g>`,
  )
  .join("");
const plate = `
<defs>
  <radialGradient id="tube-glow">
    <stop stop-color="#843014"/><stop offset=".7" stop-color="#4c1a0b"/><stop offset="1" stop-color="#1b1515"/>
  </radialGradient>
  <linearGradient id="tube-glass">
    <stop stop-color="#ffebce" stop-opacity=".25"/><stop offset=".13" stop-color="#fff" stop-opacity=".04"/>
    <stop offset=".7" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#ffce96" stop-opacity=".19"/>
  </linearGradient>
  <pattern id="tube-grid" width="8" height="14" patternUnits="userSpaceOnUse">
    <path d="M0 0h4l4 2.4V7l-4 2.4H0L-4 7V2.4ZM4 9.4V14" fill="none" stroke="#fdab61" stroke-width=".7" opacity=".22"/>
  </pattern>
  <g id="tube-globe">
    <rect x="-26" y="-44" width="52" height="86" rx="20" fill="url(#tube-glow)" stroke="#916450" stroke-width="1.5"/>
    <rect x="-25" y="-43" width="50" height="85" rx="19" fill="url(#tube-grid)"/>
    <rect x="-25" y="-43" width="50" height="85" rx="19" fill="url(#tube-glass)"/>
    <path d="M-19-24Q-17-37-4-38" fill="none" stroke="#ffe2cb" stroke-linecap="round" stroke-width="3" opacity=".48"/>
    <path d="M-19 39H19M-16 44H16" stroke="#74615a" stroke-width="3"/>
  </g>
  ${bulbs}
</defs>
<circle r="151" fill="#130f14" stroke="#171617" stroke-width="4"/>
<circle r="144" fill="#20191a" stroke="#90786a" stroke-width="4"/>
<circle r="135" fill="#140f10" stroke="#47352e" stroke-width="2"/>
<path d="M-68-79H68M-80 25H80" stroke="#765447" stroke-width="1.6"/>
<g fill="#f3d9b8" font-weight="700" text-anchor="middle" stroke-linejoin="round" stroke-linecap="round"></g>`;

export function tubeDial(parent) {
  parent.innerHTML = plate;
  const panel = parent.lastElementChild;
  let shape = "";
  let filaments;
  return ([title, value, detail]) => {
    const digits = (value + detail).replace(/\D/g, "");
    const layout = [title, value, detail].join(" ").replace(/\d/g, "#");
    if (shape !== layout) {
      shape = layout;
      const label = (x, y, size, text) => `<text x="${x}" y="${y}" font-size="${size}">${text}</text>`;
      const row = (n, x, y, s) =>
        Array.from(
          { length: n },
          (_, i) =>
            `<g transform="translate(${x + (i - (n - 1) / 2) * s * 59} ${y}) scale(${s})">
          <use href="#tube-globe"/><use class="wire" fill="none"/>
        </g>`,
        ).join("");
      const top = value.split(" ");
      let html = label(0, -89, 19, title);
      if (value.includes(":")) {
        const [left, right] = value.split(":");
        html += row(left.length, -10 - 26 * left.length, -24, 0.87) + row(right.length, 62, -24, 0.87);
        html += '<g fill="#ff9b50"><circle cy="-34" r="4"/><circle cy="-12" r="4"/></g>';
      } else {
        const scale = top[1] ? 0.98 : 0.9;
        html += row(top[0].length, top[1] ? -22 : 0, -25, scale);
        if (top[1]) html += label(top[0].length * scale * 29.5 + 2, 5, 23, top[1]);
      }
      const parts = detail.split(" ");
      if (parts.length === 4) {
        html += row(parts[0].length, -45, 61, 0.68) + row(parts[2].length, 45, 61, 0.68);
        html += label(-45, 110, 17, "Ч") + label(45, 110, 17, "МИН");
      } else if (parts.length === 2) {
        html += row(parts[0].length, -24, 69, 0.77) + label(parts[0].length * 23 + 4, 87, 22, "мин");
      } else html += label(0, 79, 32, detail);
      panel.innerHTML = html;
      filaments = panel.querySelectorAll(".wire");
    }
    filaments.forEach((wire, i) => {
      const href = "#filament-" + digits[i];
      if (wire.getAttribute("href") !== href) wire.setAttribute("href", href);
    });
  };
}
