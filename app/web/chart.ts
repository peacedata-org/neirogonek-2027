/** Мелочи страницы хозяина: полоски и маленькая линия в «Ссылках». Большие графики рисует graph.ts */
const NS = "http://www.w3.org/2000/svg";

function svg(tag: string, set: Record<string, string | number>) {
  const e = document.createElementNS(NS, tag);
  for (const k in set) e.setAttribute(k, String(set[k]));
  return e;
}
export function make(tag: string, name = "", text = "", ...inside: (Node | string)[]) {
  const e = document.createElement(tag);
  if (name) e.className = name;
  if (text) e.textContent = text;
  e.append(...inside);
  return e;
}
/** Строка с полоской: имя, доля от самой большой, число */
export type Line = { name: string; part: number; value: string; note?: string };
export function rows(list: Line[], name = "") {
  return make(
    "ul",
    `rows ${name}`.trim(),
    "",
    ...list.map((x) => {
      const bar = make("i");
      bar.style.width = `${Math.max(x.part > 0 ? 1 : 0, Math.min(1, x.part) * 100)}%`;
      const li = make("li", "", "", make("span", "name", x.name), make("b", "", x.value), make("div", "bar", "", bar));
      if (x.note) li.append(make("small", "", x.note));
      return li;
    }),
  );
}

/** Маленькая линия в строке списка. Числа показывает подсказка, её вешает хозяин списка */
export function spark(values: number[], color: string) {
  const [w, h] = [120, 32];
  const max = Math.max(...values);
  const x = (i: number) => 4 + (i * (w - 8)) / Math.max(1, values.length - 1);
  const y = (v: number) => h - 4 - (max ? (v / max) * (h - 10) : 0);
  const art = svg("svg", { class: "spark", viewBox: `0 0 ${w} ${h}`, "aria-hidden": "true" });
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  if (max) {
    const wash = svg("path", { class: "wash", d: `${d}V${h - 4}H4z` });
    wash.style.fill = color;
    art.append(wash);
  } else art.append(svg("line", { class: "axis", x1: 4, x2: w - 4, y1: h - 4, y2: h - 4 }));
  if (max) {
    const line = svg("path", { class: "line", d });
    line.style.stroke = color;
    art.append(line);
    // Первые сутки: из одного числа линии не выходит, ставим точку
    if (values.length === 1) {
      const dot = svg("circle", { cx: x(0), cy: y(max), r: 3 });
      dot.style.fill = color;
      art.append(dot);
    }
  }
  return art;
}
