/** Карточка со своим периодом, всё как в TradingView. График тянут влево и вправо, шкалу под ним растягивают, кнопки внизу
 *  ставят последние часы, а числа сверху считаются по тому, что видно. Срок и деление обычные: карточка живёт на общих числах
 *  страницы. Выбрали своё: спрашивает отдельно, раз в десять секунд. Считает сервер. Таких карточек четыре, поведение у них
 *  одно, а описание своё: gaps.ts, guests.ts, viewers.ts, studio.ts. */
import { barOf, barsOf, DAY, dateOf, dayOf, HOUR, MINUTE } from "../day.ts";
import type { AdminData, Lines, Sliced } from "../shared.ts";
import { choose, clock, date, key, num, stretch } from "./admin.ts";
import { asker } from "./ask.ts";
import { make } from "./chart.ts";
import { $ } from "./dom.ts";
import { Graph, type Plot, type Row } from "./graph.ts";

const FRESH = 10_000;
/** Вся лента этого деления: нужна, когда график тянут за край срока. Сам срок при этом свежий и без неё */
const TAPE = 10 * MINUTE;
const STEPS = new Map([
  ["15м", 15 * MINUTE],
  ["1ч", HOUR],
  ["4ч", 4 * HOUR],
  ["1д", DAY],
]);
const LASTS = new Map([
  ["6ч", 6],
  ["12ч", 12],
  ["24ч", 24],
  ["3д", 72],
]);
/** Сколько последних часов можно попросить */
const MOST = 960;
/** Без to: по сейчас, и время идёт дальше */
type Period = { last: number } | { from: number; to?: number };
/** Свой период и своё деление. Пусто: как у всей страницы и как решит сервер */
type Want = { period: Period | null; step: number | null };
const USUAL: Want = { period: null, step: null };
/** Столбик: at и end время, values по рядам, likely чем он кончится по прогнозу */
type Bar = { at: number; end: number; values: (number | null)[]; rough: boolean; likely: number[] | null };

type About<C> = {
  /** Имя карточки: её блок на странице, адрес на сервере и ключ в памяти вкладки */
  name: string;
  /** Чей график, для чтения вслух */
  whose: string;
  /** Что на нём, для чтения вслух */
  about: string;
  /** Самое мелкое деление. По умолчанию 15 минут */
  least?: number;
  /** Её числа среди общих чисел страницы */
  of: (d: AdminData) => C;
  /** Числа над графиком и главное число в строке свёрнутой карточки */
  paint: (d: C, page: AdminData) => void;
  rows: Pick<Row, "kind" | "name" | "color">[];
  /** Числа по столбикам, на каждый ряд графика свои */
  lines: (d: C) => Lines[];
  /** Прогноз: идущий столбик и каждый следующий до шести утра */
  hopes?: (d: C) => number[][] | null;
  /** Как писать числа графика. Нет: это целые */
  format?: (x: number) => string;
  rough?: (d: C) => boolean[];
  limit?: (page: AdminData) => Plot["limit"];
};

const cards: { draw: (d: AdminData) => void; forget: () => void }[] = [];
/** Пришли свежие числа страницы */
export const drawCards = (d: AdminData) => cards.forEach((x) => x.draw(d));
/** Хозяин выбрал срок всей страницы: своего ни у одной карточки больше нет */
export const forgetCards = () => cards.forEach((x) => x.forget());

/** Строка прогноза на сегодня */
export const tonight = ([likely, low, high]: [number, number, number], what = "") =>
  make(
    "span",
    "ahead",
    "",
    `${what}сегодня к 6:00 ≈ ${num(likely)}`,
    ...(low < high ? [make("small", "", `от ${num(low)} до ${num(high)}`)] : []),
  );

export function periodCard<C extends Sliced>(my: About<C>) {
  const { name } = my;
  const box = $(name);
  const head = $(`${name}-head`);
  const fold = box.closest("details");
  const graph = new Graph(false, { moved, scaled, home });
  const request = asker<C>(FRESH);
  const roll = asker<C>(TAPE);

  const part = <T extends HTMLElement>(e: T, id: string) => Object.assign(e, { id: `${name}-${id}` });
  const button = (text: string) => Object.assign(make("button", "", text) as HTMLButtonElement, { type: "button" });
  const group = (id: string, label: string, ...kids: Node[]) => {
    const e = part(make("div", "steps", "", ...kids), id);
    e.setAttribute("role", "group");
    e.setAttribute("aria-label", `${label} графика ${my.whose}`);
    return e;
  };
  const steps = [...STEPS].flatMap(([text, step]) => {
    if (step < (my.least ?? 0)) return [];
    const b = button(text);
    b.dataset.step = String(step);
    return [{ b, step }];
  });
  const lasts = [...LASTS].map(([text, hours]) => {
    const b = button(text);
    b.dataset.last = String(hours);
    return { b, hours };
  });
  const last = part(make("input") as HTMLInputElement, "last");
  Object.assign(last, { type: "number", min: "1", max: String(MOST), step: "1", value: "20", autocomplete: "off" });
  last.inputMode = "numeric";
  last.setAttribute("aria-label", "Последние, часов");
  const field = make("label", "", "", "Последние", last, "ч");
  const reset = part(button("Сбросить"), "reset");
  reset.hidden = true;
  const bar = group("steps", "Деление", ...steps.map((x) => x.b));
  const range = group("range", "Период", ...lasts.map((x) => x.b), field, reset);
  range.classList.add("range");
  const note = part(make("p", "note"), "note");
  note.setAttribute("role", "status");
  box.classList.add("period");
  box.append(
    part(make("div"), "sum"),
    part(make("div", "graph", "", bar, part(make("div", "", "", graph.root), "plot"), range, note), "chart"),
  );

  let want = USUAL;
  /** Последний выбор, на который сервер ответил: к нему вернёмся, если новый окажется пустым */
  let good = USUAL;
  /** Числа всей страницы и те, что нарисованы */
  let page: AdminData | null = null;
  let card: C | null = null;
  /** Когда их нарисовали, по часам сервера */
  let fresh = 0;
  /** На какой вопрос отвечают нарисованные числа. Пусто: это общие числа страницы */
  let drawn = "";
  let tape: C | null = null;
  /** Про какое деление спросили ленту последним */
  let asked = 0;
  /** Куда хозяин только что дотянул график: числа за это время ещё едут */
  let seen: readonly [from: number, to: number] | null = null;
  /** Сколько будущих столбиков он при этом видит */
  let margin = 0;

  /** Свой выбор переживает обновление вкладки, но только вместе со сроком, при котором его сделали */
  function remember() {
    try {
      if (want === USUAL) sessionStorage.removeItem(name);
      else sessionStorage.setItem(name, JSON.stringify({ span: page?.view.span, ...want }));
    } catch {
      // память закрыта
    }
  }
  function recall(span: string): Want {
    try {
      const x = JSON.parse(sessionStorage.getItem(name) ?? "null") as Record<string, unknown> | null;
      if (!x || x.span !== span) return USUAL;
      const step = steps.some((s) => s.step === x.step) ? (x.step as number) : null;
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
    if (!page || (!period && (step === null || step === my.of(page).step))) return "";
    const q = new URLSearchParams(
      period ? Object.entries(period).map(([k, v]) => [k, String(v)]) : { span: page.view.span },
    );
    if (step !== null) q.set("step", String(step));
    return String(q);
  }
  const say = (text: string) => (note.textContent = text);
  const shut = () => !!fold && !fold.open;

  async function load() {
    const q = query();
    box.classList.toggle("old", q !== drawn);
    const got = await request.ask(`/admin/${name}?${q}`);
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
    if (shut() || !card?.starts.length || (asked === card.step && !roll.due())) return;
    asked = card.step;
    const got = await roll.ask(`/admin/${name}/tape?step=${asked}`);
    if (!got?.data) return;
    tape = got.data;
    if (card) plot(card);
  }
  for (const x of ["pointerenter", "pointerdown", "focusin"]) graph.root.addEventListener(x, () => void unroll());

  /** Показать то, что выбрано сейчас */
  function turn() {
    remember();
    marks();
    if (query()) return void load();
    usual();
    good = want;
  }
  function usual() {
    request.drop();
    drawn = "";
    if (page) paint(my.of(page));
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
  function forget() {
    graph.drop();
    if (want !== USUAL) set(USUAL);
  }
  function draw(d: AdminData) {
    if (!page) want = recall(d.view.span);
    page = d;
    if (!query()) return turn();
    if (shut()) {
      // Свёрнутую не спрашиваем. Число в её строке от деления не зависит, а за свой период остаётся прежним
      if (!want.period) usual();
      else if (!card) {
        key(name, "…");
        title();
      }
      return;
    }
    marks();
    if (request.due()) void load();
  }
  fold?.addEventListener("toggle", () => {
    if (!page) return;
    title();
    // Раскрыли: спрашиваем сразу, даже если только что спрашивали
    if (!fold.open || !query()) return;
    marks();
    void load();
  });

  // Рисуем

  /** За какое время числа. Свёрнутая карточка стоит на месте, поэтому её «сейчас» это когда мы их последний раз узнали */
  function title() {
    head.dataset.when = when();
    head.classList.toggle("own", card ? card.view.span === "own" : !!want.period);
  }
  function when() {
    const tail = (from: number) => `${date(from)}, ${clock(from)} – сейчас`;
    if (card) {
      const { span, from, to, past } = card.view;
      if (span !== "own") return past ? date(from) : "";
      return past ? stretch(from, to) : shut() ? stretch(from, fresh) : tail(from);
    }
    // Вкладку обновили, а карточка свёрнута: чисел ещё нет, но срок уже известен
    const { period } = want;
    if (!period || !page) return "";
    if ("last" in period)
      return tail(Math.max(barOf(page.now, HOUR) + HOUR - period.last * HOUR, page.view.first ?? 0));
    return period.to ? stretch(period.from, period.to) : tail(period.from);
  }
  function paint(d: C) {
    card = d;
    fresh = page!.now;
    box.classList.remove("old");
    title();
    my.paint(d, page!);
    plot(d);
    marks();
  }

  /** Где деление кончается целиком. Крайние столбики обрезаны сроком, а время за ними есть, и тянуть туда можно */
  const full = (x: Bar) => barOf(x.at, card!.step) + card!.step;
  /** Нарисованные столбики, последний наступивший и видимый срок. since: с какого времени есть числа, live: последнее
   *  деление ещё идёт, хотя бы столбик и обрезали раньше */
  let line: { bars: Bar[]; since: number; till: number; live: boolean; from: number; to: number } | null = null;
  /** Столбики выбранного срока, вокруг них вся лента, впереди место до шести утра с прогнозом */
  function lay(d: C): NonNullable<typeof line> {
    const { step, view } = d;
    const now = page!.now;
    const map = new Map<number, Bar>();
    // Свежие числа срока ложатся поверх ленты. Крайние столбики в нём обрезаны, подпись у них честная
    // Вкладка спала, и лента кончилась раньше срока: без неё, иначе в ряду была бы дыра
    const near = tape?.step === step && (tape.starts.at(-1) ?? 0) + step >= d.starts[0]!;
    for (const x of near ? [tape!, d] : [d]) {
      const [lines, rough] = [my.lines(x), my.rough?.(x)];
      x.starts.forEach((at, i) => {
        const start = barOf(at, step);
        const end = Math.min(start + step, x.view.past ? x.view.to : Infinity);
        map.set(start, { at, end, values: lines.map((list) => list[i]!), rough: !!rough?.[i], likely: null });
      });
    }
    const bars = [...map.values()].sort((a, b) => a.at - b.at);
    const since = Math.min(bars[0]!.at, near ? tape!.starts[0]! : Infinity);
    const till = bars.length - 1;
    const next = barOf(bars[till]!.at, step) + step;
    const live = next > now;
    if (live) {
      const hopes = my.hopes?.(d) ?? (tape && my.hopes?.(tape)) ?? [];
      for (const at of barsOf(next, dayOf(now) + DAY, step))
        bars.push({ at, end: at + step, values: my.rows.map(() => null), rough: false, likely: null });
      // Прогноз идущего деления это всё деление, обрезанному он не подходит
      const cut = bars[till]!.end < next;
      hopes.forEach((x, i) => bars[till + i] && !(cut && !i) && (bars[till + i]!.likely = x));
    }
    const place = (at: number) => bars.findIndex((x) => barOf(x.at, step) === barOf(at, step));
    const last = bars.length - 1;
    const { period } = want;
    if (seen) {
      const to = period && "to" in period ? place(seen[1] - 1) : Math.min(last, till + margin);
      return { bars, since, till, live, from: place(seen[0]), to };
    }
    // Сутки показываем целиком, с местом до шести утра: утром график не растягивается в один столб
    const to = view.past ? place(view.to - 1) : view.span === "day" ? last : Math.min(last, till + margin);
    return { bars, since, till, live, from: place(view.from), to };
  }
  function plot(d: C) {
    /** Часов за эти сутки уже нет: пустой график показал бы нули, которых не было */
    graph.root.hidden = !d.starts.length;
    if (!d.starts.length) return;
    line = lay(d);
    const { bars, till, from, to } = line;
    const hope = bars.some((x) => x.likely);
    graph.set({
      about: my.about,
      starts: bars.map((x) => x.at),
      step: d.step,
      names: bars.map((x) => stretch(x.at, x.end)),
      till,
      open: bars[till]!.end > page!.now,
      view: [from, to],
      rough: bars.map((x) => x.rough),
      format: my.format ?? num,
      whole: !my.format,
      rows: my.rows.map((r, k) => ({
        ...r,
        values: bars.map((x) => x.values[k]!),
        ahead: hope ? bars.map((x) => x.likely?.[k] ?? null) : [],
      })),
      limit: my.limit?.(page!),
      pick: d.step === DAY ? (i) => choose(dateOf(dayOf(bars[i]!.at)), true) : undefined,
    });
  }
  /** Что сейчас видно, точно, а не по краям столбиков: у четырёх часов крайние обрезаны границами периода */
  function frame({ view }: C, { bars, till, from, to }: NonNullable<typeof line>): readonly [number, number] {
    if (seen) return seen;
    // Свой период по сейчас кончается вместе с этим часом, а столбик может идти и дальше
    return [bars[from]!.at, view.span === "own" && !view.past && to === till ? view.to : bars[to]!.end];
  }
  /** Выбрали мышью: срок с first по end, границы ровно по часам. Дошёл до идущего часа: значит, по сейчас */
  function choice(first: number, end: number) {
    const { bars, till } = line!;
    const now = barOf(page!.now, HOUR) + HOUR;
    const live = line!.live && end >= now;
    const future = live && end > now ? bars.findIndex((x) => full(x) >= end) - till : 0;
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
    const { bars, since, till } = line;
    const [first, end] = frame(card, line);
    // Четверть часа это сдвиг на час: период стоит по часам
    const whole = Math.sign(by) * Math.max(HOUR, Math.round(Math.abs(by) / HOUR) * HOUR);
    const most = Math.max(0, Math.min(full(bars.at(-1)!) - end, barOf(bars[till]!.at, HOUR) - first));
    const far = Math.max(Math.min(0, since - first), Math.min(most, whole));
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
    const chosen = period && "last" in period ? period.last : null;
    for (const { b, step: own } of steps) {
      b.disabled = !card?.steps.includes(own);
      b.setAttribute("aria-pressed", String(own === (query() === drawn ? card?.step : (step ?? card?.step))));
    }
    bar.hidden = !card?.steps.length;
    for (const { b, hours } of lasts) b.setAttribute("aria-pressed", String(hours === chosen));
    field.classList.toggle("on", chosen !== null && !lasts.some((x) => x.hours === chosen));
    reset.hidden = !period;
    if (chosen !== null && document.activeElement !== last) last.value = String(chosen);
  }
  for (const { b, step } of steps)
    // Период тот же, меняется только деление
    b.onclick = () => set({ ...want, step: !want.period && page && step === my.of(page).step ? null : step });
  for (const { b, hours } of lasts) b.onclick = () => set({ period: { last: hours }, step: null });
  const typed = () => {
    const n = last.valueAsNumber;
    if (!Number.isInteger(n) || n < 1 || n > MOST) return say(`От 1 до ${MOST} часов`);
    say("");
    set({ period: { last: n }, step: null });
  };
  last.onchange = typed;
  last.onkeydown = (e) => e.key === "Enter" && typed();
  reset.onclick = () => {
    set(USUAL);
    last.focus(); // сама кнопка спряталась
  };
  cards.push({ draw, forget });
}
