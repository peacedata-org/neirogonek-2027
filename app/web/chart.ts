/** Графики страницы хозяина: свой SVG, одна ось, подсказка под пальцем и с клавиатуры, та же таблица текстом. */
export type Series = { name: string; color: string; values: (number | null)[] };
export type Plot = {
  /** Что нарисовано, для чтения вслух */
  about: string;
  kind: "bars" | "lines";
  /** Подписи по оси и полные, для подсказки */
  ticks: string[];
  names: string[];
  series: Series[];
  format: (x: number) => string;
  /** Предел пунктиром */
  limit?: { name: string; value: number };
  /** Верх оси, если он известен заранее: 1 для долей */
  top?: number;
};

const NS = "http://www.w3.org/2000/svg";
const [TALL, FOOT, HEAD] = [168, 22, 14];

function svg(tag: string, set: Record<string, string | number>, text = "") {
  const e = document.createElementNS(NS, tag);
  for (const k in set) e.setAttribute(k, String(set[k]));
  if (text) e.textContent = text;
  return e;
}
export function make(tag: string, name = "", text = "", ...inside: (Node | string)[]) {
  const e = document.createElement(tag);
  if (name) e.className = name;
  if (text) e.textContent = text;
  e.append(...inside);
  return e;
}
/** Круглый верх оси: 1, 2, 5, 10, 20… */
export function nice(max: number) {
  if (!(max > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 5, 10].map((x) => x * p).find((x) => x >= max * 0.999)!;
}

export class Chart {
  readonly root = make("figure", "chart");
  private legend = make("figcaption", "legend");
  private box = make("div", "plot");
  private tip = make("div", "tip");
  private table = make("table");
  private plot: Plot | null = null;
  private at: number | null = null;
  private wide = 0;
  private print = "";

  constructor() {
    const more = make("details", "", "", make("summary", "", "Таблица"), make("div", "scroll", "", this.table));
    this.box.tabIndex = 0;
    this.box.setAttribute("role", "img");
    this.tip.hidden = true;
    this.root.append(this.legend, this.box, more);
    new ResizeObserver(() => {
      if (this.box.clientWidth === this.wide) return;
      this.wide = this.box.clientWidth;
      this.draw();
    }).observe(this.box);
    const point = (e: PointerEvent) => {
      const { left, width } = this.box.getBoundingClientRect();
      const n = this.plot?.names.length ?? 0;
      this.show(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - left) / width) * n))));
    };
    this.box.onpointermove = this.box.onpointerdown = point;
    this.box.onpointerleave = this.box.onblur = () => this.show(null);
    this.box.onfocus = () => this.box.matches(":focus-visible") && this.show((this.plot?.names.length ?? 1) - 1);
    this.box.onkeydown = (e) => {
      const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!d || !this.plot) return;
      e.preventDefault();
      const n = this.plot.names.length;
      this.show(Math.max(0, Math.min(n - 1, (this.at ?? n) + d)));
    };
  }

  set(plot: Plot) {
    const print = JSON.stringify(plot);
    if (print === this.print) return;
    this.print = print;
    this.plot = plot;
    this.draw();
  }
  private show(at: number | null) {
    if (at === this.at) return;
    this.at = at;
    this.draw();
  }

  private draw() {
    const p = this.plot;
    const w = (this.wide = this.box.clientWidth);
    if (!p || !w) return;
    const n = p.names.length;
    const max = Math.max(0, ...p.series.flatMap((s) => s.values.map((v) => v ?? 0)));
    // Предел далеко: ось по данным, а о пределе говорит подпись
    const cap = p.limit && max > p.limit.value * 0.4 ? p.limit.value : 0;
    const top = p.top ?? nice(Math.max(max, cap));
    const h = TALL - FOOT - HEAD;
    const y = (v: number) => HEAD + h - (Math.min(v, top) / top) * h;
    const band = w / n;
    const x = (i: number) => (i + 0.5) * band;
    const art = svg("svg", { viewBox: `0 0 ${w} ${TALL}`, width: w, height: TALL, "aria-hidden": "true" });
    for (const k of [0, 0.5, 1]) {
      const v = top * k;
      art.append(svg("line", { class: k ? "grid" : "axis", x1: 0, x2: w, y1: y(v), y2: y(v) }));
    }
    // Подписи снизу: столько, сколько помещается
    const each = Math.ceil(n / Math.max(1, Math.floor(w / (p.ticks[n - 1]!.length > 3 ? 74 : 44))));
    p.ticks.forEach((t, i) => {
      if (i % each) return;
      const edge = i === 0 && band < 56;
      art.append(
        svg("text", { class: "tick", x: edge ? 0 : x(i), y: TALL - 6, "text-anchor": edge ? "start" : "middle" }, t),
      );
    });
    if (this.at !== null) art.append(svg("rect", { class: "lit", x: this.at * band, y: HEAD, width: band, height: h }));
    if (p.kind === "bars") {
      const k = p.series.length;
      const one = Math.max(1.5, Math.min(24, (band * 0.72 - 2 * (k - 1)) / k));
      p.series.forEach((s, j) =>
        s.values.forEach((v, i) => {
          if (!v) return;
          const left = x(i) - (one * k + 2 * (k - 1)) / 2 + j * (one + 2);
          const [up, r] = [y(v), Math.min(4, one / 2, HEAD + h - y(v))];
          const d = `M${left} ${HEAD + h}V${up + r}q0 ${-r} ${r} ${-r}h${one - 2 * r}q${r} 0 ${r} ${r}V${HEAD + h}z`;
          const bar = svg("path", { d });
          bar.style.fill = s.color;
          art.append(bar);
        }),
      );
    } else
      for (const s of p.series) {
        let d = "";
        s.values.forEach((v, i) => {
          if (v === null) return;
          d += `${i && s.values[i - 1] !== null ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
        });
        const line = svg("path", { class: "line", d });
        line.style.stroke = s.color;
        art.append(line);
        // Одинокая точка между пропусками линией не видна, последняя помечена всегда
        s.values.forEach((v, i) => {
          const last = s.values.slice(i + 1).every((t) => t === null);
          const alone = (s.values[i - 1] ?? null) === null && (s.values[i + 1] ?? null) === null;
          if (v === null || !(last || alone || i === this.at)) return;
          const dot = svg("circle", { class: "dot", cx: x(i), cy: y(v), r: 4 });
          dot.style.fill = s.color;
          art.append(dot);
        });
      }
    if (cap) art.append(svg("line", { class: "limit", x1: 0, x2: w, y1: y(cap), y2: y(cap) }));
    // Подписи оси лежат поверх данных с обводкой цвета карточки
    for (const k of [0.5, 1]) {
      const v = top * k;
      if (k === 0.5 && p.format(v) === p.format(top)) continue;
      art.append(svg("text", { class: "tick over", x: 0, y: y(v) - 3 }, p.format(v)));
    }
    if (cap)
      art.append(
        svg(
          "text",
          { class: "tick over", x: w, y: y(cap) - 3, "text-anchor": "end" },
          `${p.limit!.name} ${p.format(cap)}`,
        ),
      );
    this.box.replaceChildren(art, this.tip);
    this.box.setAttribute("aria-label", p.about);

    this.legend.hidden = p.series.length < 2;
    this.legend.replaceChildren(...p.series.map((s) => key(s, p.kind === "bars" ? "swatch" : "stroke")));

    this.tip.hidden = this.at === null || this.at >= n;
    if (this.at !== null && this.at < n) {
      const i = this.at;
      const say = (v: number | null | undefined) => (v === null || v === undefined ? "нет данных" : p.format(v));
      this.tip.replaceChildren(
        make("p", "", p.names[i]),
        ...p.series.map((s) => {
          const row = key(s, "stroke");
          row.prepend(make("b", "", say(s.values[i])));
          row.prepend(row.querySelector("i")!);
          return row;
        }),
        ...(p.limit ? [make("span", "", "", make("b", "", p.format(p.limit.value)), p.limit.name)] : []),
      );
      const wideTip = this.tip.offsetWidth;
      this.tip.style.left = `${Math.max(0, Math.min(w - wideTip, x(i) + (x(i) > w / 2 ? -wideTip - 10 : 10)))}px`;
    }
    this.table.replaceChildren(
      make("tr", "", "", make("th", "", "Когда"), ...p.series.map((s) => make("th", "", s.name))),
      ...p.names
        .map((name, i) =>
          make(
            "tr",
            "",
            "",
            make("td", "", name),
            ...p.series.map((s) => make("td", "", s.values[i] === null ? "нет данных" : p.format(s.values[i]!))),
          ),
        )
        .reverse(),
    );
  }
}
function key(s: Series, mark: string) {
  const i = make("i", mark);
  i.style.background = s.color;
  return make("span", "", "", i, s.name);
}

/** Строка с полоской: имя, доля от самой большой, число */
export function rows(list: { name: string; part: number; value: string; note?: string }[]) {
  return make(
    "ul",
    "rows",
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
