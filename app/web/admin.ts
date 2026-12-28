/** Страница хозяина: сервер сам присылает изменившиеся числа, до раза в секунду. Скрытая вкладка связь закрывает. */
import "./admin.css";
import { drawSongs, closeMusic } from "./admin-music.ts";
import { DAY, dateOf, dayFrom, dayOf, MINUTE } from "../day.ts";
import type { AdminData, SmsLine } from "../shared.ts";
import type { Kind } from "../server/errors.ts";
import type { Entry } from "../server/journal.ts";
import { GUIDE, TILES } from "../tiles.ts";
import { make, rows } from "./chart.ts";
import { $, all } from "./dom.ts";
import { fails } from "./fail.ts";
import { drawLinks } from "./links.ts";
import { Graph, type Plot, type Row } from "./graph.ts";
import { freshen } from "./online.ts";
import { QUICK } from "./tour.ts";

fails();
/** Столько молчит сервер, прежде чем скажем об этом */
const QUIET = 8000;
const [BLUE, ORANGE, AQUA] = ["--s1", "--s2", "--s3"] as const;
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
const ROLE = { main: "основная", spare: "запасная", sms: "СМС-чат" };
const maybe = (x: number | null, f: (x: number) => string) => (x === null ? "…" : f(x));
/** Одно, два, пять */
export function many(n: number, one: string, two: string, five: string) {
  return `${num(n)} ${word(n, one, two, five)}`;
}
function word(n: number, one: string, two: string, five: string) {
  const [a, b] = [Math.round(n) % 10, Math.round(n) % 100];
  return a === 1 && b !== 11 ? one : a > 1 && a < 5 && (b < 10 || b > 20) ? two : five;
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
  if (open) {
    closeMusic();
    $("key").focus();
  }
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
let jumpToSongs = new URLSearchParams(location.search).get("section") === "songs";
function revealSongs() {
  const card = $<HTMLDetailsElement>("f-songs");
  if (!card.open && !card.classList.contains("nil")) card.querySelector("summary")!.click();
  const target = $("scope").hidden ? $("filter") : card;
  if (document.activeElement === $("song-jump")) target.querySelector("summary")?.focus({ preventScroll: true });
  target.scrollIntoView({ block: "start" });
}
$("song-jump").onclick = () => {
  if (($("scope").hidden || $("f-songs").classList.contains("nil")) && span !== "week") {
    jumpToSongs = true;
    choose("week");
  } else revealSongs();
};
$("song-score").onclick = (e) => {
  const b = (e.target as Element).closest<HTMLElement>("[data-day]");
  if (b) choose(dateOf(Number(b.dataset.day)), true);
};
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

const charts = new Map<string, Graph>();
function chart(id: string) {
  const c = charts.get(id) ?? new Graph();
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

/** Главное число свёрнутого раздела: видно, стоит ли открывать. Когда внутри одни нули, раздел не раскрывается */
export function key(id: string, text: string, mood = "", nil = false) {
  const card = $(`f-${id}`) as HTMLDetailsElement;
  const e = card.querySelector(".key")!;
  e.className = `key ${mood}`.trim();
  if (e.textContent !== text) e.textContent = text;
  if (card.classList.contains("nil") === nil) return;
  card.classList.toggle("nil", nil);
  card.querySelector("summary")!.tabIndex = nil ? -1 : 0;
  card.open = !nil && unfolded(card.id);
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
const unfolded = (id: string) => folds[id] ?? matchMedia("(min-width: 760px)").matches;
for (const e of all("details.card") as NodeListOf<HTMLDetailsElement>) {
  e.open = unfolded(e.id);
  e.querySelector("summary")!.onclick = (click) => {
    if (e.classList.contains("nil")) return click.preventDefault();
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
  pult: "Держат пульт",
  read: "Читают лендинг",
};
const PLAYS: Record<string, string> = { own: "Вопросы от своих", guide: GUIDE };
for (const t of TILES) if (t.game ?? t.story) PLAYS[(t.game ?? t.story)!] = t.name;
/** Почему не вышла песня по ссылке гостя. Смысл тот же, что в подсказке самому гостю */
const WHY: Record<Kind, string> = {
  bot: "YouTube принял нас за робота",
  age: "Ролик 18+",
  private: "Ролик только для своих",
  geo: "Ролик закрыт в нашей стране",
  gone: "Ролик удалён или закрыт",
  blocked: "Закрыл правообладатель",
  long: "Ролик длиннее 3 часов",
  heavy: "Ролик слишком тяжёлый",
  live: "Прямой эфир или премьера",
  list: "Канал или плейлист вместо ролика",
  link: "Не ролик",
  short: "Короткая ссылка",
  format: "Телевизор такое видео не покажет",
  slow: "Сайт с роликом не ответил",
  busy: "Уже качались два длинных видео",
  queue: "Очередь была полна",
  full: "На сервере кончилось место",
  other: "Другая причина",
};

/** «24 декабря». Давнюю дату без года не узнать */
const long = (at: number) =>
  when(at, { day: "numeric", month: "long", ...(today() - at > 300 * DAY ? { year: "numeric" } : {}) });
let marked = "";
/** Какой срок открыт и чего о нём нельзя узнать */
function drawSpan({ view, starts, step, now }: AdminData) {
  // Сменились сутки или нашлось начало статистики. Чаще нельзя: сбили бы того, кто набирает дату
  const key = `${dayOf(now)} ${view.first}`;
  if (key !== marked) mark();
  marked = key;
  const { from, to, past, first } = view;
  const single = step < DAY;
  const weekday = when(from, { weekday: "long" });
  const name = !past ? "Сегодня" : to === dayOf(now) ? "Вчера" : weekday[0]!.toUpperCase() + weekday.slice(1);
  const hours = view.began ? `с ${clock(view.began)}` : past ? "6:00–6:00" : "с 6:00";
  const note = view.empty
    ? ""
    : !starts.length
      ? "только итоги"
      : single
        ? `${hours}, графики по часам`
        : "графики по суткам";
  put(
    "since",
    make(
      "h2",
      "",
      single ? `${name}, ${long(from)}` : to - from === DAY ? long(from) : `С ${long(from)} по ${long(to - DAY)}`,
    ),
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
  for (const h of all("#scope h2:not(#f-songs h2)")) h.dataset.when = past ? date(from) : "";
}

/** Одно число и три его деления: каждое складывается ровно в него. Рядом отдельный чек, места */
function drawNow({ census: c, limit }: AdminData) {
  const free = Math.max(0, limit - c.taken);
  const { all: people, from, kinds, doing } = c.people;
  const part = (name: string, parts: Part[]) => make("div", "cut", "", make("h3", "", name), split(parts));
  const seats = sum("Места", c.taken + free, [
    { name: "Вечера", n: c.rooms },
    { name: "Лендинг", n: c.demos },
    { name: "Свободно", n: free, mood: c.taken >= limit * 0.85 ? "warn" : "" },
  ]);
  seats.classList.add("seats");
  put(
    "now",
    make(
      "p",
      "total",
      "",
      make("b", "", num(people)),
      make("span", "", word(people, "человек", "человека", "человек")),
    ),
    part("Откуда", [
      { name: "Лендинг", n: from.hello },
      { name: "Эфир", n: from.air },
      { name: "Пульты", n: from.pult },
    ]),
    part("С чего", [
      { name: "Телевизоры", n: kinds.tv },
      { name: "Компьютеры", n: kinds.pc },
      { name: "Телефоны", n: kinds.phone },
    ]),
    part(
      "Что делают",
      people
        ? Object.entries(doing)
            .sort((a, b) => b[1] - a[1])
            .map(([k, n]) => ({ name: DOING[k] ?? k, n }))
        : [{ name: "Никого", n: 0 }],
    ),
    seats,
  );
}

/** Кто был: одно число и три разных его деления. Чего о старых днях не знаем, того не показываем или так и называем */
function drawGuests({ people: p, before, step }: AdminData) {
  room("guests-plot", "#guests");
  const single = step < DAY;
  const old = p.guests - p.known;
  const notes = [
    single ? (p.guests && !p.known ? "примерно" : "") : `за ${many(p.days, "день", "дня", "дней")}`,
    before ? `накануне ${num(before.guests)}${before.began ? ` с ${clock(before.began)}` : ""}` : "",
  ];
  const pult = p.since === null ? "Держали пульт" : `Пульт с ${single ? clock(p.since) : date(p.since)}`;
  const known = !!p.known || !p.guests;
  put(
    "guests-sum",
    make("p", "total", "", make("b", "", num(p.guests)), make("span", "", notes.filter(Boolean).join(", "))),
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
}

function draw(d: AdminData) {
  const { past } = d.view;
  const day = d.step < DAY;
  // Сутки рисуем целиком, с пустым местом до шести утра: утром график не растягивается в один столб
  const slots = day ? Array.from({ length: 24 }, (_, i) => d.view.from + i * d.step) : d.starts;
  const names = slots.map((t) => (day ? `${date(t)}, ${clock(t)}–${clock(t + d.step)}` : `Сутки с ${date(t)}, 6:00`));
  const pick = day ? undefined : (i: number) => choose(dateOf(d.starts[i]!), true);
  const x = { starts: slots, step: d.step, names, till: d.starts.length - 1, open: !past, pick };
  const row = (kind: Row["kind"], name: string, color: string, values: (number | null)[]) => ({
    kind,
    name,
    color,
    values,
  });
  /** Часов за эти сутки уже нет: пустой график показал бы нули, которых не было */
  const hours = d.starts.length > 0;
  const plotted = (id: string, plot: Plot) => {
    const box = chart(id);
    box.root.hidden = !hours;
    if (hours) box.set(plot);
  };
  const both = (...notes: string[]) => notes.filter(Boolean).join(", ");
  drawSpan(d);
  drawNow(d);
  freshen();
  drawGuests(d);
  plotted("#guests", {
    ...x,
    about: "Гости и те, кто смотрел, по времени",
    format: num,
    whole: true,
    rough: d.rough,
    // Цвета как в «Сколько людей»: там серым «Пришли», это те же гости, а зелёным «Эфир»
    rows: [row("bar", "Гости", "--dim", d.guests), row("bar", "Смотрели", AQUA, d.watched)],
  });

  drawLinks(d);
  drawSms(d);

  // Зрители: каждое число складывается из телевизоров, компьютеров и телефонов
  const ways = [d.ways.tv, d.ways.pc, d.ways.phone];
  const step = (name: string | Node, i: number, known = true): [string | Node, ...string[]] => {
    const kinds = ways.map((w) => w[i]!);
    return [name, ...[add(kinds), ...kinds].map((n) => (known ? num(n) : "—"))];
  };
  key("ways", num(add(ways.map((w) => w[2]!))), "", !add(ways.map((w) => w[0]!)));
  const returned = make("span", "", "вернулись");
  // Начали считать посреди срока: видно, с какого числа
  if (d.returns !== null && d.returns > d.view.from) returned.append(make("em", "", `с ${date(d.returns)}`));
  const viewers = sheet(
    ["", "Всего", "ТВ", "ПК", "Телефон"],
    [
      step("Включили", 2),
      step(returned, 6, d.returns !== null),
      step("5 минут", 3),
      step("30 минут", 4),
      step("Час", 5),
      step("С пультом", 1),
      step("Открыли", 0),
    ],
    Math.max(...ways.map((w) => w[0]!)) < 10_000 ? "five" : "five long",
  ) as HTMLTableElement;
  viewers.rows[1]!.className = "on";
  viewers.rows[2]!.className = "back";
  put("ways", viewers);

  room("studio", "sum", "#peak");
  key(
    "studio",
    d.refused ? `не пустили ${num(d.refused)}` : `пик ${num(d.crowd)} из ${num(d.limit)}`,
    d.refused ? "bad" : "",
    !d.refused && !d.crowd,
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
    format: num,
    whole: true,
    rows: [row("area", "Занято мест", "--ink", d.peak)],
    limit: { name: "Предел", value: d.limit },
  });

  drawGeo(d);

  // Под каталогом оставляем только сбои и события урока.
  const played = add(d.songs.map((s) => Math.max(0, s.played - s.lessonSkips)));
  const lists = [];
  if (d.broken.length)
    lists.push(
      ranked(
        "Не открылись",
        d.broken.map(([name, n]) => ({ name, n })),
      ),
    );
  for (const [field, title] of [
    ["lessonOrders", "Заказы в уроке"],
    ["lessonSkips", "Переключили в уроке"],
  ] as const) {
    if (d.songs.some((s) => s[field]))
      lists.push(
        ranked(
          title,
          d.songs.map((s) => ({ name: s.name, n: s[field] })),
        ),
      );
  }
  key("songs", `сыграли ${num(played)}`, "", !d.openings.length && !d.songs.length && !d.broken.length);
  keepOpen("songs", ...lists);
  drawSongs(d);
  if (jumpToSongs && d.view.span === span) {
    jumpToSongs = false;
    requestAnimationFrame(revealSongs);
  }

  // Игры
  const plays = add(d.games.map((g) => g.n));
  key("games", !plays && d.asks ? `вопросов ${num(d.asks)}` : `сыграли ${num(plays)}`, "", !plays && !d.asks);
  put(
    "games",
    ...(d.games.length
      ? [
          sheet(
            ["", "Начали", "До конца"],
            d.games.map((g) => [PLAYS[g.id] ?? g.id, num(g.n), num(Math.min(g.done, g.n))]),
          ),
        ]
      : []),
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
  key("tour", began ? `прошли ${num(done)} из ${num(began)}` : "0", "", !began);
  put(
    "tour",
    stats(stat("Начали", num(began)), stat("До конца", num(done)), stat("Бросили", num(began - done))),
    ...(began > done
      ? [
          rows(
            [...shownQuits, ...(others ? [{ name: "Остальные", n: others }] : [])].map((s) => ({
              name: s.name,
              part: s.n / (began - done),
              value: num(s.n),
            })),
          ),
        ]
      : []),
  );

  // Помощники. Прошлые сутки: что отвечает сейчас, к ним не относится, судим по их сбоям
  const refusals = add(d.clip.why.map(([, n]) => n));
  const helpers = (
    [
      ["Голос", d.voice, d.voice.bad, d.voice.queue],
      ["Нейросеть", d.brain, d.brain.bad, 0],
      ["Песни по ссылкам гостей", d.clip, refusals, d.clip.queue],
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
  const fallen = d.brain.models.filter((m) => !past && m.streak >= 3);
  const sick = [...helpers.filter((x) => x.mood === "warn"), ...fallen];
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
    ...(d.brain.models.length
      ? [
          make("h3", "", "Модели нейросети"),
          sheet(
            ["", "Вышло", "Не вышло"],
            d.brain.models.map((m) => {
              const down = fallen.includes(m);
              const state = down ? "лежит" : m.ok || m.bad ? "работает" : "ещё не спрашивали";
              const speed = m.ms !== null && !down ? `за ${ms(m.ms)}`.replace(/ /g, "\u00a0") : "";
              const job = m.roles.map((r) => ROLE[r]).join(" и ") || "прежняя";
              return [
                make(
                  "div",
                  down ? "warn" : past ? (m.bad ? "warn" : "good") : m.ok || m.bad ? "good" : "idle",
                  m.name,
                  make("em", "", [job, past ? "" : state, speed].filter(Boolean).join(", ")),
                ),
                num(m.ok),
                num(m.bad),
              ];
            }),
          ),
        ]
      : []),
    ...(refusals
      ? [
          make("h3", "", "Песни по ссылкам гостей не вышли", make("b", "", num(refusals))),
          split(d.clip.why.map(([k, n]) => ({ name: WHY[k as Kind] ?? WHY.other, n }))),
        ]
      : []),
  );

  // Сервер
  const m = d.machine;
  room("machine", "sum", "mirrors", "more");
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
  drawMirrors(past ? [] : d.mirrors);
  const plots = $("machine-plots");
  const plot = (id: string, title: string, p: Pick<Plot, "about" | "format" | "whole" | "top" | "rows">) => {
    const box = chart(id);
    if (!box.root.isConnected) plots.append(make("div", "", "", make("h3", "", title), box.root));
    const full = hours && p.rows.some((s) => s.values.some(Boolean));
    box.root.parentElement!.hidden = !full;
    if (full) box.set({ ...x, ...p });
  };
  plot("#load", "Процессор и память", {
    about: "Загрузка процессора и памяти по времени",
    format: percent,
    top: 1,
    rows: [row("line", "Процессор, в среднем", BLUE, m.cpuLine), row("line", "Память, пик", ORANGE, m.memoryLine)],
  });
  plot("#rate", "Отдаём в сеть", {
    about: "Скорость отдачи по времени",
    format: (v) => bits(v / 8),
    // В битах: иначе деления шкалы вышли бы не круглые
    rows: [
      row(
        "area",
        "Отдаём",
        AQUA,
        m.rateLine.map((v) => v && v * 8),
      ),
    ],
  });
  plot("#answer", "Время ответа", {
    about: "Время ответа по времени",
    format: ms,
    rows: [row("area", "95 из 100 не дольше", BLUE, m.answerLine)],
  });
  plot("#drops", "Обрывы экранов", {
    about: "Обрывы связи с экранами по времени",
    format: num,
    whole: true,
    rows: [row("bar", "Обрывы", ORANGE, m.dropBars)],
  });
  $("machine-more").hidden = [...plots.children].every((e) => (e as HTMLElement).hidden);
}

/** Зеркала клипов. Почти всегда их нет, тогда и рисовать нечего */
function drawMirrors(list: AdminData["mirrors"]) {
  const value = { wait: "Ждёт", bad: "Не отвечает", off: "Выключено" };
  const about = (m: (typeof list)[number]) =>
    m.state === "on"
      ? `песен ${num(m.clips)} из ${num(m.songs)}`
      : m.state === "wait"
        ? `начнёт от ${many(m.from, "вечера", "вечеров", "вечеров")}`
        : m.state === "bad"
          ? "клипы отдаёт главный сервер"
          : "";
  const cards = list.map((m) =>
    stat(m.name, m.state === "on" ? bits(m.rate) : value[m.state], about(m), m.state === "bad" ? "warn" : ""),
  );
  put("machine-mirrors", ...(cards.length ? [make("h3", "", "Зеркала клипов"), stats(...cards)] : []));
}

/** Сколько строк таблицы видно, пока не попросили остальные */
const ROWS = 12;
/** Какие таблицы раскрыты целиком: обновление не должно их сворачивать */
const whole = new Set<string>();
/** Область и провайдер. Датацентры отдельно: зритель за ними не там, где они стоят */
function drawGeo({ geo, view }: AdminData) {
  const [homes, hosts] = [geo.filter((x) => !x.host), geo.filter((x) => x.host)];
  const most = homes[0] ?? hosts[0];
  key("geo", most ? (most.host ? most.area : `${most.area}, ${most.net}`) : "никого");
  const hours = (minutes: number) => {
    const h = minutes / 60;
    return !h || h >= 10 ? num(h) : Math.max(0.1, h).toFixed(1).replace(".", ",");
  };
  const table = (id: string, list: AdminData["geo"], ...heads: [string, string]) => {
    const seen = whole.has(id) ? list : list.slice(0, ROWS);
    const rest = make("button", "", `Ещё ${num(list.length - seen.length)}`) as HTMLButtonElement;
    rest.type = "button";
    rest.dataset.whole = id;
    return [
      sheet(
        [...heads, "Зрители", "Часы", "Обрывы", "Клип вставал"],
        // На телефоне колонка провайдера не помещается: там он рядом с областью
        seen.map((x) => [
          make("div", "", `${x.area} `, ...(x.host ? [] : [make("em", "", x.net)])),
          x.host ? "" : x.net,
          num(x.viewers),
          hours(x.minutes),
          num(x.drops),
          num(x.stalls),
        ]),
        "from",
      ),
      ...(seen.length < list.length ? [rest] : []),
    ];
  };
  const source = make("a", "", "IP Geolocation by DB-IP") as HTMLAnchorElement;
  Object.assign(source, { href: "https://db-ip.com", target: "_blank", rel: "noopener" });
  put(
    "geo",
    ...(homes.length ? table("homes", homes, "Откуда", "Провайдер") : []),
    ...(hosts.length ? [make("h3", "", "Датацентры и VPN"), ...table("hosts", hosts, "Страна", "")] : []),
    ...(most ? [] : [none(`Считаем с 28 декабря, ${view.past ? "в эти сутки" : "пока"} никого`)]),
    make(
      "p",
      "none",
      "Мобильный интернет база часто приписывает Москве, а с VPN видна страна VPN. ",
      source, // ссылку на базу требует её лицензия
    ),
  );
}
$("geo").onclick = (e) => {
  const id = (e.target as Element).closest<HTMLElement>("[data-whole]")?.dataset.whole;
  if (!id) return;
  whole.add(id);
  drawGeo(last!);
};
/** Свёрнутый список со своим итогом. С нулём раскрывать нечего, это просто строка */
export function part(title: string, total: number, inside: Node, open = false) {
  const head = [make("span", "", title), make("b", "", num(total))];
  if (!total) return make("div", "part", "", make("p", "flat", "", ...head));
  const e = make("details", "part", "", make("summary", "", "", ...head), inside) as HTMLDetailsElement;
  e.open = open;
  return e;
}
/** Обновление не должно захлопывать раскрытое */
export function keepOpen(id: string, ...list: HTMLElement[]) {
  const name = (o: HTMLElement) => o.querySelector("summary span")?.textContent;
  const old = [...$(id).querySelectorAll("details")];
  for (const e of list) {
    const was = old.find((o) => name(o) === name(e));
    if (was && e instanceof HTMLDetailsElement) e.open = was.open;
  }
  put(id, ...list);
}
const TOP = 5;
/** Самые частые сверху, остаток одной строкой. */
function ranked(title: string, list: { name: string; n: number }[]) {
  const sorted = list.filter((x) => x.n).sort((a, b) => b.n - a.n);
  const cut = sorted.length > TOP + 1 ? TOP : sorted.length;
  const lines = sorted.slice(0, cut).map((x) => ({ name: x.name, part: x.n / sorted[0]!.n, value: num(x.n) }));
  if (cut < sorted.length)
    lines.push({ name: "Остальные", part: 0, value: num(add(sorted.slice(cut).map((x) => x.n))) });
  return part(title, add(sorted.map((x) => x.n)), rows(lines));
}

// СМС-чат

/** Какое окно открыто на телефоне. На большом экране видны все три */
let tab = "air";
/** Сообщение переезжает из «В эфире» в «Уже ушли», когда вышло его время */
function drawSms({ sms: { on, till, round, stars, most, air, gone, refused }, now }: AdminData) {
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
  const times = (n: number) => (n > 1 ? `\u00a0×${num(n)}` : "");
  /** Отказы, которым не хватило строк: с ними строки складываются в число из заголовка */
  const rest = refused.n - refused.list.reduce((n, x) => n + (x.times ?? 1), 0);
  const star = (x: SmsLine) => {
    const b = button(x.star ? "★" : "☆", "star", { star: x.id });
    b.setAttribute("aria-pressed", String(!!x.star));
    b.setAttribute("aria-label", "В избранное");
    b.title = x.star ? "Убрать из избранного" : stars < most ? "Оставить в эфире" : `В избранном уже ${most}`;
    b.disabled = !x.star && stars >= most;
    return b;
  };
  const talk = ([mood, name, { n, list }]: (typeof windows)[number]) =>
    make(
      "div",
      `talk ${mood}${tab === mood ? " picked" : ""}`,
      "",
      make("h3", "", `${name} `, make("i", "", num(n))),
      ...(mood === "air" ? [make("p", "count", `${n} из ${round}, в избранном ★ ${stars} из ${most}`)] : []),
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
                make("b", x.boss ? "boss" : "", x.name + times(x.times ?? 1)),
                make(
                  "small",
                  "",
                  mood === "air"
                    ? x.star
                      ? ""
                      : left(x.at)
                    : `${day(x.at)}${clock(x.at)}${x.note ? `, ${x.note}` : `–${clock(x.at + till)}`}`,
                ),
                make("p", "", x.text),
                ...(x.can ? [star(x)] : []),
                ...(mood === "air" ? [button("Убрать", "quiet", { drop: x.id })] : []),
              ),
            ),
            ...(mood === "refused" && rest > 0
              ? [make("li", "", "", make("b", "", `Остальные\u00a0×${num(rest)}`))]
              : []),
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
  const { drop, star, on, tab: to } = b.dataset;
  if (to) {
    tab = to;
    return drawSms(last!);
  }
  b.disabled = true;
  await toSms(drop ? { drop } : star ? { star, keep: b.ariaPressed !== "true" } : { on: on === "true" });
  b.disabled = false; // сама страница обновится через секунду
};
const toSms = (what: object) =>
  fetch("/admin/sms", { method: "POST", body: JSON.stringify(what) }).then(
    (r) => r.status,
    () => 0,
  );
$("word").onsubmit = async (e) => {
  e.preventDefault();
  const [input, go, said] = [...$("word").children] as [HTMLInputElement, HTMLButtonElement, HTMLElement];
  go.disabled = true;
  const status = await toSms({ say: input.value });
  go.disabled = false;
  if (status === 204) input.value = "";
  const why = { 0: "Нет связи", 204: "Отправлено", 401: "Вход устарел", 409: "Пусто или уже в эфире" }[status];
  said.textContent = why ?? "Не получилось отправить";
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
