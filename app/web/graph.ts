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
import { barOf, DAY, HOUR } from "../day.ts";
import { make } from "./chart.ts";

export type Row = {
  name: string;
  /** Имя цвета со страницы: --s1 */
  color: string;
  kind: "area" | "line" | "bar";
  /** 1: отдельная часть снизу со своей шкалой */
  pane?: 0 | 1;
  values: (number | null)[];
  /** Прогноз: чем кончится идущее деление и какими будут следующие. До идущего пусто */
  ahead?: (number | null)[];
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
  /** Какие деления видны, с какого по какое. Нет: все */
  view?: readonly [from: number, to: number];
};

/** Библиотека пишет время по Гринвичу, а мы живём по Москве: сдвигаем сами */
const MOSCOW = 3 * HOUR;
const NONE = "transparent";
/** Сколько строк в таблице для чтения вслух */
const ALOUD = 48;
/** Столько график стоит на месте, мс: хозяин дотянул его, куда хотел */
const REST = 250;
const DATE = { day: "numeric", month: "short" } as const;
const CLOCK = { hour: "2-digit", minute: "2-digit" } as const;
const stamp = (at: number) => ((at + MOSCOW) / 1000) as UTCTimestamp;
/** Время обратно, как его видит хозяин: «26 дек., 21:15», у суток только дата */
const words = (time: Time, how: Intl.DateTimeFormatOptions) =>
  new Date((time as number) * 1000).toLocaleString("ru", { timeZone: "UTC", ...how });
const color = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Столбики: один или несколько рядом, над ними прогноз. Своих таких в библиотеке нет, зато она даёт нарисовать */
type Bar = CustomData<Time> & { values: (number | null)[]; ahead: (number | null)[]; pale: number };
type BarOptions = CustomSeriesOptions & { colors: string[] };
class Bars implements ICustomSeriesPaneView<Time, Bar, BarOptions> {
  private data: PaneRendererCustomData<Time, Bar> | null = null;
  private colors: string[] = [];
  update(data: PaneRendererCustomData<Time, Bar>, options: BarOptions) {
    this.data = data;
    this.colors = options.colors;
  }
  priceValueBuilder = (x: Bar) => [0, Math.max(0, ...[...x.values, ...x.ahead].map((v) => v ?? 0))];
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
        // Контур прогноза в столбике уже четырёх точек слился бы в сплошной
        const thin = one < 4 * h;
        const pen = Math.max(1, Math.floor(h));
        context.lineWidth = pen;
        context.setLineDash([3 * h, 2 * h]);
        for (let i = data.visibleRange.from; i < data.visibleRange.to; i++) {
          const { x, originalData } = data.bars[i]!;
          const left = Math.round(x * h - (one * k + gap * (k - 1)) / 2);
          originalData.values.forEach((n, j) => {
            const at = left + j * (one + gap);
            const promised = originalData.ahead[j] ?? 0;
            const [up, high] = [n ? y(n) : null, promised > (n ?? 0) ? y(promised) : null];
            const top = up === null ? zero : Math.min(zero - 1, Math.round(up * v));
            context.fillStyle = context.strokeStyle = colors[j]!;
            context.globalAlpha = originalData.pale;
            if (up !== null) context.fillRect(at, top, one, zero - top);
            if (high === null) return;
            // Прогноз продолжает столбик вверх: прозрачный и пунктиром, с настоящим не спутать
            const peak = Math.min(top - 1, Math.round(high * v));
            context.globalAlpha = thin ? 0.3 : 0.18;
            context.fillRect(at, peak, one, top - peak);
            if (thin) return;
            context.globalAlpha = 0.75;
            context.beginPath();
            context.moveTo(at + pen / 2, top);
            context.lineTo(at + pen / 2, peak + pen / 2);
            context.lineTo(at + one - pen / 2, peak + pen / 2);
            context.lineTo(at + one - pen / 2, top);
            context.stroke();
          });
        }
        context.globalAlpha = 1;
        context.setLineDash([]);
      }),
  });
}

type Any = ISeriesApi<SeriesType>;
type BarSeries = ISeriesApi<"Custom", Time, Bar | WhitespaceData<Time>, BarOptions, DeepPartial<BarOptions>>;
/** Линия это четыре ряда: сама линия, последний отрезок пунктиром, пока время не кончилось, прогноз дальше и одинокие точки
 *  между пропусками */
type Drawn = { row: number; main: Any; going: Any; hope: Any; dots: Any };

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
  /** Где стоит мышь, px от края */
  private mouse: number | null = null;
  /** Выбрали пальцем или стрелками, а не мышью */
  private held = false;
  /** Мышь и пальцы, которые держат график */
  private hands = new Set<number>();
  /** Его ведут мышью, пальцем или колесом, и с чего начали: какое время тогда было видно. В это время место не трогаем */
  private grip: readonly [number, number] | null = null;
  /** Числа, которые пришли в это время и сдвинули бы график под рукой */
  private late: Plot | null = null;
  /** Ждём, что график встал */
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** free: лента времени, её тянут и сближают. Иначе график показывает ровно свой срок.
   *  Есть хозяин: срок тоже тянут, и когда график встал на место, говорим, что вышло. moved: сдвинули на столько мс,
   *  scaled: растянули, теперь видны деления от того, что у from, до того, что у to. home: щёлкнули дважды по шкале */
  constructor(
    private free = false,
    private owner?: { moved: (by: number) => void; scaled: (from: number, to: number) => void; home: () => void },
  ) {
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
    this.box.onfocus = () => this.box.matches(":focus-visible") && this.show(this.last);
    this.box.onkeydown = (e) => {
      const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      const at = this.index();
      if (e.key === "Enter" && at !== null) this.pick(at);
      if (!d || !this.plot) return;
      e.preventDefault();
      const [from, to] = this.sight;
      this.show(at === null ? this.last : Math.max(from, Math.min(to, at + d)));
    };
    if (free) return;
    // Палец показывает числа сразу, страница под ним при этом листается
    const touch = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || !this.chart) return;
      const at = this.under(e.clientX - this.box.getBoundingClientRect().left);
      if (at !== null) this.show(Math.min(this.reach, at));
    };
    this.box.onpointerdown = this.box.onpointermove = touch;
    this.box.onpointerup =
      this.box.onpointercancel =
      this.box.onpointerleave =
        (e) => e.pointerType !== "mouse" && this.show(null);
  }

  /** Хозяин тянет график, шкалу под ним, крутит колесо или щиплет. Когда всё встало, говорим, что он выбрал */
  private follow(chart: IChartApi, owner: NonNullable<typeof this.owner>) {
    const { box, hands } = this;
    const scale = chart.timeScale();
    /** Начала крайних видимых делений, дробью: по целым сдвиг не отличить от растягивания. Считаем и за краем чисел */
    const ends = (): readonly [number, number] | null => {
      const seen = scale.getVisibleLogicalRange();
      if (!seen || !this.plot) return null;
      const { starts, step } = this.plot;
      const zero = barOf(starts[0]!, step);
      return [zero + seen.from * step, zero + seen.to * step];
    };
    const settle = () => {
      const { grip, late } = this;
      const now = ends();
      const step = this.plot?.step ?? 0;
      [this.grip, this.late] = [null, null];
      if (late) this.set(late);
      if (grip && now && step) {
        const [left, right] = [now[0] - grip[0], now[1] - grip[1]];
        const by = Math.round((left + right) / 2 / step) * step;
        // Делений видно больше или меньше: растянули. Столько же: сдвинули
        if (Math.round((right - left) / step)) owner.scaled(...now);
        else if (by) owner.moved(by);
      }
      this.fit();
    };
    const rest = () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => !hands.size && settle(), REST);
    };
    // Раньше библиотеки: где график стоял, надо узнать до того, как она его сдвинет
    const early = { capture: true, passive: true } as const;
    const hold = () => {
      clearTimeout(this.timer);
      this.grip ??= ends();
    };
    const free = (id?: number) => {
      if (id === undefined ? !hands.size : !hands.has(id)) return;
      if (id === undefined) hands.clear();
      else hands.delete(id);
      if (!hands.size) rest();
    };
    box.addEventListener("pointerdown", (e) => hands.add(e.pointerId), early);
    box.addEventListener(
      "pointermove",
      (e) => (e.buttons ? (hands.add(e.pointerId), hold()) : free(e.pointerId)),
      early,
    );
    box.addEventListener("wheel", () => (hold(), rest()), early);
    const up = (e: PointerEvent) => free(e.pointerId);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    // Мышь отпустили за окном: Firefox об этом не говорит, зато страница видит, что мышь ушла, уже без нажатой кнопки
    const gone = (e: MouseEvent) => !e.buttons && free();
    document.documentElement.addEventListener("mouseleave", gone);
    document.documentElement.addEventListener("mouseenter", gone);
    addEventListener("blur", () => free());
    // Палец отпустил, а график ещё катится: ждём, пока встанет
    scale.subscribeVisibleLogicalRangeChange(() => this.grip && rest());
    box.addEventListener("dblclick", (e) => {
      if (e.clientY > box.getBoundingClientRect().bottom - scale.height()) owner.home();
    });
  }
  /** Хозяин выбрал срок кнопкой: жест, который ещё не закончился, больше ничего не значит, график на месте */
  drop() {
    clearTimeout(this.timer);
    const { late } = this;
    [this.grip, this.late] = [null, null];
    if (late) this.set(late);
    this.fit();
  }

  private get till() {
    return this.plot?.till ?? (this.plot?.starts.length ?? 0) - 1;
  }
  /** Последнее деление, о котором есть что сказать: наступившее или из прогноза */
  private get reach() {
    return Math.max(this.till, ...(this.plot?.rows ?? []).map((r) => (r.ahead?.length ?? 0) - 1));
  }
  /** Какие деления видны. Дальше того, о чём есть что сказать, не идём */
  private get sight(): readonly [number, number] {
    const [from, to] = this.plot?.view ?? [0, Infinity];
    return [Math.max(0, from), Math.min(this.reach, to)];
  }
  /** Последнее наступившее деление из тех, что видны: его числа стоят сверху, пока ничего не выбрали */
  private get last() {
    return Math.min(this.till, this.plot?.view?.[1] ?? Infinity);
  }
  /** Какой столбик в этой точке. Место считает сама библиотека: она же столбики и рисует */
  private under(x: number) {
    const scale = this.chart?.timeScale();
    const at = scale && x >= 0 && x < scale.width() ? scale.coordinateToLogical(x) : null;
    return at === null ? null : Math.max(0, Math.min((this.plot?.starts.length ?? 1) - 1, at));
  }
  private index() {
    const i = this.over === null ? -1 : (this.plot?.starts.indexOf(this.over) ?? -1);
    return i < 0 || i > this.reach ? null : i;
  }

  /** Те же числа: ничего не перерисовываем */
  set(plot: Plot) {
    const print = JSON.stringify(plot);
    if (this.plot && print === this.print) return;
    // Свежие числа и прошлое слева руке не мешают. А если прибавилось справа, график уехал бы из-под неё: подождут
    if ((this.hands.size || this.grip) && this.plot && plot.starts.at(-1) !== this.plot.starts.at(-1)) {
      this.late = plot;
      return;
    }
    this.late = null;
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
    if (this.free && i !== null) {
      const seen = chart.timeScale().getVisibleLogicalRange();
      const off = !seen ? 0 : i < seen.from ? i - seen.from : i > seen.to ? i - seen.to : 0;
      if (seen && off) chart.timeScale().setVisibleLogicalRange({ from: seen.from + off, to: seen.to + off });
    }
    // Черту библиотека ставит от первого видимого числа. Нет ни одного: падает с «Value is null», поэтому обходимся без черты
    const drawn = [...this.lines.flatMap((x) => [x.main, x.hope]), ...this.bars.map((x) => x.main as unknown as Any)];
    const main = i === null ? undefined : drawn.find((x) => x.priceToCoordinate(0) !== null);
    if (main) chart.setCrosshairPosition(0, stamp(plot.starts[i!]!), main);
    else chart.clearCrosshairPosition();
    this.say();
  }

  private build(plot: Plot) {
    const { free, owner } = this;
    const time = (t: Time) => words(t, (this.plot?.step ?? 0) >= DAY ? DATE : { ...DATE, ...CLOCK });
    const format = (x: number) => (x ? this.plot!.format(x) : "0");
    /** Высокий график библиотека делит и по 2,5. Целым числам такую линию не подписываем: округлённая подпись врала бы */
    const ticks = (list: number[]) =>
      list.map((x) => (plot.whole && Math.abs(x - Math.round(x)) > 1e-6 ? "" : format(x)));
    const chart = (this.chart = createChart(this.box, {
      autoSize: true,
      // Знак TradingView не повторяем на каждом графике: имя и ссылка, которых требует лицензия, стоят внизу страницы
      layout: { background: { color: NONE }, fontFamily: "Golos, system-ui, sans-serif", attributionLogo: false },
      localization: { locale: "ru", priceFormatter: format, tickmarksPriceFormatter: ticks, timeFormatter: time },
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
      handleScroll: (free || !!owner) && { vertTouchDrag: false, mouseWheel: false },
      handleScale: owner
        ? { mouseWheel: false, axisDoubleClickReset: false, axisPressedMouseMove: { time: true, price: false } }
        : free && { mouseWheel: false },
    }));
    if (free || owner) {
      // Колесо сближает, только когда по графику нажали: иначе на нём застревала бы вся страница
      const wheel = (on: boolean) =>
        chart.applyOptions({ handleScale: { mouseWheel: on }, handleScroll: { mouseWheel: on } });
      this.box.addEventListener("pointerdown", () => wheel(true));
      this.box.addEventListener("pointerleave", () => wheel(false));
    }
    if (!free) chart.timeScale().subscribeSizeChange(() => this.fit());
    if (owner) this.follow(chart, owner);
    // Мышь стоит, а столбики под ней сменились
    if (!free)
      chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
        const at = this.held || this.mouse === null ? null : this.under(this.mouse);
        if (at === null) return;
        this.over = this.plot!.starts[at]!;
        this.say();
      });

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
      const hope = chart.addSeries(LineSeries, { ...quiet, lineWidth: 2, lineStyle: LineStyle.Dashed }, pane);
      const dots = chart.addSeries(LineSeries, { ...quiet, lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 3 }, pane); // prettier-ignore
      this.lines.push({ row, main: main as Any, going, hope, dots });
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
      this.mouse = e.point?.x ?? null;
      const at = this.free || !e.point ? null : this.under(e.point.x);
      this.over =
        at !== null ? this.plot!.starts[at]! : e.time === undefined ? null : (e.time as number) * 1000 - MOSCOW;
      this.say();
    });
    if (!free) chart.subscribeClick((e) => this.pick((e.point && this.under(e.point.x)) ?? -1));
    this.box.append(this.blank);
    this.paint();
  }
  /** Ровно весь срок, от края до края. Обе границы входят: семь суток это от 0 до 6. Из рук не вырываем */
  private fit() {
    const n = this.plot?.starts.length ?? 0;
    if (!n || this.free || this.grip) return;
    const [from, to] = this.plot!.view ?? [0, n - 1];
    const scale = this.chart?.timeScale();
    // Сама библиотека не даёт столбику больше половины ширины: один показала бы вместе с соседом
    scale?.applyOptions({ maxBarSpacing: scale.width() });
    scale?.setVisibleLogicalRange({ from, to });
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
    for (const { row, main, going, hope, dots } of this.lines) {
      const { kind, color: name } = plot.rows[row]!;
      const line = color(name);
      const wash = line.slice(0, 7);
      main.applyOptions(
        kind === "area" ? { lineColor: line, topColor: `${wash}22`, bottomColor: `${wash}00` } : { color: line },
      );
      going.applyOptions({ color: line });
      hope.applyOptions({ color: `${wash}99` });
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
    const { till, reach } = this;
    const max = Math.max(0, ...rows.flatMap((r) => [...r.values, ...(r.ahead ?? [])].map((v) => v ?? 0)));
    // Предел далеко: шкала по данным, а о пределе говорят числа сверху. Данные те, что видны, а не вся лента
    const [begin, end] = this.sight;
    const seen = Math.max(0, ...rows.flatMap((r) => [r.values, r.ahead ?? []].flatMap((x) => x.slice(begin, end + 1).map((v) => v ?? 0)))); // prettier-ignore
    const cap = plot.limit && seen > plot.limit.value * 0.4 ? plot.limit.value : null;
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
    for (const { row, main, going, hope, dots } of this.lines) {
      const { values, ahead = [] } = rows[row]!;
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
      // Прогноз идёт от последнего числа. Впереди только идущее деление или в нём ещё пусто: от прошлого, к тому, чем оно
      // кончится
      const now = value(till);
      // Ждём ровно то, что уже есть: рисовать нечего
      const same = reach === till && ahead[till] === now;
      const line = same ? [] : ahead.map((n, i) => (i === till && reach > till ? (now ?? n) : n));
      if (till && line.length && (now === null || reach === till)) line[till - 1] = value(till - 1);
      hope.setData(line.flatMap((n, i) => (n === null ? [] : [{ time: times[i]!, value: n }])));
      dots.setData(
        times.flatMap((time, i) =>
          value(i) !== null && value(i - 1) === null && value(i + 1) === null ? [{ time, value: value(i)! }] : [],
        ),
      );
    }
    for (const { rows: own, main } of this.bars)
      main.setData(
        times.map((time, i): Bar | WhitespaceData<Time> => {
          const values = own.map((r) => (i > till ? null : (rows[r]!.values[i] ?? null)));
          const ahead = own.map((r) => rows[r]!.ahead?.[i] ?? null);
          if ([...values, ...ahead].every((v) => v === null)) return { time };
          return { time, values, ahead, pale: open && i === till ? 0.5 : rough?.[i] ? 0.7 : 1 };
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
    const from = Math.max(begin, this.last + 1 - ALOUD);
    this.table.replaceChildren(
      make("tr", "", "", make("th", "", "Когда"), ...rows.map((r) => make("th", "", r.name))),
      ...starts
        .slice(from, end + 1)
        .map((_, k) =>
          make(
            "tr",
            from + k > till ? "ahead" : "",
            "",
            make("td", "", `${this.name(from + k)}${from + k > till ? ", прогноз" : ""}`),
            ...rows.map((r) => make("td", "", this.value(r, from + k) ?? "нет данных")),
          ),
        )
        .reverse(),
    );
  }

  private name(i: number) {
    const { names, starts, step } = this.plot!;
    return names?.[i] ?? words(stamp(starts[i]!), step >= DAY ? DATE : { ...DATE, ...CLOCK });
  }
  /** Число деления: «244», идущее с прогнозом «244 → ≈ 830», будущее «≈ 45». null: чисел нет */
  private value(r: Row, i: number) {
    const { format } = this.plot!;
    const [v, promised] = [i > this.till ? null : (r.values[i] ?? null), r.ahead?.[i] ?? null];
    const now = v === null ? [] : [format(v)];
    return [...now, ...(promised !== null && promised !== v ? [`≈ ${format(promised)}`] : [])].join(" → ") || null;
  }
  /** Числа под указателем, без него последние */
  private say() {
    const { plot, till } = this;
    if (!plot) return;
    const i = this.index() ?? this.last;
    const chip = (name: string, value: string, mark: string) => {
      const dot = make("i");
      dot.style.background = mark;
      return make("span", "", "", dot, `${name} `, make("b", "", value));
    };
    const notes =
      i < 0
        ? ""
        : `${plot.rough?.[i] ? ", примерно" : ""}${i > till ? ", прогноз" : plot.open && i === till ? ", ещё идёт" : ""}`;
    this.readout.replaceChildren(
      make("time", "", i < 0 ? "Чисел пока нет" : `${this.name(i)}${notes}`),
      ...plot.rows.map((r) => chip(r.name, this.value(r, i) ?? "–", `var(${r.color})`)),
      ...(plot.limit ? [make("span", "", `${plot.limit.name} `, make("b", "", plot.format(plot.limit.value)))] : []),
    );
    // Строк стало меньше: место оставляем, иначе график прыгал бы под указателем
    const tall = this.readout.offsetHeight;
    if (tall > (parseFloat(this.readout.style.minHeight) || 0)) this.readout.style.minHeight = `${tall}px`;
  }
}
