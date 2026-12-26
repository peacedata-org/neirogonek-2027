/** Один вид у всех графиков страницы хозяина. Рисует Lightweight Charts от TradingView, здесь её единственная обёртка:
 *  цвета, шрифт, шкала справа, числа сверху под указателем, стрелки с клавиатуры и та же таблица текстом. */
import {
  AreaSeries,
  createChart,
  type CustomData,
  customSeriesDefaultOptions,
  type CustomSeriesOptions,
  type DeepPartial,
  type IChartApi,
  type ICustomSeriesPaneRenderer,
  type ICustomSeriesPaneView,
  type IPriceLine,
  type ISeriesApi,
  LineSeries,
  LineStyle,
  type PaneRendererCustomData,
  type SeriesType,
  type Time,
  type UTCTimestamp,
  type WhitespaceData,
} from "lightweight-charts";
import { DAY, HOUR } from "../day.ts";
import { make } from "./chart.ts";

export type Row = {
  name: string;
  /** Имя цвета со страницы: --s1 */
  color: string;
  kind: "area" | "line" | "bar";
  /** 1: отдельная часть снизу со своей шкалой */
  pane?: 0 | 1;
  values: (number | null)[];
};
export type Plot = {
  /** Что нарисовано, для чтения вслух */
  about: string;
  /** Начала делений, подряд и без пропусков: где сервер молчал, там в values пусто */
  starts: number[];
  step: number;
  /** Полные подписи делений. Нет: время из starts */
  names?: string[];
  rows: Row[];
  format: (x: number) => string;
  /** Числа целые: дробных делений на шкале не будет */
  whole?: boolean;
  /** Верх шкалы, если он известен заранее: 1 для долей */
  top?: number;
  /** Предел пунктиром */
  limit?: { name: string; value: number };
  /** Последнее наступившее деление, дальше пустое место до конца суток. Нет: последнее */
  till?: number;
  /** Оно ещё набирается */
  open?: boolean;
  /** Эти столбики посчитаны примерно: светлее, и сверху одно слово */
  rough?: boolean[];
  /** Нажали на столбик или на Enter, когда он выбран стрелками */
  pick?: (i: number) => void;
};

/** Библиотека пишет время по Гринвичу, а мы живём по Москве: сдвигаем сами */
const MOSCOW = 3 * HOUR;
const NONE = "transparent";
/** Сколько строк в таблице для чтения вслух */
const ALOUD = 48;
const DATE = { day: "numeric", month: "short" } as const;
const CLOCK = { hour: "2-digit", minute: "2-digit" } as const;
const stamp = (at: number) => ((at + MOSCOW) / 1000) as UTCTimestamp;
/** Время обратно, как его видит хозяин: «26 дек., 21:15», у суток только дата */
const words = (time: Time, how: Intl.DateTimeFormatOptions) =>
  new Date((time as number) * 1000).toLocaleString("ru", { timeZone: "UTC", ...how });
const color = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Столбики: один или несколько рядом. Своих таких в библиотеке нет, зато она даёт нарисовать */
type Bar = CustomData<Time> & { values: (number | null)[]; pale: number };
type BarOptions = CustomSeriesOptions & { colors: string[] };
class Bars implements ICustomSeriesPaneView<Time, Bar, BarOptions> {
  private data: PaneRendererCustomData<Time, Bar> | null = null;
  private colors: string[] = [];
  update(data: PaneRendererCustomData<Time, Bar>, options: BarOptions) {
    this.data = data;
    this.colors = options.colors;
  }
  priceValueBuilder = (x: Bar) => [0, Math.max(0, ...x.values.map((v) => v ?? 0))];
  isWhitespace = (x: Bar | WhitespaceData<Time>): x is WhitespaceData<Time> => !("values" in x);
  defaultOptions = (): BarOptions => ({ ...customSeriesDefaultOptions, colors: [] });
  renderer = (): ICustomSeriesPaneRenderer => ({
    draw: (target, y) =>
      target.useBitmapCoordinateSpace(({ context, horizontalPixelRatio: h, verticalPixelRatio: v }) => {
        const { data, colors } = this;
        const floor = y(0);
        if (!data?.visibleRange || floor === null) return;
        const k = colors.length;
        const all = Math.min(data.barSpacing * 0.76, k * 28) * h;
        const gap = k > 1 && all > k * 4 ? Math.round(h) : 0;
        const one = Math.max(1, Math.floor((all - gap * (k - 1)) / k));
        const zero = Math.round(floor * v);
        for (let i = data.visibleRange.from; i < data.visibleRange.to; i++) {
          const { x, originalData } = data.bars[i]!;
          const left = Math.round(x * h - (one * k + gap * (k - 1)) / 2);
          context.globalAlpha = originalData.pale;
          originalData.values.forEach((n, j) => {
            const up = n ? y(n) : null;
            if (up === null) return;
            context.fillStyle = colors[j]!;
            const top = Math.min(zero - 1, Math.round(up * v));
            context.fillRect(left + j * (one + gap), top, one, zero - top);
          });
        }
        context.globalAlpha = 1;
      }),
  });
}

type Any = ISeriesApi<SeriesType>;
type BarSeries = ISeriesApi<"Custom", Time, Bar | WhitespaceData<Time>, BarOptions, DeepPartial<BarOptions>>;
/** Линия это три ряда: сама линия, последний отрезок пунктиром, пока время не кончилось, и одинокие точки между пропусками */
type Drawn = { row: number; main: Any; going: Any; dots: Any };

const graphs = new Set<Graph>();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => graphs.forEach((g) => g.paint()));
// Раздел раскрыли: рисуем то, что в нём ждало
document.addEventListener("toggle", () => graphs.forEach((g) => g.wake()), true);

export class Graph {
  readonly root = make("figure", "chart");
  private readout = make("figcaption", "readout");
  private box = make("div", "plot");
  private blank = make("p", "blank");
  private table = make("table");
  private plot: Plot | null = null;
  private print = "";
  private chart: IChartApi | null = null;
  private lines: Drawn[] = [];
  private bars: { rows: number[]; main: BarSeries }[] = [];
  private limit: { line: IPriceLine; value: number } | null = null;
  /** Числа пришли, а раздел свёрнут: нарисуем, когда раскроют */
  private stale = false;
  /** Начало деления под указателем или выбранного стрелками */
  private over: number | null = null;
  /** Выбрали пальцем или стрелками, а не мышью */
  private held = false;

  /** free: время тянут и сближают. Иначе график показывает ровно свой срок */
  constructor(private free = false) {
    this.box.tabIndex = 0;
    this.box.setAttribute("role", "img");
    this.blank.hidden = true;
    graphs.add(this);
    this.root.append(this.readout, this.box, make("div", "aloud", "", this.table));
    let wide = 0;
    new ResizeObserver(() => {
      if (this.box.clientWidth === wide) return;
      wide = this.box.clientWidth;
      // Размеры меняем уже в следующем кадре, иначе браузер ругается на наблюдателя, и это падает в журнал
      requestAnimationFrame(() => {
        this.readout.style.minHeight = "";
        this.wake();
      });
    }).observe(this.box);
    this.box.onblur = () => this.show(null);
    this.box.onfocus = () => this.box.matches(":focus-visible") && this.show(this.till);
    this.box.onkeydown = (e) => {
      const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      const at = this.index();
      if (e.key === "Enter" && at !== null) this.pick(at);
      if (!d || !this.plot) return;
      e.preventDefault();
      this.show(Math.max(0, Math.min(this.till, (at ?? this.till + 1) + d)));
    };
    if (free) return;
    // Палец показывает числа сразу, страница под ним при этом листается
    const touch = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || !this.chart) return;
      const at = this.under(e.clientX - this.box.getBoundingClientRect().left);
      if (at !== null) this.show(Math.min(this.till, at));
    };
    this.box.onpointerdown = this.box.onpointermove = touch;
    this.box.onpointerup =
      this.box.onpointercancel =
      this.box.onpointerleave =
        (e) => e.pointerType !== "mouse" && this.show(null);
  }

  private get till() {
    return this.plot?.till ?? (this.plot?.starts.length ?? 0) - 1;
  }
  /** Какой столбик в этой точке, когда виден ровно весь срок. Место считает сама библиотека: она же столбики и рисует */
  private under(x: number) {
    const scale = this.chart?.timeScale();
    const at = scale && x >= 0 && x < scale.width() ? scale.coordinateToLogical(x) : null;
    return at === null ? null : Math.max(0, Math.min((this.plot?.starts.length ?? 1) - 1, at));
  }
  private index() {
    const i = this.over === null ? -1 : (this.plot?.starts.indexOf(this.over) ?? -1);
    return i < 0 || i > this.till ? null : i;
  }

  /** Те же числа: ничего не перерисовываем */
  set(plot: Plot) {
    const print = JSON.stringify(plot);
    if (this.plot && print === this.print) return;
    this.print = print;
    this.plot = plot;
    this.draw();
  }
  wake() {
    if (this.stale) this.draw();
  }
  /** Показать последние count делений */
  view(count: number) {
    const n = this.plot?.starts.length ?? 0;
    const scale = this.chart?.timeScale();
    if (n > count) scale?.setVisibleLogicalRange({ from: n - count, to: n + 2 });
    else scale?.fitContent();
  }
  toEnd() {
    this.chart?.timeScale().scrollToRealTime();
  }

  private pick(i: number) {
    if (i < 0 || i > this.till || !this.plot?.pick) return;
    this.show(null); // числа были про эти сутки, а на графике сейчас станут часы
    this.plot.pick(i);
  }
  private show(i: number | null) {
    const { plot, chart } = this;
    if (!plot || !chart) return;
    this.held = i !== null;
    this.over = i === null ? null : plot.starts[i]!;
    const main = this.lines[0]?.main ?? this.bars[0]?.main;
    if (i === null) chart.clearCrosshairPosition();
    else {
      const seen = chart.timeScale().getVisibleLogicalRange();
      const off = !seen ? 0 : i < seen.from ? i - seen.from : i > seen.to ? i - seen.to : 0;
      if (this.free && seen && off)
        chart.timeScale().setVisibleLogicalRange({ from: seen.from + off, to: seen.to + off });
      if (main) chart.setCrosshairPosition(0, stamp(plot.starts[i]!), main as Any);
    }
    this.say();
  }

  private build(plot: Plot) {
    const { free } = this;
    const time = (t: Time) => words(t, (this.plot?.step ?? 0) >= DAY ? DATE : { ...DATE, ...CLOCK });
    const format = (x: number) => (x ? this.plot!.format(x) : "0");
    const chart = (this.chart = createChart(this.box, {
      autoSize: true,
      // Знак TradingView не повторяем на каждом графике: имя и ссылка, которых требует лицензия, стоят внизу страницы
      layout: { background: { color: NONE }, fontFamily: "Golos, system-ui, sans-serif", attributionLogo: false },
      localization: { locale: "ru", priceFormatter: format, timeFormatter: time },
      rightPriceScale: { borderVisible: false, minimumWidth: 48, entireTextOnly: true },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        // Все минуты за двое суток влезают и в телефон, а четыре дня не растягиваются во всю ширину
        ...(free ? { minBarSpacing: 0.1, maxBarSpacing: 60, rightOffset: 2 } : { minBarSpacing: 0.1 }),
        // Год, месяц и число это дата, дальше часы
        tickMarkFormatter: (t: Time, kind: number) => words(t, kind < 3 ? DATE : CLOCK),
      },
      // Страницу листают поверх графика: вверх и вниз он не забирает
      handleScroll: free && { vertTouchDrag: false, mouseWheel: false },
      handleScale: free && { mouseWheel: false },
    }));
    if (free) {
      // Колесо сближает, только когда по графику нажали: иначе на нём застревала бы вся страница
      const wheel = (on: boolean) =>
        chart.applyOptions({ handleScale: { mouseWheel: on }, handleScroll: { mouseWheel: on } });
      this.box.addEventListener("pointerdown", () => wheel(true));
      this.box.addEventListener("pointerleave", () => wheel(false));
    } else chart.timeScale().subscribeSizeChange(() => this.fit());

    const { whole } = plot;
    const share = plot.top === 1;
    const common = {
      priceLineVisible: false,
      priceFormat: { type: "custom", formatter: format, minMove: whole ? 1 : share ? 0.01 : 0.1 },
      // Шкала начинается с нуля
      autoscaleInfoProvider: (own: () => { priceRange: { maxValue: number } | null } | null) => {
        const max = Math.max(own()?.priceRange?.maxValue ?? 0, this.limit?.value ?? 0);
        return { priceRange: { minValue: 0, maxValue: this.plot!.top ?? (whole ? Math.max(4, max) : max || 1) } };
      },
    } as const;
    const quiet = { ...common, lastValueVisible: false, crosshairMarkerVisible: false } as const;
    plot.rows.forEach((r, row) => {
      if (r.kind === "bar") return;
      const pane = r.pane ?? 0;
      const main = chart.addSeries<"Area" | "Line">(
        r.kind === "area" ? AreaSeries : LineSeries,
        { ...common, lineWidth: 2 },
        pane,
      );
      const going = chart.addSeries(LineSeries, { ...common, lineWidth: 2, lineStyle: LineStyle.Dashed }, pane);
      const dots = chart.addSeries(LineSeries, { ...quiet, lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 3 }, pane); // prettier-ignore
      this.lines.push({ row, main: main as Any, going, dots });
    });
    for (const pane of [0, 1]) {
      const rows = plot.rows.flatMap((r, i) => (r.kind === "bar" && (r.pane ?? 0) === pane ? [i] : []));
      if (rows.length)
        this.bars.push({ rows, main: chart.addCustomSeries(new Bars(), quiet, pane) as unknown as BarSeries });
    }
    // Ноль у самого низа: ниже него ничего не бывает
    chart.panes().forEach((p, i) => {
      p.priceScale("right").applyOptions({ scaleMargins: { top: 0.1, bottom: 0.04 } });
      p.setStretchFactor(i ? 1 : 3);
    });
    chart.subscribeCrosshairMove((e) => {
      if (!e.sourceEvent && this.held) return; // это мы сами его поставили
      this.held = false;
      const at = this.free || !e.point ? null : this.under(e.point.x);
      this.over =
        at !== null ? this.plot!.starts[at]! : e.time === undefined ? null : (e.time as number) * 1000 - MOSCOW;
      this.say();
    });
    if (!free) chart.subscribeClick((e) => this.pick((e.point && this.under(e.point.x)) ?? -1));
    this.box.append(this.blank);
    this.paint();
  }
  /** Ровно весь срок, от края до края. Обе границы входят: семь суток это от 0 до 6 */
  private fit() {
    const n = this.plot?.starts.length ?? 0;
    if (n && !this.free) this.chart?.timeScale().setVisibleLogicalRange({ from: 0, to: n - 1 });
  }

  /** Цвета берём из страницы, у светлой и тёмной они свои */
  paint() {
    const { chart, plot } = this;
    if (!chart || !plot) return;
    const [dim, soft] = [color("--dim"), color("--line")];
    chart.applyOptions({
      layout: { textColor: dim, panes: { separatorColor: soft, separatorHoverColor: soft, enableResize: false } },
      grid: { vertLines: { color: soft }, horzLines: { color: soft } },
    });
    for (const { row, main, going, dots } of this.lines) {
      const { kind, color: name } = plot.rows[row]!;
      const line = color(name);
      const wash = line.slice(0, 7);
      main.applyOptions(
        kind === "area" ? { lineColor: line, topColor: `${wash}22`, bottomColor: `${wash}00` } : { color: line },
      );
      going.applyOptions({ color: line });
      dots.applyOptions({ color: line });
    }
    for (const { rows, main } of this.bars) main.applyOptions({ colors: rows.map((i) => color(plot.rows[i]!.color)) });
    this.limit?.line.applyOptions({ color: dim, axisLabelColor: dim });
  }

  private draw() {
    const { plot } = this;
    // У закрытого раздела ширина в Chrome есть, поэтому спрашиваем и про него
    this.stale = !this.box.clientWidth || !!this.box.closest("details:not([open])");
    if (!plot || this.stale) return;
    if (!this.chart) this.build(plot);
    const { starts, rows, open, rough } = plot;
    const { till } = this;
    const max = Math.max(0, ...rows.flatMap((r) => r.values.map((v) => v ?? 0)));
    // Предел далеко: шкала по данным, а о пределе говорят числа сверху
    const cap = plot.limit && max > plot.limit.value * 0.4 ? plot.limit.value : null;
    const first = this.lines[0]?.main;
    if (cap !== (this.limit?.value ?? null)) {
      if (this.limit) first?.removePriceLine(this.limit.line);
      this.limit =
        first && cap !== null
          ? {
              value: cap,
              line: first.createPriceLine({
                price: cap,
                title: plot.limit!.name,
                color: color("--dim"),
                lineStyle: LineStyle.Dashed,
                lineWidth: 1,
              }),
            }
          : null;
    }
    const times = starts.map(stamp);
    for (const { row, main, going, dots } of this.lines) {
      const { values } = rows[row]!;
      const value = (i: number) => (i > till ? null : (values[i] ?? null));
      const run = !!open && value(till) !== null && value(till - 1) !== null;
      main.setData(
        times.map((time, i) => {
          const y = value(i);
          if (y === null || (run && i === till)) return { time };
          // Отрезок красит его левый конец. Дальше пусто или пунктир: сплошную линию туда не ведём
          const cut = i < till && (value(i + 1) === null || (run && i === till - 1));
          return cut
            ? { time, value: y, color: NONE, lineColor: NONE, topColor: NONE, bottomColor: NONE }
            : { time, value: y };
        }),
      );
      going.setData(run ? [till - 1, till].map((i) => ({ time: times[i]!, value: value(i)! })) : []);
      main.applyOptions({ lastValueVisible: !run });
      dots.setData(
        times.flatMap((time, i) =>
          value(i) !== null && value(i - 1) === null && value(i + 1) === null ? [{ time, value: value(i)! }] : [],
        ),
      );
    }
    for (const { rows: own, main } of this.bars)
      main.setData(
        times.map((time, i): Bar | WhitespaceData<Time> => {
          const values = own.map((r) => rows[r]!.values[i] ?? null);
          if (i > till || values.every((v) => v === null)) return { time };
          return { time, values, pale: open && i === till ? 0.5 : rough?.[i] ? 0.7 : 1 };
        }),
      );
    this.fit();
    this.blank.hidden = max > 0;
    this.blank.textContent = open ? "Пока пусто" : "Пусто";
    this.box.classList.toggle("pick", !!plot.pick);
    this.box.setAttribute(
      "aria-label",
      `${plot.about}. Стрелки выбирают время${plot.pick ? ", Enter открывает сутки" : ""}`,
    );
    this.say();
    const from = Math.max(0, till + 1 - ALOUD);
    this.table.replaceChildren(
      make("tr", "", "", make("th", "", "Когда"), ...rows.map((r) => make("th", "", r.name))),
      ...starts
        .slice(from, till + 1)
        .map((_, k) =>
          make(
            "tr",
            "",
            "",
            make("td", "", this.name(from + k)),
            ...rows.map((r) => {
              const v = r.values[from + k] ?? null;
              return make("td", "", v === null ? "нет данных" : plot.format(v));
            }),
          ),
        )
        .reverse(),
    );
  }

  private name(i: number) {
    const { names, starts, step } = this.plot!;
    return names?.[i] ?? words(stamp(starts[i]!), step >= DAY ? DATE : { ...DATE, ...CLOCK });
  }
  /** Числа под указателем, без него последние */
  private say() {
    const { plot, till } = this;
    if (!plot) return;
    const i = this.index() ?? till;
    const chip = (name: string, value: string, mark: string) => {
      const dot = make("i");
      dot.style.background = mark;
      return make("span", "", "", dot, `${name} `, make("b", "", value));
    };
    const notes = i < 0 ? "" : `${plot.rough?.[i] ? ", примерно" : ""}${plot.open && i === till ? ", ещё идёт" : ""}`;
    this.readout.replaceChildren(
      make("time", "", i < 0 ? "Чисел пока нет" : `${this.name(i)}${notes}`),
      ...plot.rows.map((r) => {
        const v = r.values[i] ?? null;
        return chip(r.name, v === null ? "–" : plot.format(v), `var(${r.color})`);
      }),
      ...(plot.limit ? [make("span", "", `${plot.limit.name} `, make("b", "", plot.format(plot.limit.value)))] : []),
    );
    // Строк стало меньше: место оставляем, иначе график прыгал бы под указателем
    const tall = this.readout.offsetHeight;
    if (tall > (parseFloat(this.readout.style.minHeight) || 0)) this.readout.style.minHeight = `${tall}px`;
  }
}
