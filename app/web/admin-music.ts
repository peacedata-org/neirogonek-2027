import "./admin-music.css";
import type { AdminData, AdminTrack, SongDay } from "../shared.ts";
import { DAY } from "../day.ts";
import { date, num, put } from "./admin.ts";
import { make } from "./chart.ts";
import { $, all } from "./dom.ts";
import { poster } from "./music-poster.ts";

const catalog = $<HTMLDetailsElement>("catalog");
const query = $<HTMLInputElement>("song-query");
const select = (key: string) => $<HTMLSelectElement>("song-" + key);
const min = select("min"),
  age = select("age"),
  sort = select("sort"),
  group = select("group");
const modal = $<HTMLDialogElement>("music-modal");
const pageSize = 25;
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
  $("song-period").textContent = period(d.view);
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
    const stay = tab === "stay";
    const n = stay ? opening.stayed : tab === "first" ? opening.skipped : song.skipped;
    const p = stay ? opening.played : base(tab === "first" ? opening : song);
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
const orders = {
  played: "Больше показов",
  high: "Чаще пропускали, %",
  low: "Реже пропускали, %",
  skipped: "Больше пропусков",
  ordered: "Больше заказов",
  later: "Чаще откладывали",
  recalled: "Чаще возвращали",
  broken: "Больше сбоев",
  name: "По алфавиту",
};
const starting = {
  played: "Больше стартов",
  high: "Чаще пропускали, %",
  low: "Реже пропускали, %",
  early: "Пропуски до 30 с",
  name: "По алфавиту",
};
const staying = {
  played: "Больше вечеров",
  high: "Выше удержание, %",
  low: "Ниже удержание, %",
  early: "Пропуски до 30 с",
  ended: "Досмотры",
  name: "По алфавиту",
};
function compare(a: Track, b: Track) {
  const key = sort.value;
  let diff = 0;
  if (key === "high" || key === "low") diff = (key === "high" ? 1 : -1) * (b.rate! - a.rate!);
  else if (key === "name") return a.name.localeCompare(b.name, "ru");
  else if (key === "early" || key === "ended") diff = b.opening[key] - a.opening[key];
  else if (key === "ordered" || key === "skipped" || key === "later" || key === "recalled" || key === "broken")
    diff = b[key] - a[key];
  return diff || b.count - a.count || a.name.localeCompare(b.name, "ru");
}

async function drawCatalog() {
  if (!catalog.open || !current || loading) return;
  if (!library) {
    loading = true;
    $("song-count").textContent = "Загружаем песни…";
    try {
      const r = await fetch("/admin/music", { signal: AbortSignal.timeout(9000) });
      if (!r.ok) throw Error();
      library = (await r.json()) as AdminTrack[];
    } catch {
      $("song-count").textContent = "Не загрузились песни. Откройте список ещё раз.";
      return;
    } finally {
      loading = false;
    }
  }
  const stay = tab === "stay";
  const words = normalize(query.value.trim()).split(/\s+/);
  const allSongs = tracks(current, library).filter((t) => (stay ? t.opening.played : tab === "first" ? t.first : true));
  result = allSongs
    .filter((t) => {
      if (t.count < Number(min.value) || !words.every((w) => normalize(t.name).includes(w))) return false;
      if (age.value && (age.value === "adult") !== t.adult) return false;
      if ((sort.value === "high" || sort.value === "low") && t.rate === null) return false;
      if (tab === "all")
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
  for (const b of all("[data-rate]")) b.setAttribute("aria-pressed", String(sort.value === b.dataset.rate));
  const headers = stay
    ? ["Вечера", "До 30 с", "До конца", "Остались 5 мин"]
    : tab === "first"
      ? ["Вечера", "До 30 с", "От 5 мин", "Все пропуски, %"]
      : [
          "Показы",
          "Пропуски",
          sort.value === "broken"
            ? "Сбои"
            : sort.value === "later"
              ? "Отложили"
              : sort.value === "recalled"
                ? "Вернули"
                : "Заказы",
          "Доля пропусков",
        ];
  const head = make("div", "song-row song-header", "", ...["Песня", ...headers].map((x) => make("span", "", x)));
  const rows = result.slice(0, limit).map((t, i) => {
    const numbers = stay
      ? [t.p, t.opening.early, t.opening.ended]
      : tab === "first"
        ? [t.opening.played, t.opening.early, t.opening.stayed]
        : [
            t.p,
            t.skipped,
            sort.value === "broken" || sort.value === "later" || sort.value === "recalled" ? t[sort.value] : t.ordered,
          ];
    const cells = numbers.map((v, k) => make("span", "song-num", "", make("small", "", headers[k]), num(v)));
    const rate = make(
      "span",
      "song-rate",
      "",
      make("b", "", pct(t.n, t.p)),
      ...(t.rate === null ? [] : [rail(t.n, t.p)]),
      make("small", "", t.rate === null ? "Нет данных" : num(t.n) + " из " + num(t.p)),
    );
    const row = make("button", "song-row track", "", identity(t), ...cells, rate);
    if (t.p > 0 && t.p < 5) {
      row.title = "Мало данных: меньше пяти наблюдений";
      rate.classList.add("few");
    }
    row.dataset.index = String(i);
    return row;
  });
  $("song-count").textContent =
    "Найдено: " +
    num(result.length) +
    " из " +
    num(allSongs.length) +
    (min.selectedIndex ? " · " + min.selectedOptions[0]!.text : "");
  $("song-filters").textContent = "Отбор" + (age.selectedIndex || group.selectedIndex ? " •" : "");
  put(
    "song-list",
    ...(rows.length
      ? [head, ...rows]
      : [
          make(
            "p",
            "none",
            stay && !allSongs.length ? "За этот срок нет данных о первых песнях." : "Нет таких песен. Измените отбор.",
          ),
        ]),
  );
  $("song-more").hidden = limit >= result.length;
  button("song-post").disabled = !rows.length;
}
function reset() {
  limit = pageSize;
  void drawCatalog();
}
function switchTo(next: string) {
  tab = next;
  const stay = tab === "stay";
  for (const opt of min.options)
    opt.text =
      opt.value === "0"
        ? tab === "all"
          ? "Все показы"
          : "Все старты"
        : "От " + opt.value + (tab === "all" ? " показов" : " стартов");
  for (const b of all("[data-music]")) b.setAttribute("aria-pressed", String(tab === b.dataset.music));
  for (const b of all("[data-rate]"))
    b.textContent = (stay ? "Удержание" : "Пропуски") + ", % " + (b.dataset.rate === "high" ? "↓" : "↑");
  $("music").classList.toggle("retention", stay);
  $("song-intro").textContent = stay
    ? "Доля вечеров, в которых эфир слушали хотя бы 5 минут. Первую песню при этом могли переключить."
    : tab === "first"
      ? "Из этих песен случайно выбираем первую. Процент — все пропуски первой песни. До 30 с — ранние пропуски, от 5 мин — сколько вечеров продолжились."
      : "Показы и пропуски без учебных переключений. Нажмите на песню, чтобы посмотреть детали.";
  min.selectedIndex = group.selectedIndex = 0;
  group.hidden = tab !== "all";
  sort.replaceChildren(
    ...Object.entries(stay ? staying : tab === "first" ? starting : orders).map(([v, s]) => new Option(s, v)),
  );
  reset();
}
catalog.ontoggle = () => void drawCatalog();
query.oninput = sort.onchange = min.onchange = age.onchange = group.onchange = reset;
$("song-reset").onclick = () => {
  query.value = "";
  age.selectedIndex = 0;
  switchTo(tab);
};
$("song-filters").onclick = () => {
  const filters = $("song-options");
  filters.hidden = !filters.hidden;
  $("song-filters").setAttribute("aria-expanded", String(!filters.hidden));
};
for (const b of all("[data-music]")) b.onclick = () => switchTo(b.dataset.music!);
for (const b of all("[data-rate]"))
  b.onclick = () => {
    sort.value = b.dataset.rate!;
    if (!min.selectedIndex && result.some((t) => t.p >= 5) && !result.every((t) => t.p >= 5)) min.value = "5";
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
  snapshot = result.slice(0, 5);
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
  const stay = tab === "stay";
  const title = stay
    ? "Остались на пять минут"
    : tab === "first"
      ? "С чего начинается вечер"
      : sort.selectedOptions[0]!.text;
  const scope = [
    stay ? "Удержание" : "Пропуски",
    sort.selectedOptions[0]!.text,
    min.selectedIndex ? min.selectedOptions[0]!.text : "",
    age.selectedIndex ? age.selectedOptions[0]!.text : "",
    group.selectedIndex ? group.selectedOptions[0]!.text : "",
    query.value.trim(),
  ];
  const img = await poster(
    single ? [snapshot[index]!] : snapshot,
    single,
    sort.value,
    tab === "first",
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
