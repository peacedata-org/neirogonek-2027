const $ = id => document.getElementById(id);
const V = $("v");
V.volume = .7;
const names = { ng: "Новогодние", ru: "Русские", eu: "Европа", us: "Америка и мир", own: "Свои" };
const marks = { must: "★", yes: "✓", no: "×" };
const rap = ["Школа рэпа", "Рэп нараспев", "Новый рэп", "Рэп с сюжетом"];
const el = (tag, props, ...children) => {
  const item = Object.assign(document.createElement(tag), props);
  item.append(...children);
  return item;
};
let st = { votes: {}, alt: {}, own: [], kar: {} };
let picks = [], votes = {}, selected = {}, cur, shelf = "new", ready;
const library = () => SONGS.concat(st.own);
const onDisk = v => v && (v.local || ready.ready.includes(v.id));
const available = s => shelf === "local" ? s.videos.filter(onDisk) : s.videos || [];
function vid(s) {
  if (!s?.videos?.length) return null;
  if (s.section) return s.videos.find(v => v.id === selected[s.id]) || s.videos[0];
  return s.videos[(st.alt[s.id] || 0) % s.videos.length];
}
const rating = s => (s.section ? votes : st.votes)[s.id] || "";
const section = s => s.section || names[s.category];
const decade = s => Math.floor(s.year / 10) * 10;
const clean = str => str.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function subset() {
  if (shelf === "rap") return picks.filter(s => rap.includes(s.section));
  if (shelf === "scene") return picks.filter(s => s.note);
  if (shelf === "local") return picks.concat(library()).filter(s => s.videos?.some(onDisk));
  if (shelf === "all") return picks.concat(library());
  return picks;
}

function shown() {
  const query = clean($("q").value).split(" ");
  const cat = $("cat").value, years = $("decade").value, status = $("st").value;
  return subset().filter(s => {
    if (cat && section(s) !== cat || years && decade(s) !== +years) return false;
    if (status === "versions") {
      if (available(s).length < 2) return false;
    } else if (status === "kar") {
      if (s.section || !vid(s) || !["yes", "must"].includes(rating(s)) || st.kar[vid(s).id]?.w) return false;
    } else if (status && (rating(s) || "none") !== status) return false;
    const words = clean(s.artist + " " + s.title + " " + (s.year || ""));
    return query.every(word => words.includes(word));
  });
}

function shelves(key) {
  shelf = key;
  for (const b of $("shelves").children) b.setAttribute("aria-pressed", b.dataset.shelf === key);
  const items = subset();
  const sections = [...new Set(items.map(section))];
  const years = [...new Set(items.map(decade).filter(Boolean))].sort().reverse();
  $("cat").replaceChildren(new Option("Все разделы", ""), ...sections.map(name => new Option(name, name)));
  $("decade").replaceChildren(new Option("Годы", ""), ...years.map(y => new Option(y + "-е", y)));
  $("st").querySelector('[value="kar"]').disabled = !["all", "local"].includes(key);
  $("st").value = $("q").value = "";
}

function list(items = shown()) {
  const box = $("list");
  const rows = items.map(s => {
    const m = rating(s);
    const button = el("button", { className: "song" },
      el("span", { className: "year", textContent: s.year || "" }),
      el("span", {}, el("span", { className: "name", textContent: s.title }), el("small", { textContent: s.artist })),
      el("span", { className: "takes", textContent: available(s).length, title: "Вариантов клипа" }),
      el("span", { className: "mark", textContent: marks[m] || "" }));
    button.dataset.m = m;
    button.setAttribute("aria-current", s === cur);
    button.onclick = () => {
      openSong(s, true);
      if (mobile.matches) $("stage").scrollIntoView();
    };
    return button;
  });
  box.replaceChildren(...rows);
  if (!items.length) box.append(el("p", { className: "empty", textContent: "Ничего не нашлось. Измените поиск или фильтры." }));
  $("count").textContent = "Выбрано " + items.filter(s => ["yes", "must"].includes(rating(s))).length + " из " + items.length;
}
const mobile = matchMedia("(max-width: 850px)");

// Черновые отметки отправляем по одной. Каталог эфира, как прежде, сохраняем целиком.
const pending = new Map();
let sending = false, revision = 0;
function save(s) {
  revision++;
  if (s?.section) pending.set(s.id, { id: s.id, vote: votes[s.id] || null, video: vid(s).id });
  else pending.set("library", null);
  flush();
}
async function request(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) throw new Error(path);
  return response;
}
async function flush() {
  if (sending) return;
  sending = true;
  $("save").textContent = "Сохраняю…";
  $("save").className = "";
  $("retry").hidden = true;
  try {
    while (pending.size) {
      const [id, change] = pending.entries().next().value;
      const version = revision;
      const payload = change || {
        savedAt: new Date().toISOString(),
        songs: library().map(({videos, ...s}) => ({...s, vote: st.votes[s.id] || null, video: vid({...s, videos})?.id || null})),
        state: st
      };
      await request(change ? "/picks" : "/state", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
      });
      if (change ? pending.get(id) === change : revision === version) pending.delete(id);
    }
    $("save").textContent = "Сохранено";
  } catch {
    $("save").className = "bad";
    $("save").textContent = "Не сохранилось";
    $("retry").hidden = false;
  } finally { sending = false }
}
$("retry").onclick = flush;
addEventListener("beforeunload", e => {
  if (pending.size) { e.preventDefault(); e.returnValue = "" }
});

async function pull() {
  const version = revision;
  const [catalog, draft, files] = await Promise.all(["/state", "/picks", "/clips"].map(async path => (await request(path)).json()));
  if (pending.size || revision !== version) return;
  if (catalog.state) Object.assign(st, catalog.state);
  st.kar ||= {};
  if (!picks.length) picks = draft.songs;
  votes = draft.votes;
  selected = draft.selected;
  ready = files;
}

let token = 0, local, karaoke = null, lyricsOn = true;
const clipId = () => !local && !cur?.section && vid(cur)?.id;
const shiftOf = () => st.kar[clipId()] || {};
async function words() {
  const id = clipId();
  karaoke = null;
  $("lyrics").hidden = true;
  if (!id) return;
  try {
    const data = await (await request("/karaoke/" + id)).json();
    if (clipId() !== id || !data.lines?.length) return;
    karaoke = data;
    $("lyrics").hidden = false;
    wordStatus();
  } catch { /* У клипа может не быть караоке. */ }
}
function wordStatus() {
  const {off, w} = shiftOf();
  $("words").textContent = (karaoke.status === "ok" ? "Слова сверены" : "Проверьте слова на слух")
    + (off ? " · сдвиг " + off.toFixed(1).replace(".", ",") + " с" : "");
  for (const b of document.querySelectorAll("[data-w]")) b.setAttribute("aria-pressed", w === b.dataset.w);
  captions();
}
function setWords(change) {
  if (!karaoke) return;
  st.kar[clipId()] = {...shiftOf(), ...change};
  save();
  wordStatus();
}
function shift(by) { setWords({off: Math.round(((shiftOf().off || 0) + by) * 10) / 10}) }
function captions() {
  const lines = lyricsOn && karaoke?.lines || [];
  const time = V.currentTime - (shiftOf().off || 0);
  const i = lines.findIndex(l => l.end > time);
  const line = lines[i], next = lines[i + 1];
  $("kar").replaceChildren();
  if (!line || line.start - time >= 3) return;
  $("kar").append(el("b", {textContent: line.text, className: time < line.start ? "soon" : ""}));
  if (next && next.start - time < 6) $("kar").append(el("span", {textContent: next.text}));
}
V.ontimeupdate = captions;
$("kon").onclick = () => {
  lyricsOn = !lyricsOn;
  $("kon").setAttribute("aria-pressed", lyricsOn);
  captions();
};
$("ear").onclick = () => shift(-.2);
$("lat").onclick = () => shift(.2);
for (const b of document.querySelectorAll("[data-w]")) {
  b.onclick = () => setWords({ w: shiftOf().w === b.dataset.w ? null : b.dataset.w });
}
$("full").onclick = () => document.fullscreenElement ? document.exitFullscreen() : $("video").requestFullscreen();


// Ролики с диска играют здесь. Для внешних версий показываем неподвижную миниатюру.
function poster(img, v) {
  img.hidden = false;
  img.onerror = () => {
    img.onerror = () => { img.hidden = true };
    if (v.id.startsWith("ng-")) { img.hidden = true; return }
    img.src = "https://i.ytimg.com/vi/" + v.id + "/hqdefault.jpg";
  };
  img.src = "/poster/" + v.id;
}
function still(message = "") {
  V.hidden = $("skip").hidden = $("full").hidden = true;
  const v = current();
  $("wait").textContent = message || (v?.id === cur.ref && cur.variant) || "";
  const direct = v && !v.local && !v.id.startsWith("ng-");
  $("link").href = direct ? "https://www.youtube.com/watch?v=" + v.id
    : "https://www.youtube.com/results?search_query=" + encodeURIComponent(cur.artist + " " + cur.title + " клип");
  $("watch").textContent = direct ? "Смотреть на YouTube ↗" : "Найти клип ↗";
  $("link").hidden = false;
  if (direct) poster($("poster"), v);
  else $("poster").hidden = true;
}
function reset() {
  token++;
  V.onloadedmetadata = V.onerror = null;
  V.pause();
  V.removeAttribute("src");
  V.load();
  if (local) URL.revokeObjectURL(local);
  local = null;
  karaoke = null;
  $("lyrics").hidden = true;
  $("kar").replaceChildren();
  $("wait").textContent = $("left").textContent = "";
}
function watch(url, auto) {
  $("link").hidden = true;
  $("wait").textContent = "";
  V.hidden = $("skip").hidden = $("full").hidden = false;
  V.onloadedmetadata = () => {
    if ($("mid").checked) V.currentTime = Math.min(40, V.duration * .3);
    if (auto) V.play().catch(() => {});
  };
  V.onerror = () => still("Файл не открылся");
  V.src = url;
}
$("file").onclick = () => $("source").click();
$("source").onchange = async e => {
  const song = cur, files = [...e.target.files];
  e.target.value = "";
  if (!files.length || !song) return;
  if (!song.section) {
    reset();
    local = URL.createObjectURL(files[0]);
    watch(local, true);
    return;
  }
  $("file").disabled = true;
  try {
    for (const file of files) {
      $("attachment").textContent = "Сохраняю " + file.name;
      const r = await request("/local/" + song.ref, {
        method: "PUT", headers: { "X-Name": encodeURIComponent(file.name) }, body: file
      });
      const v = await r.json();
      song.videos.push(v);
      if (cur === song) { choose(v); list() }
    }
    $("attachment").textContent = "";
  } catch {
    $("attachment").textContent = "Не добавилось. Нужен MP4 до 1 ГБ и место на диске.";
  } finally { $("file").disabled = false }
};
$("mid").onchange = () => {
  V.currentTime = $("mid").checked ? Math.min(40, V.duration * .3) : 0;
};

function current() {
  const v = vid(cur);
  if (shelf === "local" && !onDisk(v)) return cur.videos.find(onDisk);
  return v;
}
function choose(v, failures = 0) {
  if (cur.section) selected[cur.id] = v.id;
  else st.alt[cur.id] = cur.videos.indexOf(v);
  save(cur);
  play(true, failures);
}
function versions() {
  const options = available(cur).map((v, i) => {
    const active = v === current();
    const label = v.local ? v.title : v.channel || v.title || cur.artist;
    const image = el("img", { alt: "" });
    if (v.local) image.hidden = true;
    else poster(image, v);
    const time = v.duration ? Math.floor(v.duration / 60) + ":" + String(v.duration % 60).padStart(2, "0") : "";
    const caption = el("span", {className:"channel", textContent:label});
    const frame = el("span", {className:"frame"}, image, el("b", {textContent: (active ? "✓ " : "") + (i + 1)}));
    if (time) frame.append(el("small", {textContent:time}));
    if (onDisk(v)) frame.append(el("i", {textContent:"Файл"}));
    const b = el("button", {title:v.title || label}, frame, caption);
    b.setAttribute("aria-label", "Версия " + (i + 1) + ": " + (v.title || label) + " " + time);
    b.setAttribute("aria-pressed", active);
    b.onclick = () => {
      if (active && !local && !V.hidden) { V.play().catch(() => {}); return }
      choose(v);
      $("versions").children[i]?.focus({preventScroll: true});
    };
    return b;
  });
  const strip = $("versions");
  strip.replaceChildren(...options);
  strip.hidden = !options.length;
  const active = strip.querySelector('[aria-pressed=true]');
  if (active) {
    const offset = active.offsetLeft - strip.scrollLeft;
    if (offset < 0 || offset + active.offsetWidth > strip.clientWidth) {
      strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2;
    }
  }
  $("source").multiple = !!cur.section;
  $("source").accept = cur.section ? "video/mp4,.mp4" : "video/*";
  $("file").textContent = cur.section ? "+ Добавить MP4 с диска" : "Открыть файл";
  $("note").textContent = current()?.id === cur.ref ? cur.note || "" : current()?.title || "";
}

async function play(auto, failures = 0) {
  reset();
  const t = token, v = current(), id = v?.id;
  versions();
  if (v?.local) return watch("/local/" + cur.ref + "/" + id, auto);
  if (!id) return still();
  if (!ready.ready.includes(id)) {
    if (cur.section || !ready.prefetch) return still();
    still("Загружаю клип…");
    try {
      const songs = library().filter(s => rating(s) !== "no");
      const next = songs.indexOf(cur) + 1;
      const queue = [...songs.slice(next), ...songs.slice(0, next)];
      const ids = [id, ...queue.map(s => vid(s)?.id), ...queue.flatMap(s => s.videos.map(v => v.id))];
      await request("/want", { method: "PUT", body: JSON.stringify([...new Set(ids.filter(Boolean))]) });
      while (token === t) {
        ready = await (await request("/clips")).json();
        if (token !== t) return;
        $("left").textContent = ready.left ? "Осталось загрузить: " + ready.left : "";
        if (ready.ready.includes(id)) break;
        if (ready.failed[id]) {
          if (failures + 1 >= cur.videos.length) return still("Нет доступной версии");
          return choose(cur.videos[(cur.videos.indexOf(v) + 1) % cur.videos.length], failures + 1);
        }
        await new Promise(resolve => setTimeout(resolve, 300));
      }
    } catch { if (token === t) still("Сервер не отвечает"); return }
  }
  if (t !== token) return;
  watch("/clip/" + id, auto);
  words();
}

function switchVideo(delta) {
  const versions = [...$("versions").children];
  const index = versions.findIndex(b => b.getAttribute("aria-pressed") === "true");
  if (versions.length > 1) versions[(index + delta + versions.length) % versions.length].click();
}
function buttons() {
  for (const b of $("votes").children) b.setAttribute("aria-pressed", !!cur && rating(cur) === b.dataset.v);
}
function openSong(s, auto, items = shown()) {
  cur = s;
  $("stage").hidden = !s;
  list(items);
  if (!s) { reset(); return }
  $("title").textContent = s.title;
  $("who").textContent = [s.artist, s.year, s.section?.replace("-", "‑")].filter(Boolean).join(" · ");
  buttons();
  if (!mobile.matches) document.querySelector(".song[aria-current=true]")?.scrollIntoView({block: "nearest"});
  play(auto);
}
function step(delta) {
  const items = shown();
  if (items.length) openSong(items[(items.indexOf(cur) + delta + items.length) % items.length], true, items);
}
function vote(value) {
  if (!cur) return;
  const items = shown(), pos = items.indexOf(cur);
  const target = cur.section ? votes : st.votes;
  const undo = rating(cur) === value;
  if (undo) delete target[cur.id];
  else target[cur.id] = value;
  if (shelf === "local") {
    if (cur.section) selected[cur.id] = current().id;
    else st.alt[cur.id] = cur.videos.indexOf(current());
  }
  save(cur);
  const remaining = shown();
  if (undo && remaining.includes(cur)) { buttons(); list(remaining); return }
  const i = pos + (remaining.includes(cur) ? 1 : 0);
  openSong(remaining[i] || remaining[0], true, remaining);
}
$("votes").onclick = e => {
  const b = e.target.closest("button");
  if (b) vote(b.dataset.v);
};
$("next").onclick = () => step(1);
$("prev").onclick = () => step(-1);
function filter() {
  const items = shown();
  $("list").scrollTop = 0;
  if (items.includes(cur)) list(items);
  else openSong(items[0], false, items);
}
$("shelves").onclick = e => {
  const key = e.target.dataset.shelf;
  if (!key || !ready) return;
  shelves(key);
  const items = shown();
  openSong(items.find(s => !rating(s)) || items[0], false, items);
};
$("q").oninput = $("cat").onchange = $("decade").onchange = $("st").onchange = filter;
onkeydown = e => {
  if (!cur || /INPUT|SELECT|VIDEO/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === " " && (/BUTTON|SUMMARY/.test(e.target.tagName) || V.hidden)) return;
  const action = {
    1: () => vote("must"), 2: () => vote("yes"), 3: () => vote("no"),
    "[": () => shift(-.2), "]": () => shift(.2),
    ArrowDown: () => switchVideo(1), ArrowUp: () => switchVideo(-1),
    ArrowRight: () => step(1), ArrowLeft: () => step(-1),
    " ": () => V.paused ? V.play().catch(() => {}) : V.pause()
  }[e.key];
  if (action) { e.preventDefault(); action() }
};

$("add").onsubmit = e => {
  e.preventDefault();
  if (!ready) return;
  const data = new FormData(e.target);
  const artist = data.get("artist").trim(), title = data.get("title").trim();
  const url = data.get("url").trim();
  const match = url.match(/(?:[?&]v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})(?:[?&#]|$)/);
  if (!artist || !title || (url && !match)) {
    $("save").textContent = "Проверьте имя, песню и ссылку";
    return;
  }
  const song = { id: "own-" + Date.now(), year: null, artist, title, category: "own", videos: match ? [{id: match[1]}] : [] };
  st.own.push(song);
  st.votes[song.id] = "yes";
  save();
  e.target.reset();
  $("more").open = false;
  shelves("all");
  $("cat").value = names.own;
  openSong(song, false);
};

async function start() {
  try {
    await pull();
    shelves(picks.length ? "new" : "all");
    const items = shown();
    openSong(items.find(s => !rating(s)) || items[0], false, items);
    addEventListener("focus", async () => {
      if (pending.size) return;
      try {
        await pull();
        if (cur && !shown().includes(cur)) filter();
        else { list(); buttons() }
      } catch { $("save").textContent = "Сервер не отвечает" }
    });
  } catch {
    $("wait").textContent = "Список не открылся";
    $("save").textContent = "Запустите tools/playlist/start.sh и обновите страницу";
  }
}
start();
