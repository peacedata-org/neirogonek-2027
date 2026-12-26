/** График «Сколько людей»: время тянут пальцем или мышью, сближают щипком или колесом. Рисует Lightweight Charts от TradingView. */
import {
  AreaSeries,
  createChart,
  HistogramSeries,
  type IChartApi,
  type ISeriesApi,
  LineSeries,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { DAY, HOUR, lives, MINUTE } from "../day.ts";
import type { Moment } from "../shared.ts";
import { make } from "./chart.ts";
import { $, all } from "./dom.ts";

/** Библиотека пишет время по Гринвичу, а мы живём по Москве: сдвигаем сами */
const MOSCOW = 3 * HOUR;
const FRESH = 20_000;
const AGAIN = 3000;
const NONE = "transparent";
/** Сколько делений видно сначала */
const VIEW = 120;
const LINES = [
  ["Всего", "--ink"],
  ["Лендинг", "--s2"],
  ["Эфир", "--s3"],
  ["Пульты", "--s1"],
] as const;
const num = (x: number) => Math.round(x).toLocaleString("ru");
const color = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

let step = 5 * MINUTE;
try {
  const kept = Number(sessionStorage.getItem("step"));
  if (document.querySelector(`[data-step="${kept}"]`)) step = kept;
} catch {
  // память закрыта: начнём с пяти минут
}
/** Какое деление нарисовано. Ответ мог ещё не прийти, тогда оно не то, что выбрали */
let drawn = 0;
let chart: IChartApi | null = null;
let rows: ISeriesApi<"Area" | "Line" | "Histogram">[] = [];
let points = new Map<number, Moment>();
let asked = 0;
/** Когда спрашивать снова */
let next = 0;
let busy = false;
/** Над чем стоит указатель */
let over: number | undefined;

const stamp = (at: number) => ((at + MOSCOW) / 1000) as UTCTimestamp;
/** Время обратно, как его видит хозяин: «26 дек., 21:15», у суток только дата */
const words = (time: Time, how: Intl.DateTimeFormatOptions) =>
  new Date((time as number) * 1000).toLocaleString("ru", { timeZone: "UTC", ...how });
const DATE = { day: "numeric", month: "short" } as const;
const CLOCK = { hour: "2-digit", minute: "2-digit" } as const;

function build() {
  const box = $("online-plot");
  chart = createChart(box, {
    autoSize: true,
    layout: { background: { color: "transparent" }, fontFamily: "Golos, system-ui, sans-serif", attributionLogo: true },
    localization: {
      locale: "ru",
      priceFormatter: num,
      timeFormatter: (t: Time) => words(t, drawn === DAY ? DATE : { ...DATE, ...CLOCK }),
    },
    rightPriceScale: { borderVisible: false },
    timeScale: {
      borderVisible: false,
      timeVisible: true,
      // Все минуты за двое суток влезают и в телефон, а четыре дня не растягиваются во всю ширину
      minBarSpacing: 0.1,
      maxBarSpacing: 60,
      rightOffset: 2,
      // Год, месяц и число это дата, дальше часы
      tickMarkFormatter: (t: Time, kind: number) => words(t, kind < 3 ? DATE : CLOCK),
    },
    // Страницу листают поверх графика: вверх и вниз он не забирает
    handleScroll: { vertTouchDrag: false, mouseWheel: false },
    handleScale: { mouseWheel: false },
  });
  // Колесо сближает, только когда по графику нажали: иначе на нём застревала бы вся страница
  const wheel = (on: boolean) =>
    chart?.applyOptions({ handleScale: { mouseWheel: on }, handleScroll: { mouseWheel: on } });
  box.addEventListener("pointerdown", () => wheel(true));
  box.addEventListener("pointerleave", () => wheel(false));

  const plain = { priceLineVisible: false, priceFormat: { type: "custom", formatter: num, minMove: 1 } } as const;
  // Ось начинается с нуля
  const zero = {
    autoscaleInfoProvider: (own: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => ({
      priceRange: { minValue: 0, maxValue: Math.max(4, own()?.priceRange?.maxValue ?? 0) },
    }),
  };
  rows = [
    chart.addSeries(AreaSeries, { ...plain, ...zero, lineWidth: 2 }),
    ...LINES.slice(1).map(() => chart!.addSeries(LineSeries, { ...plain, ...zero, lineWidth: 2 })),
    chart.addSeries(HistogramSeries, { ...plain, ...zero, lastValueVisible: false }, 1),
  ];
  // Ноль у самого низа: ниже него людей не бывает
  for (const s of [rows[0]!, rows[4]!]) s.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: 0.04 } });
  chart.panes()[0]!.setStretchFactor(3);
  chart.panes()[1]!.setStretchFactor(1);
  chart.subscribeCrosshairMove((e) => {
    over = e.time === undefined ? undefined : (e.time as number) * 1000 - MOSCOW;
    legend();
  });
  paint();
}
/** Цвета берём из страницы, у светлой и тёмной они свои */
function paint() {
  const [dim, soft] = [color("--dim"), color("--line")];
  chart?.applyOptions({
    layout: { textColor: dim, panes: { separatorColor: soft, separatorHoverColor: soft } },
    grid: { vertLines: { color: soft }, horzLines: { color: soft } },
  });
  LINES.forEach(([, name], i) => {
    const line = color(name);
    rows[i]?.applyOptions(
      i
        ? { color: line }
        : { lineColor: line, topColor: `${line.slice(0, 7)}22`, bottomColor: `${line.slice(0, 7)}00` },
    );
  });
  rows[4]?.applyOptions({ color: dim });
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", paint);

/** Числа под указателем, без него последние */
function legend() {
  const at = over ?? [...points.keys()].at(-1);
  const p = at === undefined ? undefined : points.get(at);
  const chip = (name: string, value: number | null | undefined, mark: string) => {
    const dot = make("i");
    dot.style.background = `var(${mark})`;
    return make("span", "", "", dot, `${name} `, make("b", "", typeof value === "number" ? num(value) : "–"));
  };
  $("online-legend").replaceChildren(
    make(
      "time",
      "",
      at === undefined ? "Чисел пока нет" : words(stamp(at), drawn === DAY ? DATE : { ...DATE, ...CLOCK }),
    ),
    ...LINES.map(([name, mark], i) => chip(name, p?.[i + 1], mark)),
    chip("Пришли", p?.[5], "--dim"),
  );
}

/** Все деления подряд. Сервер молчал: там пустое место, иначе библиотека склеила бы время до и после */
function fill() {
  const known = [...points.keys()];
  const list: (Moment | [at: number])[] = [];
  for (let at = known[0] ?? 0; at <= (known.at(-1) ?? -1); at += drawn) list.push(points.get(at) ?? [at]);
  rows.forEach((s, i) => {
    const value = (x: Moment | [at: number] | undefined) => x?.[i + 1] ?? null;
    s.setData(
      list.map((x, k) => {
        const time = stamp(x[0]);
        const y = value(x);
        if (y === null) return { time };
        // Отрезок красит его левый конец. Дальше пусто: линию через дыру не ведём
        const cut = i < LINES.length && k < list.length - 1 && value(list[k + 1]) === null;
        return cut
          ? { time, value: y, color: NONE, lineColor: NONE, topColor: NONE, bottomColor: NONE }
          : { time, value: y };
      }),
    );
  });
  return list.length;
}
/** Целиком при смене деления, дальше только хвост. Дописали справа: место, куда хозяин долистал, библиотека держит сама */
async function load() {
  busy = true;
  const mine = ++asked;
  const whole = drawn !== step || !points.size;
  const last = whole ? 0 : [...points.keys()].at(-1)!;
  const list = await fetch(`/admin/online?step=${step}&since=${last}`, { signal: AbortSignal.timeout(9000) })
    .then((r) => (r.ok ? (r.json() as Promise<Moment[]>) : null))
    .catch(() => null);
  if (mine !== asked) return; // уже выбрали другое деление
  busy = false;
  next = Date.now() + (list ? FRESH : AGAIN);
  if (!list) return;
  if (!chart) build();
  if (whole) {
    points = new Map();
    drawn = step;
  }
  for (const p of list) points.set(p[0], p);
  // Страница открыта неделями, а сервер старое уже забыл: забываем и мы
  const edge = ([...points.keys()].at(-1) ?? 0) - lives(step);
  for (const at of points.keys()) if (at < edge) points.delete(at);
  const count = fill();
  if (whole) {
    const scale = chart!.timeScale();
    if (count > VIEW) scale.setVisibleLogicalRange({ from: count - VIEW, to: count + 2 });
    else scale.fitContent();
  }
  legend();
}
function mark() {
  for (const b of all("[data-step]")) b.setAttribute("aria-pressed", String(Number(b.dataset.step) === step));
}
for (const b of all("[data-step]"))
  b.onclick = () => {
    step = Number(b.dataset.step);
    try {
      sessionStorage.setItem("step", String(step));
    } catch {
      // память закрыта
    }
    mark();
    // Нажали на то же деление: вернулись к последним числам
    if (step === drawn) chart?.timeScale().scrollToRealTime();
    void load();
  };
mark();

/** Зовут, когда со связи пришли свежие числа. Чаще раза в двадцать секунд не спрашиваем, после неудачи через три */
export function freshen() {
  if (!busy && Date.now() >= next) void load();
}
