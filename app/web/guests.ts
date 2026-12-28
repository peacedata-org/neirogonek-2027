/** Карточка «Гости»: числа, столбики, деления и свой период, всё как в TradingView. График тянут влево и вправо, шкалу под ним
 *  растягивают, кнопки внизу ставят последние часы, а число сверху считается по тому, что видно. Срок и деление обычные:
 *  карточка живёт на общих числах страницы. Выбрали своё: спрашивает отдельно, раз в десять секунд. Считает сервер. */
import { barOf, barsOf, DAY, dateOf, dayFrom, dayOf, HOUR, MINUTE } from "../day.ts";
import type { AdminData, GuestCard } from "../shared.ts";
import { choose, clock, date, many, num, put, split, stretch } from "./admin.ts";
import { asker } from "./ask.ts";
import { make } from "./chart.ts";
import { $, all } from "./dom.ts";
import { Graph } from "./graph.ts";

const FRESH = 10_000;
const KEY = "guests";
/** Вся лента этого деления: нужна, когда график тянут за край срока. Сам срок при этом свежий и без неё */
const TAPE = 10 * MINUTE;
/** Без to: по сейчас, и время идёт дальше */
type Period = { last: number } | { from: number; to?: number };
/** Свой период и своё деление. Пусто: как у всей страницы и как решит сервер */
type Want = { period: Period | null; step: number | null };
const USUAL: Want = { period: null, step: null };

const graph = new Graph(false, { moved, scaled, home });
$("guests-plot").append(graph.root);
const request = asker<GuestCard>(FRESH);
const roll = asker<GuestCard>(TAPE);
const steps = all("#guests-steps [data-step]");
const lasts = all("#guests-range [data-last]");
const last = $<HTMLInputElement>("guests-last");

let want = USUAL;
/** Последний выбор, на который сервер ответил: к нему вернёмся, если новый окажется пустым */
let good = USUAL;
/** Числа всей страницы и те, что нарисованы */
let page: AdminData | null = null;
let card: GuestCard | null = null;
/** На какой вопрос отвечают нарисованные числа. Пусто: это общие числа страницы */
let drawn = "";
let tape: GuestCard | null = null;
/** Про какое деление спросили ленту последним */
let asked = 0;
/** Куда хозяин только что дотянул график: числа за это время ещё едут */
let seen: readonly [from: number, to: number] | null = null;
/** Сколько будущих столбиков он при этом видит */
let margin = 0;

/** Свой выбор переживает обновление вкладки, но только вместе со сроком, при котором его сделали */
function remember() {
  try {
    if (want === USUAL) sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, JSON.stringify({ span: page?.view.span, ...want }));
  } catch {
    // память закрыта
  }
}
function recall(span: string): Want {
  try {
    const x = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Record<string, unknown> | null;
    if (!x || x.span !== span) return USUAL;
    const step = [...steps].some((b) => Number(b.dataset.step) === x.step) ? (x.step as number) : null;
    const p = (x.period ?? {}) as Record<string, unknown>;
    const whole = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;
    const period = whole(p.last)
      ? { last: p.last }
      : whole(p.from) && p.to === undefined
        ? { from: p.from }
        : whole(p.from) && whole(p.to) && p.from < p.to
          ? { from: p.from, to: p.to }
          : null;
    return period || step ? { period, step } : USUAL;
  } catch {
    return USUAL; // память закрыта или в ней чужое
  }
}

/** Вопрос серверу. Пусто: хватает общих чисел */
function query() {
  const { period, step } = want;
  if (!page || (!period && (step === null || step === page.step))) return "";
  const q = new URLSearchParams(
    period ? Object.entries(period).map(([k, v]) => [k, String(v)]) : { span: page.view.span },
  );
  if (step !== null) q.set("step", String(step));
  return String(q);
}
const say = (text: string) => ($("guests-note").textContent = text);

async function load() {
  const q = query();
  $("guests").classList.toggle("old", q !== drawn);
  const got = await request.ask(`/admin/guests?${q}`);
  if (!got) return; // уже выбрали другое
  if (got.data) {
    good = want;
    drawn = q;
    seen = null;
    paint(got.data);
    void unroll();
  } else if (got.status === 400) {
    // Спросили за время, о котором чисел нет: остаёмся, где были
    say("За это время чисел нет");
    want = good === want ? USUAL : good;
    seen = null;
    turn();
  }
}
/** Лента: берём, когда к графику потянулись, и дальше держим свежей */
async function unroll() {
  if (!card?.starts.length || (asked === card.step && !roll.due())) return;
  asked = card.step;
  const got = await roll.ask(`/admin/guests/tape?step=${asked}`);
  if (!got?.data) return;
  tape = got.data;
  if (card) plot(card);
}
for (const name of ["pointerenter", "pointerdown", "focusin"]) graph.root.addEventListener(name, () => void unroll());

/** Показать то, что выбрано сейчас */
function turn() {
  remember();
  marks();
  if (query()) return void load();
  request.drop();
  drawn = "";
  good = want;
  if (page) paint(page);
}
/** where: что при этом видно на графике. Нет: ровно свой срок, и выбрали его не мышью */
function set(next: Want, where: typeof seen = null, future = 0) {
  if (!where) graph.drop();
  say("");
  [seen, margin] = [where, future];
  if (JSON.stringify(next) === JSON.stringify(want)) {
    if (card) plot(card);
    return;
  }
  want = next.period || next.step !== null ? next : USUAL;
  turn();
}
/** Хозяин выбрал срок всей страницы: своего больше нет */
export function forgetGuests() {
  graph.drop();
  if (want !== USUAL) set(USUAL);
}
/** Зовут, когда пришли свежие числа страницы */
export function drawGuests(d: AdminData) {
  if (!page) want = recall(d.view.span);
  page = d;
  if (!query()) return turn();
  marks();
  if (request.due()) void load();
}

// Рисуем

/** Кто был: одно число и три разных его деления. Чего о старых днях не знаем, того не показываем или так и называем */
function paint(d: GuestCard) {
  card = d;
  $("guests").classList.remove("old");
  const { people: p, before, view, forecast } = d;
  const own = view.span === "own";
  const single = view.span === "day" || dayFrom(view.span) !== null;
  const old = p.guests - p.known;
  const hours = (view.to - view.from) / HOUR;
  const long =
    hours > 48 && hours % 24 === 0 ? many(hours / 24, "день", "дня", "дней") : many(hours, "час", "часа", "часов");
  const notes = [
    own ? `за ${long}` : single ? "" : `за ${many(p.days, "день", "дня", "дней")}`,
    (own || single) && p.guests && !p.known ? "примерно" : "",
    before ? `накануне ${num(before.guests)}${before.began ? ` с ${clock(before.began)}` : ""}` : "",
  ];
  const [likely, low, high] = forecast?.guests ?? [0, 0, 0];
  const pult =
    p.since === null ? "Держали пульт" : `Пульт с ${view.to - view.from <= DAY ? clock(p.since) : date(p.since)}`;
  const known = !!p.known || !p.guests;
  $("guests-head").dataset.when = own
    ? view.past
      ? stretch(view.from, view.to)
      : `${date(view.from)}, ${clock(view.from)} – сейчас`
    : view.past
      ? date(view.from)
      : "";
  put(
    "guests-sum",
    make(
      "p",
      "total",
      "",
      make("b", "", num(p.guests)),
      make("span", "", notes.filter(Boolean).join(", ")),
      ...(forecast
        ? [
            make(
              "span",
              "ahead",
              "",
              `сегодня к 6:00 ≈ ${num(likely)}`,
              ...(low < high ? [make("small", "", `от ${num(low)} до ${num(high)}`)] : []),
            ),
          ]
        : []),
    ),
    split([
      { name: "Смотрели", n: p.watched },
      { name: "от 5 минут", n: p.stayed, under: true },
      ...(known ? [{ name: pult, n: p.pults }] : []),
      { name: "Заглянули", n: p.looked },
    ]),
    split([
      { name: "Телевизоры", n: p.kinds.tv },
      { name: "Компьютеры", n: p.kinds.pc },
      { name: "Телефоны", n: p.kinds.phone },
    ]),
    ...(known
      ? [
          split([
            { name: "Впервые", n: p.fresh },
            { name: "Вернулись", n: p.known - p.fresh },
            ...(old ? [{ name: "Неизвестно", n: old }] : []),
          ]),
        ]
      : []),
  );
  plot(d);
  marks();
}

/** Столбик: at и end время, come и saw гости и смотревшие, likely чем он кончится по прогнозу */
type Bar = {
  at: number;
  end: number;
  come: number | null;
  saw: number | null;
  rough: boolean;
  likely: [number, number] | null;
};
/** Нарисованные столбики, последний наступивший и видимый срок */
let line: { bars: Bar[]; till: number; going: boolean; from: number; to: number } | null = null;
/** Столбики выбранного срока, вокруг них вся лента, впереди место до шести утра с прогнозом */
function lay(d: GuestCard): NonNullable<typeof line> {
  const { step, view } = d;
  const now = page!.now;
  const map = new Map<number, Bar>();
  // Свежие числа срока ложатся поверх ленты. Крайние столбики в нём обрезаны, подпись у них честная
  // Вкладка спала, и лента кончилась раньше срока: без неё, иначе в ряду была бы дыра
  const near = tape?.step === step && (tape.starts.at(-1) ?? 0) + step >= d.starts[0]!;
  for (const x of near ? [tape!, d] : [d])
    x.starts.forEach((at, i) => {
      const key = barOf(at, step);
      const end = Math.min(key + step, x.view.past ? x.view.to : Infinity);
      map.set(key, { at, end, come: x.guests[i]!, saw: x.watched[i]!, rough: x.rough[i]!, likely: null });
    });
  const bars = [...map.values()].sort((a, b) => a.at - b.at);
  const till = bars.length - 1;
  const going = bars[till]!.end > now;
  if (going) {
    const hopes = (d.forecast ?? tape?.forecast)?.bars ?? [];
    for (const at of barsOf(bars[till]!.end, dayOf(now) + DAY, step))
      bars.push({ at, end: at + step, come: null, saw: null, rough: false, likely: null });
    hopes.forEach((x, i) => bars[till + i] && (bars[till + i]!.likely = x));
  }
  const place = (at: number) => bars.findIndex((x) => barOf(x.at, step) === barOf(at, step));
  const last = bars.length - 1;
  const { period } = want;
  if (seen) {
    const to = period && "to" in period ? place(seen[1] - 1) : Math.min(last, till + margin);
    return { bars, till, going, from: place(seen[0]), to };
  }
  // Сутки показываем целиком, с местом до шести утра: утром график не растягивается в один столб
  const to = view.past ? place(view.to - 1) : view.span === "day" ? last : Math.min(last, till + margin);
  return { bars, till, going, from: place(view.from), to };
}
function plot(d: GuestCard) {
  /** Часов за эти сутки уже нет: пустой график показал бы нули, которых не было */
  graph.root.hidden = !d.starts.length;
  if (!d.starts.length) return;
  line = lay(d);
  const { bars, till, going, from, to } = line;
  const row = (name: string, color: string, now: "come" | "saw", k: 0 | 1) => ({
    kind: "bar" as const,
    name,
    color,
    values: bars.map((x) => x[now]),
    ahead: bars.some((x) => x.likely) ? bars.map((x) => x.likely?.[k] ?? null) : [],
  });
  graph.set({
    about: "Гости и те, кто смотрел, по времени",
    starts: bars.map((x) => x.at),
    step: d.step,
    names: bars.map((x) => stretch(x.at, x.end)),
    till,
    open: going,
    view: [from, to],
    rough: bars.map((x) => x.rough),
    format: num,
    whole: true,
    // Цвета как в «Сколько людей»: там серым «Пришли», это те же гости, а зелёным «Эфир»
    rows: [row("Гости", "--dim", "come", 0), row("Смотрели", "--s3", "saw", 1)],
    pick: d.step === DAY ? (i) => choose(dateOf(dayOf(bars[i]!.at)), true) : undefined,
  });
}
/** Что сейчас видно, точно, а не по краям столбиков: у четырёх часов крайние обрезаны границами периода */
function frame({ view }: GuestCard, { bars, till, from, to }: NonNullable<typeof line>): readonly [number, number] {
  if (seen) return seen;
  // Свой период по сейчас кончается вместе с этим часом, а столбик может идти и дальше
  return [bars[from]!.at, view.span === "own" && !view.past && to === till ? view.to : bars[to]!.end];
}
/** Выбрали мышью: срок с first по end, границы ровно по часам. Дошёл до идущего часа: значит, по сейчас */
function choice(first: number, end: number) {
  const { bars, till, going } = line!;
  const now = barOf(page!.now, HOUR) + HOUR;
  const live = going && end >= now;
  const future = live && end > now ? bars.findIndex((x) => x.end >= end) - till : 0;
  set(
    { period: live ? { from: first } : { from: first, to: end }, step: want.step ?? card!.step },
    [first, end],
    future,
  );
  plot(card!);
}
/** График сдвинули на by мс. Обе границы едут вместе, поэтому длина прежняя. За край чисел не уходим */
function moved(by: number) {
  if (!card || !line) return;
  const { bars, till } = line;
  const [first, end] = frame(card, line);
  // Четверть часа это сдвиг на час: период стоит по часам
  const whole = Math.sign(by) * Math.max(HOUR, Math.round(Math.abs(by) / HOUR) * HOUR);
  const most = Math.max(0, Math.min(bars.at(-1)!.end - end, barOf(bars[till]!.at, HOUR) - first));
  const far = Math.max(Math.min(0, bars[0]!.at - first), Math.min(most, whole));
  if (far) choice(first + far, end + far);
}
/** Шкалу растянули: видны столбики от того, что у a, до того, что у b */
function scaled(a: number, b: number) {
  if (!card || !line) return;
  const { bars, till, from, to } = line;
  const place = (at: number) => Math.round((at - barOf(bars[0]!.at, card!.step)) / card!.step);
  const left = Math.max(0, Math.min(place(a), till));
  const right = Math.max(left, Math.min(place(b), bars.length - 1));
  // Край, который не двигали, остаётся ровно там, где был
  const was = frame(card, line);
  const first = left === from ? was[0] : barOf(bars[left]!.at, HOUR);
  const end = right === to ? was[1] : barOf(bars[right]!.end - 1, HOUR) + HOUR;
  if (left !== from || right !== to) choice(first, end);
}
/** Дважды щёлкнули по шкале: обычный вид */
function home() {
  graph.drop();
  if (want.period) set(USUAL);
}

// Деления и период

function marks() {
  const { period, step } = want;
  const hours = period && "last" in period ? period.last : null;
  for (const b of steps) {
    const own = Number(b.dataset.step);
    (b as HTMLButtonElement).disabled = !card?.steps.includes(own);
    b.setAttribute("aria-pressed", String(own === (query() === drawn ? card?.step : (step ?? card?.step))));
  }
  $("guests-steps").hidden = !card?.steps.length;
  for (const b of lasts) b.setAttribute("aria-pressed", String(Number(b.dataset.last) === hours));
  last.parentElement!.classList.toggle(
    "on",
    hours !== null && ![...lasts].some((b) => Number(b.dataset.last) === hours),
  );
  $("guests-reset").hidden = !period;
  if (hours !== null && document.activeElement !== last) last.value = String(hours);
}
for (const b of steps)
  b.onclick = () => {
    const step = Number(b.dataset.step);
    // Период тот же, меняется только деление
    set({ ...want, step: !want.period && step === page?.step ? null : step });
  };
for (const b of lasts) b.onclick = () => set({ period: { last: Number(b.dataset.last) }, step: null });
const typed = () => {
  const n = last.valueAsNumber;
  if (!Number.isInteger(n) || n < Number(last.min) || n > Number(last.max))
    return say(`От ${last.min} до ${last.max} часов`);
  say("");
  set({ period: { last: n }, step: null });
};
last.onchange = typed;
last.onkeydown = (e) => e.key === "Enter" && typed();
$("guests-reset").onclick = () => {
  set(USUAL);
  last.focus(); // сама кнопка спряталась
};
