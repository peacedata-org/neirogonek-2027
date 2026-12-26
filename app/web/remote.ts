import { reloadRoom, save, saveRoom, stored, takeRoom } from "./storage.ts";
import { sure } from "./sure.ts";
import { PLACE } from "../day.ts";
import type { Asked, Brief, Entry, Fact, Help, Own, PartName, Tuning, View } from "../shared.ts";
import { mountAid } from "./aid.ts";
import { holdBack } from "./back.ts";
import { tourAt, tourEnd } from "./beat.ts";
import { $, all, HEART, icon, playFace } from "./dom.ts";
import { visit } from "./visit.ts";
import { CHANNELS } from "./channels.ts";
import { BEGIN } from "./legend.ts";
import { paths } from "./paths.ts";
import { follow, mountLearn } from "./learn.ts";
import { lazy } from "./lazy.ts";
import { live } from "./live.ts";
import { midnightOn, mount as mountMidnight, mountTile } from "./parts/midnight.ts";
import { moodArt, MOODS } from "./moods.ts";
import { mount as mountMoment } from "./parts/moment.ts";
import { mount as mountNews } from "./parts/news.ts";
import { mount as mountParty } from "./parts/party.ts";
import { mountTexting } from "./texting.ts";
import type { Phone } from "./phone.ts";
import { aimAt, count, NOTES, QUICK, type Stop, TOUR } from "./tour.ts";
import { TILES } from "../tiles.ts";
import { local, setZone } from "./zone.ts";

visit();

type Tab = "up" | "all" | "hist";
let S: View | null = null;
let songs = new Map<string, Brief>();
let tab: Tab = "up";

// Код комнаты из QR запоминаем, чтобы пульт открывался и без него
/** Эфир, который идёт на лендинге. Пульт у него тот же, только свой домашний вечер телефон из-за него не забывает */
const trial = location.hash.startsWith("#demo-");
/** Пульт стоит прямо на лендинге: рядом телевизор и рассказ, под который он показывает свои кнопки */
const demo = trial && parent !== window;
const given = location.hash.slice(trial ? 6 : 1);
/** Весь вечер на одном телефоне: эфир сверху, пульт под ним. Всё, чем он отличается, лежит в phone.ts */
const solo = location.pathname === "/m";
/** Пришли с большой кнопки лендинга: эфир начинается сам. Обновили страницу: уже нет */
const hurry = solo && given === "play";
if (solo) document.querySelector("#off b")!.textContent = "Готовлю студию…"; // телевизора тут и не ждут
let phone: Phone | undefined;
/** Просим сразу, рядом со списком песен: в дороге каждый лишний заход к серверу это заметное ожидание */
const coming = solo ? lazy(() => import("./phone.ts"), true) : null;
/** Вечера, которые этот телефон показывал сам или вёл до сих пор */
const before = trial || solo ? [] : [stored("solo"), stored("remote")];
/** Код комнаты уходит из адреса. У телефона на пробе остаётся: обновил страницу и вернулся туда же */
const clean = () => history.replaceState(history.state?.guard ? { guard: true } : null, "", solo ? "/m" : "/remote");
/** Свой вечер телефон запоминает, только когда эфир начался */
const own = () =>
  takeRoom("solo") ??
  stored("solo") ??
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12))))
    .replaceAll("+", "-")
    .replaceAll("/", "_");
const room = solo ? own() : given || (takeRoom("remote") ?? stored("remote") ?? "");

if (demo || (!trial && (location.hash || location.search))) clean();
if (given && !trial && !solo) saveRoom("remote", given);

const name = (s: Brief) => (s.artist ? `${s.artist} — ${s.title}` : s.title);
const put = (id: string, k: number, text: string) => ($(id).children[k]!.textContent = text);

function off(title = "", text = "", code = false) {
  $("off").querySelector("form")!.hidden = !code;
  $("off").hidden = !title;
  put("off", 1, title);
  put("off", 2, text);
}
const lost = () => off("Нет связи", "Пульт подключится сам");
/** Связь моргнула: столько мс обходимся строчкой внизу, заслонка только потом */
const BLINK = 7000;
let gone: ReturnType<typeof setTimeout> | undefined;
function found() {
  clearTimeout(gone);
  gone = undefined;
  document.body.classList.remove("blink");
}

/** Телевизор не показывает эфир: страницу закрыли или погас экран. Перезагрузка и выкладка укладываются в эти мс, о них молчим.
 *  Пульт только что открыли: ждать, что телевизор моргнул, почти незачем */
const AWAY = 15_000;
const AWAY_FIRST = 4000;
let noTv = false;
let leaving: ReturnType<typeof setTimeout> | undefined;
function drawAway(p: View, old: View | null) {
  if (p.tvs) {
    noTv = false;
    clearTimeout(leaving);
    leaving = undefined;
  } else if (!noTv)
    leaving ??= setTimeout(
      () => {
        noTv = true;
        if (S) show(S);
      },
      old ? AWAY : AWAY_FIRST,
    );
  // «На ТВ» смотрят обычный канал, страница и должна быть закрыта. Эфир на этом же телефоне следит за собой сам
  $("away").hidden = !noTv || solo || demo || (p.on && p.mode === "tv");
  if ($("away").hidden) return;
  const pass = p.code ? `код ${p.code.slice(0, 3)} ${p.code.slice(3)} и пароль ${p.pin}` : "";
  const code = pass && ` Другой телевизор попросит ${pass}.`;
  if (trial) put("away", 0, "Эфир на компьютере закрыт");
  const text = trial
    ? `Нажмите там «Продолжить эфир». Или откройте на телевизоре ${location.host}/tv и наберите ${pass}.`
    : `Откройте на нём ${location.host}/tv, и ${p.on ? "эфир продолжится" : "можно начинать"}.${code}`;
  if ($("away").lastElementChild!.textContent !== text) put("away", 1, text);
}

let post: ReturnType<typeof live> = () => false;
/** Когда с этого телефона просили игру или передачу: её кнопки покажем сразу, на какой бы вкладке он ни был */
let wished = 0;
const STARTS = ["tile", "own", "guide"];
function act(a: string, x?: string | number) {
  navigator.vibrate?.(12);
  if (STARTS.includes(a)) wished = Date.now();
  // Отмечаем только те действия, к которым сейчас ведёт рука урока.
  const lesson =
    !!tour.length &&
    !legend &&
    (((a === "add" || a === "playNow") && aim?.matches("#list .row button")) ||
      (a === "right" && aim?.matches(".pad [data-a=right]")));
  if (!post({ do: { a, x, lesson: lesson || undefined } })) lost();
}

for (const b of all("[data-a]")) b.onclick = () => act(b.dataset.a!, b.dataset.x ? Number(b.dataset.x) : undefined);
/** Идёт клип: пульт работает как у плеера */
const player = () => !!S && S.on && (S.mode === "clip" || S.mode === "rest") && S.panel === null;
// Влево и вправо: коротко это песня, подержать это перемотка
for (const b of all(".pad [data-a=left], .pad [data-a=right]")) {
  const way = b.dataset.a === "left" ? -1 : 1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wound = 0;
  let to = 0;
  const wind = () => {
    if (!player() || !S!.dur) return;
    if (!wound) to = position();
    to = Math.max(0, Math.min(S!.dur - 12, to + way * (wound++ < 5 ? 10 : 25)));
    seek(to);
    timer = setTimeout(wind, 450);
  };
  b.onpointerdown = (e) => {
    if (e.button) return;
    wound = 0;
    clearTimeout(timer);
    timer = setTimeout(wind, HOLD);
  };
  b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearTimeout(timer);
  b.oncontextmenu = (e) => e.preventDefault();
  b.onclick = (e) => {
    clearTimeout(timer);
    if (!wound || !e.detail) act(b.dataset.a!);
    wound = 0;
  };
}
/** Рисунки и подписи кнопок: в меню это стрелки, во время клипа плеер */
const PAD = {
  up: [
    "M6 15l6-6 6 6",
    "Вверх",
    "M4 8h9M17 8h3M4 16h3M11 16h9M13 8a2 2 0 1 0 4 0 2 2 0 0 0-4 0M7 16a2 2 0 1 0 4 0 2 2 0 0 0-4 0",
    "Настройки",
  ],
  left: ["M15 6l-6 6 6 6", "Влево", "M6 6v12M19 6l-9 6 9 6z", "Сначала"],
  right: ["M9 6l6 6-6 6", "Вправо", "M18 6v12M5 6l9 6-9 6z", "Дальше"],
  down: ["M6 9l6 6 6-6", "Вниз", "M9 14l-5-5 5-5M4 9h11a5 5 0 0 1 0 10h-3", "Вернуться"],
} as const;
const SECOND = { left: "прошлая песня", right: "следующая песня", down: "вернуться" };
let waiting: ReturnType<typeof setTimeout> | undefined;
function drawPad(p: View, old: View | null) {
  const on = player();
  for (const a of ["up", "left", "right", "down"] as const) {
    const b = document.querySelector<HTMLElement>(`.pad [data-a=${a}]`)!;
    const [arrow, name, sign, does] = PAD[a];
    b.querySelector("path")!.setAttribute("d", on ? sign : arrow);
    b.ariaLabel = on ? does : name;
    b.querySelector("small")!.textContent = on ? does : "";
  }
  const ok = document.querySelector<HTMLElement>(".pad .ok")!;
  const face = on ? playFace(p.paused) : "Окей";
  if (ok.dataset.face !== face) ok.innerHTML = ok.dataset.face = face;
  if (p.again?.n === old?.again?.n && !!p.again === !!old?.again) return;
  clearTimeout(waiting);
  const mark = (a?: string) => {
    for (const b of all(".pad button")) b.classList.toggle("again", b.dataset.a === a);
  };
  mark(p.again?.a);
  if (!p.again) return;
  put("now", 0, `Ещё раз: ${SECOND[p.again.a]}`);
  waiting = setTimeout(() => {
    mark();
    if (S) put("now", 0, status(S));
  }, 2500);
}
/** Очко засчитываем только после удержания: случайное касание не считается. Столько же в remote.css */
const HOLD = 500;
for (const b of all("#who button")) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const give = () => {
    b.classList.remove("held");
    if ((b as HTMLButtonElement).disabled) return;
    act("score", Number(b.dataset.x));
    navigator.vibrate?.([30, 40, 60]);
  };
  b.onpointerdown = (e) => {
    if (e.button) return;
    navigator.vibrate?.(12);
    b.classList.add("held");
    clearTimeout(timer);
    timer = setTimeout(give, HOLD);
  };
  b.onpointerup =
    b.onpointerleave =
    b.onpointercancel =
      () => {
        clearTimeout(timer);
        b.classList.remove("held");
      };
  b.oncontextmenu = (e) => e.preventDefault();
  // С клавиатуры и из программ для незрячих случайно не нажмёшь
  b.onclick = (e) => e.detail || give();
}
for (const b of all("[data-go]")) b.onclick = () => act("go", b.dataset.go);
const PAGES = ["home", "music", "screen", "guests", "more", "host", "learn", "texting"];
function open(page: string) {
  for (const p of PAGES) $(p).hidden = p !== page;
  // У СМС-чата, Аркадия и роликов своей вкладки нет: горит та, откуда их открыли
  if (document.querySelector(`[data-t=${page}]`))
    for (const b of all("[data-t]")) b.setAttribute("aria-selected", String(b.dataset.t === page)); // ariaSelected знают не все
  if (page === "screen") invite("");
  scrollTo(0, 0);
}
/** Игру начал кто-то другой, а здесь заняты: вкладку не меняем, а зовём полоской и точкой у «Пульта» */
const call = document.createElement("button");
call.id = "call";
call.hidden = true;
call.innerHTML = "<span></span><b>К кнопкам</b>";
call.onclick = () => open("screen");
document.body.append(call);
let folding: ReturnType<typeof setTimeout> | undefined;
function invite(text: string) {
  document.body.classList.toggle("called", !!text);
  // Во время туториала и показа кнопки вторая подсказка ни к чему, хватит точки
  call.hidden = !text || !!tour.length || !!legend;
  if (text) call.firstElementChild!.textContent = text;
  clearTimeout(folding);
  if (text) folding = setTimeout(() => (call.hidden = true), 15_000);
}
for (const b of all("[data-t]"))
  b.onclick = () => {
    open(b.dataset.t!);
    tipFor(b.dataset.t!);
  };
const OPEN: Record<string, () => void> = {
  find() {
    open("music");
    document.querySelector<HTMLElement>("[data-l=all]")!.click();
    $("find").scrollIntoView({ block: "center" });
    $("find").focus();
  },
  link() {
    open("music");
    $("link").scrollIntoView({ block: "center" });
    $("link").querySelector("input")!.focus();
  },
  toast() {
    open("host");
    ask("Скажи тост для нашей компании.");
  },
};
for (const b of all("[data-open]")) b.onclick = () => (OPEN[b.dataset.open!] ?? (() => open(b.dataset.open!)))();
$("start").onclick = () => {
  if (!S?.on) act("ok");
  open("screen");
};
for (const b of all("[data-l]"))
  b.onclick = () => {
    tab = b.dataset.l as Tab;
    for (const x of all("[data-l]")) x.ariaSelected = String(x === b);
    $("find").hidden = tab !== "all";
    $("mix").hidden = tab !== "up";
    drawList();
  };

// Разговор с Аркадием

function ask(text: string) {
  if (!text.trim() || S?.thinking) return;
  navigator.vibrate?.(12);
  if (!post({ ask: text, solo })) return lost();
  aid.hide();
}
/** Спросили, где что нажать: точный ответ и дорога к кнопке */
const WAYS = paths(solo);
const aid = mountAid(
  $("reply"),
  (x) => !!WAYS[x],
  (x) => {
    // Открытый выбор настроения прячет остальную «Музыку»
    tuneOpen(false);
    // В туториале нажали «Показать кнопку»: шаг с карточкой пройден, после показа идём дальше
    const stop = tour.find((s) => !learned.has(s));
    if (stop?.at === "#aid") learned.add(stop);
    learn(x);
  },
);
// Проверка в браузере показывает карточку без разговора
addEventListener("aid", (e) => aid.show((e as CustomEvent<Help>).detail));
$<HTMLFormElement>("ask").onsubmit = (e) => {
  e.preventDefault();
  const field = $<HTMLInputElement>("text");
  ask(field.value);
  field.value = "";
  field.blur();
};
/** До начала эфира он отвечает только здесь, буквами */
const quietly = (p: View) => (p.on ? "Ответит с экрана" : "Эфир ещё не начат. Спросите, что нажать, отвечу здесь");
let told: ReturnType<typeof setTimeout> | undefined;
let hush = "";
$("whisper").onclick = () => {
  const field = $<HTMLInputElement>("text");
  const text = field.value.trim();
  if (!text) {
    field.focus();
    return;
  }
  if (!post({ whisper: text })) return lost();
  field.value = "";
  hush = "Запомнил. Вслух ни слова, вспомню при случае";
  $("reply").textContent = hush;
  clearTimeout(told);
  told = setTimeout(() => {
    hush = "";
    if (S) $("reply").textContent = S.say ?? quietly(S);
  }, 6000);
};
for (const b of all("[data-q]")) b.onclick = () => ask(b.dataset.q!);

function forget(id: string) {
  if (!post({ forget: id })) lost();
}
function drawFacts(facts: Fact[]) {
  $("memo").textContent = facts.length
    ? "Только в этой комнате, до трёх дней. Лишнее можно стереть."
    : "Пока ничего. Расскажите ему о себе. «Прошептать»: запомнит молча";
  $("facts").replaceChildren(
    ...facts.map((f) => {
      const row = document.createElement("div");
      const text = document.createElement("span");
      row.className = "fact";
      text.textContent = f.text;
      const b = button(`Забыть: ${f.text}`, () => forget(f.id));
      b.innerHTML = icon("M6 6l12 12M18 6L6 18");
      row.append(text, b);
      return row;
    }),
  );
  $("forget").hidden = facts.length < 2;
}
$("forget").onclick = async () => {
  if (await sure("Забыть всё об этой компании?", "Забыть", "Аркадий начнёт знакомство заново")) forget("all");
};

// СМС-чат

const answered = mountTexting((sms) => post({ sms }) || (lost(), false));

// Настроение

const want = (key: string, to: number) => act("want", `${to > 0 ? "+" : to < 0 ? "-" : "0"}${key}`);
const moods = new Map<string, HTMLButtonElement>();
/** Их любят не все: можно и выбрать, и запретить */
const LOUD = ["настр:рок", "настр:рэп"];
function drawTuning(t?: Tuning) {
  $("tune").hidden = !t?.pills.length || !$("taste").hidden;
  if (!t) return;
  const at = Object.fromEntries(t.pills.map((p) => [p.key, p]));
  const list = t.pills.filter((p) => p.key.startsWith("настр:"));
  if (moods.size !== list.length) {
    moods.clear();
    for (const p of list) {
      const b = button(p.name, () => want(p.key, b.ariaPressed === "true" ? 0 : 1));
      const [title = p.name, note = ""] = MOODS[p.key] ?? [];
      b.innerHTML = `${moodArt(p.key)}<b></b><small></small><i></i>`;
      b.children[1]!.textContent = title;
      b.children[2]!.textContent = note;
      b.removeAttribute("aria-label");
      moods.set(p.key, b);
    }
    $("moods").replaceChildren(...moods.values());
  }
  for (const p of list) {
    const b = moods.get(p.key)!;
    b.ariaPressed = String(p.want > 0);
    b.classList.toggle("no", p.want < 0 || !p.count);
    b.lastElementChild!.textContent =
      p.want < 0 ? "не ставим" : p.late > p.count ? `${p.count} и ${p.late} в 18+` : String(p.count);
  }
  const ru = (at["язык:ru"]?.want ?? 0) - (at["язык:other"]?.want ?? 0);
  for (const b of all("#lang button")) b.ariaPressed = String(Number(b.dataset.x) === Math.sign(ru));
  for (const key of LOUD) press(`[data-no="${key}"]`, (at[key]?.want ?? 0) < 0);
  press("#adult", t.adult.on);
  $("adult").hidden = !t.adult.count;
  const chosen = list.filter((p) => p.want > 0).map((p) => p.name);
  const songs = t.fit ? `Песен: ${t.fit}` : "Таких песен нет, играем всё подряд";
  const few = t.fit > 0 && t.fit < 15 ? ", будут повторяться" : "";
  $("tune").querySelector("small")!.textContent = `${chosen.join(", ") || "Всего понемногу"}. ${songs}`;
  $("tuned").lastElementChild!.textContent = songs + few;
}
for (const b of all("#lang button"))
  b.onclick = () => {
    const x = Number(b.dataset.x);
    want("язык:ru", x > 0 ? 1 : 0);
    want("язык:other", x < 0 ? 1 : 0);
  };
for (const b of all("[data-no]")) b.onclick = () => want(b.dataset.no!, b.ariaPressed === "true" ? 0 : -1);
function tuneOpen(on: boolean) {
  $("taste").hidden = !on;
  $("tune").hidden = on;
  for (const e of [...$("music").children] as HTMLElement[]) e.classList.toggle("away", on && e.id !== "taste");
}
$("tune").onclick = () => tuneOpen(true);
$("tuned").onclick = () => {
  tuneOpen(false);
  scrollTo(0, 0);
};
$("adult").onclick = () => act("want", "+возраст:18");
$("wipe").onclick = () => act("want", "clear");

// Свои песни и вопросы

$<HTMLFormElement>("link").onsubmit = (e) => {
  e.preventDefault();
  const field = $("link").querySelector("input")!;
  if (!field.value.trim()) return;
  if (!post({ link: field.value })) return lost();
  field.value = "";
  field.blur();
};
$<HTMLFormElement>("own").onsubmit = (e) => {
  e.preventDefault();
  const [text, answer] = [...$("own").querySelectorAll("input")] as [HTMLInputElement, HTMLInputElement];
  if (!text.value.trim()) return text.focus();
  if (!answer.value.trim()) return answer.focus();
  if (!post({ own: { text: text.value, answer: answer.value } })) return lost();
  text.value = answer.value = "";
  text.focus();
};
function line(title: string, note: string, onDrop?: () => void) {
  const row = document.createElement("div");
  row.className = "fact";
  const text = document.createElement("span");
  text.textContent = title;
  if (note) {
    const small = document.createElement("small");
    small.textContent = note;
    text.append(small);
  }
  row.append(text);
  if (onDrop) {
    const b = button(`Убрать: ${title}`, onDrop);
    b.innerHTML = icon("M6 6l12 12M18 6L6 18");
    row.append(b);
  }
  return row;
}
const drop = (id: string) => () => {
  if (!post({ drop: id })) lost();
};
function drawOwn(own: Own[], asked: Asked[]) {
  $("ownTip").textContent = own.length
    ? "Аркадий зачитает их вперемешку. Ответы на пультах не видны"
    : "Придумайте вопросы о своей компании, Аркадий проведёт по ним игру";
  $("owns").replaceChildren(...own.map((q) => line(q.text, "", drop(q.id))));
  $("ownGo").hidden = !own.length;
  $("asked").replaceChildren(
    ...asked
      .filter((x) => x.state !== "ready")
      .map((x) => (x.state === "wait" ? line(x.title, x.note ?? "") : line(x.title, x.note ?? "", drop(x.id)))),
  );
  for (const x of asked) if (x.state === "ready") songs.set(x.id, x);
}

// Передачи: каждая часть рисует себя сама

/** По этому коду сервер узнаёт телефон, чтобы не показать чужую тайную миссию */
let me = stored("me") ?? "";
if (!me) {
  me = crypto.getRandomValues(new Uint8Array(8)).reduce((t, x) => t + x.toString(16).padStart(2, "0"), "");
  save("me", me);
}
const part = (name: PartName, mount: typeof mountNews) => {
  const draw = mount($(name), (data) => {
    navigator.vibrate?.(12);
    if (!post({ part: name, data })) lost();
  });
  let was = "";
  return (view: unknown) => {
    const now = JSON.stringify(view ?? null);
    if (now === was) return;
    was = now;
    draw(view);
  };
};
const parts: Record<Exclude<PartName, "guide">, (view: unknown) => void> = {
  news: part("news", mountNews),
  party: part("party", mountParty),
  moment: part("moment", (root, send) => mountMoment(root, send, { songs: () => songs, act })),
};

// Перемотка

const bar = $<HTMLInputElement>("bar");
let heard = 0;
let dragging = false;
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
function position() {
  if (!S) return 0;
  const moving = S.on && !S.paused && S.mode !== "tv" && !(S.mode === "game" && S.game?.media) && S.tvs > 0;
  return Math.min(S.dur, S.pos + (moving ? (performance.now() - heard) / 1000 : 0));
}
/** Песня как поездка: сани едут по карте от начала клипа к концу. */
const way = $<SVGPathElement>("way");
const far = way.getTotalLength();
way.style.strokeDasharray = `${far} ${far}`;
function drawTrip(t: number) {
  if (!S) return;
  const left = S.dur - t;
  const gone = S.dur ? (t / S.dur) * far : 0;
  const at = way.getPointAtLength(gone);
  $("sled").style.transform = `translate(${at.x}px,${at.y}px)`;
  way.style.strokeDashoffset = String(far - gone);
  const [where, eta] = !S.on
    ? ["Сани поданы", "Ждём вас"]
    : S.mode === "tv"
      ? ["Вышли посмотреть ТВ", "Двигатель греется"]
      : noTv
        ? ["Сани ждут телевизор", "Стоим"]
        : S.intro
          ? ["Водитель рассказывает", "Слушаем"]
          : S.paused
            ? ["Стоим у ёлки", "Пауза"]
            : left < 25
              ? ["Почти приехали", `${Math.ceil(left)} с`]
              : [t < 25 ? "Тронулись" : "Мчим с песней", `Ещё ${clock(left)}`];
  // Крупно всегда песня, шутка про дорогу мелко рядом с артистом
  $("where").textContent = S.song.title;
  $("song").textContent = S.song.artist ? `${S.song.artist}. ${where}` : where!;
  $("eta").textContent = eta!;
}
function drawTime() {
  if (!S) return;
  const t = dragging ? Number(bar.value) : position();
  bar.max = String(S.dur || 1);
  if (!dragging) bar.value = String(t);
  bar.style.setProperty("--p", `${S.dur ? (t / S.dur) * 100 : 0}%`);
  put("seek", 2, clock(t));
  put("seek", 3, clock(S.dur));
  drawTrip(t);
}
function seek(t: number) {
  if (!S?.dur) return;
  S.pos = Math.max(0, Math.min(S.dur - 1, t));
  heard = performance.now();
  act("seek", S.pos);
  drawTime();
}
bar.oninput = () => {
  dragging = true;
  drawTime();
};
bar.onchange = () => {
  dragging = false;
  seek(Number(bar.value));
};
for (const b of all("[data-s]")) b.onclick = () => seek(position() + Number(b.dataset.s));
setInterval(drawTime, 500);

// Громкость

const vol = $<HTMLInputElement>("vol");
const silent = (p: View) => p.mute || p.vol === 0;
let volAt = 0;
let volLate: ReturnType<typeof setTimeout> | undefined;
function drawVol(v: number) {
  vol.style.setProperty("--p", `${v}%`);
  $("screen").querySelector("output")!.textContent = v ? String(v) : "Без звука";
}
vol.oninput = () => {
  drawVol(Number(vol.value));
  // Пока палец едет, шлём не чаще семи раз в секунду. Последнее значение досылаем сами:
  // вернулся ползунок туда, откуда его взяли, и change не приходит
  volLate ??= setTimeout(
    () => {
      volLate = undefined;
      volAt = Date.now();
      post({ do: { a: "vol", x: Number(vol.value) } });
    },
    Math.max(0, volAt + 150 - Date.now()),
  );
};
vol.onchange = () => {
  clearTimeout(volLate);
  volLate = undefined;
  act("vol", Number(vol.value));
};

// Списки песен

const TIPS: Record<Tab, string> = {
  up: "Сердечко: сыграет пораньше. Смахните песню вбок, и она уйдёт в конец очереди",
  all: "Песня: в очередь, ещё раз: отменить. Сердечко: пораньше. Стрелка: включить сейчас",
  hist: "Песня: в очередь, ещё раз: отменить. Сердечко: любимая. Стрелка: включить сейчас",
};
const plain = (t: string) => t.toLowerCase().replaceAll("ё", "е");
function listed(p: View): { song: Brief; time?: string }[] {
  const get = (id: string, time?: string) => {
    const song = songs.get(id);
    return song ? [{ song, time }] : [];
  };
  // Сверху то, что играет: видно, куда уходит очередь
  if (tab === "up") return [p.song.id, ...p.up].flatMap((id) => get(id));
  if (tab === "hist") return p.hist.flatMap(([id, time]) => get(id, time));
  const words = plain($<HTMLInputElement>("find").value).split(/\s+/);
  return [...songs.values()]
    .filter((s) => words.every((w) => plain(name(s)).includes(w)))
    .sort((a, b) => name(a).localeCompare(name(b), "ru"))
    .map((song) => ({ song }));
}
function button(label: string, onclick: () => void) {
  const b = document.createElement("button");
  b.ariaLabel = label;
  b.onclick = onclick;
  return b;
}
/** Песня доиграла: очередь едет вверх, а не подменяется на глазах */
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let drawn: Tab | "" = "";
function slide(change: () => void) {
  const same = drawn === tab;
  drawn = tab;
  const rows = () => [...$("list").children] as HTMLElement[];
  const was = new Map(rows().map((e) => [e.dataset.id, e.offsetTop]));
  change();
  if (!same || calm.matches || tab !== "up" || !was.size || !$("list").offsetParent) return;
  for (const e of rows()) {
    const from = was.get(e.dataset.id);
    const way = from === undefined ? 0 : from - e.offsetTop;
    if (from !== undefined && !way) continue;
    const start = from === undefined ? { opacity: 0 } : { transform: `translateY(${way}px)` };
    e.animate([start, {}], { duration: 420, easing: "cubic-bezier(0.3, 1, 0.4, 1)" });
  }
}
/** Дважды подряд по песне это нетерпение, а не отмена заказа */
let tapped = { id: "", at: 0 };
/** Песню тянут пальцем: список под ним не перерисовываем */
let held: HTMLElement | null = null;
function drawList() {
  if (!S || held) return;
  const p = S;
  const queue = p.up.slice(0, p.q);
  const list = listed(p);
  const empty = tab === "hist" ? "Здесь появятся сыгранные песни" : "Ничего не нашлось";
  $("tip").textContent = list.length ? TIPS[tab] : empty;
  const rows = list.map(({ song, time }) => {
    const k = queue.indexOf(song.id);
    const on = p.song.id === song.id && tab !== "hist";
    const row = document.createElement("div");
    row.dataset.id = song.id;
    row.className = `row${on ? " on" : k >= 0 ? " q" : ""}`;
    const main = button(`${k >= 0 ? "Отменить заказ" : "Поставить в очередь"}: ${song.title}`, () => {
      if (on || (tapped.id === song.id && Date.now() - tapped.at < 600)) return;
      tapped = { id: song.id, at: Date.now() };
      act(k >= 0 ? "drop" : "add", song.id);
    });
    const title = document.createElement("b");
    const note = document.createElement("small");
    title.textContent = song.title;
    const prefix = k >= 0 ? `Заказ ${k + 1}. ` : time ? `${time}. ` : "";
    note.textContent = on ? (noTv ? "Ждёт телевизор" : "Сейчас играет") : prefix + song.artist;
    main.append(title, note);
    const loved = p.loved.includes(song.id);
    const like = button(`${loved ? "Убрать сердечко" : "Поставить пораньше"}: ${song.title}`, () =>
      act("love", song.id),
    );
    like.className = "heart";
    like.ariaPressed = String(loved);
    like.innerHTML = icon(HEART);
    row.append(main, like);
    if (on) return row;
    const drop = k >= 0 && tab === "up";
    const side = drop
      ? button(`Убрать из очереди: ${song.title}`, () => act("drop", song.id))
      : button(`Включить сейчас: ${song.title}`, () => act("playNow", song.id));
    side.innerHTML = icon(drop ? "M6 6l12 12M18 6L6 18" : "M8 5v14l11-7z");
    row.append(side);
    return row;
  });
  slide(() => $("list").replaceChildren(...rows));
}
$("find").oninput = drawList;

/** Свайп по песне в «Маршруте» уносит её в самый конец очереди */
const FAR = 90;
let grip: { row: HTMLElement; id: number; x: number; y: number } | null = null;
let swiped = 0;
const list = $("list");
const pull = (row: HTMLElement, by: number) => {
  row.style.transform = by ? `translateX(${by}px)` : "";
  row.classList.toggle("far", Math.abs(by) > FAR);
};
function release(gone: boolean) {
  const row = held;
  grip = null;
  held = null;
  if (!row) return;
  swiped = Date.now();
  const by = new DOMMatrix(getComputedStyle(row).transform).m41;
  const to = gone && Math.abs(by) > FAR ? Math.sign(by) * innerWidth : 0;
  const { id = "" } = row.dataset;
  pull(row, 0);
  const move = row.animate([{ transform: `translateX(${by}px)` }, { transform: `translateX(${to}px)` }], {
    duration: calm.matches ? 0 : 180,
    easing: "ease-out",
    fill: to ? "forwards" : "none",
  });
  if (!to) return drawList();
  act("later", id);
  $("undo").dataset.id = id;
  $("undo").firstElementChild!.textContent = `«${songs.get(id)?.title}» теперь в конце очереди`;
  $("undo").hidden = false;
  clearTimeout(undoing);
  undoing = setTimeout(() => ($("undo").hidden = true), 6000);
  // Связь пропала, и песня осталась на месте: возвращаем строку
  setTimeout(() => move.cancel(), 1500);
}
let undoing: ReturnType<typeof setTimeout> | undefined;
$("undo").lastElementChild!.addEventListener("click", () => {
  $("undo").hidden = true;
  act("recall", $("undo").dataset.id);
});
list.addEventListener("pointerdown", (e) => {
  const row = (e.target as Element).closest<HTMLElement>(".row");
  if (tab === "up" && row && !row.classList.contains("on") && e.isPrimary && !e.button)
    grip = { row, id: e.pointerId, x: e.clientX, y: e.clientY };
});
window.addEventListener("pointermove", (e) => {
  if (!grip || e.pointerId !== grip.id) return;
  const by = e.clientX - grip.x;
  if (!held) {
    const down = Math.abs(e.clientY - grip.y);
    if (down > 12 && down > Math.abs(by)) grip = null;
    if (!grip || Math.abs(by) < 12) return;
    held = grip.row;
    list.setPointerCapture(e.pointerId);
  }
  pull(held, by);
});
window.addEventListener("pointerup", (e) => e.pointerId === grip?.id && release(true));
window.addEventListener("pointercancel", (e) => e.pointerId === grip?.id && release(false));
// Палец отпустили на кнопке: это был свайп, а не нажатие
list.addEventListener("click", (e) => Date.now() - swiped < 350 && (e.stopPropagation(), e.preventDefault()), true);

// Состояние эфира

const press = (selector: string, on: boolean) => all(selector).forEach((b) => (b.ariaPressed = String(on)));
/** Уголки кнопки «На весь экран»: наружу и внутрь */
const GROW = "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5";
const SHRINK = "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5";
/** На паузе пульт заперт: случайное касание ничего не перелистнёт. Остаются «Продолжить» и громкость */
const locked = (p: View) => p.on && p.paused && p.mode !== "tv" && p.story?.name !== "moment";
function status(p: View) {
  if (!$("away").hidden) return trial ? "Эфир закрыт" : "Телевизор не подключён";
  if (!p.on) return "Нажмите «Окей», чтобы начать";
  if (midnightOn(p)) return "Полночь, пульт отдыхает";
  if (p.mode === "tv") return "Эфир ждёт";
  if (locked(p)) return "Пауза. Нажмите ▶, чтобы продолжить";
  if (p.panel !== null) return "Настройки на экране: стрелки и «Окей»";
  if (p.mode === "game") return p.game?.media ? "Идёт игра, песня подождёт" : "Идёт игра, музыка фоном";
  if (p.mode === "story" && p.story?.name === "guide") return "Идёт урок, песня на паузе";
  if (p.mode === "story" && p.story?.name === "moment") return "Особый момент, пульт отдыхает";
  if (p.intro) return "Аркадий объявляет";
  return p.paused ? "Пауза" : "Сейчас играет";
}
const word = (n: number, one: string, few: string, many: string) => {
  const t = n % 100;
  if (t > 10 && t < 15) return many;
  return n % 10 === 1 ? one : n % 10 > 1 && n % 10 < 5 ? few : many;
};
let fresh: ReturnType<typeof setTimeout> | undefined;
/** Плитки те же, что в меню телевизора. Нажали, и передача пошла: стрелки не нужны */
function channel(root: string, k: number) {
  const tile = TILES[k]!;
  const b = button(`${tile.name}: ${tile.about}`, async () => {
    const g = S?.mode === "game" && S.game?.phase !== "end" ? S.game : null;
    if (g && !(await sure(`Включить «${tile.name}»?`, "Включить", `Сейчас идёт «${g.kind}», она закончится`))) return;
    act("tile", k);
    if (tile.action === "karaoke") open("screen");
  });
  b.innerHTML = `<svg viewBox="0 0 200 104" preserveAspectRatio="xMidYMin slice" aria-hidden="true">${CHANNELS[k]!.art}</svg><b></b><small></small>`;
  b.querySelector("b")!.textContent = tile.name;
  b.querySelector("small")!.textContent = tile.about;
  b.dataset.air = tile.game ?? tile.story ?? "";
  $(root).append(b);
}
// Стола заказов тут нет: песни живут во вкладке «Музыка»
TILES.forEach((x, k) => x.action !== "orders" && channel(x.game ? "plays" : "shows", k));
function drawHome(p: View) {
  $("start").hidden = p.on;
  $("start").classList.toggle("first", !p.on);
  document.querySelector(".ok")!.classList.toggle("first", !p.on);
  const g = p.game;
  $("score").textContent = g && !g.casual ? `${g.teams[0]} ${g.score[0]} : ${g.score[1]} ${g.teams[1]}` : "";
  $("mine").hidden = !p.own?.length;
}
/** Карточка с обратным отсчётом: этапы вечера закрашиваются 31 декабря по часам. */
const steps = [...$("more").querySelectorAll(".deal li")];
for (const li of steps) {
  const b = document.createElement("b");
  b.append(li.firstChild!);
  li.prepend(b);
}
function drawDeal() {
  const now = local();
  const left = Math.max(0, Math.floor((new Date(now.getFullYear() + 1, 0, 1).getTime() - now.getTime()) / 1000));
  const days = Math.floor(left / 86_400);
  const two = (x: number) => String(Math.floor(x)).padStart(2, "0");
  $("deal").textContent = days ? `Салат через ${days} ${word(days, "день", "дня", "дней")}` : "Салат уже сегодня";
  $("timer").textContent = `${two((left % 86_400) / 3600)}:${two((left % 3600) / 60)}:${two(left % 60)}`;
  const start = [0, 20, 22, 24];
  steps.forEach((li, k) => li.classList.toggle("on", !k || (!days && now.getHours() >= start[k]!)));
}
for (const b of all(".like")) b.onclick = () => (b.ariaPressed = String(b.ariaPressed !== "true"));
for (const b of all(".ad"))
  b.onclick = () => {
    b.querySelector("small")!.textContent = b.dataset.after!;
  };
setInterval(drawDeal, 1000);
drawDeal();
const midnight = document.createElement("section");
$("teach").after(midnight);
const drawMidnight = mountMidnight(midnight, act);
const tile = document.createElement("button");
$("start").after(tile);
const drawTile = mountTile(tile, act);
/** Второе касание подряд не должно попасть в кнопку, которая только что появилась под пальцем */
function freshen() {
  $("play").classList.add("fresh");
  clearTimeout(fresh);
  fresh = setTimeout(() => $("play").classList.remove("fresh"), 450);
}
/** Какая игра или передача в эфире. «Особый момент» ведут со своей страницы */
const airing = (v: View | null) =>
  (v?.mode === "game" && v.game?.name) || (v?.mode === "story" && v.story?.name !== "moment" && v.story?.name) || "";
/** Началась игра. Кто её попросил, сразу видит кнопки. Кто выбирал на «Играх», тоже. Остальных не дёргаем: зовём */
function toButtons(p: View, old: View | null) {
  const now = airing(p);
  if (!now) return invite("");
  const own = Date.now() - wished < 8000;
  const anew = p.game?.phase === "rules" && old?.game?.phase !== "rules";
  if (!own && now === airing(old) && !anew) return;
  wished = 0;
  if (!$("screen").hidden) return;
  const free = !($("home").hidden && $("learn").hidden) && !tour.length && (demo || !legend);
  if (own || free) {
    open("screen");
    return freshen();
  }
  const title = p.mode === "story" ? p.story?.title : (TILES.find((x) => x.game === now)?.name ?? "Вопросы о своих");
  invite(`Началось: ${title}`);
}
let listKey = "";
/** Лендинг уже знает, что эфир начался */
let aired = false;
function show(p: View) {
  const old = S;
  S = p;
  if (!solo && !trial) visit(PLACE.pult); // на /m пульт в том же телефоне, что и эфир, а пробы не считаем
  setZone(p.zone);
  $("code").textContent = p.code ? `${p.code.slice(0, 3)} ${p.code.slice(3)}` : "";
  $("pin").textContent = p.pin ?? "";
  if (p.on) $("resume").hidden = true;
  heard = performance.now();
  off();
  drawAway(p, old);
  drawTime();
  put("now", 0, status(p));
  // В уроке музыка молчит: видно, что песня стоит и никуда не делась
  const quiet = p.mode === "tv" || (p.mode === "story" && p.story?.name === "guide");
  $("now").classList.toggle("waits", p.on && (p.paused || quiet || !$("away").hidden));
  put("now", 1, name(p.song));
  put("now", 2, `Дальше: ${name(p.next[0]!)}`);
  if (!vol.matches(":active")) {
    vol.value = String(p.mute ? 0 : p.vol);
    drawVol(p.mute ? 0 : p.vol);
  }
  drawHome(p);
  drawMidnight(p);
  drawTile(p);
  drawPad(p, old);
  // Эфир уже идёт: нужен пульт, а не список игр
  if (!old && p.on) open("screen");
  teach(p, old);
  // «Без звука» молчит и Аркадий на самой странице
  if (demo && (!old || silent(old) !== silent(p))) parent.postMessage(silent(p) ? "hush" : "loud", location.origin);
  // Прошлая проба стоит на паузе: эфир считается начатым, когда она пойдёт
  if (demo && p.on && !p.paused && !aired) {
    aired = true;
    parent.postMessage("on", location.origin);
  }
  // Сколько настоящих телефонов подключилось к пробе: сам этот пульт не в счёт
  if (demo && old?.remotes !== p.remotes) parent.postMessage(p.remotes - 1, location.origin);
  // Кнопка в шапке лендинга меняет надпись вместе с эфиром
  if (demo && p.on && (!old?.on || old.paused !== p.paused))
    parent.postMessage(p.paused ? "stands" : "goes", location.origin);
  press("[data-a=mute]", p.mute);
  press("[data-a=kar]", p.kar);
  for (const b of all("[data-a=sms]")) b.ariaPressed = String(p.sms);
  $("smsOn").lastElementChild!.textContent = p.sms ? "Вкл" : "Выкл";
  const { moved, words } = p.song;
  const [value, hint] = $("moved").querySelector("p")!.children as unknown as [HTMLElement, HTMLElement];
  value.textContent = `${moved > 0 ? "+" : moved < 0 ? "−" : ""}${String(Math.abs(moved)).replace(".", ",")} с`;
  hint.textContent = !words
    ? "У этой песни слов нет"
    : moved > 0
      ? "Слова позже"
      : moved < 0
        ? "Слова раньше"
        : "Слова вовремя?";
  press("[data-a=qr]", p.qr);
  $("size").hidden = p.full === undefined;
  $("size")
    .querySelector("path")!
    .setAttribute("d", p.full ? SHRINK : GROW);
  $("size").querySelector("span")!.textContent = p.full ? "Свернуть" : "Весь экран";
  press("#talks", p.talks);
  press("#hush", !p.talks);
  for (const b of all("[data-go]")) b.ariaPressed = String(p.on && b.dataset.go === p.mode);
  for (const b of all("[data-a=play]")) {
    const path = b.querySelector("path");
    b.ariaLabel = p.paused ? "Продолжить" : "Пауза";
    if (path) path.setAttribute("d", p.paused ? "M7 4v16l13-8z" : "M6 4h4v16H6zM14 4h4v16h-4z");
    const label = b.querySelector("span");
    if (label) label.textContent = b.ariaLabel;
  }
  const stop = locked(p);
  $("hold").classList.toggle("first", stop);
  for (const b of all(
    "#play button, .pad button, #screen .side [data-a=back], #screen .side [data-a=menu], #screen [data-go]",
  ))
    (b as HTMLButtonElement).disabled = stop && !(player() && b.classList.contains("ok"));
  const g = p.mode === "game" ? p.game : null;
  $("fist").hidden = !(g?.name === "fingers" && g.phase === "ask" && g.step >= 4);
  $("repeat").hidden = g?.phase !== "rules";
  const story = p.mode === "story" && p.story?.name !== "moment" ? p.story : null;
  $("play").hidden = !g && !story;
  toButtons(p, old);
  // Что идёт прямо сейчас, видно с любой вкладки: огонёк на «Пульте» и рамка на плитке
  const now = airing(p);
  const dock = document.querySelector<HTMLElement>(".dock [data-t=screen]")!;
  dock.classList.toggle("airing", !!now);
  dock.ariaLabel = now ? `Пульт. ${g ? "Идёт игра" : "Идёт передача"}` : null;
  for (const b of all("[data-air]")) b.classList.toggle("airing", !!now && b.dataset.air === now);
  $("screen").classList.toggle("gaming", !!g || !!story);
  if (!solo) follow($("toon"), story?.slide?.toon); // на телефоне этот же ролик уже идёт в кадре
  if (story) {
    // На телефоне с эфиром название уже написано строкой ниже
    const place = `${solo ? "" : `${story.title}. `}Кадр ${story.step + 1} из ${story.total}`;
    $("ptext").textContent = story.slide ? place : `${story.title}. Аркадий готовится`;
    $("open").hidden = !story.slide;
    $("open").textContent = "Дальше";
    $("who").hidden = true;
    $("stop").textContent = story.name === "guide" ? "Всё понятно, к музыке" : "Закончить передачу";
  }
  $("ptext").classList.toggle("cue", !!g?.cue && !solo);
  // Кнопки сменились на том же месте
  if (g && old?.game && (old.game.phase !== g.phase || old.game.step !== g.step)) freshen();
  if (g) {
    const kind = g.topic ? `${g.kind} · ${g.topic}` : g.kind;
    const voting = g.name === "who" && g.phase === "ask";
    $("ptext").textContent =
      voting && !solo
        ? (g.cue ?? "Выберите гостя и дождитесь отсчёта")
        : g.casual && g.phase !== "rules"
          ? g.phase === "end"
            ? g.text
            : `${kind} · ${g.step + 1} из ${g.total}`
          : g.name === "percent" && g.phase === "ask"
            ? `Вопрос ${g.step + 1} из ${g.total}. Сначала «${g.teams[g.step % 2]}»`
            : g.phase === "rules"
              ? `${g.kind}. Аркадий объясняет\u00a0правила`
              : g.phase === "title"
                ? `${solo ? "Новая рубрика" : `Рубрика «${g.kind}»`}. Вопрос откроется сам`
                : g.phase === "end"
                  ? `Итог: ${g.teams[0]} ${g.score[0]}, ${g.teams[1]} ${g.score[1]}`
                  : `${solo ? "" : `${kind}. `}Вопрос ${g.step + 1} из ${g.total}. ${g.phase === "answer" ? "Кто угадал? Подержите кнопку" : g.phase === "react" ? "Слово ведущему" : "Дайте всем подумать"}`;
    const rules = g.phase === "rules";
    const react = g.phase === "react" || g.phase === "title";
    $("open").hidden = g.casual ? voting || g.phase === "end" : g.phase !== "ask" && !rules && !react;
    $("open").textContent = rules ? "Мы готовы" : g.nextLabel ? g.nextLabel : react ? "Дальше" : "Показать ответ";
    $("who").classList.toggle("single", !!g.singlePoint);
    $("who").hidden = !!g.casual || g.phase !== "answer";
    for (const k of [0, 1] as const) {
      const small = document.createElement("small");
      small.textContent = "Команда";
      $("who").children[k]!.lastElementChild!.replaceChildren(small, g.teams[k]);
    }
    $("stop").textContent = g.phase === "end" ? "Дальше, к песне" : rules ? "Вернуться назад" : "Закончить игру";
  }
  $("reply").textContent = p.thinking ? "Аркадий думает…" : hush || (p.say ?? quietly(p));
  drawFacts(p.facts ?? []);
  drawTuning(p.tuning);
  drawOwn(p.own ?? [], p.asked ?? []);
  for (const k of Object.keys(parts) as (keyof typeof parts)[]) parts[k](p.parts?.[k]);
  for (const b of all("#ask button:not(#whisper)")) (b as HTMLButtonElement).disabled = p.thinking;
  for (const b of all("[data-q]")) (b as HTMLButtonElement).disabled = p.thinking || !p.on;
  const key = (v: View) => [v.song.id, v.q, v.up, v.loved, v.hist.length, v.asked?.length, noTv].join();
  if (key(p) !== listKey) {
    listKey = key(p);
    drawList();
  }
  phone?.show(p, old);
  // Вечер переехал на телевизор с телефона, который ушёл в паузу: продолжаем без лишнего нажатия
  if (!old && stored("moved", "sessionStorage")) {
    save("moved", null, "sessionStorage");
    if (p.on && p.paused) act("play");
  }
}

// Туториал и подсказки: рука показывает, что нажать. На лендинге здесь же включается звук страницы

/** Кнопки, которые осталось показать. Пусто: туториала нет */
let tour: Stop[] = [];
const learned = new Set<Stop>();
let ready: Stop | null = null;
let bye = 0;
/** Короткий туториал первого раза. Иначе полный, из «Ещё» */
let quick = false;
/** Вкладка, о которой сейчас подсказка */
let tip = "";
const shownTips = new Set<string>();
function tipFor(page: string) {
  const key = `tip-${page}`;
  // «Мы едим» и «На ТВ» на телефоне без телевизора называются иначе
  const fits = NOTES[page] && !tour.length && !legend && S?.on && !(solo && page === "screen");
  tip = fits && !shownTips.has(page) && !stored(key) ? page : "";
  if (tip && !save(key, "1")) shownTips.add(page);
  lesson();
}
function startTour(list = TOUR, whole = true) {
  quick = list === QUICK;
  tip = "";
  ready = null;
  learned.clear();
  tour = list.filter((x) => (whole || !x.loud) && !(solo && x.tv));
  // Проходят из «Ещё», когда эфир уже идёт, а кнопки «Включить эфир» больше нет
  // На лендинге эфир включили большой кнопкой ещё до пульта: считаем с песни
  if (demo || (solo && S?.on)) tour = tour.filter((x) => !x.at.startsWith("#start"));
  legend = "";
  open(demo || S?.on ? "screen" : "home");
  lesson();
}
/** Туториал предлагаем один раз. С лендинга его не считаем */
function endTour(text = "") {
  tour = [];
  bye = text ? Date.now() + 5000 : 0;
  save("taught", "1");
  if (!demo) tourEnd(!!text);
  if (text) hint("Готово", [], -1, text);
  lesson();
}
/** Раздел лендинга, который сейчас читают: подсказываем, что нажать именно для него */
let legend = "";
let aim: Element | null = null;
/** Выше этой черты кнопку закрывают карточка урока и эфир */
const roof = () => 90 + (phone?.tall() ?? 0);
let aimed = "";
/** Обводит нужную кнопку. Списки перерисовываются, поэтому ищем её каждый раз заново */
function point(at: string) {
  const e = at ? [...all(at)].find((x) => x.offsetParent) : undefined;
  if (aim !== (e ?? null)) {
    aim?.classList.remove("aim");
    aim = e ?? null;
    aim?.classList.add("aim");
  }
  touch();
  if (aimed === at) return;
  aimed = at;
  if (!e || e.closest(".dock")) return;
  // Кнопка ниже края: подкручиваем только сам пульт, страницу не трогаем
  const { top, bottom } = e.getBoundingClientRect();
  if (top < roof() || bottom > innerHeight - 90)
    scrollTo({ top: scrollY + top - innerHeight * 0.4, behavior: "smooth" });
}
/** Рука стоит на нужной кнопке и показывает нажатие. Под карточкой и меню вкладок её прячем */
const hand = document.createElement("div");
function touch() {
  const box = aim?.getBoundingClientRect();
  const dock = !!aim?.closest(".dock");
  const seen = !!box && box.bottom > roof() && (dock || box.top + box.height / 2 < innerHeight - 84);
  hand.hidden = !seen;
  if (box)
    hand.style.transform = `translate(${box.left + Math.min(box.width / 2, 150)}px,${box.top + box.height / 2}px)`;
}
function hint(how: string, path: string[], at: number, text: string) {
  const box = $("lesson");
  if (box.dataset.how !== how) {
    box.dataset.how = how;
    box.classList.toggle("now", !!how);
    box.children[0]!.textContent = how;
    // Раздел сменился: карточка подпрыгивает, чтобы её заметили
    box.animate([{ transform: "scale(0.9)" }, { transform: "scale(1.05)", offset: 0.5 }, { transform: "none" }], 420);
  }
  const row = box.children[1]!;
  const key = path.join() + at;
  if (row.getAttribute("data-key") !== key) {
    row.setAttribute("data-key", key);
    row.replaceChildren(
      ...path.map((name, k) => {
        const i = document.createElement("i");
        i.textContent = name;
        i.classList.toggle("on", k === at);
        return i;
      }),
    );
  }
  const line = box.children[2]!;
  if (line.textContent !== text) line.textContent = text;
}
function lesson() {
  if (!S) return;
  const p = S;
  const about = WAYS[legend];
  const box = $("lesson");
  box.hidden = !about && !tour.length && !tip && Date.now() > bye;
  box.lastElementChild!.textContent = about ? "Закрыть" : tour.length ? "Пропустить туториал" : "";
  (box.lastElementChild as HTMLElement).hidden = !about && !tour.length;
  $("got").hidden = true;
  box.classList.toggle("tip", !!tip && !about && !tour.length);
  if (about) {
    box.style.setProperty("--done", "0");
    const go = p.on || !!about.early;
    const steps = go ? about.steps : BEGIN;
    // Дальний шаг, до которого гость уже дошёл
    let k = 0;
    steps.forEach((x, i) => {
      if ((!x.when || x.when(p)) && [...all(x.at)].some((e) => e.offsetParent)) k = i;
    });
    last = go && k === steps.length - 1;
    // Кнопка на месте, но сейчас не нажмётся: сначала снимаем паузу или выходим из игры
    const step = steps[k]!;
    const shut = [...all(step.at)].find((e) => e.offsetParent) as HTMLButtonElement | undefined;
    const busy = p.mode === "game" || p.mode === "story";
    let wait: { at: string; text: string } | null = null;
    if (step.when && !step.when(p))
      wait = {
        at: $("stop").offsetParent ? "#stop" : ".dock [data-t=screen]",
        text: "Игра уже идёт. Её кнопки на вкладке «Пульт»",
      };
    else if (about.song && busy && (k || $("stop").offsetParent))
      wait = { at: "#stop", text: "Песня ждёт. Сначала закончите здесь" };
    else if (k && locked(p) && shut?.disabled)
      wait = {
        at: ".pad .ok, #screen .acts [data-a=play], #hold",
        text: "Стоит пауза. Сначала продолжите",
      };
    if (wait) last = false;
    hint(
      about.how,
      steps.map((x) => x.name),
      k,
      wait?.text ?? step.text,
    );
    return point(wait?.at ?? step.at);
  }
  // На телевизоре идёт урок: показываем его и не перебиваем своим
  if (p.mode === "story" && p.story?.name === "guide") box.hidden = true;
  if (tip && !tour.length && !box.hidden) {
    hint("Подсказка", [], -1, NOTES[tip]!.text);
    box.style.setProperty("--done", "0");
    $("got").hidden = false;
    return point(NOTES[tip]!.at);
  }
  if (!tour.length || box.hidden) return point("");
  let stop = tour.find((x) => !learned.has(x));
  if (stop?.here?.()) {
    learned.add(stop);
    stop = tour.find((x) => !learned.has(x));
  }
  if (!stop) return endTour("Теперь вечер ведёте вы. Все кнопки подряд и ролики: «Ещё», «Как это работает»");
  if (!demo && quick) tourAt(stop);
  if (stop.prep && stop !== ready && !$(stop.page!).hidden) {
    ready = stop;
    stop.prep();
  }
  const { at, text } = aimAt(stop, p);
  $("got").hidden = !stop.look || at !== stop.at;
  const [now, of] = count(tour, stop);
  hint(`${quick ? "Шаг" : "Кнопка"} ${now} из ${of}`, [], -1, text);
  box.style.setProperty("--done", String(learned.size / tour.length));
  point(at);
}
function teach(p: View, old: View | null) {
  // Первый телефон вечера проходит все семь шагов, гость посреди эфира только то, что не мешает остальным
  // Эфир на самом телефоне: пульт виден весь сразу, туториал ждёт в «Ещё»
  // Вернулись в начатый эфир лендинга: эти шаги уже видели
  if (!old && !solo && !(demo && p.on) && !stored("taught")) return startTour(QUICK, !p.on);
  for (const x of tour) if (x.done?.(p, old ?? p)) learned.add(x);
  lesson();
}

/** Рука на последнем шаге */
let last = false;
const box = document.createElement("div");
box.id = "lesson";
box.hidden = true;
box.append(...["strong", "small", "b", "button", "button"].map((x) => document.createElement(x)));
const got = box.children[3] as HTMLElement;
got.id = "got";
got.textContent = "Понятно";
got.onclick = () => {
  if (tip && !tour.length) tip = "";
  const stop = tour.find((x) => !learned.has(x));
  if (stop) learned.add(stop);
  lesson();
};
(box.lastElementChild as HTMLElement).onclick = () => (legend ? learn("") : endTour());
// Подсказка видна на всех вкладках
document.querySelector("main")!.prepend(box);
hand.id = "hand";
hand.hidden = true;
hand.innerHTML = `<svg viewBox="0 0 48 60" aria-hidden="true"><path d="M17 5a5 5 0 0 1 10 0v20l12 3q6 2 5 8l-3 14q-2 8-10 8H20q-5 0-8-5L3 38q-2-4 2-6t7 1l5 5z" fill="#fff" stroke="#21201f" stroke-width="3" stroke-linejoin="round"/></svg>`;
document.body.append(hand);
addEventListener("scroll", touch, { passive: true });
const learn = (key: string) => {
  legend = key;
  lesson();
};
mountLearn($("learn"), (key) => {
  open(S?.on ? "home" : "screen");
  learn(key);
});
$("tour").onclick = () => startTour();
setInterval(() => (legend || tour.length || bye || tip) && lesson(), 300);
// Дома нажали то, на что показывала рука, и это был последний шаг: подсказка больше не нужна
addEventListener("click", (e) => {
  if (legend && last && aim?.contains(e.target as Node)) setTimeout(learn, 1500, "");
});
if (demo) {
  // Полоса прокрутки на пульте ни к чему: листают колесом и пальцем
  document.documentElement.style.scrollbarWidth = "none";
  open("screen");
  // С лендинга приходит пауза, звук или раздел, который сейчас читают
  onmessage = (e: MessageEvent<unknown>) => {
    if (e.origin !== location.origin || typeof e.data !== "string") return;
    if (e.data === "play" || e.data === "mute") return act(e.data);
    legend = e.data;
    lesson();
  };
  // Пульт пробы нажимали последним: клавиши эфира всё равно работают
  addEventListener("keydown", (e: KeyboardEvent) => {
    if (!(e.target as Element).closest("input:not([type=range]), textarea"))
      parent.postMessage({ key: e.key, code: e.code }, location.origin);
  });
}

/** «Назад» закрывает верхнее окошко, потом страницу, потом вкладку. true: было что закрыть */
function closeTop() {
  // Нижняя запись истории могла запомнить прошлый вечер: обновят страницу на ней, и вернётся он
  if (!trial && location.hash) clean();
  if (!trial && !solo && room) saveRoom("remote", room);
  if (!$("off").hidden) return false; // заслонка поверх всего: что под ней, не видно
  const sheet = document.querySelector<HTMLDialogElement>("dialog[open]");
  if (sheet) {
    sheet.dispatchEvent(new Event("cancel")); // «точно?» отвечает «нет» и убирает себя сам
    if (sheet.close) sheet.close();
    else sheet.removeAttribute("open");
    return true;
  }
  // Репетицию закрываем, а сам «Особый момент» случайным движением не трогаем
  if (!$("moment-live").hidden) {
    const x = document.querySelector<HTMLElement>("#moment-live .close")!;
    if (!x.hidden) x.click();
    return !x.hidden;
  }
  const page = PAGES.find((x) => !$(x).hidden)!;
  if (page === "music" && !$("taste").hidden) {
    $("tuned").click();
    return true;
  }
  // Аркадий, СМС-чат и ролики возвращают туда, откуда их открыли. Главный экран до эфира это «Игры» с большой кнопкой
  const tab = document.querySelector<HTMLElement>(".dock [aria-selected=true]")!.dataset.t!;
  if (page === tab && (page === "screen" || (page === "home" && !S?.on))) return false;
  const to = page !== tab ? tab : S?.on ? "screen" : "home";
  open(to);
  tipFor(to); // подсказка прошлой вкладки уходит вместе с ней
  return true;
}
// На лендинге «Назад» принадлежит самому лендингу
if (!demo) holdBack(closeTop, `Закрыть ${solo ? "эфир" : "пульт"}? Нажмите «Назад» на телефоне ещё раз`);

/** Телефон переходит в другой вечер */
function enter(id: string) {
  if (demo) return top!.location.assign(`/remote#${id}`); // на лендинге остаётся его эфир
  clean();
  reloadRoom(solo ? "solo" : "remote", id);
}
for (const form of all("form.code")) {
  const [code, pin] = form.querySelectorAll("input");
  const note = form.nextElementSibling as HTMLElement;
  code!.oninput = () => code!.value.replace(/\D/g, "").length === 6 && pin!.focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const clean = (x: HTMLInputElement) => x.value.replace(/\D/g, "");
    const body = JSON.stringify({ code: clean(code!), pin: clean(pin!), me });
    const x = await fetch("/evening", { method: "POST", body })
      .then((r) => r.json() as Promise<Entry>)
      .catch((): Entry => ({ room: null, say: "Нет связи" }));
    if (x.room) return trial || !S || S.on || !post({ move: x.room }) ? enter(x.room) : undefined;
    pin!.value = "";
    note.textContent = `${x.say ?? ""}${x.minutes ? ` Осталось ждать: ${x.minutes} мин` : ""}`;
    if (x.voice) void new Audio(`/voice/${x.voice}`).play().catch(() => {});
  };
}
// Новый экран, а телефон помнит прошлый вечер: предлагаем продолжить его здесь
async function offer() {
  for (const id of before) {
    if (!id || id === given) continue;
    const x = await fetch(`/evening?room=${id}`)
      .then((r) => r.json() as Promise<Entry>)
      .catch((): Entry => ({ room: null }));
    if (!x.room) continue;
    if (!S?.on) $("resume").hidden = false;
    $("again").onclick = () => {
      save("moved", "1", "sessionStorage");
      post({ move: id });
    };
    $("anew").onclick = () => ($("resume").hidden = true);
    return;
  }
}
if (given) void offer();
const noRoom = () => off("Наведите камеру на телевизор", "Или введите код вечера, его видно на любом пульте", true);
async function start() {
  if (!room) return noRoom();
  const r = await fetch("/songs").catch(() => null);
  if (!r?.ok) {
    lost();
    return setTimeout(start, 2000);
  }
  songs = new Map(((await r.json()) as Brief[]).map((s) => [s.id, s]));
  if (coming && !phone)
    phone = await (
      await coming
    ).mount({ room, act, open, off, hurry, state: () => S, send: (a) => post({ do: { a } }) });
  post = live(
    () =>
      `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/live?me=${me}&room=${encodeURIComponent(room)}${trial ? `&demo&inside=${demo ? 1 : 0}` : ""}`,
    (m) => {
      found();
      // Свою комнату телефон заводит сам: пропала, значит заводим заново
      if (m.type === "gone") return solo ? void setTimeout(() => location.reload(), 3000) : noRoom();
      if (m.type === "move") return enter(m.room);
      if (m.type === "state") return show(m);
      if (m.type === "help") return aid.show(m);
      if (m.type === "sent") return answered(m);
      if (m.type === "sms" || m.type === "mine") return;
      if (m.type === "full" || S?.n !== m.n) return;
      Object.assign(S, { pos: m.pos, dur: m.dur });
      heard = performance.now();
      drawTime();
    },
    () => {
      if (!S) return;
      // Что там с телевизором, без связи не узнать: отсчёт начнём заново, когда она вернётся
      clearTimeout(leaving);
      leaving = undefined;
      document.body.classList.add("blink");
      gone ??= setTimeout(lost, BLINK);
    },
    BLINK,
  );
}
void start();
