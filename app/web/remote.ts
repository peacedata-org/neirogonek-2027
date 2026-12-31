import "./old.ts";
import "./air/chrome-overlay.css";
import { reloadRoom, save, saveRoom, stored, takeRoom } from "./storage.ts";
import { sure, unasked } from "./sure.ts";
import { PLACE } from "../day.ts";
import { gameTurn, OWN_MAX, OWN_MIN } from "../shared.ts";
import type { Brief, Entry, Fact, Help, Listed, Own, PartName, ToServer, Tuning, View } from "../shared.ts";
import { isAd } from "../ad.ts";
import { mountAd } from "./ad.ts";
import { mountAid } from "./aid.ts";
import { holdBack, keepPath } from "./back.ts";
import { tourAt, tourEnd } from "./beat.ts";
import { addDishes } from "./dishes.ts";
import { $, all, icon, playFace } from "./dom.ts";
import { renew, stale } from "./fresh.ts";
import { metrika, visit } from "./visit.ts";
import { CHANNELS } from "./channels.ts";
import { BEGIN } from "./legend.ts";
import { paths, prepareQuestions } from "./paths.ts";
import { follow, mountLearn } from "./learn.ts";
import { lazy } from "./lazy.ts";
import { live } from "./live.ts";
import { midnightOn, mount as mountMidnight, mountReminder, mountTile } from "./parts/midnight.ts";
import { moodArt, MOODS } from "./moods.ts";
import { button, mountMusic } from "./music.ts";
import { Pace } from "./pace.ts";
import { word } from "./plural.ts";
import { mountPresses, pressed, wish } from "./press.ts";
import { pocket } from "./ripe.ts";
import { mount as mountMoment } from "./parts/moment.ts";
import { mount as mountNews } from "./parts/news.ts";
import { mount as mountParty } from "./parts/party.ts";
import { mountShare } from "./share.ts";
import { wanted } from "./song-link.ts";
import { mountTexting } from "./texting.ts";
import type { Phone } from "./phone.ts";
import { aimAt, count, NOTES, QUICK, type Stop, TOUR } from "./tour.ts";
import { tune } from "./tuning.ts";
import { TILES, tileKey } from "../tiles.ts";
import { local, setZone } from "./zone.ts";

visit();

let S: View | null = null;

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
/** Пришли по ссылке на песню. Пока её не включили, она остаётся в адресе */
const invited = solo ? wanted() : null;
if (solo) keepPath();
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

if (demo || (!trial && !invited && (location.hash || location.search))) clean();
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

let post: ReturnType<typeof live> = Object.assign(() => false, {
  heard: () => 0,
  open: () => false,
  connect() {},
  end() {},
});
const presses = mountPresses({
  post: (m) => post(m),
  heard: () => post.heard(),
  changed: () => S && drawKeys(S),
  missed: () => music.say("Нажатие не дошло. Попробуйте ещё раз"),
});
/** Когда с этого телефона просили игру или передачу: её кнопки покажем сразу, на какой бы вкладке он ни был */
let wished = 0;
const STARTS = ["tile", "own", "guide"];
/** Эти помнят, какую песню человек видел. Идёт уже другая: нажатие опоздало, и сервер его отбросит */
const SONG = ["next", "prev", "seek", "shift", "playNow"];
/** После этих нажатий на экране уже не песня */
const TURNS = ["up", "down", "back", "menu", "go", "collect", ...STARTS];
type More = {
  after?: string;
  /** Какая песня была, когда нажали */
  n?: number;
  /** Кнопка, если нажали не её саму или не только что */
  at?: Element | null;
  /** Без отдачи в палец */
  still?: boolean;
  /** Сервер ответил или так и не ответил */
  done?: (ok: boolean) => void;
};
/** false: нажатие не ушло. Кнопка ещё ждёт ответа на прошлое или связи нет совсем */
function act(a: string, x?: string | number, { after, n, at = pressed(), still, done }: More = {}): boolean {
  if (!still) navigator.vibrate?.(12);
  if (STARTS.includes(a) || (a === "go" && x === "game")) wished = Date.now();
  // Отмечаем только те действия, к которым сейчас ведёт рука урока.
  const lesson =
    !!tour.length &&
    !legend &&
    ((a === "add" && aim?.matches("#list .row button")) || (a === "right" && aim?.matches(".pad [data-a=right]")));
  if (!S) {
    if (!post({ do: { a, x } })) lost();
    return false;
  }
  const like = player();
  const arrow = like && (a === "left" || a === "right");
  // Телевизор ещё открывает прошлую: пока не видно, что там за песня, следующую не просим
  if ((a === "next" || (arrow && a === "right")) && loads(true)) {
    drawKeys(S);
    return false;
  }
  // «Меню» ещё в пути: песни на экране уже не будет, и что значит «Окей», решит сервер
  if (a === "ok" && like && !TURNS.some((x) => presses.waits(x))) a = "play";
  const m = {
    a,
    x: wish(a, S) ?? x,
    after,
    lesson: lesson || undefined,
    n: arrow || SONG.includes(a) ? (n ?? S.n) : undefined,
    turn: gameTurn(a, S),
  };
  const on = [...all(a === "go" ? `[data-go="${x}"]` : `[data-a="${a}"]`)].filter(
    (b) => String(b.dataset.x ?? m.x) === String(m.x),
  );
  if (a === "play" && like) on.push(document.querySelector<HTMLElement>(".pad .ok")!);
  return presses.press(m, S, at ? [...on, at as HTMLElement] : on, done);
}

const music = mountMusic({ act, post: (m) => post(m), lost });
for (const b of all("[data-a]")) b.onclick = () => act(b.dataset.a!, b.dataset.x ? Number(b.dataset.x) : undefined);
/** Идёт клип: пульт работает как у плеера */
const player = () => !!S && S.on && (S.mode === "clip" || S.mode === "rest") && S.panel === null;
/** Когда песня сменилась у нас на глазах. 0: вечер с неё начался или пульт открыли уже при ней */
let turned = 0;
/** Песня уже новая, а клип телевизор ещё открывает. Первую секунду об этом молчим: обычно её хватает.
 *  Вечер начинается с кино или заставки, клипу рано: тут верим только самому телевизору.
 *  hold: начало, пока кнопка «Дальше» ждёт. Потом она снова живая: вдруг эта песня не откроется совсем */
function loads(hold = false) {
  if (!S?.on || S.paused || S.dur || S.intro || !S.tvs || noTv || midnightOn(S)) return false;
  if (S.mode !== "clip" && S.mode !== "rest") return false;
  const t = turned && performance.now() - turned;
  return hold ? t > 1000 && t < 5000 : t > 1000 || !!S.still;
}
// Влево и вправо: коротко это песня, подержать это перемотка
for (const b of all(".pad [data-a=left], .pad [data-a=right]")) {
  const way = b.dataset.a === "left" ? -1 : 1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wound = 0;
  let to = 0;
  let n = 0;
  const wind = () => {
    if (!player() || !S!.dur) return;
    if (!wound) [to, n] = [position(), S!.n];
    if (n !== S!.n) return; // домотали, и пошла другая
    to = Math.max(0, Math.min(S!.dur - 12, to + way * (wound++ < 5 ? 10 : 25)));
    seek(to, b);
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
  drawKeys(p);
  if (p.again?.n === old?.again?.n && !!p.again === !!old?.again) return;
  clearTimeout(waiting);
  waiting = undefined;
  const mark = (a?: string) => {
    for (const b of all(".pad button")) b.classList.toggle("again", b.dataset.a === a);
  };
  mark(p.again?.a);
  if (p.again) waiting = setTimeout(mark, 2500);
}
/** Подписи кнопок плеера: нажатие ещё в пути, телевизор открывает клип или всё как обычно */
function drawKeys(p: View) {
  /** busy: чем кнопка занята. Пусто: обычная подпись */
  const sign = (at: string, busy: string, text: string) => {
    for (const x of all(at)) {
      if (x.textContent !== (busy || text)) x.textContent = busy || text;
      x.toggleAttribute("data-busy", !!busy);
    }
  };
  // На телефоне с эфиром кнопок в ряду четыре, длинные слова туда не помещаются
  const [turning, stopping] = solo ? ["Листаем", "На паузу"] : ["Переключаем", "Ставим паузу"];
  const load = loads(true) ? "Загружаем" : "";
  sign("[data-a=next] span", presses.waits("next", true) ? turning : load, "Дальше");
  sign("[data-a=prev] span", presses.waits("prev", true) ? turning : "", "Назад");
  const play = !presses.waits("play", true) ? "" : presses.asked("play") ? "Включаем" : stopping;
  sign("[data-a=play] span", play, p.paused ? "Продолжить" : "Пауза");
  const on = player();
  sign(".pad [data-a=right] small", on ? load : "", on ? PAD.right[3] : "");
  const ok = document.querySelector<HTMLElement>(".pad .ok")!;
  const face = on ? playFace(p.paused, play) : "Окей";
  if (ok.dataset.face !== face) ok.innerHTML = ok.dataset.face = face;
}
addDishes($("who"));
/** Ответ, очки и пропуск реплики защищены от случайного касания. Столько же в remote.css. */
const HOLD = 500;
let cancelHold: (() => void) | undefined;
for (const b of all("#open, #who button")) {
  const open = b.id === "open";
  const needsHold = () => !open || b.classList.contains("hold");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let held = false;
  const cancel = () => {
    clearTimeout(timer);
    b.classList.remove("held");
    if (cancelHold === cancel) cancelHold = undefined;
  };
  const give = () => {
    cancel();
    if ((b as HTMLButtonElement).disabled || !b.offsetWidth) return;
    if (open) act("open", undefined, { at: b });
    else act("score", Number(b.dataset.x), { at: b });
    if (needsHold()) navigator.vibrate?.([30, 40, 60]);
  };
  b.onpointerdown = (e) => {
    if (e.button || !e.isPrimary) return;
    cancelHold?.();
    held = needsHold();
    if (!held) return;
    cancelHold = cancel;
    navigator.vibrate?.(12);
    b.classList.add("held");
    timer = setTimeout(give, HOLD);
  };
  b.onpointerup = b.onpointerleave = b.onpointercancel = cancel;
  b.oncontextmenu = (e) => e.preventDefault();
  // Отпускание после удержания не должно нажать новую кнопку под пальцем.
  // С клавиатуры и из программ для незрячих оставляем обычную активацию.
  b.onclick = (e) => {
    if (!e.detail || (!held && !needsHold())) give();
  };
}
for (const b of all(".continueGame")) b.onclick = () => act("go", "game");
for (const b of all("[data-go]")) b.onclick = () => act("go", b.dataset.go);
const PAGES = ["home", "music", "screen", "guests", "more", "host", "learn", "texting"];
function open(page: string, questions = false) {
  const again = page === "music" && !$("music").hidden;
  if (!$("music").hidden) music.close();
  document.body.classList.toggle("questions", questions);
  manage.open = false;
  if (page === "guests" && !sending) ownNote();
  for (const p of PAGES) $(p).hidden = p !== page;
  // У гостей, СМС-чата, Аркадия и роликов своей вкладки нет: горит та, откуда их открыли
  if (document.querySelector(`[data-t=${page}]`))
    for (const b of all("[data-t]")) b.setAttribute("aria-selected", String(b.dataset.t === page)); // ariaSelected знают не все
  if (page === "screen") invite("");
  if (page === "music" && !again) music.open();
  else scrollTo(0, 0);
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
    leaveTip(); // карточка занимает место: убираем до того, как список вернётся на своё
    open(b.dataset.t!);
    tipFor(b.dataset.t!);
  };
const OPEN: Record<string, () => void> = {
  guests() {
    leaveTip();
    open("guests");
    tipFor("guests");
  },
  toast() {
    open("host");
    ask("Скажи тост для нашей компании.");
  },
};
for (const b of all("[data-open]")) b.onclick = () => (OPEN[b.dataset.open!] ?? (() => open(b.dataset.open!)))();
const share = mountShare();
$("start").onclick = () => {
  if (!S?.on) act("ok");
  open("screen");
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

const texting = mountTexting((sms) => post({ sms }) || (lost(), false));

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
  $("tune").querySelector("small")!.textContent =
    t.fit || !chosen.length ? `Подбираем сами: ${chosen.join(", ").toLowerCase() || "всего понемногу"}` : songs;
  const pics = list.filter((p) => p.want > 0).map((p) => p.key);
  const art = (pics.length ? pics : ["настр:новогоднее", "настр:танцы"]).slice(0, 2);
  const box = document.querySelector<HTMLElement>("#tune .pics")!;
  if (box.dataset.key !== art.join()) box.innerHTML = art.map(moodArt).join("");
  box.dataset.key = art.join();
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

// Свои вопросы: один телефон передают по кругу. У ведущего в «Гостях» есть ещё список для удаления.
const collecting = (p: View | null) => p?.mode === "studio" && p.card === TILES.length;
function questions() {
  leaveTip();
  open("guests", true);
}
$("mine").onclick = async () => {
  if (!collecting(S)) {
    if (!(await canSwitch("Вопросы от своих"))) return;
    act("collect");
  }
  questions();
};
const ownForm = $<HTMLFormElement>("own");
const [question, answer] = [...ownForm.querySelectorAll("input")] as [HTMLInputElement, HTMLInputElement];
const manage = $<HTMLDetailsElement>("ownManage");
let sending: { text: string; before: Set<string>; timer: ReturnType<typeof setTimeout> } | null = null;
function ownNote(text = "") {
  $("ownNote").hidden = !text;
  $("ownNote").textContent = text;
}
ownForm.oninput = () => ownNote();
ownForm.addEventListener("focusin", () => (manage.open = false));
ownForm.onsubmit = (e) => {
  e.preventDefault();
  if (sending) return;
  const text = question.value.replace(/\s+/g, " ").trim();
  if (!text) return question.focus();
  if (!answer.value.trim()) return answer.focus();
  if (!post({ own: { text, answer: answer.value } })) return lost();
  const own = S?.own ?? [];
  sending = {
    text,
    before: new Set(own.map((q) => q.id)),
    timer: setTimeout(() => {
      sending = null;
      ownNote("Пока нет подтверждения. Проверьте связь и попробуйте ещё раз.");
      drawOwn(S?.own ?? []);
    }, 12000),
  };
  ownNote("Сохраняем вопрос…");
  drawOwn(own);
};
function ownLine(q: Own) {
  const row = document.createElement("div");
  row.className = "fact";
  const text = document.createElement("span");
  text.textContent = q.text;
  const b = button(`Убрать: ${q.text}`, () => {
    if (!post({ drop: q.id })) lost();
  });
  b.innerHTML = icon("M6 6l12 12M18 6L6 18");
  row.append(text, b);
  return row;
}
function ownList() {
  $("owns").textContent = "";
  if (manage.open) $("owns").append(...(S?.own ?? []).map(ownLine));
}
manage.addEventListener("toggle", ownList);
function drawOwn(own: Own[]) {
  const n = own.length;
  const full = n >= OWN_MAX;
  const ready = n >= OWN_MIN;
  const count = ready ? `${n} ${word(n, "вопрос", "вопроса", "вопросов")}` : `${n} из ${OWN_MIN}`;
  $("mine").classList.toggle("y", ready);
  put("mine", 1, `${count} · ${ready ? "Можно играть" : "Добавить вопросы на пульте"}`);
  $("ownTip").textContent = ready ? `Можно играть · ${count}` : `Собрано для старта: ${count}`;
  // Сосед мог прислать свой вопрос одновременно. Очищаем поля только при получении своей новой записи.
  if (sending) {
    const { text, before, timer } = sending;
    const added = own.findIndex((q) => q.text === text && !before.has(q.id));
    const accepted = added >= 0;
    if (accepted || full) {
      clearTimeout(timer);
      sending = null;
      if (accepted) {
        ownForm.reset();
        question.blur();
        answer.blur();
      }
      ownNote(accepted ? `Вопрос принят под № ${added + 1}.` : "Все места уже заняты.");
      if (accepted && !full) {
        const hint = document.createElement("span");
        hint.textContent = " Добавьте ещё один или передайте телефон дальше.";
        $("ownNote").append(hint);
      }
    }
  }
  question.readOnly = answer.readOnly = !!sending;
  const add = ownForm.querySelector("button")!;
  add.classList.toggle("y", !ready);
  add.disabled = !!sending || full;
  add.textContent = full ? `Собрано максимум: ${OWN_MAX}` : "Добавить вопрос";
  const go = $<HTMLButtonElement>("ownGo");
  go.disabled = !ready || !!sending;
  go.classList.toggle("go", ready);
  manage.hidden = !n;
  if (!n) manage.open = false;
  if (manage.open) ownList();
}

// Передачи: каждая часть рисует себя сама

/** По этому коду сервер узнаёт телефон, чтобы не показать чужую тайную миссию */
let me = stored("me") ?? "";
if (!me) {
  me = crypto.getRandomValues(new Uint8Array(8)).reduce((t, x) => t + x.toString(16).padStart(2, "0"), "");
  save("me", me);
}
type Mount = (root: HTMLElement, send: (data: unknown) => void) => (view: unknown, anew: boolean) => void;
const part = (name: PartName, mount: Mount) => {
  const draw = mount($(name), (data) => {
    navigator.vibrate?.(12);
    if (!post({ part: name, data })) lost();
  });
  let was = "";
  let era: number | undefined;
  return (view: unknown) => {
    const now = JSON.stringify(view ?? null);
    const anew = era !== undefined && era !== S?.era;
    era = S?.era;
    if (now === was && !anew) return;
    was = now;
    draw(view, anew);
  };
};
const parts: Record<Exclude<PartName, "guide">, (view: unknown) => void> = {
  news: part("news", mountNews),
  party: part("party", mountParty),
  moment: part("moment", (root, send) => mountMoment(root, send, { songs: () => music.songs, act })),
};

// Перемотка

const bar = $<HTMLInputElement>("bar");
const pace = new Pace();
/** Ведут ползунок. Песня, на которой взялись: сменится, и отпущенный ползунок уже не о ней */
let dragging = false;
let grabbed = 0;
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const position = () => (S ? Math.max(0, Math.min(S.dur, pace.get())) : 0);
/** Эфир только включили: на экране заставка, и первая песня ещё не тронулась. Её номер */
let opening = -1;
/** Новости о времени песни */
function hear(p: View) {
  if (p.n !== opening || p.pos > 0) opening = -1;
  const going =
    p.on &&
    opening < 0 &&
    !p.paused &&
    !p.still &&
    p.mode !== "tv" &&
    !(p.mode === "game" && p.game?.media) &&
    p.tvs > 0 &&
    p.dur > 0;
  pace.tell({ n: p.n, seek: p.seek, pos: p.pos, going });
}
/** Клипу не хватает интернета. Пусто: всё идёт */
function slack(p: View) {
  if (loads()) return solo ? "Загружаем клип" : "Телевизор загружает клип";
  if (p.still) return solo ? "Ждём интернет" : "Телевизор ждёт интернет";
  return !p.late ? "" : p.late > 1 ? "Экраны отстали, догонят сами" : "Один экран отстал, догонит сам";
}
const WEAK = "Связь слабая, нажатие уже ушло";
/** Песня как поездка: сани едут по карте от начала клипа к концу. */
const way = $<SVGPathElement>("way");
const far = way.getTotalLength();
way.style.strokeDasharray = `${far} ${far}`;
function drawTrip(t: number) {
  if (!S) return;
  const left = S.dur - t;
  const gone = S.dur ? (t / S.dur) * far : 0;
  const at = way.getPointAtLength(gone);
  const poor = slack(S);
  $("sled").style.transform = `translate(${at.x}px,${at.y}px)`;
  way.style.strokeDashoffset = String(far - gone);
  const [where, eta = ""] = !S.on
    ? ["Сани поданы", "Ждём вас"]
    : S.mode === "tv"
      ? ["Вышли посмотреть ТВ", "Двигатель греется"]
      : noTv
        ? ["Сани ждут телевизор", "Стоим"]
        : S.intro
          ? ["Водитель рассказывает", "Слушаем"]
          : S.paused
            ? ["Стоим у ёлки", "Пауза"]
            : !S.dur
              ? [poor || "Тронулись", poor ? "Скоро поедем" : "Поехали"] // длину скажет телевизор
              : S.still
                ? [poor, "Стоим"]
                : left < 25
                  ? [poor || "Почти приехали", `${Math.ceil(left)} с`]
                  : [poor || (t < 25 ? "Тронулись" : "Мчим с песней"), `Ещё ${clock(left)}`];
  // Крупно всегда песня, шутка про дорогу мелко рядом с артистом
  $("where").textContent = S.song.title;
  // О связи говорим вместо артиста: рядом с длинным именем строка обрезалась бы на самом важном
  const line = presses.far() ? WEAK : where === poor ? poor : "";
  $("song").textContent = line || (S.song.artist ? `${S.song.artist}. ${where}` : where!);
  $("eta").textContent = eta;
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
/** at: какую кнопку для этого держат */
function seek(t: number, at?: Element) {
  if (!S?.dur) return;
  const to = Math.max(0, Math.min(S.dur - 1, t));
  // Пока ответа нет, верим себе: старые отчёты экрана вернули бы время назад
  const done = () => {
    if (!presses.waits("seek")) pace.free();
    drawTime();
  };
  if (act("seek", to, { at, done })) pace.set(to);
  drawTime();
}
bar.oninput = () => {
  if (!dragging && S) grabbed = S.n;
  dragging = true;
  drawTime();
};
bar.onchange = () => {
  dragging = false;
  if (grabbed === S?.n) seek(Number(bar.value));
  else drawTime();
};
for (const b of all("[data-s]")) b.onclick = () => seek(position() + Number(b.dataset.s), b);
setInterval(() => {
  drawTime();
  if (S) drawKeys(S);
  freshPage();
}, 500);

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
  act("vol", Number(vol.value), { done: () => S && setVol(S) });
};
/** Ползунок держат или его значение ещё в пути: чужое под палец не ставим */
function setVol(p: View) {
  if (vol.matches(":active") || presses.waits("vol")) return;
  vol.value = String(p.mute ? 0 : p.vol);
  drawVol(p.mute ? 0 : p.vol);
}

// Состояние эфира

const press = (selector: string, on: boolean) => all(selector).forEach((b) => (b.ariaPressed = String(on)));
/** Уголки кнопки «На весь экран»: наружу и внутрь */
const GROW = "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5";
const SHRINK = "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5";
/** На паузе пульт заперт: случайное касание ничего не перелистнёт. Остаются «Продолжить» и громкость */
const locked = (p: View) => p.on && p.paused && p.mode !== "tv" && p.story?.name !== "moment";
let fresh: ReturnType<typeof setTimeout> | undefined;
async function canSwitch(name: string) {
  const g = S?.mode === "game" && S.game?.phase !== "end" ? S.game : null;
  return !g || sure(`Включить «${name}»?`, "Включить", `Сейчас идёт «${g.kind}», она закончится`);
}
/** Плитки те же, что в меню телевизора. Нажали, и передача пошла: стрелки не нужны */
function channel(root: string, k: number) {
  const tile = TILES[k]!;
  const b = button(`${tile.name}: ${tile.about}`, async () => {
    if (!(await canSwitch(tile.name))) return;
    act("tile", tileKey(tile));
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
  $("score").textContent = g ? `${g.teams[0]} ${g.score[0]} : ${g.score[1]} ${g.teams[1]}` : "";
}
/** Шуточные товары в самом низу «Ещё»: нажали, и подпись отвечает */
for (const b of all(".like")) b.onclick = () => (b.ariaPressed = String(b.ariaPressed !== "true"));
for (const b of all(".joke")) b.onclick = () => (b.querySelector("small")!.textContent = b.dataset.after!);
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
const drawAd = mountAd(solo, (ad) => {
  // При обрыве связи единственное место в очереди оставляем для нажатия гостя.
  if (post.open()) post({ ad });
});
setInterval(drawDeal, 1000);
if (solo) setInterval(() => metrika(!!S && S.on && !S.paused), 1000); // эфир в рамке, а Метрику зовёт сама страница
drawDeal();
const midnight = document.createElement("section");
$("basics").after(midnight);
const drawMidnight = mountMidnight(midnight, act);
const drawReminder = mountReminder(() => {
  leaveTip();
  open("more");
  midnight.scrollIntoView({ block: "start" });
});
/** «Начать новый вечер», а сразу после него «Вернуть прошлый»: пультов в гостях много, и нажать мог кто угодно */
const renewal = document.createElement("button");
renewal.id = "renew";
renewal.innerHTML = `${icon("M4 12a8 8 0 1 0 3-6.200M7 2v4h4")}<span><b></b><small></small></span>`;
$("evening").after(renewal);
renewal.onclick = async () => {
  const evening = S?.evening;
  if (!evening) return;
  const yes = await (evening === "new"
    ? sure(
        "Начать новый вечер?",
        "Начать",
        "Сотрутся очередь песен, счёт, игры, имена гостей и память Аркадия. Телевизор и телефоны останутся на связи. Передумаете: 10 минут прошлый вечер можно вернуть этой же кнопкой",
      )
    : sure("Вернуть прошлый вечер?", "Вернуть", "Всё встанет на свои места, а новый вечер сотрётся"));
  if (!yes) return;
  // Пока вопрос висел, вышел срок или подошла полночь
  if (S?.evening !== evening) return music.say("Сейчас уже не получится");
  if (!post({ evening })) return lost();
  leaveTip();
  open(evening === "new" ? "home" : "screen");
};
function drawEvening({ evening }: View) {
  renewal.hidden = trial || !evening;
  const back = evening === "back";
  renewal.querySelector("b")!.textContent = back ? "Вернуть прошлый вечер" : "Начать новый вечер";
  renewal.querySelector("small")!.textContent = back
    ? "Начали новый случайно? Всё встанет на место"
    : "Очередь, счёт и имена сотрутся";
}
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
  if (collecting(p) && !collecting(old) && !tour.length && !legend && (!$("screen").hidden || !$("home").hidden))
    questions();
  const now = airing(p);
  if (!now) return invite("");
  const own = Date.now() - wished < 8000;
  const anew = p.game?.phase === "rules" && old?.game?.phase !== "rules";
  if (!own && now === airing(old) && !anew) return;
  wished = 0;
  if (!$("screen").hidden) return;
  const here = now === "own" && document.body.classList.contains("questions");
  const free = (here || !$("home").hidden || !$("learn").hidden) && !tour.length && (demo || !legend);
  if (own || free) {
    leaveTip();
    open("screen");
    return freshen();
  }
  const title = p.mode === "story" ? p.story?.title : (TILES.find((x) => x.game === now)?.name ?? "Вопросы от своих");
  invite(`Началось: ${title}`);
}
/** Лендинг уже знает, что эфир начался */
let aired = false;
function show(p: View) {
  const old = S;
  S = p;
  // Вопрос на экране был о прежнем вечере. «Забыть всё» и «Стереть» сработали бы уже в этом
  if (old && old.era !== p.era && unasked()) music.say("Вечер сменили с другого телефона");
  if (!solo && !trial) visit(PLACE.pult); // на /m пульт в том же телефоне, что и эфир, а пробы не считаем
  setZone(p.zone);
  $("code").textContent = p.code ? `${p.code.slice(0, 3)} ${p.code.slice(3)}` : "";
  $("pin").textContent = p.pin ?? "";
  if (p.on) $("resume").hidden = true;
  share(p);
  if (old?.n !== p.n) turned = old?.on ? performance.now() : 0;
  if (!old?.on && p.on) opening = p.n;
  hear(p);
  off();
  drawAway(p, old);
  drawTime();
  // В уроке музыка молчит: видно, что песня стоит и никуда не делась
  const quiet = p.mode === "tv" || (p.mode === "story" && p.story?.name === "guide");
  $("now").classList.toggle("waits", p.on && (p.paused || quiet || !$("away").hidden));
  put("now", 0, name(p.song));
  // «Дальше» пропускает и рекламу: обещаем песню после неё
  const next = p.next.find((x) => !isAd(x));
  put("now", 1, next ? `Дальше: ${name(next)}` : "");
  if (!trial) drawAd(p);
  setVol(p);
  drawHome(p);
  drawMidnight(p);
  drawReminder(p);
  drawEvening(p);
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
  const shift = `${String(Math.abs(moved)).replace(".", ",")}\u00a0с`;
  $("words").querySelector("small")!.textContent = !p.kar
    ? "выключены"
    : !words
      ? "у этой песни нет"
      : moved
        ? `сдвиг ${shift}`
        : "включены";
  // Двигать нечего, пока слов не видно
  $("moved").hidden = !p.kar || !words;
  $("moved").querySelector("p")!.textContent = !moved ? "Вовремя?" : `${shift} ${moved > 0 ? "позже" : "раньше"}`;
  press("[data-a=qr]", p.qr);
  $("size").hidden = p.full === undefined;
  $("size")
    .querySelector("path")!
    .setAttribute("d", p.full ? SHRINK : GROW);
  $("size").querySelector("span")!.textContent = p.full ? "Свернуть" : "Весь экран";
  press("#hush", !p.talks);
  for (const b of all("[data-go]")) b.ariaPressed = String(p.on && b.dataset.go === p.mode);
  for (const b of all("[data-a=play]")) {
    const path = b.querySelector("path");
    b.ariaLabel = p.paused ? "Продолжить" : "Пауза";
    if (path) path.setAttribute("d", p.paused ? "M7 4v16l13-8z" : "M6 4h4v16H6zM14 4h4v16h-4z");
  }
  const stop = locked(p);
  $("hold").classList.toggle("first", stop);
  const saved = p.on && p.mode !== "game" && p.mode !== "story" && p.game?.phase !== "end" ? p.game : null;
  for (const b of all(".continueGame")) {
    b.hidden = !saved;
    (b as HTMLButtonElement).disabled = stop;
    if (saved) {
      const title = TILES.find((t) => t.game === saved.name)?.name ?? "Свои вопросы";
      b.textContent = `Продолжить «${title}» · ${saved.step + 1}/${saved.total}`;
    }
  }
  for (const b of all(
    "#play button, .pad button, #screen .side [data-a=back], #screen .side [data-a=menu], #screen [data-go]",
  ))
    (b as HTMLButtonElement).disabled = stop && !(player() && b.classList.contains("ok"));
  const g = p.mode === "game" ? p.game : null;
  // Пока держали «Дальше», Аркадий мог сам закончить реплику или игру перелистали с другого пульта.
  const prev = old?.game;
  const changed = g && prev && (prev.name !== g.name || prev.step !== g.step || prev.phase !== g.phase);
  if (!g || stop || changed) cancelHold?.();
  $("open").classList.toggle("hold", g?.phase === "ask" || g?.phase === "react");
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
    $("stop").textContent = story.fromMenu
      ? "Вернуться в меню"
      : story.name === "guide"
        ? "Всё понятно, к музыке"
        : "Закончить передачу";
  }
  // Кнопки сменились на том же месте
  if (changed) freshen();
  if (g) {
    const kind = g.topic ? `${g.kind} · ${g.topic}` : (g.source ?? g.kind);
    // У длинного названия своя высота, а меняется только последняя строка.
    const hint =
      g.phase === "answer"
        ? g.name === "frame" && g.media
          ? "Досмотрите ролик. Кто угадал?"
          : "Кто угадал? Подержите кнопку"
        : g.phase === "react"
          ? "Слово ведущему"
          : "Дайте всем подумать";
    $("ptext").textContent =
      g.phase === "rules"
        ? `${g.kind}. Аркадий объясняет\u00a0правила`
        : g.phase === "title"
          ? `${solo ? "Новая рубрика" : `Рубрика «${g.kind}»`}. Вопрос откроется сам`
          : g.phase === "end"
            ? `Итог: ${g.teams[0]} ${g.score[0]}, ${g.teams[1]} ${g.score[1]}`
            : `${solo ? "" : `${kind}. `}Вопрос ${g.step + 1} из ${g.total}.${solo ? " " : "\n"}${hint}`;
    const rules = g.phase === "rules";
    const react = g.phase === "react" || g.phase === "title";
    $("open").hidden = g.phase !== "ask" && !rules && !react;
    $("open").textContent = rules ? "Мы готовы" : react ? "Дальше" : "Показать ответ";
    $("who").hidden = g.phase !== "answer";
    for (const k of [0, 1] as const) $("who").children[k]!.lastElementChild!.textContent = g.teams[k];
    $("stop").textContent = g.phase === "end" ? "Дальше, к песне" : rules ? "Вернуться назад" : "Закончить игру";
  }
  $("reply").textContent = p.thinking ? "Аркадий думает…" : hush || (p.say ?? quietly(p));
  drawFacts(p.facts ?? []);
  drawTuning(p.tuning);
  drawOwn(p.own ?? []);
  for (const k of Object.keys(parts) as (keyof typeof parts)[]) parts[k](p.parts?.[k]);
  for (const b of all("#ask button:not(#whisper)")) (b as HTMLButtonElement).disabled = p.thinking;
  for (const b of all("[data-q]")) (b as HTMLButtonElement).disabled = p.thinking || !p.on;
  music.show(p, noTv);
  phone?.show(p, old);
  if (!old) backTo();
  // Вечер переехал на телевизор с телефона, который ушёл в паузу: продолжаем без лишнего нажатия
  if (!old && stored("moved", "sessionStorage")) {
    save("moved", null, "sessionStorage");
    if (p.on && p.paused) act("play");
  }
}

// Новая версия пульта. Берём её, когда к телефону вернулись из фона и ещё ничего не нажали

let returned = -Infinity;
let touched = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  returned = performance.now();
  freshPage(); // о выкладке уже знаем: сразу, пока палец не дошёл до кнопки
});
for (const x of ["pointerdown", "keydown"]) addEventListener(x, () => (touched = performance.now()), true);
const layers = "dialog[open], details[open], #taste:not([hidden]), #moment-live:not([hidden]), #resume:not([hidden])";
const calm = () =>
  pocket({
    back: performance.now() - returned,
    touched: touched > returned,
    open: !!document.querySelector(layers) || !$("lesson").hidden || !!legend || !!tour.length,
    typed: [...all("input:not([type=range]), textarea")].some((x) => {
      const { value, defaultValue } = x as HTMLInputElement;
      return x === document.activeElement || (!!value && value !== defaultValue);
    }),
    air: solo && (!S || S.on),
  });
function freshPage() {
  // На телефоне с эфиром в рамке лежит ещё и страница телевизора: у неё своя метка
  const frame = solo ? document.querySelector<HTMLIFrameElement>("#air iframe") : null;
  const mark = trial ? "" : stale("remote") || (frame ? stale("tv", frame.contentDocument) : "");
  if (mark) void renew("remote", mark, calm, leaveFor);
}
/** Где были до обновления: страница, её вкладка, список в «Музыке» и прокрутка */
type Spot = { page: string; tab: string; list: string; y: number; at: number; questions?: boolean };
const chosen = (row: string) => document.querySelector<HTMLElement>(`${row} [aria-selected=true]`)?.dataset ?? {};
function leaveFor() {
  const page = PAGES.find((x) => !$(x).hidden) ?? "";
  const spot: Spot = {
    page,
    tab: chosen(".dock").t ?? "",
    list: chosen("#lists").l ?? "",
    y: scrollY,
    at: Date.now(),
    questions: document.body.classList.contains("questions"),
  };
  save("spot", JSON.stringify(spot), "sessionStorage");
  // Свой вечер помнит сама вкладка: в общей памяти телефона его может ещё не быть, а может лежать чужой, из соседней вкладки.
  // Ступеньку истории для «Назад» не трогаем
  history.replaceState({ place: solo ? "solo" : "remote", id: room, guard: history.state?.guard }, "");
  location.reload();
}
function backTo() {
  const text = stored("spot", "sessionStorage");
  if (!text) return;
  save("spot", null, "sessionStorage");
  const { page, tab, list, y, at, questions } = JSON.parse(text) as Spot;
  if (Date.now() - at > 60_000 || !PAGES.includes(page)) return;
  // Общий телефон не должен открывать «Гостей» со списком вопросов. Сбор закончился — оставляем текущий экран.
  if (questions && !collecting(S)) return;
  if (tab && tab !== page) open(tab);
  open(page, questions && page === "guests");
  if (page === "music") document.querySelector<HTMLElement>(`#lists [data-l="${list}"]`)?.click();
  scrollTo(0, y);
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
/** Подсказка прошлой вкладки уходит вместе с ней */
function leaveTip() {
  if (!tip) return;
  tip = "";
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
  // Пока идёт конкурс или передача, вопросы готовят в «Гостях», не переключая эфир.
  const busy = p.mode === "game" || p.mode === "story";
  const about = legend === "own" && busy ? prepareQuestions : WAYS[legend];
  const box = $("lesson");
  // Пока гость выбирает вечер, не зовём его нажать «Поехали».
  const choosing = quick && !$("home").hidden && !$("resume").hidden;
  box.hidden = !about && (choosing || (!tour.length && !tip && Date.now() > bye));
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
  if (page === "music" && music.leave()) return true;
  // Гости, Аркадий, СМС-чат и ролики возвращают туда, откуда их открыли. Главный экран до эфира это «Игры» с большой кнопкой
  const tab = document.querySelector<HTMLElement>(".dock [aria-selected=true]")!.dataset.t!;
  if (page === tab && (page === "screen" || (page === "home" && !S?.on))) return false;
  const to = page !== tab ? tab : S?.on ? "screen" : "home";
  leaveTip();
  open(to);
  tipFor(to);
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
    if (!S?.on) {
      $("resume").hidden = false;
      lesson();
    }
    $("again").onclick = () => {
      if (!post({ move: id })) return lost();
      save("moved", "1", "sessionStorage");
    };
    $("anew").onclick = () => {
      $("resume").hidden = true;
      lesson();
    };
    return;
  }
}
if (given) void offer();
function noRoom() {
  tune("done");
  off("Наведите камеру на телевизор", "Или введите код вечера, его видно на любом пульте", true);
}
async function loadSongs(): Promise<Listed[]> {
  // При обрыве, в том числе посреди JSON, повторяем только запрос песен, не создавая второй экран.
  for (;;) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 12_000);
    try {
      const r = await fetch("/songs", { signal: stop.signal });
      if (r.ok) return (await r.json()) as Listed[];
    } catch {
      // Следующая попытка ниже.
    } finally {
      clearTimeout(timer);
    }
    tune("retry");
    await new Promise((ok) => setTimeout(ok, 2000));
  }
}
async function start() {
  if (!room) return noRoom();
  tune("connect");
  const catalog = loadSongs().then((list) => {
    music.load(list);
    if (coming && !phone) tune("songs");
  });
  if (coming) {
    phone = await (
      await coming
    ).mount({ room, act, open, off, hurry, song: invited, state: () => S, send: (a, x) => post({ do: { a, x } }) });
    tune("screen");
  }
  await catalog;
  tune("control");
  const wire = live(
    () =>
      `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/live?me=${me}&room=${encodeURIComponent(room)}&potter=2${trial ? `&demo&inside=${demo ? 1 : 0}` : ""}`,
    (m) => {
      found();
      // Свою комнату телефон заводит сам: пропала, значит заводим заново
      if (m.type === "gone") return solo ? void setTimeout(() => location.reload(), 3000) : noRoom();
      if (m.type === "move") return enter(m.room);
      if (m.type === "state") {
        if (!S) tune("done");
        show(m);
        texting.rest(m.smsWait); // не в show: тот перерисовывает и давно пришедшее
        return presses.state(m);
      }
      if (m.type === "did") return presses.did(m.id);
      if (m.type === "help") return aid.show(m);
      if (m.type === "sent") return texting.answer(m);
      if (m.type === "sms" || m.type === "mine") return;
      if (m.type === "full" || S?.n !== m.n) return;
      const opened = !S.dur && m.dur > 0;
      Object.assign(S, { pos: m.pos, dur: m.dur });
      hear(S);
      drawTime();
      if (opened) drawKeys(S);
    },
    () => {
      if (!S) return tune("retry");
      presses.lost();
      // Что там с телевизором, без связи не узнать: отсчёт начнём заново, когда она вернётся
      clearTimeout(leaving);
      leaving = undefined;
      document.body.classList.add("blink");
      gone ??= setTimeout(lost, BLINK);
    },
    BLINK,
  );
  post = Object.assign((m: ToServer) => wire({ era: S?.era, ...m }), wire);
}
void start();
