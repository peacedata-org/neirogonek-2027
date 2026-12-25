/** Страница хозяина: сервер сам присылает изменившиеся числа, до раза в секунду. Скрытая вкладка связь закрывает. */
import "./admin.css";
import { DAY, dateOf, dayFrom, dayOf, MINUTE } from "../day.ts";
import type { AdminData } from "../shared.ts";
import type { Entry } from "../server/journal.ts";
import { GUIDE, TILES } from "../tiles.ts";
import { Chart, make, rows } from "./chart.ts";
import { $, all } from "./dom.ts";
import { fails } from "./fail.ts";
import { drawLinks } from "./links.ts";
import { QUICK } from "./tour.ts";

fails();
/** Столько молчит сервер, прежде чем скажем об этом */
const QUIET = 8000;
const [BLUE, ORANGE, AQUA] = ["var(--s1)", "var(--s2)", "var(--s3)"];
export const num = (x: number) => Math.round(x).toLocaleString("ru");
const percent = (x: number) => `${Math.round(x * 100)}%`;
const ms = (x: number) =>
  x >= 1000
    ? `${(x / 1000).toFixed(1).replace(".", ",")} с`
    : `${x < 10 ? x.toFixed(1).replace(".", ",") : Math.round(x)} мс`;
const UNITS = ["Б", "КБ", "МБ", "ГБ", "ТБ"];
function size(x: number) {
  const k = x > 0 ? Math.min(4, Math.floor(Math.log10(x) / 3)) : 0;
  const v = x / 1000 ** k;
  return `${v >= 10 || !k ? Math.round(v) : v.toFixed(1).replace(".", ",")} ${UNITS[k]}`;
}
const bits = (x: number) =>
  x * 8 >= 1e6
    ? `${((x * 8) / 1e6).toFixed(x * 8 < 1e7 ? 1 : 0).replace(".", ",")} Мбит/с`
    : `${Math.round((x * 8) / 1000)} кбит/с`;
const maybe = (x: number | null, f: (x: number) => string) => (x === null ? "…" : f(x));
/** Одно, два, пять */
function many(n: number, one: string, two: string, five: string) {
  const [a, b] = [Math.round(n) % 10, Math.round(n) % 100];
  return `${num(n)} ${a === 1 && b !== 11 ? one : a > 1 && a < 5 && (b < 10 || b > 20) ? two : five}`;
}
// Сервер, гости и сутки живут по Москве, где бы ни был хозяин
const when = (at: number, how: Intl.DateTimeFormatOptions) =>
  new Date(at).toLocaleString("ru", { timeZone: "Europe/Moscow", ...how });
const clock = (at: number) => when(at, { hour: "2-digit", minute: "2-digit" });
export const date = (at: number) => when(at, { day: "numeric", month: "short" });

const SIGN = {
  good: "M5 12l5 5L20 7",
  warn: "M12 4l9 16H3zM12 10v4M12 17v.5",
  bad: "M6 6l12 12M18 6L6 18",
};
function sign(kind: keyof typeof SIGN, title: string, text = "") {
  const e = make("article", kind);
  e.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SIGN[kind]}"/></svg>`;
  e.append(make("div", "", "", make("h3", "", title), ...(text ? [make("p", "", text)] : [])));
  return e;
}

/** Что показываем: day, week, month или прошлые сутки датой. Лежит в адресе: переживает обновление и открывается закладкой */
const wanted = () => {
  const x = location.hash.slice(1);
  return ["week", "month"].includes(x) || dayFrom(x) !== null ? x : "day";
};
let span = wanted();
let last: AdminData | null = null;
let heard = 0;

// Вход

function door(open: boolean) {
  $("door").hidden = !open;
  $("desk").hidden = open;
  if (open) $("key").focus();
}
$("door").onsubmit = async (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>("key");
  const button = $("door").querySelector("button")!;
  button.disabled = true;
  const status = await fetch("/admin/enter", { method: "POST", body: input.value }).then(
    (r) => r.status,
    () => 0,
  );
  button.disabled = false;
  const why = { 0: "Нет связи", 401: "Ключ не подошёл", 429: "Слишком много попыток. Подождите 15 минут" }[status];
  $("wrong").textContent = status === 204 ? "" : (why ?? "Не получилось войти");
  if (status !== 204) return input.select();
  input.value = "";
  await load();
  if (!$("door").hidden) $("wrong").textContent = "Браузер не сохранил вход. Откройте страницу по HTTPS";
};
$("leave").onclick = async () => {
  await fetch("/admin/leave", { method: "POST" }).catch(() => {});
  hang();
  last = null;
  door(true);
};

// Данные

let asked = 0;
let line: WebSocket | null = null;
let again: ReturnType<typeof setTimeout> | undefined;
let pause = 1000;
/** Первые числа берём обычным запросом: он скажет, впускают ли нас. Дальше живая связь */
async function load() {
  clearTimeout(again);
  const mine = ++asked;
  const r = await fetch(`/admin/data?span=${span}`, { signal: AbortSignal.timeout(9000) }).catch(() => null);
  if (mine !== asked) return; // уже спросили за другой срок
  if (r?.status === 401) return door(true);
  if (r?.ok) {
    take((await r.json()) as AdminData);
    door(false);
    draw(last!);
    listen();
  } else {
    if (!last) {
      door(true);
      $("wrong").textContent = "Сервер не отвечает";
    } else retry();
  }
  signs();
}
export function take(part: Partial<AdminData>) {
  last = { ...last, ...part } as AdminData;
  // Сервер понял срок по-своему: в адресе был завтрашний день, или часы здесь спешат
  if (part.view && part.view.span !== span) choose(part.view.span);
  heard = Date.now();
  $("scope").classList.remove("old");
}
function retry() {
  clearTimeout(again);
  again = setTimeout(() => void load(), pause);
  pause = Math.min(pause * 2, 10_000);
}
function hang() {
  clearTimeout(again);
  asked++;
  const old = line;
  line = null;
  old?.close();
}
/** Что показывать: срок и отбор в журнале */
const tell = () => {
  if (line?.readyState !== WebSocket.OPEN) return;
  line.send(JSON.stringify({ span, q: $<HTMLInputElement>("q").value, level: $<HTMLSelectElement>("level").value }));
};
type News = Partial<AdminData> & { span: string; journal?: Entry[] };
function listen() {
  hang();
  const ws = new WebSocket(`${location.origin.replace("http", "ws")}/admin/live`);
  line = ws;
  ws.onopen = tell;
  ws.onmessage = (e) => {
    const { span: about, journal, ...part } = JSON.parse(String(e.data)) as News;
    if (ws !== line || about !== span) return;
    pause = 1000;
    take(part);
    if (Object.keys(part).some((k) => k !== "now")) draw(last!);
    if (journal) drawJournal(journal);
    signs();
  };
  ws.onclose = () => {
    if (ws !== line) return;
    line = null;
    retry();
  };
}
function signs() {
  if (!last) return;
  const quiet = Date.now() - heard > QUIET;
  $("fresh").textContent =
    `${quiet ? "Данные от " : ""}${when(last.now, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
  $("fresh").classList.toggle("live", !quiet && line?.readyState === WebSocket.OPEN);
  const list = quiet
    ? [
        sign(
          "bad",
          "Сервер не отвечает",
          "Проверьте интернет здесь и откройте сайт с телефона. Не открывается: дело в сервере",
        ),
      ]
    : last.signs.length
      ? last.signs.map((x) => sign(x.level, x.what, x.todo))
      : [sign("good", "Всё хорошо")];
  put("signs", ...list);
}
/** Меняем только то, что поменялось: иначе читалка с экрана повторяла бы одно и то же, а выделение и раскрытое сбивались */
export function put(id: string, ...list: Node[]) {
  blend($(id), make("div", "", "", ...list));
}
function blend(old: Element, fresh: Element) {
  const [a, b] = [[...old.childNodes], [...fresh.childNodes]];
  const alike = a.length === b.length && a.every((x, i) => x.nodeName === b[i]!.nodeName);
  if (!alike) return old.replaceChildren(...b);
  a.forEach((x, i) => {
    const y = b[i]!;
    if (!(x instanceof Element)) {
      if (x.nodeValue === y.nodeValue) return;
      x.nodeValue = y.nodeValue;
      if (old.matches(".stat b, .sum b, .rows b, .sheet td")) blink(old);
      return;
    }
    const e = y as Element;
    for (const { name } of [...x.attributes]) if (!e.hasAttribute(name)) x.removeAttribute(name);
    for (const { name, value } of e.attributes) if (x.getAttribute(name) !== value) x.setAttribute(name, value);
    blend(x, e);
  });
}
/** Число сменилось: коротко подсвечиваем */
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const blink = (e: Element) => calm.matches || e.animate([{ color: "var(--s1)" }, {}], { duration: 900 });

// Срок

const today = () => dayOf(last?.now ?? Date.now());
/** Начало открытых суток. null: показаны 7 или 30 дней */
const shown = () => (span === "day" ? today() : dayFrom(span));
/** trail: «Назад» в браузере вернёт к прежнему сроку */
function choose(to: string, trail = false) {
  span = to === dateOf(today()) ? "day" : to;
  history[trail ? "pushState" : "replaceState"](null, "", span === "day" ? location.pathname : `#${span}`);
  turn();
}
function turn() {
  mark();
  $("scope").classList.add("old");
  if (line?.readyState === WebSocket.OPEN) tell();
  else if (last) void load();
}
addEventListener("popstate", () => {
  span = wanted();
  turn();
});
const field = $<HTMLInputElement>("date");
function mark() {
  const [now, at] = [today(), shown()];
  for (const b of all("[data-span]")) {
    const on = { day: at === now, yesterday: at === now - DAY }[b.dataset.span!] ?? b.dataset.span === span;
    b.setAttribute("aria-pressed", String(on));
  }
  field.value = at === null ? "" : dateOf(at);
  field.max = dateOf(now);
  const first = last?.view.first ?? null;
  field.min = first === null ? "" : dateOf(first);
  // Не disabled: клавиатура потеряла бы место, дойдя до края
  $("back").setAttribute("aria-disabled", String(at !== null && first !== null && at <= first));
  $("forth").setAttribute("aria-disabled", String(at !== null && at >= now));
  $("back").hidden = $("forth").hidden = at === null;
}
for (const b of all("[data-span]"))
  b.onclick = () => choose(b.dataset.span === "yesterday" ? dateOf(today() - DAY) : b.dataset.span!);
for (const [id, step] of [
  ["back", -DAY],
  ["forth", DAY],
] as const)
  $(id).onclick = () => $(id).getAttribute("aria-disabled") !== "true" && choose(dateOf(shown()! + step));
// Дату набирают по одной цифре, и на полпути она бывает любой: берём только подходящую
field.onchange = () => field.value && field.validity.valid && choose(field.value);
field.onblur = () => {
  const at = dayFrom(field.value);
  if (at === null || at === shown()) mark();
  else choose(at > today() ? "day" : field.value); // раньше первых суток: страница сама скажет, что данных нет
};
mark();

// Блоки. Графики живут всё время, остальное собираем заново

const charts = new Map<string, Chart>();
function chart(id: string) {
  const c = charts.get(id) ?? new Chart();
  charts.set(id, c);
  return c;
}
/** Место для чисел и графиков блока */
function room(id: string, ...kids: string[]) {
  const box = $(id);
  if (!box.children.length)
    box.append(
      ...kids.map((k) => (k.startsWith("#") ? chart(k).root : Object.assign(make("div"), { id: `${id}-${k}` }))),
    );
}
const stat = (name: string, value: string, note = "", mood = "") =>
  make(
    "div",
    `stat ${mood}`.trim(),
    "",
    make("span", "", name),
    make("b", "", value),
    ...(note ? [make("small", "", note)] : []),
  );
const stats = (...list: Node[]) => make("div", list.length === 3 ? "stats three" : "stats", "", ...list);
export const none = (text: string) => make("p", "none", text);

/** Чек: сверху итог, под ним слагаемые. under: «из них», в сумму не идёт */
type Part = { name: string; n: number; mood?: string; under?: boolean };
const split = (parts: Part[]) =>
  make(
    "ul",
    "parts",
    "",
    ...parts.map((x) =>
      make(
        "li",
        [x.under ? "under" : "", x.n ? (x.mood ?? "") : "nil"].filter(Boolean).join(" "),
        "",
        make("span", "", x.name),
        make("b", "", num(x.n)),
      ),
    ),
  );
const sum = (name: string, total: number, parts: Part[] = []) =>
  make("div", "sum", "", make("h3", "", name), make("b", "", num(total)), ...(parts.length ? [split(parts)] : []));
/** Таблица из чисел, первая колонка с названиями */
const sheet = (heads: string[], lines: [string | Node, ...string[]][], name = "") =>
  make(
    "table",
    `sheet ${name}`.trim(),
    "",
    make("tr", "", "", ...heads.map((h) => make("th", "", h))),
    ...lines.map(([head, ...cells]) =>
      make("tr", "", "", make("th", "", "", head), ...cells.map((x) => make("td", x === "0" ? "nil" : "", x))),
    ),
  );
const add = (all: number[]) => all.reduce((x, y) => x + y, 0);

/** Главное число свёрнутого раздела: видно, стоит ли открывать */
export function key(id: string, text: string, mood = "") {
  const e = $(`f-${id}`).querySelector(".key")!;
  e.className = `key ${mood}`.trim();
  if (e.textContent !== text) e.textContent = text;
}
/** На телефоне разделы сначала свёрнуты, на большом экране открыты. Что поменял хозяин, помним */
const FOLDS = "folds";
const folds = (() => {
  try {
    return JSON.parse(localStorage.getItem(FOLDS) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
})();
for (const e of all("details.card") as NodeListOf<HTMLDetailsElement>) {
  e.open = folds[e.id] ?? matchMedia("(min-width: 760px)").matches;
  e.querySelector("summary")!.onclick = () => {
    folds[e.id] = !e.open;
    try {
      localStorage.setItem(FOLDS, JSON.stringify(folds));
    } catch {
      // память закрыта, раздел всё равно откроется
    }
  };
}

const DOING: Record<string, string> = {
  clip: "Клип",
  game: "Игра",
  story: "Передача",
  menu: "Меню",
  studio: "Студия",
  rest: "Едят",
  tv: "Обычный канал",
  pause: "Пауза",
  wait: "Не включили",
  off: "Экран закрыт",
};
const PLAYS: Record<string, string> = { own: "Вопросы от своих", guide: GUIDE };
for (const t of TILES) if (t.game ?? t.story) PLAYS[(t.game ?? t.story)!] = t.name;
const WHY: Record<string, string> = {
  bot: "YouTube просит проверку",
  age: "18+",
  private: "Закрытый ролик",
  geo: "Недоступен в стране сервера",
  gone: "Удалён",
  blocked: "Убран по жалобе",
  long: "Длиннее 3 часов",
  busy: "Уже качались два длинных",
  heavy: "Слишком тяжёлый",
  live: "Прямой эфир",
  format: "Не тот формат",
  slow: "Площадка не ответила",
  queue: "Очередь полна",
  full: "Нет места",
  other: "Другое",
};

/** «24 декабря». Давнюю дату без года не узнать */
const long = (at: number) =>
  when(at, { day: "numeric", month: "long", ...(today() - at > 300 * DAY ? { year: "numeric" } : {}) });
let marked = "";
/** Какой срок открыт и чего о нём нельзя узнать */
function drawSpan({ view, starts, now }: AdminData) {
  // Сменились сутки или нашлось начало статистики. Чаще нельзя: сбили бы того, кто набирает дату
  const key = `${dayOf(now)} ${view.first}`;
  if (key !== marked) mark();
  marked = key;
  const { from, to, past, first } = view;
  const single = to - from === DAY;
  const weekday = when(from, { weekday: "long" });
  const name = !past ? "Сегодня" : to === dayOf(now) ? "Вчера" : weekday[0]!.toUpperCase() + weekday.slice(1);
  const hours = view.began ? `с ${clock(view.began)}` : past ? "6:00–6:00" : "с 6:00";
  const note = !single || view.empty ? "" : starts.length ? hours : "только итоги";
  put(
    "since",
    make("h2", "", single ? `${name}, ${long(from)}` : `С ${long(from)} по ${long(to - DAY)}`),
    ...(note ? [make("p", "", note)] : []),
  );
  $("scope").hidden = view.empty;
  $("void").hidden = !view.empty;
  if (view.empty)
    put(
      "void",
      make("h2", "", `За ${long(from)} данных нет`),
      none(
        first !== null && from < first
          ? `Статистика есть с ${when(first, { day: "numeric", month: "long", year: "numeric" })}`
          : "Сервер в эти сутки не работал",
      ),
    );
  // Прошлые сутки подписываем у каждого раздела: долистали до песен, и видно, что это не сегодня
  for (const h of all("#scope h2")) h.dataset.when = past ? date(from) : "";
}

/** Всё считаем занятыми местами, поэтому слагаемые под каждым числом сходятся с ним и друг с другом */
function drawNow({ census: c, limit }: AdminData) {
  const free = Math.max(0, limit - c.taken);
  put(
    "now",
    sum(
      "Вечера",
      c.rooms,
      Object.entries(c.doing)
        .sort((a, b) => b[1] - a[1])
        .map(([k, n]) => ({ name: DOING[k] ?? k, n })),
    ),
    sum("Экраны", c.tv + c.pc + c.phone, [
      { name: "Телевизоры", n: c.tv },
      { name: "Компьютеры", n: c.pc },
      { name: "Телефоны", n: c.phone },
    ]),
    sum("Места", c.taken + free, [
      { name: "Вечера", n: c.rooms },
      { name: "Лендинг", n: c.demos },
      { name: "Свободно", n: free, mood: c.taken >= limit * 0.85 ? "warn" : "" },
    ]),
    sum("Пульты", c.remotes),
  );
}

/** Кто был: одно число и три разных его деления. До нового счёта гостей не знали, только вкладки лендинга */
function drawGuests(d: AdminData) {
  const p = d.people;
  const total = (n: number, ...notes: string[]) =>
    make("p", "total", "", make("b", "", num(n)), make("span", "", notes.filter(Boolean).join(", ")));
  room("guests-plot", "#guests");
  if (p.stale) return put("guests-sum", total(d.landed, "вкладки лендинга"));
  // Накануне считали не весь день: сравнивать не с чем
  const was = d.before?.partial ? undefined : d.before?.people?.guests;
  const { since } = p;
  put(
    "guests-sum",
    total(
      p.guests,
      d.view.to - d.view.from > DAY ? "в среднем за день" : "",
      was === undefined ? "" : `накануне ${num(was)}`,
      since ? `с ${date(since.day)}${since.at === null ? "" : `, ${clock(since.at)}`}` : "",
    ),
    split([
      { name: "Смотрели", n: p.watched },
      { name: "от 5 минут", n: p.stayed, under: true },
      { name: "Держали пульт", n: p.pults },
      { name: "Заглянули", n: p.looked },
    ]),
    split([
      { name: "Телевизоры", n: p.kinds.tv },
      { name: "Компьютеры", n: p.kinds.pc },
      { name: "Телефоны", n: p.kinds.phone },
    ]),
    split([
      { name: "Впервые", n: Math.min(p.fresh, p.guests) },
      { name: "Вернулись", n: Math.max(0, p.guests - p.fresh) },
    ]),
  );
}

function draw(d: AdminData) {
  const { past } = d.view;
  const day = d.step < DAY;
  // Сутки рисуем целиком, с пустым местом до шести утра: утром график не растягивается в один столб
  const slots = day ? Array.from({ length: 24 }, (_, i) => d.view.from + i * d.step) : d.starts;
  const ticks = slots.map((t) => (day ? when(t, { hour: "2-digit" }) : date(t)));
  const names = slots.map((t) => (day ? `${date(t)}, ${clock(t)}–${clock(t + d.step)}` : `Сутки с ${date(t)}, 6:00`));
  const pick = day ? undefined : (i: number) => choose(dateOf(d.starts[i]!), true);
  const x = { ticks, names, whole: num, open: !past, pick };
  /** Часов за эти сутки уже нет: пустой график показал бы нули, которых не было */
  const hours = d.starts.length > 0;
  const plotted = (id: string, plot: Parameters<Chart["set"]>[0]) => {
    const box = chart(id);
    box.root.hidden = !hours;
    if (hours) box.set(plot);
  };
  const both = (...notes: string[]) => notes.filter(Boolean).join(", ");
  drawSpan(d);
  drawNow(d);
  drawGuests(d);
  plotted("#guests", {
    ...x,
    about: d.people.stale ? "Вкладки лендинга и открытые вечера по времени" : "Гости и те, кто смотрел, по времени",
    kind: "bars",
    format: num,
    series: d.people.stale
      ? [
          { name: "Пришли на лендинг", color: BLUE, values: d.land },
          { name: "Открыли эфир", color: ORANGE, values: d.opened },
        ]
      : [
          { name: "Гости", color: BLUE, values: d.guests },
          { name: "Смотрели", color: ORANGE, values: d.watched },
        ],
  });

  drawLinks(d);
  drawSms(d);

  // Новые вечера: каждый шаг складывается из телевизоров, компьютеров и телефонов
  const ways = [d.ways.tv, d.ways.pc, d.ways.phone];
  const opened = add(ways.map((w) => w[0]!));
  key("ways", num(opened));
  put(
    "ways",
    opened
      ? sheet(
          ["", "Всего", "ТВ", "ПК", "Телефон"],
          (
            [
              ["Открыли", 0],
              ["Включили", 2],
              ["5 минут", 3],
              ["30 минут", 4],
              ["Час", 5],
              ["С пультом", 1],
            ] as const
          ).map(([name, i]) => [name, num(add(ways.map((w) => w[i]!))), ...ways.map((w) => num(w[i]!))]),
          "five",
        )
      : none(past ? "Не было" : "Пока нет"),
  );

  room("studio", "sum", "#peak");
  key(
    "studio",
    d.refused ? `не пустили ${num(d.refused)}` : `пик ${num(d.crowd)} из ${num(d.limit)}`,
    d.refused ? "bad" : "",
  );
  put(
    "studio-sum",
    stats(
      stat("Пик вечеров", num(d.evenings)),
      stat("Пик мест", num(d.crowd), `из ${num(d.limit)}`),
      stat("Не пустили", num(d.refused), "", d.refused ? "bad" : ""),
      stat("Эфир шёл", d.minutes < 120 ? `${num(d.minutes)} мин` : `${num(d.minutes / 60)} ч`),
    ),
  );
  plotted("#peak", {
    ...x,
    about: "Наибольшее число занятых мест по времени",
    kind: "lines",
    format: num,
    series: [{ name: "Занято мест", color: BLUE, values: d.peak }],
    limit: { name: "Предел", value: d.limit },
  });

  // Песни
  const TOP = 5;
  const top = (title: string, of: (s: AdminData["songs"][number]) => number, open = false) => {
    const all = d.songs.filter(of).sort((a, b) => of(b) - of(a));
    return part(
      title,
      add(all.map(of)),
      rows(all.slice(0, TOP).map((s) => ({ name: s.name, part: of(s) / of(all[0]!), value: num(of(s)) }))),
      open,
    );
  };
  const skips = d.songs
    .filter((s) => s.played >= 5 && s.skipped)
    .sort((a, b) => b.skipped / b.played - a.skipped / a.played);
  const played = add(d.songs.map((s) => s.played));
  key("songs", `сыграли ${num(played)}`);
  keepOpen(
    "songs",
    top("Звучали", (s) => s.played, true),
    top("Заказывали", (s) => s.ordered),
    part(
      "Пропускали",
      add(d.songs.map((s) => s.skipped)),
      rows(
        skips.slice(0, TOP).map((s) => ({
          name: s.name,
          part: s.skipped / s.played,
          value: `${num(Math.min(s.skipped, s.played))} из ${num(s.played)}`,
        })),
        "long",
      ),
    ),
    ...(d.broken.length
      ? [
          part(
            "Не открылись",
            add(d.broken.map(([, n]) => n)),
            rows(d.broken.slice(0, TOP).map(([name, n]) => ({ name, part: n / d.broken[0]![1], value: num(n) }))),
          ),
        ]
      : []),
  );

  // Игры
  key("games", `сыграли ${num(add(d.games.map((g) => g.n)))}`);
  put(
    "games",
    ...(d.games.length
      ? [
          sheet(
            ["", "Начали", "До конца"],
            d.games.map((g) => [PLAYS[g.id] ?? g.id, num(g.n), num(Math.min(g.done, g.n))]),
          ),
        ]
      : [none(past ? "Никто не играл" : "Пока никто не играл")]),
    split([{ name: "Вопросы Аркадию", n: d.asks }]),
  );

  // Туториал: начали = до конца + бросили. Шаги знаем только у нынешней версии, прежние и ещё не кончившие в «Остальных»
  const tour = (end: string) => add(d.tour.filter(([k]) => k.endsWith(`:${end}`)).map(([, n]) => n));
  const done = tour("done");
  const steps = new Map(d.tour);
  const quits = QUICK.map((s, i) => ({ name: s.text, n: steps.get(`${QUICK.length}:${i}`) ?? 0 }))
    .filter((s) => s.n)
    .sort((a, b) => b.n - a.n);
  const known = add(quits.map((s) => s.n));
  const began = Math.max(tour("start"), done + known);
  const shownQuits = quits.slice(0, TOP);
  const others = began - done - add(shownQuits.map((s) => s.n));
  key("tour", began ? `прошли ${num(done)} из ${num(began)}` : "0");
  put(
    "tour",
    ...(began
      ? [
          stats(stat("Начали", num(began)), stat("До конца", num(done)), stat("Бросили", num(began - done))),
          rows(
            [...shownQuits, ...(others ? [{ name: "Остальные", n: others }] : [])].map((s) => ({
              name: s.name,
              part: s.n / Math.max(1, began - done),
              value: num(s.n),
            })),
          ),
        ]
      : [none(past ? "Не проходили" : "Пока не проходили")]),
  );

  // Помощники. Прошлые сутки: что отвечает сейчас, к ним не относится, судим по их сбоям
  const refusals = add(d.clip.why.map(([, n]) => n));
  const helpers = (
    [
      ["Голос", d.voice, d.voice.bad, d.voice.queue],
      ["Нейросеть", d.brain, d.brain.bad, 0],
      ["Клипы по ссылке", d.clip, refusals, d.clip.queue],
    ] as const
  ).map(([name, s, bad, queue]) => {
    const asleep = !past && s === d.brain && !d.brain.awake;
    const sick = !asleep && (past ? s.bad > 0 : s.streak >= 3);
    const word = asleep
      ? "нет ключа"
      : !s.ok && !bad
        ? "не звали"
        : sick
          ? past
            ? "были сбои"
            : "не отвечает"
          : past
            ? "без сбоев"
            : "работает";
    const mood = asleep || (!s.ok && !bad) ? "idle" : sick ? "warn" : "good";
    const wait = !past && queue ? `, ждут ${num(queue)}` : "";
    return { name, mood, word, line: [name, `${word}${wait}`, s.ok, bad] as const };
  });
  const sick = helpers.filter((x) => x.mood === "warn");
  const lost = add(helpers.map((x) => x.line[3]));
  key(
    "helpers",
    !sick.length ? "без сбоев" : past ? `не вышло ${num(lost)}` : `не отвечает: ${sick.map((x) => x.name).join(", ")}`,
    sick.length ? "warn" : "",
  );
  put(
    "helpers",
    sheet(
      ["", "Вышло", "Не вышло"],
      helpers.map(({ mood, line: [name, word, ok, bad] }) => [
        make("div", mood, name, make("em", "", word)),
        num(ok),
        num(bad),
      ]),
    ),
    ...(refusals
      ? [make("h3", "", "Почему клипы не вышли"), split(d.clip.why.map(([k, n]) => ({ name: WHY[k] ?? k, n })))]
      : []),
  );

  // Сервер
  const m = d.machine;
  room("machine", "sum", "more");
  if (!$("machine-more").children.length)
    $("machine-more").append(
      make("details", "part", "", make("summary", "", "Графики"), Object.assign(make("div"), { id: "machine-plots" })),
    );
  const drops = stat("Обрывы экранов", num(m.drops));
  /** Не видим сеть всей машины, только приложения: клипы раздаёт Caddy */
  const [rate, sent] = m.whole ? ["Отдаём", "Отдали"] : ["Отдаём без клипов", "Отдали без клипов"];
  /** Прошлые сутки: среднее и пик вместо «сейчас» */
  const range = (title: string, of: [number, number] | null, f: (x: number) => string) =>
    stat(title, of ? f(of[0]) : "…", of ? `пик ${f(of[1])}` : "");
  key(
    "machine",
    m.day ? (m.day.cpu ? `процессор до ${percent(m.day.cpu[1])}` : "") : `процессор ${maybe(m.cpu, percent)}`,
  );
  put(
    "machine-sum",
    m.day
      ? stats(
          range("Процессор", m.day.cpu, percent),
          range("Память", m.day.memory, percent),
          stat("Диск", m.day.disk ? percent(m.day.disk[1]) : "…"),
          range("Ответ сервера", m.day.answer, ms),
          range(rate, m.day.rate, bits),
          stat(sent, size(m.sent)),
          drops,
        )
      : stats(
          stat("Процессор", maybe(m.cpu, percent), "", (m.cpu ?? 0) >= 0.85 ? "warn" : ""),
          stat("Память", maybe(m.memory, percent), "", (m.memory ?? 0) >= 0.9 ? "warn" : ""),
          stat(
            "Диск",
            maybe(m.disk, percent),
            m.free === null ? "" : `свободно ${size(m.free)}`,
            (m.disk ?? 0) >= 0.9 ? "warn" : "",
          ),
          stat("Ответ сервера", maybe(m.answer, ms)),
          stat(rate, maybe(m.rate, bits)),
          stat(sent, size(m.sent)),
          drops,
          stat("Работает с", clock(d.started), both(date(d.started), d.version)),
        ),
  );
  const plots = $("machine-plots");
  $("machine-more").hidden = !hours;
  const plot = (
    id: string,
    title: string,
    p: Omit<Parameters<Chart["set"]>[0], "ticks" | "names" | "open" | "whole" | "pick">,
  ) => {
    const box = chart(id);
    if (!box.root.isConnected) plots.append(make("div", "", "", make("h3", "", title), box.root));
    if (hours) box.set({ ...x, ...p });
  };
  plot("#load", "Процессор и память", {
    about: "Загрузка процессора и памяти по времени",
    kind: "lines",
    format: percent,
    top: 1,
    series: [
      { name: "Процессор, в среднем", color: BLUE, values: m.cpuLine },
      { name: "Память, пик", color: ORANGE, values: m.memoryLine },
    ],
  });
  plot("#rate", "Отдаём в сеть", {
    about: "Скорость отдачи по времени",
    kind: "lines",
    format: bits,
    series: [{ name: "Отдаём", color: AQUA, values: m.rateLine }],
  });
  plot("#answer", "Время ответа", {
    about: "Время ответа по времени",
    kind: "lines",
    format: ms,
    series: [{ name: "95 из 100 не дольше", color: BLUE, values: m.answerLine }],
  });
  plot("#drops", "Обрывы экранов", {
    about: "Обрывы связи с экранами по времени",
    kind: "bars",
    format: num,
    series: [{ name: "Обрывы", color: ORANGE, values: m.dropBars }],
  });
}
/** Свёрнутый список со своим итогом */
export function part(title: string, total: number, inside: Node, open = false) {
  const e = make(
    "details",
    "part",
    "",
    make("summary", "", "", make("span", "", title), make("b", "", num(total))),
    inside,
  );
  (e as HTMLDetailsElement).open = open;
  return e;
}
/** Обновление не должно захлопывать раскрытое */
export function keepOpen(id: string, ...list: HTMLElement[]) {
  const old = [...$(id).querySelectorAll("details")];
  for (const e of list as HTMLDetailsElement[]) {
    const name = (o: HTMLElement) => o.querySelector("summary span")!.textContent;
    const was = old.find((o) => name(o) === name(e));
    if (was) e.open = was.open;
  }
  put(id, ...list);
}

// СМС-чат

/** Какое окно открыто на телефоне. На большом экране видны все три */
let tab = "air";
/** Сообщение переезжает из «В эфире» в «Уже ушли», когда вышло его время */
function drawSms({ sms: { on, till, air, gone, refused }, now }: AdminData) {
  const button = (text: string, name: string, data: Record<string, string>) => {
    const b = make("button", name, text) as HTMLButtonElement;
    b.type = "button";
    for (const [k, v] of Object.entries(data)) b.setAttribute(`data-${k}`, v);
    return b;
  };
  const left = (at: number) => {
    const m = Math.max(1, Math.ceil((at + till - now) / MINUTE));
    return m > 90 ? `ещё ${Math.round(m / 60)} ч` : `ещё ${m} мин`;
  };
  const day = (at: number) => (dayOf(at) === dayOf(now) ? "" : `${date(at)}, `);
  const windows = [
    ["air", on ? "В эфире" : "Ждут включения", air],
    ["gone", "Уже ушли", gone],
    ["refused", "Не прошли", refused],
  ] as const;
  const talk = ([mood, name, { n, list }]: (typeof windows)[number]) =>
    make(
      "div",
      `talk ${mood}${tab === mood ? " picked" : ""}`,
      "",
      make("h3", "", `${name} `, make("i", "", num(n))),
      list.length
        ? make(
            "ol",
            "",
            "",
            ...list.map((x) =>
              make(
                "li",
                "",
                "",
                make("b", "", x.name),
                make(
                  "small",
                  "",
                  mood === "air"
                    ? left(x.at)
                    : `${day(x.at)}${clock(x.at)}${x.note ? `, ${x.note}` : `–${clock(x.at + till)}`}`,
                ),
                make("p", "", x.text),
                ...(mood === "air" ? [button("Убрать", "quiet", { drop: x.id })] : []),
              ),
            ),
          )
        : none("Пусто"),
    );
  put(
    "sms",
    make(
      "p",
      `turn ${on ? "on" : ""}`.trim(),
      "",
      make("span", "", on ? "Включён" : "Выключен"),
      button(on ? "Выключить" : "Включить", "quiet", { on: String(!on) }),
    ),
    make(
      "div",
      "tabs",
      "",
      ...windows.map(([mood, name, { n }]) => {
        const b = button(name, mood, { tab: mood });
        b.append(make("i", "", num(n)));
        b.setAttribute("aria-pressed", String(tab === mood));
        return b;
      }),
    ),
    make("div", "talks", "", ...windows.map(talk)),
  );
}
$("sms").onclick = async (e) => {
  const b = (e.target as Element).closest("button");
  if (!b) return;
  const { drop, on, tab: to } = b.dataset;
  if (to) {
    tab = to;
    return drawSms(last!);
  }
  b.disabled = true;
  await fetch("/admin/sms", { method: "POST", body: JSON.stringify(drop ? { drop } : { on: on === "true" }) }).catch(
    () => {},
  );
  b.disabled = false; // сама страница обновится через секунду
};

// Журнал

const LEVEL = { error: "Ошибка", warn: "Предупреждение", info: "Заметка" };
/** Сколько записей видно, пока не попросили все */
const FEW = 6;
let every = false;
let log: Entry[] = [];
function drawJournal(list: Entry[]) {
  log = list;
  const stamp = (at: number) => `${date(at)}, ${clock(at)}`;
  // Главное число только по всему журналу, а не по найденному
  if (!$<HTMLInputElement>("q").value && !$<HTMLSelectElement>("level").value) {
    const errors = list.filter((x) => x.level === "error").length;
    key("journal", errors ? many(errors, "ошибка", "ошибки", "ошибок") : "без ошибок", errors ? "bad" : "");
  }
  $("every").hidden = every || list.length <= FEW;
  $("every").textContent = `Показать все ${num(list.length)}`;
  put(
    "journal",
    ...(list.length
      ? [
          make(
            "ol",
            "log",
            "",
            ...(every ? list : list.slice(0, FEW)).map((x) =>
              make(
                "li",
                x.level,
                "",
                make("em", "", LEVEL[x.level]),
                make("span", "from", x.source),
                make("b", "", x.n > 1 ? `×${num(x.n)}` : ""),
                make("p", "", x.text),
                make("small", "", [stamp(x.last), x.place, x.version].filter(Boolean).join(" · ")),
              ),
            ),
          ),
        ]
      : [
          none(
            $<HTMLInputElement>("q").value || $<HTMLSelectElement>("level").value ? "Ничего не нашлось" : "Записей нет",
          ),
        ]),
  );
}
$("every").onclick = () => {
  every = true;
  drawJournal(log);
};
let typing: ReturnType<typeof setTimeout> | undefined;
$("q").oninput = () => {
  clearTimeout(typing);
  typing = setTimeout(tell, 250);
};
$("level").onchange = tell;
$("find").onsubmit = (e) => {
  e.preventDefault();
  tell();
};

setInterval(signs, 1000);
document.addEventListener("visibilitychange", () => {
  if (!last || !$("door").hidden) return;
  if (document.hidden) hang();
  else void load();
});
void load();
