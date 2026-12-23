/** Лендинг: живая проба из настоящих телевизора и пульта, Аркадий с репликами. */
import off1 from "./hello/off1.mp3";
import off2 from "./hello/off2.mp3";
import off3 from "./hello/off3.mp3";
import off4 from "./hello/off4.mp3";
import helloSay from "./hello/say-hello.mp3";
import musicSay from "./hello/say-music.mp3";
import battleSay from "./hello/say-battle.mp3";
import restSay from "./hello/say-rest.mp3";
import guessSay from "./hello/say-guess.mp3";
import askSay from "./hello/say-ask.mp3";
import momentSay from "./hello/say-moment.mp3";
import quietSay from "./hello/say-quiet.mp3";
import howSay from "./hello/say-how.mp3";
import mamaSay from "./hello/say-mama.mp3";
import priceSay from "./hello/say-price.mp3";
import faqSay from "./hello/say-faq.mp3";
import { arrows, telly } from "./arrows.ts";
import { came } from "./beat.ts";
import { consent, goal } from "./consent.ts";
import { $, all } from "./dom.ts";
import { drum } from "./drum.ts";
import { LEGENDS } from "./legend.ts";
import { snowfall } from "./snowfall.ts";
import { toons } from "./toons.ts";

const hosts = all(".host");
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

// Голос. Браузер разрешает звук только после нажатия, поэтому сначала кнопка

const SAY: Record<string, string> = {
  hello: helloSay,
  music: musicSay,
  battle: battleSay,
  rest: restSay,
  guess: guessSay,
  ask: askSay,
  moment: momentSay,
  quiet: quietSay,
  how: howSay,
  mama: mamaSay,
  price: priceSay,
  faq: faqSay,
};
const voice = new Audio();
const said = $("said");
/** Общий звук страницы: и Аркадий, и телевизор. Включён сразу, выключают его на пульте */
let on = true;
/** Браузер разрешает звук только после первого нажатия. До него реплики не тратим */
let allowed = false;
/** Что уже прозвучало: при возврате наверх не повторяем */
const heard = new Set<string>();
/** Проба: телевизор и пульт */
let tv: HTMLIFrameElement | null = null;
let phone: HTMLIFrameElement | null = null;
/** Эфир в пробе начался */
let live = false;
/** Телевизор стоит на своём месте в шапке и виден */
let near = true;

/** Аркадий договаривает до конца. Что попросили за это время, ждёт одной последней репликой */
let speaking = false;
let queued: (() => void) | null = null;
/** Тише под реплику и когда телевизор уехал с экрана */
const balance = () => tv?.contentWindow?.postMessage(!on ? 0 : speaking ? 0.03 : near ? 1 : 0.3, location.origin);

function done(more: unknown = true) {
  if (!speaking) return;
  speaking = false;
  said.hidden = true;
  balance();
  const next = queued;
  queued = null;
  if (next) next();
  else if (more) setTimeout(catchUp, 450);
}
function play(file: string, host: Element | null, text = "", start?: () => void) {
  if (speaking) {
    queued = () => play(file, host, text, start);
    return;
  }
  speaking = true;
  start?.();
  voice.src = file;
  said.textContent = text;
  said.hidden = !text;
  voice.onloadedmetadata = () => host && talk(host, voice.duration * 1000);
  voice.onended = voice.onerror = () => done();
  voice.onplaying = () => (allowed = true);
  voice.play().catch((e: Error) => {
    // Браузер ещё не пускает звук: реплика прозвучит после первого нажатия
    if (e.name === "NotAllowedError") [...heard].filter((x) => file === SAY[x]).forEach((x) => heard.delete(x));
    done(e.name !== "NotAllowedError");
  });
  balance();
}
function hush() {
  queued = null;
  voice.pause();
  done();
}
function greet() {
  if (!on || live || speaking || heard.has("hello")) return;
  heard.add("hello");
  play(SAY.hello!, hosts[0]!, "Добрый вечер. Вы пришли посмотреть на меня. Разумное решение.");
}
function setSound(to: boolean) {
  on = to;
  $("sound").ariaPressed = String(on);
  $("sound").querySelector("span")!.textContent = on ? "Звук есть" : "Звук";
  phone?.contentWindow?.postMessage(on, location.origin);
  if (!on) hush();
  balance();
  if (on && near) greet();
  else if (on) catchUp();
}
/** Нажали на включённый звук, пока браузер молчал: гость хочет услышать, а не выключить */
const flip = () => setSound(!on || !(allowed || live));
$("sound").onclick = flip;
// Первое нажатие где угодно на странице разрешает звук
const unlock = (e: Event) => {
  if (allowed || (e.target as Element).closest("#sound, #read, #off, #start, #go")) return;
  if (near) greet();
  else catchUp();
};
addEventListener("click", unlock);
addEventListener("keydown", unlock);

// Живая проба включается сама: у телевизора и пульта общая комната, настоящий пульт гостя она не трогает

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
/** Телевизор уехал вверх, а пульт под рукой: маленький экран едет следом, чтобы видеть, чем управляешь */
let dismissed = false;
function place() {
  const pulled = remote.classList.contains("open");
  const mini = wide.matches ? live && !near && !dismissed : pulled;
  $("screen").classList.toggle("mini", mini);
  // Телевизору тяжело рисовать эфир, которого не видно
  if (telly && tv) tv.style.visibility = near || mini ? "" : "hidden";
}
function wake() {
  if (tv) return;
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const room = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  const pult = frame(`/remote#demo-${room}`, "Пульт");
  tv = frame(`/tv#demo-${room}`, "Телевизор");
  // Пульт пускают только в готовую комнату, а заводит её телевизор
  tv.onload = () => {
    $("start").parentElement!.hidden = true;
    balance();
    setTimeout(() => $("phone").append(pult), 700);
  };
  pult.onload = () => {
    phone = pult;
    phone.contentWindow!.postMessage(on, location.origin);
    reach?.();
    tell();
    setTimeout(() => document.body.classList.add("live"), 500);
  };
  // Картинки остаются снизу, пока страницы грузятся
  $("start").parentElement!.before(tv);
  const fit = () => {
    const { clientWidth: w, clientHeight: h } = $("phone");
    // Сбоку помещаются все кнопки сразу, в шторке кнопки остаются крупными
    const scale = Math.min(1, w / 390, wide.matches ? h / 740 : 1);
    pult.style.cssText = `width:${w / scale}px;height:${h / scale}px;transform:scale(${scale})`;
  };
  new ResizeObserver(fit).observe($("phone"));
}
const turn = drum($("go"));
addEventListener("message", (e) => {
  if (e.origin !== location.origin || !phone || e.source !== phone.contentWindow) return;
  if (e.data === "sound") flip();
  if (e.data === "goes" || e.data === "stands") turn(e.data === "goes");
  if (e.data === "on") {
    live = true;
    dismissed = false;
    balance();
    place();
  }
});
new IntersectionObserver(
  ([e]) => {
    near = e!.intersectionRatio > 0.3;
    if (near) dismissed = false;
    place();
    balance();
  },
  { threshold: [0, 0.3, 0.6] },
).observe(document.querySelector(".hole")!);
$("shut").onclick = () => {
  dismissed = true;
  pull(false);
};
/** Большая кнопка рядом с Аркадием: показываем телевизор и включаем его, дальше ставит на паузу */
$("go").onclick = () => {
  // Эфир уже начат: теперь это пауза, и страница никуда не едет
  if (live) return phone?.contentWindow?.postMessage("play", location.origin);
  $("stage").scrollIntoView({ behavior: "smooth", block: "center" });
  $("start").click();
};
$("start").onclick = () => {
  goal("start");
  wake();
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
  remote.classList.toggle("open", open);
  remote.style.transform = "";
  $("pull").ariaExpanded = String(open);
  $("pull").querySelector("span")!.textContent = open ? "Убрать пульт" : (LEGENDS[topic]?.how ?? "Достать пульт");
  place();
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
$("pull").onclick = () => pull(!remote.classList.contains("open"));

// Подсказка на пульте: что нажать, чтобы попробовать то, о чём сейчас читают

let topic = "";
const tell = () => phone?.contentWindow?.postMessage(topic, location.origin);
const topics = new IntersectionObserver(
  (list) => {
    const seen = list.find((x) => x.isIntersecting)?.target as HTMLElement | undefined;
    if (!seen) return;
    topic = LEGENDS[seen.dataset.say ?? ""] ? seen.dataset.say! : "";
    tell();
    if (!remote.classList.contains("open"))
      $("pull").querySelector("span")!.textContent = LEGENDS[topic]?.how ?? "Достать пульт";
  },
  { rootMargin: "-50% 0px -49% 0px" },
);
for (const e of all("article, main > section:not(.program)")) topics.observe(e);

// Программа: реплика по тому, что сейчас на экране. Пролистали быстро: пропущенное не догоняет

const bubble = $("bubble");
let here: HTMLElement | null = null;
/** Аркадий в телевизоре сейчас говорит: вдвоём не разговариваем */
const airing = () => on && live && !!tv?.contentDocument?.querySelector("#tv.talk");
let later: ReturnType<typeof setTimeout> | undefined;
function catchUp() {
  clearTimeout(later);
  if (!here || speaking) return;
  const { line, say } = here.dataset as { line: string; say: string };
  const host = here.tagName === "ARTICLE" ? hosts[0]! : null;
  const show = () => {
    if (!host || bubble.textContent === line) return;
    bubble.textContent = line;
    bubble.animate(
      [
        { opacity: 0, transform: "translateY(10px)" },
        { opacity: 1, transform: "none" },
      ],
      260,
    );
    if (!on) talk(host, line.length * 45);
  };
  if (!on || heard.has(say)) return show();
  if (airing()) {
    later = setTimeout(catchUp, 700);
    return;
  }
  heard.add(say);
  play(SAY[say]!, host, host ? "" : line, show);
}
const passing = new IntersectionObserver(
  (list) => {
    for (const { isIntersecting, target } of list) {
      if (isIntersecting) here = target as HTMLElement;
      else if (here === target) here = null;
    }
    clearTimeout(later);
    // Листают мимо: ждём, пока взгляд остановится
    later = setTimeout(catchUp, 250);
  },
  { rootMargin: "-62% 0px -37% 0px" },
);
for (const a of all("[data-say]")) passing.observe(a);

// Кнопка, которая не выключает

const LINES: [string, string][] = [
  [off1, "Не работает. Я проверял первым."],
  [off2, "Опять вы. Приятно, что возвращаетесь."],
  [off3, "Какая настойчивость. Уважаю. Почти как свою."],
  [off4, "Хорошо, выключаюсь… Нет, передумал."],
];
let pressed = 0;
$("off").onclick = () => {
  if (speaking) $("answer").textContent = "Дайте договорить.";
  play(LINES[pressed % LINES.length]![0], hosts[hosts.length - 1]!, "", () => {
    $("answer").textContent = LINES[pressed++ % LINES.length]![1];
  });
};

// Отзыв

$("read").onclick = () => play(SAY.mama!, null);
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
  ".lead > *,  main h2, article time, article > div, article > :nth-child(3), .how p, .slip, .sum > *, .letter .card, dl > div, .faq li, .off .acts, .off > svg, .write > :not(h2), footer > *";
document.documentElement.classList.add("js");
for (const e of all(parts)) {
  e.classList.add("in");
  const row = [...e.parentElement!.children].indexOf(e);
  e.style.setProperty("--i", String(Math.min(row, 4)));
  seen.observe(e);
}

// Лендинг открыли прямо на телевизоре: кнопки ведут в эфир для телевизора
if (telly) for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href="/pc"]')) a.href = "/tv";
/** Телефон в руках: выбор «здесь» или «на телевизоре» вместо страниц для большого экрана. То же условие в hello.css */
const pocket = matchMedia("(max-width: 760px), (pointer: coarse) and (max-height: 500px)");
if (!telly && pocket.matches) {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href="/pc"]')) {
    a.href = "/m";
    if (a.closest(".ways")) a.textContent = "На телефоне";
  }
  const tv = document.querySelector<HTMLAnchorElement>('.ways a[href="/tv"]')!;
  tv.href = "#how";
  tv.textContent = "На ТВ";
}
toons();
came();
if (!telly) consent();
// Ушли в эфир с любой кнопки: на телефоне и телевизоре те же кнопки ведут на свои страницы
addEventListener("click", (e) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>("a");
  if (a && ["/pc", "/tv", "/m"].includes(a.getAttribute("href")!)) goal("air");
});
if (!telly)
  snowfall(
    $("snowfall"),
    [document.querySelector<HTMLElement>(".set")!, document.querySelector<HTMLElement>(".phone")!],
    $("screen"),
  );
