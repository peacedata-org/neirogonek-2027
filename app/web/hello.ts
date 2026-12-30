/** Лендинг: живая проба из настоящих телевизора и пульта, Аркадий с репликами. */
import "./old.ts";
import { save, stored } from "./storage.ts";
import off1 from "./hello/off1.mp3";
import off2 from "./hello/off2.mp3";
import off3 from "./hello/off3.mp3";
import off4 from "./hello/off4.mp3";
import mamaSay from "./hello/say-mama.mp3";
import calmLogo from "./brand/logo-still.svg?url";
import { ways } from "./ways.ts";
import { rope } from "./rope.ts";
import { arrows, telly } from "./arrows.ts";
import "./beat.ts";
import { consent, count, goal } from "./consent.ts";
import { $, all } from "./dom.ts";
import { drum } from "./drum.ts";
import { grow } from "./grow.ts";
import { here as present } from "./here.ts";
import { keepPath } from "./back.ts";
import { leap } from "./leap.ts";
import { visit } from "./visit.ts";
import { LEGENDS } from "./legend.ts";
import { pairing } from "./pair.ts";
import { snowfall } from "./snowfall.ts";
import { toons } from "./toons.ts";

const hosts = all(".host");
const guide = document.querySelector(".side .host")!;
let talking: ReturnType<typeof setTimeout> | undefined;

/** Аркадий шевелит усами, пока длится реплика. */
function talk(host: Element, ms: number) {
  clearInterval(talking);
  host.classList.add("talk");
  const end = Date.now() + ms;
  talking = setInterval(() => {
    const on = Date.now() < end;
    host.classList.toggle("open", on && Math.random() < 0.55);
    if (on) return;
    host.classList.remove("talk");
    clearInterval(talking);
  }, 110);
}
setInterval(() => {
  for (const h of hosts) h.classList.add("blink");
  setTimeout(() => hosts.forEach((h) => h.classList.remove("blink")), 140);
}, 4300);

// Голос. На странице Аркадий говорит облачком, вслух только по кнопке. Сам себя в эфире он не перебивает

const voice = new Audio();
/** Звук эфира. Включён сразу, а дальше его ведёт пульт: «Без звука» молчит и страница */
let on = true;
/** Проба: телевизор и пульт */
let tv: HTMLIFrameElement | null = null;
let phone: HTMLIFrameElement | null = null;
/** Эфир идёт, не на паузе */
let airing = false;

/** Аркадия попросили прочитать отзыв или выключиться: эфир на это время без звука */
let reading = false;
let request = 0;
/** Громкость эфира при листании не меняется */
const balance = () => tv?.contentWindow?.postMessage(reading ? 0 : 1, location.origin);
voice.onended =
  voice.onpause =
  voice.onerror =
    () => {
      reading = false;
      balance();
    };
/** asked: нажали сами, отвечает и поверх эфира. aloud: просили именно вслух, «Без звука» на пульте не мешает */
function play(file: string, host: Element | null, asked = false, aloud = false) {
  if ((!on && !aloud) || (airing && !asked)) return host ? talk(host, 1800) : undefined;
  const mine = ++request;
  voice.src = file;
  voice.onloadedmetadata = () => host && talk(host, voice.duration * 1000);
  reading = asked;
  balance();
  voice.play().catch(() => {
    if (mine !== request) return; // смена src отменила прошлую реплику, новая ещё звучит
    reading = false;
    balance();
  });
}
function setSound(to: boolean) {
  on = to;
  $("sound").ariaPressed = String(on);
  $("sound").querySelector("span")!.textContent = on ? "Звук есть" : "Звук";
  if (!on) voice.pause();
}
$("sound").onclick = () => phone?.contentWindow?.postMessage("mute", location.origin);
// Живая проба: у телевизора и пульта общая комната, настоящий пульт гостя она не трогает.
// На телефоне её нет: там «Включить эфир» сразу ведёт в настоящий вечер на /m

/** Телефон в руках. То же условие в hello.css */
const compact = matchMedia("(max-width: 760px), (pointer: coarse) and (max-height: 500px)");
const pocket = !telly && compact.matches;
ways(compact);

const remote = $("remote");
/** Пульт сбоку. То же условие в hello.css */
const wide = matchMedia("(min-width: 1101px), (min-width: 900px) and (min-height: 440px) and (min-aspect-ratio: 3/2)");
document.documentElement.classList.toggle("telly", telly);
const reach = telly ? arrows(() => phone) : null;
function frame(src: string, title: string) {
  const f = document.createElement("iframe");
  f.src = src;
  f.title = title;
  f.allow = "autoplay; fullscreen";
  return f;
}
/** Телевизор с экрана не уходит: доехал до верхнего края, остался там и уменьшается, пока листают.
 *  Нижний край при этом едет вместе со страницей, поэтому текст он не закрывает, пока не станет совсем маленьким.
 *  Открыли пульт на узком экране: телевизор целиком встаёт над ним посередине */
const screen = $("screen");
const stage = $("stage");
const set = document.querySelector<HTMLElement>(".set")!;
/** Просвет над телевизором: там лежит сугроб */
const GAP = 22;
/** Ножки: то же число в .stage, hello.css */
const LEGS = 34;
let dismissed = false;
/** Куда утащили маленький телевизор от его угла. Где поставили, там и встанет в следующий раз */
const spot = { x: 0, y: 0 };
/** Нарисованный телевизор в разделе про включение: маленький настоящий садится на его место */
const seat = $("tvset");
const still = matchMedia("(prefers-reduced-motion: reduce)");
/** Насколько телевизор сел: 0 в углу, 1 на месте */
let sat = 0;
let landed = false;
/** Место видно почти целиком: телевизор перелетает туда. Место уходит с экрана: возвращается в угол */
function land(to: boolean) {
  if (to === landed) return;
  landed = to;
  const from = sat;
  const since = performance.now();
  const step = () => {
    if (landed !== to) return;
    const part = still.matches ? 1 : Math.min(1, (performance.now() - since) / 550);
    sat = from + (Number(to) - from) * part * part * (3 - 2 * part);
    place();
    if (part < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function place() {
  const pulled = remote.classList.contains("open") && !wide.matches;
  const box = stage.getBoundingClientRect();
  const zoom = box.width / stage.offsetWidth || 1;
  const { clientWidth, clientHeight } = document.documentElement;
  const least = Math.min(
    1,
    (clientWidth <= 760
      ? Math.max(196, Math.min(300, clientWidth * 0.5))
      : Math.max(280, Math.min(400, clientWidth * 0.26))) / box.width,
  );
  const tall = set.offsetHeight * zoom;
  const room = pulled ? clientHeight - remote.offsetHeight * zoom - GAP - LEGS : box.top + tall - GAP;
  const size = Math.max(pulled ? 0.2 : least, Math.min(1, room / tall));
  const small = !pulled && size <= least && least < 1;
  const chair = seat.getBoundingClientRect();
  // Телевизору тяжело двигать экран на каждый шаг прокрутки
  const seen = (Math.min(clientHeight, chair.bottom) - Math.max(0, chair.top)) / chair.height;
  land(small && !telly && !dismissed && seen > (landed ? 0.5 : 0.75));
  // Нарисованный телевизор нужен, только если настоящий сюда не прилетит
  seat.classList.toggle("taken", !telly && !dismissed);
  if (!pulled && size === 1) dismissed = false;
  // Телевизору тяжело двигать экран на каждый шаг прокрутки: там он сразу маленький
  const pinned = pulled || (!dismissed && (telly ? small : size < 1));
  set.classList.toggle("pinned", pinned);
  set.classList.toggle("small", pinned && small && sat < 0.5);
  if (pinned) {
    set.style.width = `${stage.offsetWidth}px`;
    stage.style.height = `${set.offsetHeight + LEGS}px`;
    const part = pulled ? 0 : least < 1 ? (1 - size) / (1 - least) : 1;
    const side = parseFloat(getComputedStyle(document.body).paddingRight) * zoom;
    const corner = document.body.getBoundingClientRect().right - side - 20;
    const x = pulled
      ? (clientWidth - box.width * size) / 2
      : box.right + (corner - box.right) * part - box.width * size;
    if (small) {
      spot.x = Math.max(8 - x, Math.min(corner + 12 - box.width * size - x, spot.x));
      spot.y = Math.max(0, Math.min(clientHeight - tall * size - 20 - GAP, spot.y));
    }
    const mix = (a: number, b: number) => a + (b - a) * sat;
    const full = chair.width / box.width;
    const scale = mix(size, full);
    const edge = parseFloat(getComputedStyle(set).marginLeft) * zoom;
    const at = [mix(x + spot.x * part, chair.left - edge), mix(GAP + spot.y * part, chair.bottom - tall * full)];
    set.style.transform = `translate(${at.map((v) => `${v / zoom}px`).join()}) scale(${scale})`;
    set.style.setProperty("--k", String(scale));
  } else set.style.width = set.style.transform = stage.style.height = "";
  // Телевизору тяжело рисовать эфир, которого не видно
  if (telly && tv) tv.style.visibility = !small || pinned ? "" : "hidden";
}
addEventListener("scroll", place, { passive: true });
addEventListener("resize", place);
new ResizeObserver(place).observe(stage);
rope();

// Имя и значок меняются, когда строка прозрачна. Без движения остаётся «телевизоре».
const device = document.querySelector<HTMLElement>(".device")!;
const screens = [
  ["tv", "телевизоре"],
  ["tablet", "планшете"],
  ["phone", "телефоне"],
] as const;
let current = 0;
device.onanimationiteration = () => {
  current = (current + 1) % screens.length;
  const [kind, name] = screens[current]!;
  device.dataset.screen = kind;
  device.querySelector("span")!.textContent = name;
};
/** Маленький телевизор таскают мышкой или пальцем за любое место, даже за кнопку */
let hold: { x: number; y: number; moved: boolean } | null = null;
let dragged = false;
screen.onpointerdown = (e) => {
  dragged = false;
  if (e.button || !set.classList.contains("small")) return;
  hold = { x: e.clientX - spot.x, y: e.clientY - spot.y, moved: false };
};
window.addEventListener("pointermove", (e) => {
  if (!hold) return;
  const to = { x: e.clientX - hold.x, y: e.clientY - hold.y };
  if (!hold.moved && Math.hypot(to.x - spot.x, to.y - spot.y) < 6) return;
  if (!hold.moved) screen.setPointerCapture(e.pointerId);
  hold.moved = dragged = true;
  set.classList.add("held");
  Object.assign(spot, to);
  place();
});
const release = () => {
  hold = null;
  set.classList.remove("held");
};
addEventListener("pointerup", release);
addEventListener("pointercancel", release);
// После перетаскивания браузер присылает ещё и нажатие: эфир от него не включаем
screen.addEventListener(
  "click",
  (e) => {
    if (dragged) e.stopPropagation();
    dragged = false;
  },
  true,
);
/** Проба, которую здесь уже смотрели: вернулись или обновили страницу, и она продолжится с той же песни.
 *  Столько же сервер хранит её файл */
const DAYS = 3 * 24 * 3600_000;
const [saved = "", at] = (stored("demo") ?? "").split(" ");
const kept = /^[\w-]{16}$/.test(saved) && Date.now() - Number(at) < DAYS ? saved : "";
if (kept && !pocket && !telly) $("start").lastChild!.textContent = "Продолжить эфир";
let begun = () => {};
function fresh() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}
/** Комната пробы. На телефоне и телевизоре пробы не бывает */
const room = pocket || telly ? "" : kept || fresh();
function wake() {
  if (tv || pocket || telly) return; // на телевизоре проба ни к чему: там сразу настоящий эфир
  begun = () => save("demo", `${room} ${Date.now()}`);
  const pult = frame(`/remote#demo-${room}`, "Пульт");
  tv = frame(`/tv#demo-${room}`, "Телевизор");
  // Пульт пускают только в готовую комнату, а заводит её телевизор
  tv.onload = () => {
    balance();
    setTimeout(() => $("phone").append(pult), 700);
  };
  pult.onload = () => {
    phone = pult;
    reach?.();
    tell();
    setTimeout(() => document.body.classList.add("live"), 500);
  };
  // Картинки остаются снизу, пока страницы грузятся
  teaser.before(tv); // ролик лежит сверху, пока эфир не включили
  const fit = () => {
    const { clientWidth: w, clientHeight: h } = $("phone");
    // Сбоку помещаются все кнопки сразу, в шторке кнопки остаются крупными
    const scale = Math.min(1, w / 390, wide.matches ? h / 890 : 1);
    pult.style.cssText = `width:${w / scale}px;height:${h / scale}px;transform:scale(${scale})`;
  };
  new ResizeObserver(fit).observe($("phone"));
}
// До эфира на экране немые куски настоящих клипов: сразу видно, что телевизор работает. Не загрузились: остаётся студия
const teaser = $("teaser") as HTMLVideoElement;
teaser.onplaying = () => document.body.classList.add("teased");
teaser.onerror = () => document.body.classList.remove("teased");
const saver = !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
if (!saver && !still.matches && !telly) void teaser.play().catch(() => {});
/** Ролик своё отыграл: место и сеть нужны эфиру */
function untease() {
  document.body.classList.remove("teased");
  teaser.pause();
  teaser.removeAttribute("src");
  teaser.load();
}
const turn = drum($("go"));
const pair = pairing(() => tv?.contentDocument?.querySelector(".qr")?.innerHTML ?? "");
addEventListener("message", (e) => {
  if (e.origin !== location.origin) return;
  // Мест нет: на экране объявление, кнопка его не закрывает
  const press = e.data as { key?: unknown; code?: unknown } | null;
  if (press && typeof press === "object") return void hot(String(press.key), String(press.code));
  if (tv && e.source === tv.contentWindow) {
    if (/^https?:/.test(String(e.data))) pair.link(String(e.data));
    else document.body.classList.toggle("full", e.data === "full");
  }
  if (!phone || e.source !== phone.contentWindow) return;
  if (typeof e.data === "number") pair.phones(e.data);
  if (e.data === "loud" || e.data === "hush") setSound(e.data === "loud");
  if (e.data === "goes" || e.data === "stands") {
    const goes = e.data === "goes";
    if (goes && !airing) voice.pause();
    airing = goes;
    turn(airing);
  }
  if (e.data === "on") {
    airing = true;
    begun();
    voice.pause();
    dismissed = false;
    raise();
    balance();
  }
});
$("shut").onclick = (e) => {
  e.stopPropagation(); // на телефоне нажатие по самому телевизору включает эфир
  dismissed = true;
  pull(false);
};
/** Под телевизором, когда эфир уже идёт: пауза и обратно */
$("go").onclick = () => phone?.contentWindow?.postMessage("play", location.origin);
const wideScreen = () =>
  void (document.fullscreenElement ? document.exitFullscreen() : $("screen").requestFullscreen?.())?.catch(() => {});
$("full").onclick = wideScreen;
/** Клавиши эфира, пока он идёт на лендинге: F, M, N и пробел. Остальные листают страницу */
function hot(key: string, code: string) {
  if (!document.body.classList.contains("on") || !tv?.contentWindow) return false;
  if (code === "KeyF") wideScreen();
  else if (/^(KeyM|KeyN|Space)$/.test(code))
    tv.contentWindow.dispatchEvent(new KeyboardEvent("keydown", { key, code, cancelable: true }));
  else return false;
  return true;
}
addEventListener("keydown", (e: KeyboardEvent) => {
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || document.querySelector("dialog[open]")) return;
  // На кнопке пробел её нажимает, а в поле это просто пробел
  if ((e.target as Element).closest?.("input, textarea, button, a, summary")) {
    if (e.code !== "KeyF" || (e.target as Element).closest("input, textarea")) return;
  }
  if (hot(e.key, e.code)) e.preventDefault();
});
/** Раскладка эфира: телевизор вырастает на всю ширину. Нажали на маленьком: сначала страница доезжает до верха */
let rising = false;
function raise() {
  if (rising || document.body.classList.contains("on")) return;
  rising = true;
  const on = () => {
    document.body.classList.add("on");
    place();
  };
  // Телевизору лишнее движение тяжело
  if (telly || still.matches) return on();
  const since = Date.now();
  const go = () => {
    const ready = !set.classList.contains("pinned") && scrollY < 2;
    if (!ready && Date.now() - since < 1500) return void setTimeout(go, 40);
    if (ready) grow(on);
    else on();
  };
  go();
}
/** Большая кнопка на телевизоре: он растёт и включается, рядом выезжает пульт. На телефоне сразу настоящий вечер */
$("start").onclick = () => {
  if (pocket || telly) {
    goal("air");
    if (telly) return location.assign("/tv");
    if (!leap()) return location.assign("/m#play");
    return void ($("start").lastChild!.textContent = "Включаю…");
  }
  goal("start");
  wake();
  document.body.classList.add("fading");
  setTimeout(() => {
    document.body.classList.remove("fading");
    untease();
  }, 450);
  scrollTo({ top: 0, behavior: "smooth" });
  raise();
  // Нажали раньше, чем телевизор загрузился: включим эфир за гостя
  const wait = setInterval(() => {
    if (!document.body.classList.contains("live")) return;
    clearInterval(wait);
    tv?.contentDocument?.getElementById("big")?.click();
  }, 200);
};
for (const e of ["pointermove", "pointerdown", "touchstart", "scroll", "keydown"])
  addEventListener(e, wake, { once: true, passive: true });
// Гость ничего не трогает: оживляем сами, но не в фоновой вкладке
setTimeout(() => document.hidden || wake(), 1200);

// На телефоне пульт лежит внизу шторкой: тянем за ручку или нажимаем

const grip = $("grip");
function pull(open: boolean) {
  const was = set.getBoundingClientRect();
  remote.classList.toggle("open", open);
  remote.style.transform = "";
  $("pull").ariaExpanded = String(open);
  $("pull").querySelector("span")!.textContent = open ? "Убрать пульт" : (LEGENDS[topic]?.how ?? "Достать пульт");
  place();
  if (telly || still.matches) return;
  // Телевизор переезжает плавно вместе со шторкой
  const now = set.getBoundingClientRect();
  const to = set.style.transform || "scale(1)";
  const from = `translate(${was.left - now.left}px, ${was.top - now.top}px) ${to} scale(${was.width / now.width})`;
  set.animate(
    [
      { transform: from, transformOrigin: "0 0" },
      { transform: to, transformOrigin: "0 0" },
    ],
    { duration: 350, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
  );
}
let from: number | null = null;
let moved = 0;
grip.onpointerdown = (e) => {
  if (wide.matches) return;
  from = e.clientY;
  moved = 0;
};
grip.onpointermove = (e) => {
  if (from === null) return;
  moved = e.clientY - from;
  if (Math.abs(moved) < 6) return;
  if (!grip.hasPointerCapture(e.pointerId)) grip.setPointerCapture(e.pointerId);
  const far = remote.clientHeight - grip.clientHeight;
  const base = remote.classList.contains("open") ? 0 : far;
  remote.classList.add("drag");
  remote.style.transform = `translateY(${Math.max(0, Math.min(far, base + moved))}px)`;
};
const drop = () => {
  if (from === null) return;
  from = null;
  remote.classList.remove("drag");
  if (Math.abs(moved) > 30) pull(moved < 0);
  else remote.style.transform = "";
};
grip.onpointerup = grip.onpointercancel = drop;
// После перетаскивания браузер присылает ещё и нажатие, оно лишнее
grip.addEventListener("click", (e) => Math.abs(moved) >= 6 && e.stopPropagation(), true);
// Окно расширили: пульт встал сбоку, шторка больше не нужна
wide.addEventListener("change", () => pull(false));
$("pull").onclick = () => pull(!remote.classList.contains("open"));

// Подсказка на пульте: что нажать, чтобы попробовать то, о чём сейчас читают

let topic = "";
const tell = () => phone?.contentWindow?.postMessage(topic, location.origin);
function about(e: HTMLElement) {
  topic = LEGENDS[e.dataset.say ?? ""] ? e.dataset.say! : "";
  tell();
  if (!remote.classList.contains("open"))
    $("pull").querySelector("span")!.textContent = LEGENDS[topic]?.how ?? "Достать пульт";
}

// На телефоне курсора нет: фигурка выпрыгивает из карточки квиза, пока та посреди экрана, под маленьким телевизором

if (!telly && matchMedia("(hover: none)").matches) {
  const pop = new IntersectionObserver(
    (list) => {
      for (const x of list) x.target.classList.toggle("out", x.isIntersecting);
    },
    { rootMargin: "-42% 0px -34% 0px" },
  );
  for (const e of all(".quizzes .pic")) pop.observe(e);
}

// Программа: чарт из семи передач, открыта одна

const program = $("program");
let opened = program.querySelector<HTMLElement>("article.open")!;
/** О чём сейчас раздел: в программе это открытая передача */
const subject = (e: Element) => (e === program ? opened : (e as HTMLElement));
const places = [...program.querySelectorAll<HTMLElement>("article")];
const track = $("track");
const pin = $("pin");
function unwrap(a: HTMLElement) {
  if (a === opened) return;
  for (const x of [opened, a]) {
    x.classList.toggle("open", x === a);
    x.querySelector("button")!.ariaExpanded = String(x === a);
  }
  // Полоса красит собой весь раздел
  program.dataset.open = a.dataset.say;
  opened = here = a;
  about(a);
  clearTimeout(later);
  later = setTimeout(catchUp, 250);
}
/** Чарт стоит на месте, а прокрутка ведёт отсчёт с седьмого места до первого. На телевизоре и низком экране её листают как обычно. */
const travel = () => (getComputedStyle(pin).position === "sticky" ? track.offsetHeight - pin.offsetHeight : 0);
/** Нажали на строку: пока страница доезжает до неё, остальные не открываем */
let going = 0;
addEventListener(
  "scroll",
  () => {
    const way = travel();
    const gone = pin.getBoundingClientRect().top - track.getBoundingClientRect().top;
    if (!way || performance.now() < going || gone <= 0) return;
    // Размеры на экране: на телевизорной ширине страница уменьшена
    const all = track.getBoundingClientRect().height - pin.getBoundingClientRect().height;
    unwrap(places[Math.min(places.length - 1, Math.floor((gone / all) * places.length))]!);
  },
  { passive: true },
);
places.forEach((a, k) => {
  a.querySelector("button")!.onclick = () => {
    unwrap(a);
    if (!travel()) {
      // На коротком телефоне за нижними местами прокручивают дальше ролика.
      if (!telly && compact.matches && track.getBoundingClientRect().top < 0) track.scrollIntoView({ block: "start" });
      return;
    }
    going = performance.now() + 900;
    const box = track.getBoundingClientRect();
    const all = box.height - pin.getBoundingClientRect().height;
    scrollBy({ top: box.top + (all * (k + 0.5)) / places.length, behavior: "smooth" });
  };
});
const topics = new IntersectionObserver(
  (list) => {
    const seen = list.find((x) => x.isIntersecting);
    if (seen) about(subject(seen.target));
  },
  { rootMargin: "-50% 0px -49% 0px" },
);
for (const e of all("main > section")) topics.observe(e);

// Реплика по тому, что сейчас на экране. Пролистали быстро: пропущенное не догоняет

const bubble = $("bubble");
let here: HTMLElement | null = null;
let later: ReturnType<typeof setTimeout> | undefined;
function catchUp() {
  clearTimeout(later);
  if (here?.tagName !== "ARTICLE") return;
  const line = here.dataset.line!;
  if (bubble.textContent === line) return;
  bubble.textContent = line;
  bubble.animate(
    [
      { opacity: 0, transform: "translateY(10px)" },
      { opacity: 1, transform: "none" },
    ],
    260,
  );
  // Нырнул в коробку и выскочил с новой репликой
  if (!telly && !still.matches)
    guide
      .querySelector(".pop")!
      .animate(
        [
          { transform: "translateY(0)" },
          { transform: "translateY(250px)", offset: 0.3, easing: "cubic-bezier(0.3, 1.5, 0.5, 1)" },
          { transform: "translateY(0)" },
        ],
        { duration: 700, easing: "ease-in" },
      );
  talk(guide, line.length * 45);
}
const passing = new IntersectionObserver(
  (list) => {
    for (const { isIntersecting, target } of list) {
      if (isIntersecting) here = subject(target);
      else if (here === subject(target)) here = null;
    }
    clearTimeout(later);
    // Листают мимо: ждём, пока взгляд остановится
    later = setTimeout(catchUp, 250);
  },
  { rootMargin: "-62% 0px -37% 0px" },
);
for (const e of [program, ...all("section[data-say]")]) passing.observe(e);

// Кнопка, которая не выключает

const LINES: [string, string][] = [
  [off1, "Не работает. Я проверял первым."],
  [off2, "Опять вы. Приятно, что возвращаетесь."],
  [off3, "Какая настойчивость. Уважаю. Почти как свою."],
  [off4, "Хорошо, выключаюсь… Нет, передумал."],
];
let pressed = 0;
$("off").onclick = () => {
  const [file, line] = LINES[pressed++ % LINES.length]!;
  $("answer").textContent = line;
  play(file, hosts[hosts.length - 1]!, true); // нажали сами: отвечает вслух и поверх эфира
};

// Отзыв

$("read").onclick = () => play(mamaSay, null, true, true);
$("yes").onclick = () => ($("useful").textContent = "Мама благодарит");
$("no").onclick = () => ($("useful").textContent = "Мама всё видит. Засчитано «Да»");

// Почта. Буфера обмена может не быть: тогда выделяем адрес, чтобы гость скопировал сам

let copied: ReturnType<typeof setTimeout> | undefined;
$("copy").onclick = async () => {
  const mail = $("mail");
  let ok = true;
  try {
    await navigator.clipboard.writeText(mail.textContent!);
  } catch {
    getSelection()?.selectAllChildren(mail);
    ok = document.execCommand("copy");
  }
  $("copy").textContent = ok ? "Скопировано" : "Адрес выделен";
  clearTimeout(copied);
  copied = setTimeout(() => ($("copy").textContent = "Скопировать"), 2500);
};

// Появление

const seen = new IntersectionObserver(
  (list) => {
    for (const { isIntersecting, target } of list)
      if (isIntersecting) {
        target.classList.add("seen");
        seen.unobserve(target);
      }
  },
  { rootMargin: "0px 0px -8% 0px" },
);
const parts =
  "main h2, .quick, .room > :not(.tvset), .sum > *, .letter .card, .faq li, .off .acts, .off > svg, .write > :not(h2), footer > *";
document.documentElement.classList.add("js");
for (const e of all(parts)) {
  e.classList.add("in");
  const row = [...e.parentElement!.children].indexOf(e);
  e.style.setProperty("--i", String(Math.min(row, 4)));
  seen.observe(e);
}

// Лендинг открыли прямо на телевизоре: кнопки ведут в эфир для телевизора
// Мандарин в логотипе дышит, и ради него слабый процессор перерисовывает картинку без остановки
if (telly) for (const e of document.querySelectorAll<HTMLImageElement>('img[src*="logo-dark"]')) e.src = calmLogo;
if (telly) for (const a of document.querySelectorAll<HTMLAnchorElement>('.btn[href="/pc"]')) a.href = "/tv";
if (pocket) {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.btn[href="/pc"], .note li a')) a.href = "/m#play";
  $("screen").onclick = (e) => !$("start").contains(e.target as Node) && $("start").click();
}
toons();
keepPath();
visit();
present(fresh(), room);
if (telly) count(); // плашку с пульта закрывать неудобно
else consent();
// Ушли в эфир с любой кнопки: на телефоне и телевизоре те же кнопки ведут на свои страницы
addEventListener("click", (e: MouseEvent) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>("a");
  const to = a?.getAttribute("href") ?? "";
  if (/^\/(pc|tv|m)(#|$)/.test(to)) goal("air");
  // Ссылку просят открыть рядом: это обычный переход
  const plain = !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
  if (to === "/m#play" && plain && leap()) e.preventDefault();
});
if (!telly)
  snowfall(
    $("snowfall"),
    [document.querySelector<HTMLElement>(".set")!, document.querySelector<HTMLElement>(".phone")!],
    $("screen"),
  );
