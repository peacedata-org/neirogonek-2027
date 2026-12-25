/** Страница хозяина: сервер сам присылает изменившиеся числа, до раза в секунду. Скрытая вкладка связь закрывает. */
import "./admin.css";
import { DAY, dateOf, dayFrom, dayOf } from "../day.ts";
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
const share = (x: number, of: number) => (of ? percent(x / of) : "0%");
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
const maybe = (x: number | null, f: (x: number) => string) => (x === null ? "считаем" : f(x));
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
      if (old.matches(".stat b, .hero b, .rows b")) blink(old);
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
const stats = (...list: Node[]) => make("div", "stats", "", ...list);
export const none = (text: string) => make("p", "none", text);

const DOING: Record<string, string> = {
  clip: "Смотрят клип",
  game: "Играют",
  story: "Смотрят передачу",
  menu: "Выбирают в меню",
  studio: "В студии с Аркадием",
  rest: "Едят",
  tv: "Смотрят обычный канал",
  pause: "Поставили на паузу",
  wait: "Ещё не включили",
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
function drawSpan({ view, before, starts, now }: AdminData) {
  // Сменились сутки или нашлось начало статистики. Чаще нельзя: сбили бы того, кто набирает дату
  const key = `${dayOf(now)} ${view.first}`;
  if (key !== marked) mark();
  marked = key;
  const { from, to, past, first } = view;
  const single = to - from === DAY;
  const morning = `6:00 ${long(to)}`;
  const weekday = when(from, { weekday: "long" });
  const name = !past ? "Сегодня" : to === dayOf(now) ? "Вчера" : weekday[0]!.toUpperCase() + weekday.slice(1);
  const partial = before?.partial ? "Накануне статистика только началась, сравнение неполное." : "";
  const notes = single
    ? [
        past
          ? `Сутки целиком: с 6:00 ${long(from)} до ${morning} по Москве.`
          : `С 6:00 по Москве. Сутки ещё идут и кончатся в ${morning}.`,
        ...(view.began ? [`Считать начали в ${clock(view.began)}, раньше чисел нет.`] : []),
        ...(!view.empty && !starts.length
          ? ["По часам уже не показать: часы храним 40 дней, дальше только итоги."]
          : []),
        ...(view.empty ? [] : [partial]),
      ]
    : ["Сутки считаем с 6:00 до 6:00 по Москве. Нажмите на столбик, и откроются эти сутки."];
  put(
    "since",
    make("h2", "", single ? `${name}, ${long(from)}` : `С ${long(from)} по ${long(to - DAY)}`),
    make("p", "", notes.filter(Boolean).join(" ")),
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

/** Кто был. До нового счёта были только вкладки и открытые вечера: те сутки показываем прежними словами */
function drawGuests(
  d: AdminData,
  spent: (n: number) => string,
  both: (...notes: string[]) => string,
  eve: (n: number | undefined) => string,
) {
  const p = d.people;
  const was = d.before?.people ?? undefined;
  room("guests-plot", "#guests");
  const refused = stat(
    "Отказы «Студия полна»",
    num(d.refused),
    d.refusedDemo ? `и ${many(d.refusedDemo, "проба", "пробы", "проб")} на лендинге` : "",
    d.refused ? "bad" : "",
  );
  $("what").hidden = p.stale;
  if (p.stale) {
    const [opened, began] = [0, 2].map((i) => d.ways.tv[i]! + d.ways.pc[i]! + d.ways.phone[i]!) as [number, number];
    put(
      "guests-sum",
      stats(
        stat("Пришли на лендинг", num(d.landed), eve(d.before?.landed) || "вкладки, не люди"),
        stat("Открыли эфир", num(opened), eve(d.before?.opened) || "новые вечера"),
        stat("Включили эфир", num(began), both(opened ? `${share(began, opened)} открывших` : "", eve(d.before?.on))),
        refused,
      ),
    );
    $("count").textContent =
      "Тогда считали ещё по-старому: каждую вкладку лендинга и вечера, открытые в этот день. Разных гостей и тех, кто вернулся, не видно.";
    return;
  }
  const mean = d.view.to - d.view.from > DAY;
  const day = mean ? " за день" : "";
  const term = `${(d.view.to - d.view.from) / DAY} дней`;
  const back = Math.round(p.back);
  put(
    "guests-sum",
    stats(
      stat(`Гости${day}`, num(p.guests), both(`впервые ${num(p.fresh)}${mean ? ` за ${term}` : ""}`, eve(was?.guests))),
      stat(
        `Смотрели${day}`,
        num(p.watched),
        both(
          "от минуты",
          back ? `${many(back, "вернулся", "вернулись", "вернулись")} с прошлых дней` : "",
          eve(was?.watched),
        ),
      ),
      stat(
        `Остались${day}`,
        num(p.stayed),
        both(p.watched ? `от 5 минут, ${share(p.stayed, p.watched)} смотревших` : "от 5 минут", eve(was?.stayed)),
      ),
      stat(`Пульты${day}`, num(p.pults), both("разные телефоны", eve(was?.pults))),
      stat("Половина смотрела", p.half ? `от ${spent(p.half)}` : "нет данных", `всего ${spent(d.minutes)}`),
      refused,
    ),
  );
  const on = (["phone", "pc", "tv"] as const).flatMap((k) => {
    const n = Math.round(p.kinds[k]);
    const words: Record<typeof k, [string, string, string]> = {
      phone: ["телефон", "телефона", "телефонов"],
      pc: ["компьютер", "компьютера", "компьютеров"],
      tv: ["телевизор", "телевизора", "телевизоров"],
    };
    return n ? [many(n, ...words[k])] : [];
  });
  $("count").textContent = [
    on.length ? `Гости: ${on.join(", ")}.` : "",
    mean
      ? `Это среднее за сутки${p.days > 1 ? `, взяли ${many(p.days, "полный день", "полных дня", "полных дней")}` : ""}.`
      : "",
    p.since
      ? `Так считаем с ${date(p.since.day)}${p.since.at === null ? "" : `, ${clock(p.since.at)}`}, раньше были вкладки лендинга и открытые вечера.`
      : "",
    "Гость это браузер, а не человек. IP-адреса и клики в счёт не идут.",
  ]
    .filter(Boolean)
    .join(" ");
}

function draw(d: AdminData) {
  const c = d.census;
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
  const eve = (n: number | undefined, say = num) =>
    n === undefined ? "" : `накануне ${say(n)}`.replace(/ /g, "\u00a0");
  const both = (...notes: string[]) => notes.filter(Boolean).join(", ");
  drawSpan(d);

  const busy = c.taken;
  const idle = c.rooms + c.demos + c.empty - busy;
  const meter = make("div", `meter ${busy >= d.limit ? "bad" : busy >= d.limit * 0.85 ? "warn" : ""}`.trim());
  const fill = make("i");
  fill.style.width = `${Math.min(100, (busy / d.limit) * 100)}%`;
  meter.append(fill);
  const doing = Object.entries(c.doing).sort((a, b) => b[1] - a[1]);
  put(
    "now",
    make(
      "div",
      "hero",
      "",
      make("p", "", "", make("b", "", num(c.rooms)), many(c.rooms, "вечер", "вечера", "вечеров").replace(/^\S+ /, "")),
      meter,
      make(
        "p",
        "",
        `Занято ${num(busy)} из ${num(d.limit)} мест. Кроме вечеров открыто: ${many(c.demos, "проба", "пробы", "проб")} на лендинге${c.empty ? `, ${many(c.empty, "вечер", "вечера", "вечеров")} только что без гостей` : ""}${idle > 0 ? `. Давно открыты и не включены, места не держат: ${num(idle)}` : ""}`,
      ),
    ),
    stats(
      stat("Телевизоры", num(c.tv)),
      stat("Компьютеры", num(c.pc)),
      stat("Телефоны с эфиром", num(c.phone)),
      stat("Пульты", num(c.remotes), "отдельные телефоны"),
    ),
    doing.length
      ? rows(doing.map(([k, n]) => ({ name: DOING[k] ?? k, part: n / c.rooms, value: num(n) })))
      : none("Сейчас никто не смотрит"),
  );

  // Гости
  const spent = (n: number) => (n < 120 ? `${num(n)} мин` : `${num(n / 60)} ч`);
  drawGuests(d, spent, both, eve);
  plotted("#guests", {
    ...x,
    about: d.people.stale ? "Вкладки лендинга и открытые вечера по времени" : "Гости и вечера от пяти минут по времени",
    kind: "bars",
    format: num,
    series: d.people.stale
      ? [
          { name: "Пришли на лендинг", color: BLUE, values: d.land },
          { name: "Открыли эфир", color: ORANGE, values: d.opened },
        ]
      : [
          { name: "Гости", color: BLUE, values: d.guests },
          { name: "Остались от 5 минут", color: ORANGE, values: d.stayed },
        ],
  });

  drawLinks(d);
  drawSms(d);

  // Путь
  const STEPS = ["Открыли эфир", "Подключили пульт", "Включили эфир", "Слушали 5 минут", "30 минут", "Час"];
  const way = (title: string, list: number[], skip = -1) => {
    const e = make("div", "way", "", make("h3", "", title));
    if (!list[0]) e.append(none(past ? "Никого" : "Пока никого"));
    else
      e.append(
        rows(
          STEPS.map((name, i) => ({
            name,
            part: list[i]! / list[0]!,
            value: num(list[i]!),
            note: i ? share(list[i]!, list[0]!) : "",
          })).filter((_, i) => i !== skip),
        ),
      );
    return e;
  };
  put("ways", way("Телевизор", d.ways.tv), way("Компьютер", d.ways.pc), way("Телефон", d.ways.phone, 1));

  room("peak", "sum", "#peak");
  put(
    "peak-sum",
    stats(
      stat("Пик вечеров", num(d.evenings), `предел ${num(d.limit)}`),
      stat("Пик комнат", num(d.crowd), "вместе с пробами лендинга"),
      stat("Слушали всего", spent(d.minutes), both("и в вечерах, открытых раньше", eve(d.before?.minutes, spent))),
    ),
  );
  plotted("#peak", {
    ...x,
    about: "Наибольшее число открытых комнат по времени",
    kind: "lines",
    format: num,
    series: [{ name: "Открыто комнат", color: BLUE, values: d.peak }],
    limit: { name: "Предел", value: d.limit },
  });

  // Песни
  const plays = [...d.songs].sort((a, b) => b.played - a.played);
  const most = plays[0]?.played ?? 0;
  const skips = d.songs
    .filter((s) => s.played >= 5 && s.skipped)
    .sort((a, b) => b.skipped / b.played - a.skipped / a.played);
  const orders = d.songs.filter((s) => s.ordered).sort((a, b) => b.ordered - a.ordered);
  const TOP = 8;
  const part = (title: string, list: Node, open = false) => {
    const e = make("details", "part", "", make("summary", "", title), list);
    (e as HTMLDetailsElement).open = open;
    return e;
  };
  keepOpen(
    "songs",
    part(
      "Чаще всего звучат",
      plays.length
        ? rows(plays.slice(0, TOP).map((s) => ({ name: s.name, part: s.played / most, value: num(s.played) })))
        : none(past ? "Песен не было" : "Песен ещё не было"),
      true,
    ),
    part(
      "Чаще всего заказывают",
      orders.length
        ? rows(
            orders
              .slice(0, TOP)
              .map((s) => ({ name: s.name, part: s.ordered / orders[0]!.ordered, value: num(s.ordered) })),
          )
        : none(past ? "Заказов не было" : "Заказов ещё не было"),
    ),
    part(
      "Чаще всего пропускают",
      skips.length
        ? rows(
            skips.slice(0, TOP).map((s) => ({
              name: s.name,
              part: s.skipped / s.played,
              value: percent(Math.min(1, s.skipped / s.played)),
              note: `${num(s.skipped)} из ${num(s.played)}`,
            })),
          )
        : none("Мало данных: песня должна прозвучать хотя бы пять раз"),
      true,
    ),
    ...(d.broken.length
      ? [
          part(
            "Не открылись на экране",
            rows(d.broken.map(([name, n]) => ({ name, part: n / d.broken[0]![1], value: num(n) }))),
            true,
          ),
        ]
      : []),
  );

  put(
    "games",
    d.games.length
      ? rows(
          d.games.map((g) => ({
            name: PLAYS[g.id] ?? g.id,
            part: g.n / d.games[0]!.n,
            value: num(g.n),
            note: `до конца ${share(Math.min(g.done, g.n), g.n)}`,
          })),
        )
      : none(past ? "Никто не играл" : "Ещё никто не играл"),
    stats(stat("Вопросов Аркадию", num(d.asks))),
  );

  // Туториал: только нынешняя версия, у прежних номера кнопок другие
  const tour = new Map(d.tour.filter(([k]) => k.startsWith(`${QUICK.length}:`)).map(([k, n]) => [k.split(":")[1]!, n]));
  const began2 = tour.get("start") ?? 0;
  const former = d.tour.filter(([k]) => k.endsWith(":start")).reduce((s, [, n]) => s + n, 0) - began2;
  const quits = QUICK.map((s, i) => ({ name: s.text, n: tour.get(String(i)) ?? 0 })).filter((s) => s.n);
  quits.sort((a, b) => b.n - a.n);
  put(
    "tour",
    ...(began2
      ? [
          stats(
            stat("Начали", num(began2)),
            stat("Прошли до конца", num(tour.get("done") ?? 0), share(tour.get("done") ?? 0, began2)),
          ),
          make("h3", "", "На чём бросают"),
          quits.length
            ? rows(quits.slice(0, 6).map((s) => ({ name: s.name, part: s.n / began2, value: num(s.n) })))
            : none("Никто не бросил"),
        ]
      : [none(past ? "Туториал не проходили" : "Туториал ещё не проходили")]),
    ...(former ? [none(`Ещё ${num(former)} начали прежний туториал, шаги там были другие`)] : []),
  );

  // Помощники. Закрытый или длинный ролик не наш сбой, поэтому причин бывает больше, чем сбоев
  const unfit = d.clip.why.reduce((s, [, n]) => s + n, 0) - d.clip.bad;
  const helper = (
    title: string,
    s: AdminData["voice"] | AdminData["brain"] | AdminData["clip"],
    extra: string[],
    off = "",
  ) => {
    // Прошлые сутки: что отвечает сейчас, к ним не относится, судим по их сбоям
    const bad = past ? s.bad > 0 : s.streak >= 3;
    const mood = off || (!s.ok && !s.bad) ? "idle" : bad ? "warn" : "good";
    const words = past ? ["Были сбои", "Без сбоев"] : ["Не отвечает", "Работает"];
    const word = off || (!s.ok && !s.bad ? "Не звали" : words[bad ? 0 : 1]!);
    return make(
      "div",
      `helper ${mood}`,
      "",
      make("h3", "", title),
      make("em", "", word),
      make(
        "p",
        "",
        [
          `${many(s.ok, "ответ", "ответа", "ответов")}, ${many(s.bad, "сбой", "сбоя", "сбоев")}`,
          ...(s.ms === null ? [] : [`последний за ${ms(s.ms)}`]),
          ...extra,
        ].join(" · "),
      ),
    );
  };
  put(
    "helpers",
    helper("Голос", d.voice, past ? [] : [`в очереди ${num(d.voice.queue)}`]),
    helper("Нейросеть", d.brain, [], past || d.brain.awake ? "" : "Нет ключа"),
    helper("Клипы по ссылке", d.clip, [
      ...(unfit > 0 ? [`${many(unfit, "ролик не подошёл", "ролика не подошли", "роликов не подошли")}`] : []),
      ...(past ? [] : [`в очереди ${num(d.clip.queue)}`]),
    ]),
    ...(d.clip.why.length
      ? [
          make("h3", "", "Почему клипы не вышли"),
          rows(d.clip.why.map(([k, n]) => ({ name: WHY[k] ?? k, part: n / d.clip.why[0]![1], value: num(n) }))),
        ]
      : []),
  );

  // Сервер
  const m = d.machine;
  room("machine", "sum", "plots");
  const drops = stat("Обрывы связи", num(m.drops), `экраны. Телефоны: ${num(m.dropsRemote)}, чаще просто погасли`);
  const whole = m.whole ? "" : "без клипов Caddy";
  /** Прошлые сутки: среднее и пик вместо «сейчас» */
  const range = (title: string, of: [number, number] | null, f: (x: number) => string) =>
    stat(title, of ? f(of[0]) : "нет данных", of ? `в среднем, пик ${f(of[1])}` : "");
  put(
    "machine-sum",
    m.day
      ? stats(
          range("Процессор", m.day.cpu, percent),
          range("Память", m.day.memory, percent),
          stat("Диск", m.day.disk ? percent(m.day.disk[1]) : "нет данных", m.day.disk ? "занято, пик за сутки" : ""),
          range("Скорость отдачи", m.day.rate, bits),
          stat("Отдали за сутки", size(m.sent), whole),
          range("Ответ сервера", m.day.answer, ms),
          drops,
        )
      : stats(
          stat("Процессор", maybe(m.cpu, percent), "", (m.cpu ?? 0) >= 0.85 ? "warn" : ""),
          stat(
            "Память",
            maybe(m.memory, percent),
            m.own === null ? "" : `приложение ${size(m.own)}`,
            (m.memory ?? 0) >= 0.9 ? "warn" : "",
          ),
          stat(
            "Диск",
            maybe(m.disk, percent),
            m.free === null ? "" : `свободно ${size(m.free)}`,
            (m.disk ?? 0) >= 0.9 ? "warn" : "",
          ),
          stat("Отдаём", maybe(m.rate, bits), both(`${size(m.sent)} за срок`, whole)),
          stat("Ответ сервера", maybe(m.answer, ms), "95 из 100 не дольше"),
          drops,
          stat("Подключений", num(d.sockets)),
          stat("Работает с", clock(d.started), `${date(d.started)}, код ${d.version || "без версии"}`),
        ),
  );
  const plots = $("machine-plots");
  plots.hidden = !hours;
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
/** Обновление не должно захлопывать раскрытое */
function keepOpen(id: string, ...list: HTMLElement[]) {
  const old = [...$(id).querySelectorAll("details")];
  for (const e of list as HTMLDetailsElement[]) {
    const was = old.find((o) => o.firstChild!.textContent === e.firstChild!.textContent);
    if (was) e.open = was.open;
  }
  put(id, ...list);
}

// СМС-чат

function drawSms({ sms: { on, sent, refused, list }, view }: AdminData) {
  const [days, term] = [(view.to - view.from) / DAY, view.past ? `за ${date(view.from)}` : "сегодня"];
  const note = days > 1 ? `за ${days} дней` : term;
  const key = (text: string, data: Record<string, string>) => {
    const b = make("button", "quiet", text) as HTMLButtonElement;
    b.type = "button";
    for (const [k, v] of Object.entries(data)) b.setAttribute(`data-${k}`, v);
    return b;
  };
  put(
    "sms",
    ...(view.empty
      ? []
      : [stats(stat("Вышло в эфир", num(sent), note), stat("Не прошло модерацию", num(refused), note))]),
    make(
      "p",
      "turn",
      on ? "Чат сейчас идёт у всех зрителей " : "Чат сейчас выключен у всех, сообщения не принимаются ",
      key(on ? "Выключить" : "Включить", { on: String(!on) }),
    ),
    make("h3", "", "Последние сообщения"),
    list.length
      ? make(
          "ol",
          "log",
          "",
          ...list.map((x) =>
            make(
              "li",
              x.why ? "warn" : "info",
              "",
              make("em", "", x.why ? "Не вышло" : "В эфире"),
              make("span", "from", x.name),
              x.why ? make("b") : key("Убрать", { drop: x.id }),
              make("p", "", x.text),
              make("small", "", [`${date(x.at)}, ${clock(x.at)}`, ...(x.why ? [x.why] : [])].join(" · ")),
            ),
          ),
        )
      : none("Пока никто не писал"),
  );
}
$("sms").onclick = async (e) => {
  const b = (e.target as Element).closest("button");
  if (!b) return;
  const { drop, on } = b.dataset;
  b.disabled = true;
  await fetch("/admin/sms", { method: "POST", body: JSON.stringify(drop ? { drop } : { on: on === "true" }) }).catch(
    () => {},
  );
  b.disabled = false; // сама страница обновится через секунду
};

// Журнал

const LEVEL = { error: "Ошибка", warn: "Предупреждение", info: "Заметка" };
function drawJournal(list: Entry[]) {
  const stamp = (at: number) => `${date(at)}, ${clock(at)}`;
  put(
    "journal",
    ...(list.length
      ? [
          make(
            "ol",
            "log",
            "",
            ...list.map((x) =>
              make(
                "li",
                x.level,
                "",
                make("em", "", LEVEL[x.level]),
                make("span", "from", x.source),
                make("b", "", x.n > 1 ? `×${num(x.n)}` : ""),
                make("p", "", x.text),
                make(
                  "small",
                  "",
                  [
                    stamp(x.last),
                    ...(x.n > 1 ? [`впервые ${stamp(x.first)}`] : []),
                    ...(x.place ? [x.place] : []),
                    `код ${x.version}`,
                  ].join(" · "),
                ),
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
