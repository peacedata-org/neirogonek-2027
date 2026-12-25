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
  /** То же, что format, если числа целые: половинных делений не будет */
  whole?: (x: number) => string;
  /** Предел пунктиром */
  limit?: { name: string; value: number };
  /** Последний столбик ещё набирается: сутки или час не кончились */
  open?: boolean;
  /** Эти столбики посчитаны примерно: светлее, и в подсказке одно слово */
  rough?: boolean[];
  /** Верх оси, если он известен заранее: 1 для долей */
  top?: number;
  /** Нажали на столбик или на Enter, когда он выбран стрелками */
  pick?: (i: number) => void;
};

const NS = "http://www.w3.org/2000/svg";
const [TALL, FOOT, HEAD] = [196, 24, 20];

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
  private gutter = 0;
  /** Последний столбик, который уже наступил: дальше пустое место до конца суток */
  private till = () => (this.plot?.series[0]?.values.length ?? 1) - 1;

  constructor() {
    this.box.tabIndex = 0;
    this.box.setAttribute("role", "img");
    this.tip.hidden = true;
    this.root.append(this.legend, this.box, make("div", "aloud", "", this.table));
    new ResizeObserver(() => {
      if (this.box.clientWidth === this.wide) return;
      this.wide = this.box.clientWidth;
      this.draw();
    }).observe(this.box);
    const under = (e: MouseEvent) => {
      const { left, width } = this.box.getBoundingClientRect();
      const n = this.plot?.names.length ?? 0;
      return Math.floor(((e.clientX - left - this.gutter) / (width - this.gutter)) * n);
    };
    const point = (e: PointerEvent) => this.show(Math.max(0, Math.min(this.till(), under(e))));
    const pick = (i: number | null) => {
      if (i === null || i < 0 || i > this.till() || !this.plot?.pick) return;
      this.show(null); // подсказка была про эти сутки, а на графике сейчас станут часы
      this.plot.pick(i);
    };
    this.box.onclick = (e) => pick(under(e));
    this.box.onpointermove = this.box.onpointerdown = point;
    this.box.onpointerleave = this.box.onblur = () => this.show(null);
    this.box.onfocus = () => this.box.matches(":focus-visible") && this.show(this.till());
    this.box.onkeydown = (e) => {
      const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (e.key === "Enter") pick(this.at);
      if (!d || !this.plot) return;
      e.preventDefault();
      this.show(Math.max(0, Math.min(this.till(), (this.at ?? this.till() + 1) + d)));
    };
  }

  set(plot: Plot) {
    const print = JSON.stringify(plot);
    if (print === this.print) return;
    this.print = print;
    this.plot = plot;
    this.box.classList.toggle("pick", !!plot.pick);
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
    const till = this.till();
    const max = Math.max(0, ...p.series.flatMap((s) => s.values.map((v) => v ?? 0)));
    this.box.setAttribute("aria-label", `${p.about}${p.pick ? ". Стрелки выбирают сутки, Enter открывает" : ""}`);
    // Предел далеко: ось по данным, а о пределе говорит подпись
    const cap = p.limit && max > p.limit.value * 0.4 ? p.limit.value : 0;
    const top = p.top ?? nice(Math.max(max, cap));
    const h = TALL - FOOT - HEAD;
    const y = (v: number) => HEAD + h - (Math.min(v, top) / top) * h;
    // Деление подписываем, только если подпись точная: у единицы половины нет
    const marks = [0, 0.5, 1].filter(
      (k) => !k || (max && (k === 1 || (p.format(top / 2) !== p.format(top) && (p.format !== p.whole || top > 1)))),
    );
    const names = marks.map((k) => (k ? p.format(top * k) : "0"));
    const left = (this.gutter = Math.max(...names.map((x) => x.length)) * 7 + 10);
    const band = (w - left) / n;
    const x = (i: number) => left + (i + 0.5) * band;
    const art = svg("svg", { viewBox: `0 0 ${w} ${TALL}`, width: w, height: TALL, "aria-hidden": "true" });
    marks.forEach((k, i) => {
      const v = y(top * k);
      art.append(
        svg("line", { class: k ? "grid" : "axis", x1: left, x2: w, y1: v, y2: v }),
        svg("text", { class: "tick", x: left - 8, y: v + 4, "text-anchor": "end" }, names[i]),
      );
    });
    // Подписи снизу: столько, сколько помещается, считаем от последней
    const wideTick = Math.max(...p.ticks.map((t) => t.length)) > 3 ? 64 : 34;
    const each = Math.ceil(wideTick / band);
    p.ticks.forEach((t, i) => {
      if ((p.ticks.length - 1 - i) % each) return;
      const half = t.length * 3.6;
      const at = Math.max(half, Math.min(w - half, x(i)));
      art.append(svg("text", { class: "tick", x: at, y: TALL - 6, "text-anchor": "middle" }, t));
    });
    if (!max)
      art.append(
        svg(
          "text",
          { class: "tick quiet", x: left + (w - left) / 2, y: HEAD + h / 2, "text-anchor": "middle" },
          p.open ? "Пока пусто" : "Пусто",
        ),
      );
    const lit = this.at !== null && this.at <= till ? this.at : null;
    if (lit !== null)
      art.append(
        p.kind === "bars"
          ? svg("rect", { class: "lit", x: x(lit) - band / 2, y: HEAD, width: band, height: h })
          : svg("line", { class: "cross", x1: x(lit), x2: x(lit), y1: HEAD, y2: HEAD + h }),
      );
    if (cap) art.append(svg("line", { class: "limit", x1: left, x2: w, y1: y(cap), y2: y(cap) }));
    const label = (v: number, i: number) => {
      const t = p.format(v);
      const half = t.length * 3.8;
      art.append(
        svg(
          "text",
          {
            class: "tick over",
            x: Math.max(left + half, Math.min(w - half, x(i))),
            y: y(v) - 8,
            "text-anchor": "middle",
          },
          t,
        ),
      );
    };
    if (p.kind === "bars") {
      const k = p.series.length;
      const one = Math.max(1.5, Math.min(24, (band * 0.72 - 2 * (k - 1)) / k));
      p.series.forEach((s, j) =>
        s.values.forEach((v, i) => {
          if (!v) return;
          const from = x(i) - (one * k + 2 * (k - 1)) / 2 + j * (one + 2);
          const [up, r] = [y(v), Math.min(4, one / 2, HEAD + h - y(v))];
          const d = `M${from} ${HEAD + h}V${up + r}q0 ${-r} ${r} ${-r}h${one - 2 * r}q${r} 0 ${r} ${r}V${HEAD + h}z`;
          const bar = svg("path", { d, class: p.open && i === till ? "bar-open" : p.rough?.[i] ? "bar-rough" : "" });
          bar.style.fill = s.color;
          art.append(bar);
        }),
      );
      // Подпись одна, у самого высокого столбика: остальное скажут ось и подсказка
      const tall = p.series.map((s) => s.values.indexOf(max)).find((i) => i >= 0);
      if (max && tall !== undefined) label(max, tall);
    } else {
      const ends: number[] = [];
      for (const s of p.series) {
        // Последний кусок пунктиром: час или сутки ещё не кончились
        const part = (from: number, to: number) => {
          let d = "";
          for (let i = from; i <= to; i++) {
            const v = s.values[i] ?? null;
            if (v !== null)
              d += `${i > from && (s.values[i - 1] ?? null) !== null ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
          }
          return d;
        };
        const solid = part(0, p.open ? till - 1 : till);
        if (p.series.length === 1 && s.values.every((v, i) => v !== null || i > till) && till > 1) {
          const wash = svg("path", { class: "wash", d: `${part(0, till)}V${HEAD + h}H${x(0)}z` });
          wash.style.fill = s.color;
          art.append(wash);
        }
        for (const [d, name] of [
          [solid, "line"],
          [p.open && till > 0 ? part(till - 1, till) : "", "line going"],
        ] as const) {
          if (!d) continue;
          const line = svg("path", { class: name, d });
          line.style.stroke = s.color;
          art.append(line);
        }
        // Одинокая точка между пропусками линией не видна, последняя помечена всегда
        s.values.forEach((v, i) => {
          const last = s.values.slice(i + 1).every((t) => t === null);
          const alone = (s.values[i - 1] ?? null) === null && (s.values[i + 1] ?? null) === null;
          if (v === null || !(last || alone || i === lit)) return;
          const dot = svg("circle", { class: "dot", cx: x(i), cy: y(v), r: 4 });
          dot.style.fill = s.color;
          art.append(dot);
          // Концы рядом: подписи слиплись бы, вторую скажет подсказка
          if (last && max && ends.every((e) => Math.abs(e - y(v)) > 18)) {
            ends.push(y(v));
            label(v, i);
          }
        });
      }
    }
    if (cap)
      art.append(
        svg(
          "text",
          { class: "tick over", x: w, y: y(cap) - 5, "text-anchor": "end" },
          `${p.limit!.name} ${p.format(cap)}`,
        ),
      );
    this.box.replaceChildren(art, this.tip);

    this.legend.hidden = p.series.length < 2;
    this.legend.replaceChildren(...p.series.map((s) => key(s, p.kind === "bars" ? "swatch" : "stroke")));

    this.tip.hidden = lit === null;
    if (lit !== null) {
      const i = lit;
      const say = (v: number | null | undefined) => (v === null || v === undefined ? "нет данных" : p.format(v));
      this.tip.replaceChildren(
        make("p", "", `${p.names[i]!}${p.rough?.[i] ? ", примерно" : ""}${p.open && i === till ? ", ещё идёт" : ""}`),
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
        .slice(0, till + 1)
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
    const dot = svg("circle", { class: "dot", cx: x(values.length - 1), cy: y(values[values.length - 1]!), r: 4 });
    dot.style.fill = color;
    art.append(line, dot);
  }
  return art;
}
