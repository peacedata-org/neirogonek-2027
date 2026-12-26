import "./admin-music.css";
import type { AdminData, AdminTrack, SongDay } from "../shared.ts";
import { DAY } from "../day.ts";
import { date, num, put } from "./admin.ts";
import { make } from "./chart.ts";
import { $, all } from "./dom.ts";
import { poster } from "./music-poster.ts";

const catalog = $<HTMLDetailsElement>("f-songs");
const query = $<HTMLInputElement>("song-query");
const select = (key: string) => $<HTMLSelectElement>("song-" + key);
const min = select("min"),
  age = select("age"),
  column = select("column"),
  pool = select("pool"),
  group = select("group");
const modal = $<HTMLDialogElement>("music-modal");
const pageSize = 10;
let limit = pageSize;
let current: AdminData | undefined;
let library: AdminTrack[] | undefined;
let loading = false;
let tab = "all";
const normalize = (s: string) => s.toLowerCase().replace(/ё/g, "е");
const pct = (n: number, d: number) =>
  d > 0 && n <= d ? ((100 * n) / d).toLocaleString("ru", { maximumFractionDigits: 1 }) + "%" : "—";
const base = (s: Pick<SongDay, "played" | "lessonSkips">) => Math.max(0, s.played - s.lessonSkips);
const metric = (title: string, value: string) => make("div", "", "", make("dt", "", title), make("dd", "", value));
const button = (id: string) => $<HTMLButtonElement>(id);
const period = ({ from, to }: AdminData["view"]) => date(from) + (to - from > DAY ? " – " + date(to - DAY) : "");
function rail(n: number, d: number) {
  const fill = make("i");
  fill.style.setProperty("--rate", (d && n <= d ? (100 * n) / d : 0) + "%");
  return make("span", "song-rail", "", fill);
}
function score(d: AdminData) {
  const total = (key: "played" | "skipped" | "lessonSkips" | "ordered") => d.songs.reduce((n, s) => n + s[key], 0);
  const p = Math.max(0, total("played") - total("lessonSkips")),
    s = total("skipped");
  const first = d.openings.reduce((n, t) => n + t.played, 0),
    stayed = d.openings.reduce((n, t) => n + t.stayed, 0);
  const stats = make(
    "dl",
    "music-stats",
    "",
    metric("Показы", num(p)),
    metric("Пропустили", pct(s, p)),
    metric("Заказы", num(total("ordered"))),
    metric("Вечера от 5 минут", pct(stayed, first)),
  );
  const days = new Map(d.songDays.map((x) => [x.at, x]));
  const bars = make("div", "song-bars");
  const compact = d.view.span === "month" && matchMedia("(max-width:850px)").matches;
  const peak = Math.max(0, ...d.songDays.map(base));
  for (let at = d.view.from; at < d.view.to; at += DAY) {
    const day = days.get(at);
    const mark = make("i");
    if (day) {
      mark.style.height = Math.max(2, (100 * base(day)) / Math.max(peak, 1)) + "%";
      mark.append(rail(day.skipped, base(day)));
    }
    const label =
      date(at) + ": " + (day ? num(base(day)) + " показов, пропустили " + pct(day.skipped, base(day)) : "нет данных");
    const col = make(compact ? "span" : "button", "", "", mark);
    if (compact) col.setAttribute("role", "img");
    col.title = label;
    col.setAttribute("aria-label", label);
    if (!compact) col.dataset.day = String(at);
    bars.append(col);
  }
  put(
    "song-score",
    stats,
    ...(days.size > 1
      ? [
          make(
            "div",
            "song-trend",
            "",
            bars,
            make(
              "small",
              "song-axis",
              "",
              make("span", "", date(d.view.from)),
              make("span", "", "Пик: " + num(peak)),
              make("span", "", date(d.view.to - DAY)),
            ),
            make("small", "", "Показы по дням · оранжевым — пропуски"),
          ),
        ]
      : []),
  );
  $("f-songs").querySelector("h2")!.dataset.when = period(d.view);
}
export function closeMusic() {
  modal.close();
  job++;
}
export function drawSongs(d: AdminData) {
  if (current?.view.from !== d.view.from || current.view.to !== d.view.to) closeMusic();
  if (
    current?.songs === d.songs &&
    current.openings === d.openings &&
    current.broken === d.broken &&
    current.view === d.view &&
    current.songDays === d.songDays
  )
    return;
  current = d;
  score(d);
  void drawCatalog();
}
const blank = { played: 0, skipped: 0, lessonSkips: 0 };
function tracks(d: AdminData, catalog: AdminTrack[]) {
  const map = new Map(catalog.map((t) => [t.artist ? t.artist + " — " + t.title : t.title, t]));
  const songs = new Map(d.songs.map((s) => [s.name, s]));
  const openings = new Map(d.openings.map((s) => [s.name, s]));
  const broken = new Map(d.broken);
  for (const name of [...songs.keys(), ...openings.keys(), ...broken.keys()]) {
    if (!map.has(name))
      map.set(name, {
        id: name === "Песни по ссылкам гостей" ? "link" : "",
        artist: "",
        title: name,
        cover: "",
        adult: false,
        first: false,
        delayed: false,
      });
  }
  return Array.from(map, ([name, t]) => {
    const song = songs.get(name) ?? { ...blank, ordered: 0, lessonOrders: 0, later: 0, recalled: 0 };
    const opening = openings.get(name) ?? { ...blank, stayed: 0, early: 0, ended: 0 };
    const source = tab === "first" ? opening : song;
    const n = source.skipped,
      p = base(source);
    const count = tab === "all" ? p : opening.played;
    return {
      ...t,
      ...song,
      name,
      opening,
      count,
      broken: broken.get(name) ?? 0,
      n,
      p,
      rate: p && n <= p ? n / p : null,
    };
  });
}
type Track = ReturnType<typeof tracks>[number];
let result: Track[] = [];
function identity(t: Track) {
  const cover = make("span", "song-art", t.adult ? "18+" : "♪");
  if (t.cover) {
    const img = new Image();
    img.alt = "";
    img.loading = "lazy";
    img.src = "/cover/" + encodeURIComponent(t.cover);
    cover.append(img);
  }
  return make(
    "span",
    "song-identity",
    "",
    cover,
    make("span", "", "", make("b", "", t.title), make("small", "", t.artist + (t.delayed ? " · Позже" : ""))),
  );
}
type Rate = "skip" | "stay";
type Column = "ordered" | "later" | "recalled" | "broken" | "skipped" | "early" | "ended";
type Key = Rate | "name" | "played" | Column;
const labels: Record<Key, string> = {
  name: "Песня",
  played: "Показы",
  ordered: "Заказы",
  later: "Отложили",
  recalled: "Вернули",
  broken: "Сбои",
  skipped: "Пропуски",
  early: "До 30 с",
  ended: "До конца",
  skip: "Пропуски, %",
  stay: "Удержание, %",
};
const sorting: Record<string, { key: Key; desc: boolean; column: Column }> = {
  all: { key: "played", desc: true, column: "ordered" },
  first: { key: "played", desc: true, column: "early" },
};
const order = () => sorting[tab]!;
const heading = (k: Key) => (k === "played" && tab === "first" ? "Вечера" : labels[k]);
const isRate = (k: Key): k is Rate => k === "skip" || k === "stay";
function number(t: Track, key: Exclude<Key, "name">) {
  switch (key) {
    case "played":
      return t.count;
    case "early":
    case "ended":
      return t.opening[key];
    case "stay":
      return t.opening.stayed / t.opening.played;
    case "skip":
      return t.n / t.p;
    default:
      return t[key];
  }
}
// Сравниваем доли только внутри одинаковых групп. Одиночные показы не вытесняют уверенные результаты.
function tier(t: Track) {
  if (!isRate(order().key)) return 0;
  if (order().key === "stay") return !t.count ? 2 : t.count < 5 ? 1 : 0;
  return t.rate === null ? 2 : t.p < 5 ? 1 : 0;
}
function compare(a: Track, b: Track) {
  const { key, desc } = order();
  const bucket = tier(a) - tier(b);
  if (bucket) return bucket;
  const diff =
    key === "name" ? a.name.localeCompare(b.name, "ru") : tier(a) === 2 ? 0 : number(a, key) - number(b, key);
  return (desc ? -diff : diff) || b.count - a.count || a.name.localeCompare(b.name, "ru");
}
function headers() {
  const { key, desc, column } = order();
  const keys: Key[] = ["name", "played", column, "skip"];
  if (tab === "first") keys.push("stay");
  const cells = keys.map((k) => {
    const active = k === key;
    const label = heading(k);
    const b = make("button", "", label, make("span", "", active ? (desc ? "↓" : "↑") : ""));
    b.dataset.sort = k;
    b.setAttribute("aria-pressed", String(active));
    b.setAttribute(
      "aria-label",
      label +
        (active ? (desc ? ", по убыванию" : ", по возрастанию") : "") +
        ". Сортировать " +
        ((active ? desc : k === "name") ? "по возрастанию" : "по убыванию"),
    );
    return b;
  });
  put("song-head", ...cells);
}
function ratioCell(n: number, p: number, kind: Rate, primary: boolean) {
  const valid = p > 0 && n <= p;
  const cell = make(
    "span",
    "song-rate " + kind + (primary ? " primary" : "") + (p < 5 ? " few" : ""),
    "",
    make("b", "", pct(n, p)),
    ...(valid ? [rail(n, p)] : []),
    make("small", "", valid ? num(n) + " из " + num(p) : "Нет данных"),
  );
  if (valid && p < 5) cell.title = "Меньше пяти наблюдений";
  return cell;
}
function trackRow(t: Track, i: number) {
  const first = tab === "first";
  const { key, column } = order();
  const cell = (k: "played" | typeof column) =>
    make("span", "song-num", "", make("small", "", heading(k)), num(number(t, k)));
  const mainStay = first && key !== "skip";
  const row = make(
    "button",
    "song-row track",
    "",
    identity(t),
    cell("played"),
    cell(column),
    ratioCell(t.n, t.p, "skip", !mainStay),
  );
  if (first) row.append(ratioCell(t.opening.stayed, t.opening.played, "stay", mainStay));
  if (
    !t.count &&
    (first ||
      !(t.played || t.ordered || t.skipped || t.broken || t.later || t.recalled || t.lessonOrders || t.lessonSkips))
  ) {
    row.classList.add("empty");
    row.setAttribute("aria-label", t.name + " · " + (first ? "Не начинала вечер" : "Не звучала"));
  }
  row.dataset.index = String(i);
  return row;
}
let exportable: Track[] = [];
async function drawCatalog() {
  if (!catalog.open || !current || loading || $("scope").hidden) return;
  if (!library) {
    loading = true;
    $("song-count").textContent = "Загружаем песни…";
    $("song-retry").hidden = true;
    try {
      const r = await fetch("/admin/music", { signal: AbortSignal.timeout(9000) });
      if (!r.ok) throw Error();
      library = (await r.json()) as AdminTrack[];
    } catch {
      $("song-count").textContent = "Не удалось загрузить песни";
      $("song-retry").hidden = false;
      return;
    } finally {
      loading = false;
    }
  }
  const first = tab === "first";
  const words = normalize(query.value.trim()).split(/\s+/);
  const allSongs = tracks(current, library).filter(
    (t) => !first || (pool.value === "history" ? t.opening.played : t.first),
  );
  result = allSongs
    .filter((t) => {
      if (t.count < Number(min.value) || !words.every((w) => normalize(t.name).includes(w))) return false;
      if (age.value && (age.value === "adult") !== t.adult) return false;
      if (!first)
        switch (group.value) {
          case "never":
            return t.rate === 0;
          case "skipped":
            return t.skipped > 0;
          case "silent":
            return !t.played;
          case "delayed":
            return t.delayed;
        }
      return true;
    })
    .sort(compare);
  headers();
  const chosen = [min, age, first ? pool : group, column].filter((x) => x.selectedIndex > 0).length;
  const counter = $("song-filters").querySelector("b")!;
  counter.hidden = !chosen;
  counter.textContent = String(chosen);
  $("song-count").textContent =
    chosen || query.value ? "Найдено: " + num(result.length) + " из " + num(allSongs.length) : "";
  $("song-reset").hidden = !chosen && !query.value;
  const rows: HTMLElement[] = [];
  let lastTier = 0;
  for (const [i, t] of result.slice(0, limit).entries()) {
    const level = tier(t);
    if (level !== lastTier) {
      rows.push(
        make(
          "div",
          "song-divider",
          level === 2 ? "Нет данных для расчёта" : first ? "Меньше 5 вечеров" : "Меньше 5 показов",
        ),
      );
      lastTier = level;
    }
    rows.push(trackRow(t, i));
  }
  put(
    "song-list",
    ...(rows.length
      ? rows
      : [make("p", "none", allSongs.length ? "Нет песен с такими условиями" : "За этот период нет стартов")]),
  );
  const more = $("song-more");
  more.hidden = limit >= result.length;
  more.textContent =
    "Ещё " + num(Math.min(pageSize, Math.max(0, result.length - limit))) + " · " + num(result.length) + " всего";
  exportable = result
    .filter(
      (t) =>
        t.id &&
        t.id !== "link" &&
        tier(t) === 0 &&
        (first ? t.count : t.count || t.broken || t.ordered || t.later || t.recalled || t.skipped),
    )
    .slice(0, 5);
  button("song-post").disabled = !exportable.length;
  button("song-post").title =
    !exportable.length && isRate(order().key) ? "Для сравнения нужно хотя бы 5 наблюдений" : "Картинка для поста";
}

function reset() {
  limit = pageSize;
  void drawCatalog();
}
function switchTo(next: string) {
  tab = next;
  const first = tab === "first";
  for (const b of all("[data-music]")) b.setAttribute("aria-pressed", String(tab === b.dataset.music));
  $("music").classList.toggle("first", first);
  min.selectedIndex = 0;
  group.parentElement!.hidden = first;
  pool.parentElement!.hidden = !first;
  const fields: Column[] = first ? ["early", "ended"] : ["ordered", "later", "recalled", "broken", "skipped"];
  column.replaceChildren(...fields.map((k) => new Option(labels[k], k)));
  column.value = order().column;
  $("song-options").hidden = true;
  $("song-filters").setAttribute("aria-expanded", "false");
  reset();
}
catalog.ontoggle = () => void drawCatalog();
$("song-retry").onclick = () => void drawCatalog();
query.oninput = min.onchange = age.onchange = group.onchange = pool.onchange = reset;
column.onchange = () => {
  const state = order();
  state.key = state.column = column.value as Column;
  state.desc = true;
  reset();
};
$("song-reset").onclick = () => {
  query.value = "";
  age.selectedIndex = group.selectedIndex = pool.selectedIndex = 0;
  sorting[tab] = { key: "played", desc: true, column: tab === "all" ? "ordered" : "early" };
  switchTo(tab);
};
$("song-filters").onclick = () => {
  const filters = $("song-options");
  filters.hidden = !filters.hidden;
  $("song-filters").setAttribute("aria-expanded", String(!filters.hidden));
};
for (const b of all("[data-music]")) b.onclick = () => switchTo(b.dataset.music!);
$("song-head").onclick = (e) => {
  const k = (e.target as Element).closest<HTMLElement>("[data-sort]")?.dataset.sort as Key | undefined;
  if (!k) return;
  const state = order();
  state.desc = state.key === k ? !state.desc : k !== "name";
  state.key = k;
  reset();
};
$("song-more").onclick = () => {
  limit += pageSize;
  void drawCatalog();
};
$("song-list").onclick = (e) => {
  const b = (e.target as Element).closest<HTMLElement>("[data-index]");
  if (b) {
    snapshot = result;
    show(Number(b.dataset.index));
  }
};
switchTo(tab);

let snapshot: Track[] = [];
let index = 0,
  job = 0,
  ratio = 4;
let single = false;
function openModal(post: boolean) {
  $("music-detail").hidden = post;
  $("music-export").hidden = !post;
  $("music-back").hidden = $("music-next").hidden = post;
  $("music-title").textContent = (post ? "Для поста · " : "") + period(current!.view);
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function show(i: number) {
  const t = snapshot[i];
  if (!t) return;
  const token = ++job;
  index = i;
  const d = current!;
  const p = base(t);
  const first = t.opening;
  const stats = make(
    "dl",
    "music-stats",
    "",
    metric("Показы", num(p)),
    metric("Пропустили", num(t.skipped) + " · " + pct(t.skipped, p)),
    metric("Без пропуска", p && p >= t.skipped ? num(p - t.skipped) : "—"),
    metric("Заказы", num(t.ordered)),
    metric("Отложили", num(t.later)),
    metric("Вернули", num(t.recalled)),
    metric("Сбои", num(t.broken)),
    metric("Заказы в уроке", num(t.lessonOrders)),
    metric("Смены в уроке", num(t.lessonSkips)),
    ...(t.lessonSkips ? [metric("С учебными", num(t.played))] : []),
  );
  const details = $("music-detail");
  const post = make("button", "music-primary", "Для поста");
  post.onclick = () => {
    single = true;
    void exportPost();
  };
  details.replaceChildren(identity(t), post);
  if (first.played) {
    details.append(
      make("h3", "", "Первая песня · " + num(first.played) + " вечеров"),
      make(
        "dl",
        "music-stats",
        "",
        metric("Остались 5 мин", num(first.stayed) + " · " + pct(first.stayed, first.played)),
        metric("До конца", num(first.ended)),
        metric("До 30 с", num(first.early)),
        metric("Пропустили", num(first.skipped) + " · " + pct(first.skipped, base(first))),
        metric("Без пропуска", base(first) >= first.skipped ? num(base(first) - first.skipped) : "—"),
        metric("Смены в уроке", num(first.lessonSkips)),
      ),
    );
  }
  details.append(
    make("h3", "", "Все включения"),
    stats,
    make(
      "small",
      "",
      "Без пропуска ≠ досмотр. В доле пропусков исключены учебные смены. В старых данных обучение могло учитываться вместе с обычными действиями.",
    ),
  );
  if (d.view.to - d.view.from > DAY && t.id) void daily(d, t, token);
  button("music-back").disabled = i === 0;
  button("music-next").disabled = i === snapshot.length - 1;
  openModal(false);
}

async function daily(d: AdminData, t: Track, token: number) {
  const body = make("div", "song-daily", "Загружаем дни…");
  $("music-detail").append(body);
  try {
    const search = new URLSearchParams({ span: d.view.span, track: t.id });
    const r = await fetch("/admin/music?" + search, { signal: AbortSignal.timeout(9000) });
    if (!r.ok) throw Error();
    const data = (await r.json()) as SongDay[];
    if (token !== job) return;
    const byDay = new Map(data.map((x) => [x.at, x]));
    const line = (...cells: string[]) => make("div", "", "", ...cells.map((x) => make("span", "", x)));
    body.replaceChildren(line("День", "Показы", "Пропуски", "Доля"));
    for (let at = d.view.to - DAY; at >= d.view.from; at -= DAY) {
      const day = byDay.get(at) ?? (d.songDays.some((x) => x.at === at) ? blank : null);
      body.append(
        day
          ? line(date(at), num(base(day)), num(day.skipped), pct(day.skipped, base(day)))
          : line(date(at), "—", "—", "—"),
      );
    }
  } catch {
    body.textContent = "Не удалось загрузить дни.";
  }
}
$("music-back").onclick = () => show(index - 1);
$("music-next").onclick = () => show(index + 1);
$("music-close").onclick = () => (single && !$("music-export").hidden ? show(index) : closeMusic());
modal.onkeydown = (e) => {
  if ($("music-detail").hidden) return;
  if (e.key === "ArrowLeft") show(index - 1);
  if (e.key === "ArrowRight") show(index + 1);
};
$("song-post").onclick = () => {
  single = false;
  snapshot = exportable;
  void exportPost();
};
for (const b of all("[data-ratio]"))
  b.onclick = () => {
    ratio = Number(b.dataset.ratio);
    void exportPost();
  };
async function exportPost() {
  const token = ++job;
  openModal(true);
  for (const b of all("[data-ratio]")) b.setAttribute("aria-pressed", String(ratio === Number(b.dataset.ratio)));
  const save = $<HTMLAnchorElement>("music-save");
  save.removeAttribute("href");
  save.textContent = "Готовим PNG…";
  const canvas = $<HTMLCanvasElement>("music-image");
  canvas.hidden = true;
  const first = tab === "first";
  const { key, desc } = order();
  const stay = first && key !== "skip";
  const title =
    key === "stay"
      ? desc
        ? "Слушали эфир от пяти минут"
        : "Низкое удержание на старте"
      : key === "skip"
        ? desc
          ? "Что чаще переключают"
          : "Что реже переключают"
        : first
          ? "С чего начинается вечер"
          : key === "played"
            ? desc
              ? "Что звучало чаще всего"
              : "Что звучало реже всего"
            : "Песни в эфире";
  const filter = first ? pool : group;
  const threshold = Math.max(Number(min.value), isRate(key) ? 5 : 0);
  const scope = [
    heading(key) + (desc ? " ↓" : " ↑"),
    threshold ? "от " + threshold + (first ? " вечеров" : " показов") : "",
    age.selectedIndex ? age.selectedOptions[0]!.text : "",
    filter.selectedIndex ? filter.selectedOptions[0]!.text : "",
    query.value.trim(),
  ];
  const entries = single ? [snapshot[index]!] : snapshot;
  const img = await poster(
    stay
      ? entries.map((t) => ({
          ...t,
          n: t.opening.stayed,
          p: t.count,
          rate: t.count ? t.opening.stayed / t.count : null,
        }))
      : entries,
    single,
    key,
    first,
    ratio,
    stay,
    period(current!.view),
    title,
    [...new Set(scope)].filter((x) => x && x !== title).join(" · "),
  );
  if (job !== token) return;
  canvas.height = img.height;
  canvas.getContext("2d")!.drawImage(img, 0, 0);
  canvas.hidden = false;
  save.download = "neirogonek-" + (single ? "song" : "top") + "-" + img.height + ".png";
  save.href = canvas.toDataURL("image/png");
  save.textContent = "Скачать PNG · 1080 × " + img.height;
}
