import { reloadRoom, save, stored, takeRoom } from "./storage.ts";
import qrcode from "qrcode-generator";
import { isAd } from "../ad.ts";
import { potterQuestion } from "./air/potter.ts";
import { makeBubble } from "./bubble.ts";
import { telly } from "./arrows.ts";
import { CHANNELS } from "./channels.ts";
import { intro } from "./intro.ts";
import { EMBLEMS } from "./rubrics.ts";
import { gameTurn, OWN_MAX, OWN_MIN, type Entry, type Game, type Media, type Progress, type View } from "../shared.ts";
import { ending, stopped, voicing } from "./aloud.ts";
import { address, bequeath, carry, claim, closeStock, enough, forget, guide, headed, heads, inherit } from "./ahead.ts";
import { bent, detour, karaoke, leave, nearest, note, reach, ready, rush, stock, stocked } from "./ahead.ts";
import { voiceAt, weigh, yieldTo } from "./ahead.ts";
import { PANEL, TILES, tileKey } from "../tiles.ts";
import { countdown, drawClock } from "./clock.ts";
import { drawDial } from "./dial.ts";
import { $, all, icon } from "./dom.ts";
import { eager } from "./early.ts";
import { drawKaraoke, setLines } from "./karaoke.ts";
import { fails, send } from "./fail.ts";
import { headsOn, mine as edition, pulse, queue, renew, stale, welcome, woke } from "./fresh.ts";
import { makeGap } from "./gap.ts";
import { lead } from "./heads.ts";
import { giveUp, sing, wait } from "./heir.ts";
import { heir, home, pathname, tell as inform } from "./home.ts";
import { metrika, visit, watching } from "./visit.ts";
import { lazy } from "./lazy.ts";
import type { Lock } from "./lock.ts";
import { live } from "./live.ts";
import { makeEve } from "./parts/midnight-tv.ts";
import { makeMoment } from "./parts/moment-tv.ts";
import { pieceAt, reading } from "./pieces.ts";
import { makeMixed, type Speech } from "./mixed.ts";
import { holder, makeMonitor } from "./monitor.ts";
import { makePrelude } from "./prelude.ts";
import { makeRest } from "./rest.ts";
import { makeFlakes } from "./snow.ts";
import type { Solo } from "./solo.ts";
import { callPhone, door, follow as followSong, wanted as songAsked } from "./song-link.ts";
import { closeSound, effect, openSources, sound, source } from "./sound.ts";
import carrier from "./stock.ts?worker&url";
import { makeSwap } from "./swap.ts";
import { pin, unpin } from "./pins.ts";
import { lift, players, role, seat, tie, unload } from "./players.ts";
import { quiet } from "./ripe.ts";
import { able, brief, cause, empty, makeDetour, makeNudge, makeStill, tell, WAITS } from "./stall.ts";
import { byAddress, makeTape } from "./tape.ts";
import { linked, unheard } from "./time.ts";
import { local, setZone, zone } from "./zone.ts";
import { COUNTRIES, DEFAULT, NAMES } from "../server/parts/midnight-plan.ts";

fails();
visit();
const tv = $("tv");
const video = role("video", () => $<HTMLVideoElement>("v"));
const weak = $("weak");
/** Чем сейчас звучит песня. Обычно это клип, а у телефона с погасшим экраном одна его звуковая дорожка: см. listen() */
let player: HTMLMediaElement = video;
let S: View | null = null;
/** Номер запуска песни, которая сейчас загружена */
let loaded = 0;
/** Что стоит в видео: песня эфира или отрывок из игры */
let cue = "";
/** Идёт заставка, музыка ждёт */
let ident = false;
const IDENT = 3800;
/** Опенинг стоит в том же видео, что и клипы: на слабом телевизоре второго декодера нет.
 *  armed: загружен и ждёт начала вечера, on: идёт */
let opening: "" | "armed" | "on" = "";
/** Опенинг не открылся, больше не пробуем. То же, если здесь его уже видели */
let spoiled = false;
/** Кино идёт в уже начатом вечере, слов Аркадия после него может и не быть */
let joined = false;
/** Когда началась песня на соседнем экране: он сообщает о ней, пока у нас ещё кино */
let beside = 0;
/** Телефон открыл вечер, который стоит на паузе: кино начнётся вместе с ним */
let later = false;
/** Что Аркадий скажет, когда опенинг доедет до студии и за спиной пойдёт клип */
let entrance: (() => void) | null = null;
/** За сколько секунд до конца песни вступает Аркадий */
const EARLY = 8;
/** Когда в последний раз сообщали серверу, что песня кончается */
let warned = 0;
/** Браузер не даёт включить звук без нажатия */
let blocked = false;
/** Песни и отрывки, которые подряд не открылись. Тот же клип со второй попытки считаем один раз, забываем, когда какой-нибудь пойдёт */
const refusals = new Set<string>();
let tillUntil = 0;

/** Комната этого телевизора. Кто знает её код, тот и держит пульт. */
/** Проба на лендинге получает готовый код и настоящую комнату гостя не трогает */
const demo = /^#demo-([\w-]{16})$/.exec(location.hash)?.[1];
/** Что разворачиваем во весь экран: страницу, а у пробы телевизор лендинга вокруг неё */
const whole = (demo && parent.document.getElementById("screen")) || home.document.documentElement;
const filled = () => !!whole.ownerDocument.fullscreenElement;
/** Эфир прямо на телефоне: страница встроена в пульт, всё мобильное лежит в solo.ts */
const inPhone = /^#solo-([\w-]{16})$/.exec(location.hash)?.[1];
let phone: Solo | undefined;
/** Карточка плеера на экране блокировки */
let drawLock: Lock | undefined;
/** Адрес с «?new» начинает вечер с чистого листа */
const anew = location.search === "?new";
const previous = anew && !demo && !inPhone ? stored("room") : null;
if (anew) history.replaceState(null, "", location.pathname);
else spoiled = !!heir || !!stored("opener"); // кино показываем один раз на браузер, дальше сразу песня
/** Пришли по ссылке на песню: ждём нажатия и начинаем прямо с неё, без кино и заставки */
let invited = heir || demo || inPhone ? null : songAsked();
let room = heir ?? demo ?? inPhone ?? (anew ? "" : (takeRoom("room") ?? stored("room") ?? ""));
/** Здесь уже был эфир, но дома ли это, мы не знаем: просим код */
let seen = false;
if (!/^[\w-]{16}$/.test(room)) {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  room = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  save("room", room);
  if (!anew)
    fetch("/evening")
      .then((r) => r.json())
      .then((x: { room: string | null; seen: boolean }) => {
        if (x.room) return moveTo(x.room);
        seen = x.seen;
        if (S) show(S);
      })
      .catch(() => {});
}
/** Продолжаем другой вечер */
function moveTo(id: string) {
  reloadRoom("room", id);
}
/** Код вечера и пароль набирают цифрами на пульте телевизора или клавиатуре: шесть и четыре */
let typed = "";
/** Ответ Аркадия стоит на доске, пока не начнут набирать снова */
let refusal = "";
function type(digit: string) {
  typed += digit;
  refusal = "";
  drawTyped();
  if (typed.length < 10) return;
  padAt = 0;
  const [code, pin] = [typed.slice(0, 6), typed.slice(6)];
  fetch("/evening", { method: "POST", body: JSON.stringify({ code, pin, me: room }) })
    .then((r) => r.json())
    .then((x: Entry) => {
      if (x.room) return moveTo(x.room);
      typed = "";
      refusal = x.say || "Не подошло";
      drawTyped();
      if (!x.voice) return;
      voice.src = voiceAt(x.voice);
      voice.volume = voiceVolume();
      voice.play().catch(() => {});
    })
    .catch(() => {
      typed = "";
      refusal = "Нет связи, попробуйте ещё раз";
      drawTyped();
    });
}
/** Кнопки для набора: на многих пультах телевизора цифр нет, их выбирают стрелками */
const PAD = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "⌫", "Закрыть"];
const ROW = 6;
let padAt = 0;
const padOpen = () => $("pad").classList.contains("on");
function openPad(on: boolean) {
  typed = refusal = "";
  padAt = 0;
  $("pad").classList.toggle("on", on);
  if (!on) return;
  drawTyped();
  eager(); // дальше ОК это цифра, а не «начать вечер»
}
let idlePad: ReturnType<typeof setTimeout> | undefined;
/** Открыли случайно и забыли: посреди эфира доска прячется сама, с телефона её не закрыть */
const forgetPad = () => {
  clearTimeout(idlePad);
  idlePad = setTimeout(() => S && S.on && openPad(false), 60_000);
};
function drawTyped() {
  forgetPad();
  const dots = (from: number, n: number) => `${typed.slice(from, from + n)}${"·".repeat(n)}`.slice(0, n);
  write(child("slots", 0), `${dots(0, 3)} ${dots(3, 3)}`);
  write(child("slots", 1), `пароль ${dots(6, 4)}`);
  write($("refusal"), refusal);
  [...$("keys").children].forEach((e, i) => e.classList.toggle("on", i === padAt));
}
function pressPad(i: number) {
  padAt = i;
  const key = PAD[i]!;
  if (key === "Закрыть") return openPad(false);
  if (key !== "⌫") return typed.length < 10 ? type(key) : undefined;
  typed = typed.slice(0, -1);
  drawTyped();
}
/** Пока открыт набор кода, пульт телевизора управляет только им */
function padKey(key: string) {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -ROW, ArrowDown: ROW }[key];
  if (step) {
    const to = padAt + step;
    const flat = Math.abs(step) === 1;
    if (to >= 0 && to < PAD.length && (!flat || Math.floor(to / ROW) === Math.floor(padAt / ROW))) padAt = to;
    drawTyped();
  } else if (/^\d$/.test(key)) pressPad(PAD.indexOf(key));
  else if (key === "Enter") pressPad(padAt);
  else if (key === "Escape" || (key === "Backspace" && !typed)) openPad(false);
  else if (key === "Backspace") pressPad(PAD.indexOf("⌫"));
}
PAD.forEach((x, i) => {
  const b = document.createElement("button");
  b.type = "button";
  b.tabIndex = -1;
  b.textContent = x;
  b.onclick = (e) => {
    e.stopPropagation();
    pressPad(i);
  };
  $("keys").append(b);
});
$("enter").onclick = (e) => {
  e.stopPropagation();
  openPad(true);
};

/** Комнат слишком много. Сервер сам пустит, когда кто-нибудь уйдёт */
function full() {
  if (inPhone) return parent.postMessage("full", location.origin);
  if (demo) parent.postMessage("full", location.origin);
  closeDoor();
  tv.classList.add("idle");
  $("board").classList.add("on");
  $("hello").classList.add("on", "ready", "full");
  const [title, text] = child("hello", 1).children as unknown as HTMLElement[];
  title!.textContent = "Студия полна";
  text!.textContent = demo
    ? "Гостей много, проба подождёт. Откройте эфир на телевизоре: для вечеров места больше"
    : "Гостей сегодня больше, чем стульев. Не уходите: место освободится, и эфир начнётся сам";
}

/** Код в углу: зовёт телефон, когда эфир начался по ссылке */
let call: HTMLElement | null = null;
function hideCall() {
  if (call) call.remove();
  call = null;
}
let holdDoor: (m: View) => void = () => {};

/** Место кнопки «На весь экран» в меню, она третья под плитками */
const WIDE = TILES.length + 2;
/** Служебные кнопки сохранили номера. Для широкой строки запоминаем, из какого столбца пришли. */
const COLLECT = TILES.length + 3;

const bubble = makeBubble();
let reconnected = false;
const post = live(
  () =>
    `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/live?as=tv&room=${room}&zone=${zone}&clock=${Date.now()}&sms&frames&collect&ads&potter=2${demo ? "&demo&told" : ""}${inPhone ? "&via=m" : ""}&screen=${players.screen}&mark=${edition}${sized() ? `&full=${filled() ? 1 : 0}` : ""}${previous && /^[\w-]{16}$/.test(previous) ? "&previous=" + previous : ""}`,
  (m) => {
    if (m.type === "move") {
      if (!inPhone && !demo) moveTo(m.room); // на телефоне страницу перезагрузит сам пульт
    } else if (m.type === "progress") (swap.passing ? keepUp : follow)(m);
    else if (m.type === "sms") bubble.news(m);
    else if (m.type === "mine") bubble.mine(m.id);
    else if (m.type === "full") full();
    else if (m.type === "state" && !behind(m)) take(m);
  },
  () => {
    told = 0; // после обрыва сервер о нас ничего не помнит: расскажем сразу, как вернёмся
    owed = true;
    begged = false;
    reconnected = true;
    if (S) S.weak = undefined; // убрать подсказку сервер уже не сможет
    others = null; // снова без связи: возвращаться пока не к кому
    if (heir) giveUp("lost the link"); // у прежней страницы связь своя, и пульт её видит
  },
  0,
  !heir,
);
/** Часы страницы. В рамке, которая ждёт своей очереди, они стоят. Стоят и у прежней, пока плееры не у неё */
const clocks: (() => void)[] = [];
const beats: ReturnType<typeof setInterval>[] = [];
function every(work: () => void, ms: number) {
  const start = () => void beats.push(setInterval(() => swap.passing || work(), ms));
  if (heir) clocks.push(start);
  else start();
}
/** Эфир у этой страницы */
let onAir = () => {};
const aired = heir ? new Promise<void>((ok) => (onAir = ok)) : undefined;
/** Где вечер, пока эфир отдаём новой странице. at: когда мы это узнали */
let missed: { view: View; at: number } | null = null;
const miss = (view: View) => void (missed = { view, at: Date.now() });
function keepUp({ n, pos, dur }: Progress) {
  if (missed && missed.view.n === n) miss({ ...missed.view, pos, dur });
}
/** Песню из ссылки уже попросили у сервера */
let begged = false;
let closeDoor = () => {};
/** Последнее, что сказал сервер, пока экран закрыт кнопкой «Играть» */
let behindDoor: View | null = null;
if (invited) {
  let sent = 0;
  const beg = () => {
    if (!invited || begged) return;
    begged = post({ do: { a: "song", x: invited.clip } });
    sent = Date.now();
  };
  let pressed = false;
  const shut = door(invited, () => {
    pressed = true;
    openSources(true);
    save("opener", "1"); // обновит страницу посреди песни, и кино его тоже не ждёт
    spoiled = true;
    if (behindDoor) beg();
    // Просьба дошла, а сервер включил не то, например в эфире полночь: показываем что есть.
    // Пропала связь: ждём её и просим снова, это делает holdDoor
    const late = setInterval(() => {
      if (!invited) return clearInterval(late);
      if (begged && Date.now() - sent > 6000 && post.heard() > sent + 1000) enterDoor(behindDoor!);
    }, 1000);
  });
  closeDoor = () => {
    invited = null;
    shut();
  };
  const enterDoor = (m: View) => {
    closeDoor();
    if (pc && m.on && !m.remotes) call = callPhone();
    if (call) setTimeout(hideCall, 25_000);
    take(m);
  };
  holdDoor = (m) => {
    behindDoor = m;
    if (pressed && m.on && m.mode === "clip" && !m.paused && m.song.clip === invited!.clip) return enterDoor(m);
    if (pressed) beg();
  };
}
function take(m: View) {
  if (swap.passing) return miss(m);
  if (invited) return holdDoor(m);
  moved = false;
  // Пока Wi-Fi возвращался, запись на этом экране могла продолжать играть.
  if (reconnected && reaction === m.sayn && m.say && !m.paused) post({ reaction, speaking: true });
  // Пока связи не было, реплику сняли, а он ещё говорит
  if (reconnected && !m.say && aside && spoken && !voice.paused) torn("link");
  reconnected = false;
  $("hello").classList.remove("full");
  if (demo) parent.postMessage("open", location.origin);
  show(m);
  said(); // договорил, пока связи не было: сервер об этом не слышал
  phone?.show(m);
  drawLock?.();
  if (eager() && !m.on) {
    okAt = 0; // это то самое нажатие, а не второе следом
    document.body.click();
  }
  if (!heir || here) return;
  if (!welcome() && giveUp("not wanted any more")) return; // пока подключались, повернули рубильник или обновили сервер
  second(); // часы и отсчёт рисуем до того, как нас покажут
  here = true;
  inform(home, "here");
}
/** Новая страница подключилась и сказала об этом. Что песня пошла, говорит только после: settle() */
let here = false;
/** Выключатель просит, чего от него хотят, а не «переключи»: два опоздавших нажатия друг друга не отменят */
const wish = (a: string) => {
  if (!S) return;
  if (a === "play") return S.paused ? 1 : 0;
  // Во время песни ОК это пауза. Но что на экране, решает сервер: вдруг там уже меню, тогда он на это не смотрит
  if (a === "ok" && isPlayer()) return 0;
  if (a === "mute" || a === "kar" || a === "sms" || a === "qr" || a === "talks") return S[a] ? 0 : 1;
};
/** n: какую песню видел человек, когда нажал. Пока нажатие шло, она сменилась: сервер его отбросит */
const act = (
  a: string,
  x: string | number | undefined = wish(a),
  n = S && /^(next|prev|seek)$/.test(a) ? S.n : undefined,
) => {
  // Ответа ещё нет. ОК помнит early.ts: дошло бы дважды, и вечер встал бы на паузу. А стрелка включила бы его сразу в меню
  if (!S && parent === window) return;
  if (a === "back" || !isPlayer()) moved = true;
  gap.press(a, isPlayer(), !!S && S.intro);
  post({ do: { a, x, n, turn: gameTurn(a, S) } });
};
/** Нажатие, которое меняет экран, ещё в пути: S пока о прежнем, и решать по нему, что значит следующая кнопка, нельзя */
let moved = false;
/** На компьютере под рукой клавиатура, у телевизора её нет: буквы не подсказываем */
const pc = pathname() === "/pc";
/** Safari на iPad и iPhone, там он внутри любого браузера. Видео, которое пошло со звуком, ставит чужой звук на паузу, а немое
 *  не трогает. iPad называет себя Маком, но у Мака нет сенсорного экрана */
const jealous = /^Apple/.test(navigator.vendor) && navigator.maxTouchPoints > 1;
/** Поэтому под Аркадием клип там молчит совсем: новая песня вступает посреди перебивки и обрывала его на полуслове */
const hushed = () => jealous && ducked && !uttered && !opening && !eve.scene && player === video;
/** Тише этого клип под голосом уже не слышно: можно глушить, и щелчка не будет */
const FAINT = 0.02;
/** iPhone громкость странице не даёт: новое значение видно сразу, а отменяется отдельной задачей. Плавно там не выйдет */
let locked = false;
if (jealous) {
  const probe = document.createElement("video");
  probe.volume = 0.5;
  setTimeout(() => (locked = probe.volume !== 0.5), 100);
}
if (demo) {
  // Большой экран и пульт у пробы свои, кнопки лендинга
  $("full").style.display = $("again2").style.display = "none";
  $("ways").remove();
  $("enter").remove();
  $("code").querySelector("small")!.remove(); // другой вечер откроют на своём телевизоре
} else {
  for (const a of all("#ways a")) {
    a.classList.toggle("on", a.getAttribute("href") === pathname());
    if (heir) a.setAttribute("target", "_top"); // уходят со всей страницы, а не внутри рамки
  }
}
if (!pc)
  for (const b of all("#big, #again, #again2, #full"))
    b.lastChild!.textContent = b.lastChild!.textContent!.replace(/ \(.\)$/, "");
const child = (id: string, k: number) => $(id).children[k] as HTMLElement;
/** Меняет текст, только если он другой: лишняя запись заставляет браузер перерисовывать. */
function write(e: Element, text: string) {
  if (e.textContent !== text) e.textContent = text;
}

/** Одного ОК мало: часть браузеров отдаёт его странице, только когда стрелкой позвали курсор */
const ASK_SOUND = pc
  ? "Нажмите на экран, чтобы включить звук"
  : "Чтобы включить звук, нажмите на пульте телевизора стрелку, потом ОК";
const ASK_TAP = "Нажмите на телевизор, чтобы включить звук";
function warn(text = "", button = "") {
  $("warn").textContent = text;
  $("warn").classList.toggle("on", !!text);
  if (!button) return;
  const b = document.createElement("button");
  b.type = "button";
  b.tabIndex = -1;
  b.textContent = button;
  $("warn").append(b); // нажатие ловит onclick всей страницы
}

// Плеер

/** Громкость эфира на лендинге: 0, пока страница вслух читает отзыв */
let far = 1;
if (demo)
  onmessage = (e) => {
    if (e.origin !== location.origin || typeof e.data !== "number") return;
    far = e.data;
    voice.volume = voiceVolume();
  };
const master = () =>
  far * (!S || S.mute || S.mode === "tv" ? 0 : (S.vol / 100) ** 1.6 * (S.mode === "rest" ? 0.45 : 1));
/** Урок «Как это работает»: вместо песни идёт немой мультик */
const lesson = () => !!S && S.mode === "story" && !!S.story && S.story.name === "guide";
const piece = (): Media | null => {
  if (!S) return null;
  if (eve.scene) return eve.piece();
  const toon = lesson() && S.story!.slide && S.story!.slide.toon;
  if (toon) return { clip: `toon.${toon}`, at: 0, gain: 1, mute: true };
  return S.mode === "game" && S.game ? S.game.media : null;
};
/** В уроке без мультика эфир молчит. В играх и передачах песня тихо идёт на мониторе за спиной Аркадия */
const silence = () => !!S && !eve.scene && !piece() && lesson();
const target = () => {
  if (opening) return master();
  if (leaving) return Math.min(0.01, master());
  if (moment.on) return Math.min(0.01, master());
  const p = piece();
  if (eve.scene) return p ? loud() * p.gain : Math.min(0.01, loud());
  if (p) return master() * p.gain * (ducked ? 0.2 : 1);
  // Конец песни уводим за три секунды
  const left = loaded > 0 ? player.duration - player.currentTime : 9;
  const tail = left < 3 ? Math.max(0.03, left / 3) : 1;
  return (
    tail * master() * (S?.song.gain ?? 1) * (S?.mode === "story" || S?.mode === "game" ? 0.3 : 1) * (ducked ? 0.2 : 1)
  );
};
/** Записи Аркадия и песни выровнены до −16 LUFS, но голос плотнее и на слух громче: держим его на 2 дБ ниже песни.
 *  Голос одноканальный. Firefox раскладывает его на две колонки поровну, остальные играют в каждой целиком, это +3 дБ */
const SOFT = "getAutoplayPolicy" in navigator ? 0.8 : 0.56;
const voiceVolume = () => far * (!S || S.mute ? 0 : (S.vol / 100) ** 1.6 * SOFT);

const moment = makeMoment(tv, { music: master, voice: voiceVolume });
/** В полночь громкость та, что на пульте, где бы мы ни были до неё */
const loud = () => (!S || S.mute ? 0 : far * (S.vol / 100) ** 1.6);
const eve = makeEve(tv, {
  video,
  music: loud,
  voice: () => voiceVolume(),
  calm: () => video.paused || video.readyState > 3,
  taken: () => moment.on,
  changed: () => {
    gentleUntil = Date.now() + 4000;
    if (S) show(S);
  },
  subtitle,
  leave: () => act("eve", "off"),
  hud: (text) => hud(text, 3000),
});

function finish() {
  if (opening) return closeOpener();
  if (loaded <= 0) return;
  const n = loaded;
  // Песня кончилась посреди ответа: даём Аркадию договорить. Перебивка идёт прямо поверх новой песни, но не на iPad и
  // iPhone: там клип, который вступает под голосом, громко щёлкает, даже немой. Пока ждём, песню могут перемотать назад
  // или поставить вечер на паузу: тогда она ещё не кончилась
  const holds = jealous && !eve.scene && (S!.paused || (announcing && !uttered));
  if (holds || (aside && !announcing)) {
    const over = () => loaded === n && (!jealous || player.ended || !!player.error);
    return void setTimeout(() => over() && finish(), holds ? 100 : 500);
  }
  if (!post({ tv: { n, ended: true, broken: !!player.error } }) && alone(n)) return;
  setTimeout(() => {
    if (loaded !== n || !(player.ended || player.error)) return;
    // Без связи берём песню из запаса, а его нет: повторяем, пока сервер не ответит
    if (!linked()) return void (alone(n) || finish());
    if (!player.error) return finish();
    // Связь есть, а песня прежняя: её играет другой экран. Всем её не меняем, свой клип пробуем снова
    halt("Клип не открылся");
  }, 2000);
}
/** Что звучало под каждым номером, пока не было связи */
const solo = new Map<number, string>();
/** Связи нет: ставит следующую песню из запаса. */
function alone(n: number) {
  if (!S || S.n !== n || moment.on || eve.scene || !S.next[0]) return false;
  if (player === video && !ready(S.next[0].clip)) return false; // звук легче клипа: пробуем и без запаса
  const [song, ...next] = S.next as [View["song"], ...View["song"][]];
  solo.set(n, S.song.clip).set(n + 1, song.clip);
  // Перебивка идёт поверх новой песни, есть связь или нет
  const talk = aside && announcing ? {} : { say: null, intro: false };
  show({ ...S, n: n + 1, song, next, pos: 0, dur: 0, ...talk });
  return true;
}
/** Где вечер, пока ждём, подтянется ли он к нам */
let others: View | null = null;
/** Связь вернулась, а сервер ещё на песне, которая уже отзвучала: подтягиваем его, эфир не трогаем.
 *  Её ещё играет другой экран: сервер останется с ним, и через пять секунд возвращаемся к ним мы */
function behind(p: View) {
  if (S && p.n < S.n && solo.get(p.n) === p.song.clip) {
    post({ tv: { n: p.n, ended: true, alone: true } });
    if (!others)
      setTimeout(() => {
        const m = others;
        others = null;
        if (!m || m.tvs < 2) return;
        solo.clear();
        take(m);
      }, 5000);
    others = p;
    return true;
  }
  others = null;
  solo.clear();
  return false;
}
/** Догонка соседнего экрана. song: песня и её перемотки с пульта, to и at: куда и когда перемотали в последний раз,
 *  at 0: та догонка уже сорвалась. falls: сколько догонок подряд сорвалось, то есть клип после них снова встал */
let chase = { song: "", to: 0, at: 0, falls: 0 };
/** Клип встал. Меньше чем через полминуты после догонки: сорвалась она, там ещё ничего не скачалось */
function fell() {
  if (!chase.at) return;
  chase.falls = Date.now() - chase.at < 30_000 ? chase.falls + 1 : 0;
  chase.at = 0;
}
/** Второй телевизор в том же вечере держится за первым: большую разницу перематываем, малую догоняем скоростью. */
function follow({ n, pos }: Progress) {
  if (joined && n === S?.n) beside = Date.now() / 1000 - pos;
  if (
    !S ||
    n !== S.n ||
    loaded !== n ||
    player.paused ||
    leaving ||
    fresh ||
    moment.on ||
    eve.scene ||
    piece() ||
    prelude.on()
  )
    return;
  // Клип ждёт данных: перемотка выбросила бы то, что уже скачалось
  if (stands() || player.seeking || player.readyState < 3) return;
  const song = `${n} ${S.seek}`;
  if (chase.song !== song) chase = { song, to: -1, at: 0, falls: 0 };
  const late = pos + 0.05 - player.currentTime;
  const far = Math.abs(late) > 1.5;
  // Две догонки подряд сорвались: до конца песни идём, как можем, со следующей снова вровень
  const own = chase.falls > 1;
  if (far && !own) {
    if (Math.abs(player.currentTime - chase.to) < 0.1) return; // после прошлой догонки ещё не пошёл
    if (chase.at) chase.falls = 0; // прошлая удалась
    player.currentTime = chase.to = pos + 0.3;
    chase.at = Date.now();
  }
  // Следующая сверка через пять секунд, к ней и подойдём вровень
  player.playbackRate = far || own || Math.abs(late) < 0.06 ? 1 : 1 + Math.max(-0.08, Math.min(0.08, late / 5));
}

/** Пауза между клипами */
const gap = makeGap();
/** Считать ли её сейчас */
const place = () =>
  !S || !S.on
    ? "off"
    : opening || ident
      ? "show"
      : moment.on || eve.scene
        ? "away"
        : S.mode !== "clip" || piece()
          ? "left"
          : S.paused || asleep() || (blocked && player.paused)
            ? "hold"
            : "clip";
/** Песня, на которой наш клип встал и ждёт данных из сети. 0: идёт */
let stuck = 0;
/** О какой такой песне уже знает сервер */
let told = 0;
const stands = () => stuck > 0 && stuck === loaded;
/** Сколько секунд клип не двигается. Меньше двух: ещё не остановка */
let standing = 0;
/** Отчёт ждёт, пока клип пойдёт: по месту замершего клипа соседний экран отмотал бы назад */
let owed = false;
const look = makeStill();
/** Сколько секунд клипу с зеркала нечего играть. Больше шести: берём его с главного сервера */
let dry = 0;
let nudge = makeNudge();
let bypass = makeDetour();
/** Клип сейчас забирают в обход */
let around = false;
/** Чем кончился прошлый обход: о том же самом журналу второй раз не говорим */
let outcome = "";
/** С прошлого взгляда приехал кусок клипа */
let fed = false;
/** Клип просили заново, и он ещё не пошёл */
let nudged = false;
/** Журнал берёт с одной страницы пять записей: об этом хватит одной */
let noted = false;
const plays = able(video);
/** Клип эфира сейчас должен идти сам, без кино, полуночи и отрывков. Браузер не дал звук или остановил клип: это не сеть.
 *  Но клип, который не открылся, Chrome останавливает тоже. Клип в запасе сети не ждёт */
const due = () =>
  !!S &&
  S.on &&
  !S.paused &&
  S.mode !== "tv" &&
  loaded === S.n &&
  plays &&
  (!player.paused || !!player.error) &&
  !player.src.startsWith("blob:") &&
  !(player.duration - player.currentTime < 0.5) &&
  !(opening || ident || leaving || moment.on || eve.scene || piece() || prelude.on());
every(() => {
  dry = !player.paused && !player.ended && player.readyState < 3 ? dry + 0.5 : 0;
  if (dry >= 6 && leave(player.src)) reopen(true);
  const must = due();
  const { still, goes } = look(player, must && !document.hidden);
  standing = still;
  if (still >= 2 && !stands()) {
    stuck = loaded;
    fell();
  } else if (stands() && (goes || !must)) stuck = 0; // пошёл, или идти ему уже незачем: поставили на паузу
  const waits = stands() && !document.hidden && !player.error && (player.seeking || empty(player));
  if (goes || !must) nudged = false;
  // Готовый клип важнее повторного запроса: reopen(true) выкинет его из запаса.
  const localClip = waits && player === video && ready(playing);
  if (localClip) resumeFromStock(localClip.url);
  else if (nudge(waits, fed, goes, !player.readyState)) {
    if (!noted) tell(`Clip went silent: net ${player.networkState}, ready ${player.readyState}`);
    nudged = noted = true;
    reopen(player === video, true);
  }
  if (bypass(waits && player === video && !localClip && !around && stocking)) void goAround();
  fed = false;
  if (stands() !== (told > 0 && told === loaded) && report()) told = stuck;
  else if (owed && goes && report()) owed = false;
  // На телефоне об этом говорит пульт под кадром. В меню, играх и пока говорит Аркадий песня всего лишь фон
  const quiet = inPhone || halted || aside || !S || S.mode === "menu" || minor();
  waitLine(still >= 2.5 && !quiet && (blocked || !$("warn").classList.contains("on")));
  drawWeak();
}, 500);
/** Забирает клип, который стоит, по новым связям. Поставит его resumeFromStock(), если он к тому времени не пойдёт сам */
async function goAround() {
  const [was, clip] = [loaded, playing];
  around = true;
  const ok = await detour(clip, () => loaded === was && playing === clip);
  around = false;
  const now = ok ? "arrived" : "no better";
  if (loaded !== was || now === outcome) return;
  outcome = now;
  tell(`Clip took a detour: ${now}`);
}
/** Ставит клип из запаса с того же места */
function resumeFromStock(url: string) {
  const at = player.currentTime;
  player.src = url;
  player.currentTime = at;
  run();
}
every(() => {
  if (!player.paused || stands()) report();
}, 5000);
/** На экране уже о чём-то просят или предупреждают о полуночи */
const asking = () => !!halted || !!all("#warn.on, #eve-notice.on").length;
/** Подсказка о слабой связи. Когда и сколько её показывать, решает сервер (server/weak.ts), другим просьбам она уступает */
function drawWeak() {
  const text = (S && S.weak) || "";
  if (text) write(weak, text);
  weak.classList.toggle("on", !!text && !asking());
}
const LOADING = "Догружаем клип";
/** Строчка живёт полторы секунды, и пока клип стоит, её продлевают. Подсказки стрелок не перебивает */
function waitLine(on: boolean) {
  const { textContent, classList } = $("hud");
  const mine = textContent === LOADING;
  if (on && (mine || !classList.contains("on"))) hud(LOADING, 1500);
  else if (!on && mine && classList.contains("on")) hud("");
}
/** Говорит серверу, где клип и не встал ли он. false: сказать нечего или некому */
function report() {
  const { currentTime: pos, duration } = player;
  if (!S || loaded <= 0 || (!duration && !stands() && told !== loaded)) return false;
  if (standing >= 1 && !stands()) return !(owed = true);
  const where = duration ? { pos, dur: duration } : {};
  // Экран занят другой просьбой: подсказку о слабой связи здесь не увидят, пусть сервер её и не считает
  // Новый запрос сначала ищет прежнее место: если молчит и он, это всё то же ожидание сети
  const dry = stands() && !asking() && (empty(player) || (nudged && player.seeking && !player.error));
  const stop = stands() ? { stuck: true, ...(dry ? { empty: true } : {}) } : {};
  const sent = post({ tv: { n: loaded, ...where, ...stop, ...gap.news() } });
  if (sent) gap.sent();
  return sent;
}
/** Второй плеер в это время молчит, и его события к эфиру не относятся */
function wire(e: HTMLMediaElement) {
  e.onended = () => e === player && finish();
  e.onseeked = () => e === player && report();
  e.onloadedmetadata = () => {
    if (e !== player) return;
    fed = true;
    report();
  };
  e.onplaying = () => e === player && playingNow();
  e.onprogress = () => void (e === player && (fed = true));
  e.onerror = () => e === player && broke();
}
/** Видео стоит на своём месте и слушается нас */
function seated() {
  wire(video);
  // Не ноль: немой клип браузер запускает без спроса, а при первом же звуке молча ставит на паузу
  video.volume = 0.02;
}
/** С какого места клип пошёл после опенинга. Телевизор говорит «играю» на полсекунды раньше первого движения.
 *  Меньше нуля: ещё не говорил */
let stood = -1;
const moving = () => stood >= 0 && player.currentTime !== stood && !player.seeking && player.readyState > 2;
function playingNow() {
  tries = 0;
  refusals.clear();
  resume();
  if (!opening) stood = player.currentTime; // заставку снимет step(), когда клип сдвинется
  if ((opening || ((!demo || jealous) && blocked)) && video.muted) return; // идёт без звука: просьба остаётся на экране
  blocked = false;
  const m = piece();
  if (demo && !jealous && !(m && m.mute)) video.muted = false; // там звук возвращает muffle(): он заметит, если клип встанет
  warn();
}
/** Какой отрывок уже перезапускали после сбоя и с чего сбой начался */
let retried = "";
let began = "";
/** Телевизор не дал декодер: его ещё держит прошлый клип или второе видео. Сам клип цел, и листать песни незачем */
const STARVED = /PIPELINE_ERROR_(INITIALIZATION_FAILED|INVALID_STATE)/;
/** Столько миллисекунд ждём, пока декодер освободится */
const RELEASE = 2500;
/** Какому отрывку такое ожидание уже дали */
let spared = "";
/** Ставит тот же клип заново с того же места. anew: прежний адрес не годится, берём с главного сервера.
 *  spoiled: до декодера дошли испорченные байты. Браузер держит их в памяти и с того же адреса прочтёт их снова,
 *  на сервер даже не заглянет. С новым адресом скачает клип заново */
function reopen(anew = player.src.startsWith("blob:"), spoiled = false) {
  const at = player.currentTime;
  const own = !!S && !!playing && (anew || bent(player.src));
  const src = own ? address(playing) : player.src.replace(/[?&]again=\w+$/, "");
  if (spoiled && !src.startsWith("blob:"))
    player.src = `${src}${src.includes("?") ? "&" : "?"}again=${Date.now().toString(36)}`;
  else if (own) player.src = src;
  else player.load();
  if (own) forget(playing); // только теперь: воркер отпускает клип сразу, а он ещё стоял в плеере
  player.currentTime = at;
  run();
}
function broke() {
  let why = cause(player);
  // Второй плеер на странице это ещё и голос. Мешает ли он песне, скажет журнал
  if (STARVED.test(why) && !voice.paused) why += ", voice on";
  if (opening) {
    // Гость ответа сервера не ждёт: вечер начинается сразу, запись в журнал уходит следом
    void Promise.all([reach("opener"), stocked()]).then(([answer, shelf]) =>
      tell(`opener, ${why}, server ${answer || "silent"}, ${shelf}`),
    );
    return noOpener();
  }
  if (leave(player.src)) return reopen(true);
  const twin = monitor.fail(STARVED.test(why));
  // Декодер слабого телевизора иногда спотыкается: один раз пробуем с того же места. 3: MEDIA_ERR_DECODE
  if (retried !== cue) {
    const was = (retried = cue);
    began = twin ? `${why}, second video` : why;
    const retry = () => cue === was && player.error && reopen(undefined, player.error.code === 3);
    setTimeout(() => void weigh().then(retry), 400);
    return;
  }
  if (eve.scene === "film") return eve.fail();
  if (player !== video) {
    // Клип цел, не дошла только его звуковая дорожка: песню не листаем, ждём хозяина или «играть» на карточке
    halted = "Звук не загрузился";
    return phone?.silent();
  }
  if (spared !== cue && STARVED.test(why)) {
    if (heir && giveUp("clip does not open")) return; // прежняя страница ждать не станет
    const was = (spared = cue);
    const at = video.currentTime;
    unload(video);
    video.currentTime = at; // место помнит само видео: за это время песню могут перемотать или отдать звуковой дорожке
    filmed = ""; // в видео пусто: понадобится раньше срока, откроют и без нас
    const retry = () => {
      if (cue !== was || player !== video || video.getAttribute("src")) return;
      filmed = playing;
      fresh = true;
      reopen(true);
    };
    setTimeout(retry, RELEASE);
    return;
  }
  void refused(why);
}
if (!heir) seated();
/** Не открылся и со второго раза. Виноват сам клип: берём следующий. Нет связи или не идёт третий подряд: дело не в песнях,
 *  очередь не листаем, а ждём */
async function refused(why: string) {
  if (heir && giveUp("clip does not open")) return; // пусть сначала попробует прежняя страница
  const was = cue;
  refusals.add(was); // сразу: пока спрашиваем сервер, песню мог сменить другой экран с той же бедой
  // И клип с первой причиной запоминаем сразу: пока ждём, может упасть и следующая песня.
  // Отрывок в игре и мультик в уроке не песня, хотя файл у них бывает тот же
  const clip = loaded > 0 ? playing : "";
  const sec = Math.floor(player.currentTime);
  const first = began;
  const [answer, shelf] = await Promise.all([reach(playing), stocked(), new Promise((ok) => setTimeout(ok, 1500))]);
  const lost = !answer || answer >= 429;
  // Запас раньше первой причины: длинную строку журнал режет с конца
  tell(`${why}, server ${answer || "silent"}, ${shelf}, first ${first}`, clip, sec);
  if (cue !== was || !player.error) return;
  // На паузе не листаем: с новой песней сервер снял бы с неё весь вечер. Снимут сами, а клип так и не открылся: тогда дальше
  if (S && S.on && S.paused) return halt("Клип не открылся");
  const next = S && S.next[0];
  // Без связи листаем, только если следующий клип уже в запасе
  if (S && S.on && able(video) && (!lost || (next && ready(next.clip))) && refusals.size < 3) return finish();
  halt(lost ? "Клипы не загружаются. Проверьте интернет" : "Браузер не открывает клипы. Обновите страницу");
}
/** Эфир стоит, потому что клипы не открываются: что сказать гостю. Пусто: всё идёт */
let halted = "";
let tries = 0;
let waiting: ReturnType<typeof setTimeout> | undefined;
function resume() {
  clearTimeout(waiting);
  halted = "";
}
/** Песня сейчас тихий фон под игрой или передачей: из-за неё гостей не дёргаем */
const minor = () => !!S && S.on && (S.mode === "game" || S.mode === "story") && !piece();
function halt(why: string) {
  resume();
  if (heir && giveUp("clip does not open")) return;
  halted = able(video) ? why : "Этот браузер не показывает наши клипы. Откройте сайт в Chrome или Safari";
  if (!S || !S.on) return; // вечер не начали: попробуем, когда включат
  if (loaded > 0) post({ tv: { n: loaded, broken: true, ...(stands() ? { stuck: true } : {}) } });
  // На телефоне то же самое говорит кнопка поверх кадра
  if (!inPhone && !eve.scene && !moment.on && !minor() && !S.paused)
    warn(halted, telly ? "ОК: включить снова" : `Включить снова${pc ? " (Enter)" : ""}`);
  waiting = setTimeout(again, WAITS[Math.min(tries++, WAITS.length - 1)]! * 1000);
}
/** Пробует тот же клип ещё раз. sure: нажали кнопку, включили вечер, кончилась игра, вернулась сеть или экран */
function again(sure = false) {
  // На экране ещё «Включить снова», а сам он уже пробует: нажали то, что просили, это не пауза
  const asked = sure && !!$("warn").firstElementChild;
  if (!halted && !asked) return false;
  if (sure) tries = 0;
  if (sure && !inPhone && !blocked) warn(S && S.on && !S.paused && !minor() ? "Включаю…" : "");
  if (halted) {
    resume();
    reopen();
  }
  return true;
}
pin(window, "online", () => again(true));
pin(document, "visibilitychange", () => {
  if (!document.hidden) again(true);
  if (!inPhone && opening === "on") run();
});
/** Конец близко: зовём Аркадия раз в секунду, пока он не заговорит. Реплика могла ещё не дозреть. */
function nearEnd() {
  if (!S || S.mode !== "clip" || eve.scene || aside || leaving || player.paused || S.intro || loaded !== S.n) return;
  if (standing) return; // клип встал у самого конца: позовём, когда пойдёт
  if (swap.soon()) return;
  const left = player.duration - player.currentTime;
  if (!(player.duration > 40) || left > EARLY || left < 2 || Date.now() - warned < 1000) return;
  warned = Date.now();
  post({ tv: { n: loaded, pos: player.currentTime, dur: player.duration, near: true } });
}

/** Стоим, хотя эфир идёт: экран телефона погас, а смотреть надо глазами. Кино ждёт и на обычной паузе */
const asleep = () => !!phone?.idle() || (opening === "on" && (!!S?.paused || (!inPhone && document.hidden)));
function run() {
  if (asleep()) {
    if (opening) prelude.pause();
    else prelude.drop();
    player.pause();
    return drawLock?.(); // таймеры при погасшем экране засыпают
  }
  if (opening) return void (opening === "on" && video.paused && roll()); // он сам себе хозяин
  if (!loaded || prelude.waiting()) return; // ещё последний кадр кино или клип ждёт песню
  if (moment.on) return; // песня стихает и замирает сама, в step()
  if (eve.scene && eve.scene !== "film") return; // и здесь тоже
  if (S?.on && S.mode === "tv" && !S.paused && !player.paused) return; // тоже стихает сама
  if (eve.scene !== "film" && (!S?.on || ident || S.paused || S.mode === "tv" || silence())) return player.pause();
  if (!player.paused || player.ended) return;
  player.play().catch((e: Error) => {
    if (e.name !== "NotAllowedError") return;
    if (player !== video) return phone?.silent(); // экран погас, а звук запустить не дали
    if (heir && giveUp("no sound")) return; // у прежней страницы он был
    blocked = true;
    if (!demo && !inPhone && !video.muted) {
      // Звук ждёт нажатия на телевизоре, а клип и куранты ждать не станут: идут пока без звука
      video.muted = true;
      run();
    }
    if (demo && !video.muted) {
      // На лендинге картинка важнее: идём без звука, пока гость не нажмёт на телевизор
      video.muted = true;
      run();
      return warn(ASK_TAP);
    }
    if (!inPhone) warn(ASK_SOUND);
  });
}

/** Песня уходит: звук и картинка гаснут, новая ещё не поставлена */
let leaving = false;
let adCut = false;
/** Новая песня поставлена, но первого кадра ещё нет */
let fresh = false;
/** Клип, который сейчас стоит в видео */
let playing = "";
/** Из запаса, а если его нет, из сети */
const urlOf = (clip: string) => ready(clip)?.url ?? eve.url(clip) ?? address(clip);
/** far: песню эфира и ролик викторины можно взять и с зеркала. Монитору и записи полуночи оно ни к чему */
function open(clip: string, far = false) {
  resume();
  dry = 0;
  playing = clip;
  if (player === video) filmed = clip;
  yieldTo(clip);
  player.src = player === video ? (far && !ready(clip) ? nearest(clip) : urlOf(clip)) : address(clip, `/tune/${clip}`);
}
/** Клип, который стоит именно в видео */
let filmed = "";
/** Клип песни, которая пока идёт дорожкой: пусть откроется заранее. Погоню за ней ведёт solo.ts.
 *  false: песня уже меняется, открывать прошлую незачем */
function film() {
  if (leaving || loaded !== S?.n) return false;
  if (filmed !== playing || video.error) {
    fresh = true;
    video.src = urlOf((filmed = playing));
  }
  return true;
}
/** Экран телефона погас: видео браузер останавливает, а звук нет. Песня переходит на звуковую дорожку с того же места.
 *  Пусто: обратно на клип. false: сейчас идёт не песня, слушать нечего */
function listen(radio: HTMLMediaElement | null) {
  const to = radio ?? video;
  if (to === player) return true;
  if (radio && (!S?.on || opening || ident || moment.on || eve.scene || piece() || loaded <= 0)) return false;
  resume();
  const was = player;
  const at = was.currentTime;
  if (radio) wire(radio);
  player = to;
  to.volume = was.volume;
  if (radio || filmed !== playing || to.error) {
    fresh = true;
    open(playing);
  }
  // Клип мог сам догнать дорожку: лишняя перемотка снова дала бы тишину. Доиграл раньше неё: без перемотки не пойдёт
  if (radio || to.ended || Math.abs(to.currentTime - at) > 0.3) to.currentTime = at;
  run(); // сначала новый звук, потом тишина в старом: между ними браузер мог бы усыпить страницу
  was.pause();
  return true;
}
/** Экран ещё погашен, а в эфире уже то, на что надо смотреть: телефон ставит вечер на паузу и ждёт хозяина */
function unlisten() {
  if (player === video) return;
  listen(null);
  phone?.silent();
}
const monitor = makeMonitor(video, urlOf);
// Сам он не нужен. Но если вернём прежнюю версию, без этого плеера она у открытых экранов в эфир не попросится (role)
source("monitor");
const prelude = makePrelude(video, source("prelude"), run);
$("clip").insertAdjacentHTML("beforeend", holder("Отрывок на подходе"));
/** Отрывок из вопроса занял главное видео: песня уходит на монитор за Аркадием и идёт там без звука */
function drawMonitor(p: View) {
  // На телефоне стоя отрывок закрывает весь кадр, монитора не видно
  if (p.mode !== "game" || !piece() || (inPhone && innerWidth < 560)) return monitor.leave();
  const live = loaded === p.n && playing === p.song.clip;
  monitor.show(p.song, live ? video.currentTime : p.pos, live);
}
/** Ставит новый клип. Если песню переключили на ходу, сначала даёт ей стихнуть.
 *  turned: одна песня сменила другую, самое время сменить и страницу */
function change(turned = false, withAd = false) {
  adCut = withAd;
  if (opening) return; // песня встанет, когда он кончится
  const now = cue;
  if (!loaded && tv.classList.contains("wait")) {
    // Сначала телевизор должен нарисовать студию. Сменим src сразу — последний кадр кино почернеет на весь экран.
    video.pause();
    const put = () => {
      clearTimeout(timer);
      if (loaded || opening || cue !== now) return;
      void load(S!);
      run();
    };
    const timer = setTimeout(put, 200); // в скрытой вкладке кадров нет
    requestAnimationFrame(() => requestAnimationFrame(put));
    return;
  }
  leaving = loaded > 0 && !piece() && !player.paused && !player.ended && player.volume > 0.03;
  if (!leaving) return void ((turned && swap.pass()) || load(S!));
  // 0,7 с прежняя стихает, а начало новой уже едет
  if (begins && headsOn() && player === video && S!.song.clip !== playing) rush(S!.song.clip);
  setTimeout(() => {
    if (cue !== now) return;
    leaving = false;
    if (turned && swap.pass()) return;
    void load(S!);
    run();
  }, 700);
}

/** Который раз ставим клип */
let loads = 0;
async function load(p: View) {
  const mine = ++loads;
  const m = piece();
  setLines([]);
  player.loop = lesson();
  const dumb = blocked ? !inPhone && (!demo || jealous) : hushed();
  player.muted = (!!m && m.mute) || dumb; // не нулевая громкость: после неё браузер молча ставит на паузу
  if (m) {
    stuck = standing = 0;
    report(); // после отрывка песня продолжится отсюда
    owed = true; // и как только пойдёт, скажем сразу
    loaded = -1;
    open(m.clip, !eve.scene);
    video.currentTime = m.at;
    return;
  }
  loaded = p.n;
  [nudge, bypass] = [makeNudge(), makeDetour()]; // у новой песни сроки с начала
  fresh = true;
  open(p.song.clip, true);
  // Пока шёл отрывок, песня на мониторе ушла вперёд
  const pos = monitor.at(p.song) ?? p.pos;
  const kept = ready(p.song.clip);
  // Песня уже звучит с середины кино: клип продолжит её, а не начнёт заново
  if (prelude.at(p.song.clip) !== null) prelude.open(player, !!kept, telly);
  else if (pos > 3) player.currentTime = pos;
  player.volume = Math.min(player.volume, 0.02);
  gentleUntil = Date.now() + 1500;
  // Ушли в урок и вернулись к той же песне: слова просит уже новый вызов, а опоздавший прежний стёр бы их
  const still = () => mine === loads && loaded === p.n;
  const lines = (kept && kept.lines) || (await karaoke(p.song, still));
  if (still()) setLines(lines);
}

// Экран

/** Сколько клип едет между кадром и полным экраном, столько же в tv.css */
const MOVE = 900;
const speaker = source("voice");
/** Обычно это сам speaker. Телевизор не даёт ему играть вместе с клипом: голос идёт мимо плеера, remix() */
let voice: Speech = speaker;
let talking: ReturnType<typeof setTimeout> | undefined;
let covering: ReturnType<typeof setTimeout> | undefined;
/** Ради ответа прерываем клип студией, а потом возвращаемся */
let aside = false;
/** Музыка приглушена под голос */
let ducked = false;
/** Реплика на экране, с какого момента она стоит и ведёт ли её запись голоса */
let line = "";
let lineAt = 0;
let spoken = false;
/** Где была запись, когда мы смотрели в прошлый раз. Пока она идёт, lineAt это время, когда она последний раз сдвинулась */
let spot = 0;
/** Столько мс ждём запись, которая не пошла или встала, потом дочитываем без неё */
const STUCK = 3000;
/** На iPad и iPhone клип под голосом немой. Столько мс ждём, пока запись приедет, прежде чем его заглушить */
const COMING = 5000;
/** Сколько раз эту реплику поднимали после чужой паузы и когда в последний раз. Браузер стоит на своём: дочитают субтитры */
const LIFTS = 5;
let lifts = 0;
let lifted = 0;
/** Номер реплики, которая звучит здесь. finished: которую здесь уже договорили */
let saying = 0;
let finished = 0;
/** Она объявляет песню. Сосед мог договорить раньше, и в S.intro этого уже не видно */
let announcing = false;
/** Голоса ещё нет, уже нет или не будет: клип на iPad и iPhone может звучать, а новый вступать */
let uttered = false;
const tape = makeTape();
/** Имя записи, которая стоит в плеере */
let record = "";
let reaction: number | undefined;
/** Пауза застала Аркадия на полуслове: договорит, когда её снимут */
let frozen = false;
/** До этого момента громкость едет плавно, а не прыгает */
let gentleUntil = 0;
const cat = () => !!S && S.mode === "story" && !!S.story && !!S.story.slide && S.story.slide.kind === "live";
const stage = () =>
  moment.on
    ? tv.dataset.m!
    : eve.scene
      ? eve.scene === "film"
        ? "clip"
        : "studio"
      : aside && S?.mode === "clip"
        ? "studio"
        : cat()
          ? "rest"
          : (S?.mode ?? "studio");

const rest = makeRest();
function setStage() {
  const m = stage();
  tv.classList.toggle("aside", aside); // плашка песни ждёт, пока он договорит
  rest(m === "rest" && !moment.on);
  if (tv.dataset.m === m) return;
  if (m !== "clip") $("now").classList.remove("show");
  tv.dataset.m = m;
  clearTimeout(covering);
  tv.classList.remove("covered");
  // Студию убираем, только когда клип её полностью закрыл
  if (m === "clip") covering = setTimeout(() => tv.classList.add("covered"), MOVE + 100);
  if (m !== "clip") drawPlate();
}
function duck(on: boolean) {
  if (ducked === on) return;
  ducked = on;
  gentleUntil = Date.now() + 3000;
}
/** Замолчать и вернуть клип с музыкой. */
function hush() {
  if (reaction !== undefined) {
    post({ reaction, speaking: false });
    reaction = undefined;
  }
  entrance = null;
  announcing = false;
  clearTimeout(talking);
  talking = undefined; // запоздалый playing в enter() не должен вернуть отменённое приветствие
  frozen = false;
  voice.pause();
  if (tv.classList.contains("talk") || tv.classList.contains("open")) tv.classList.remove("talk", "open");
  aside = false;
  duck(false);
  setStage();
  if (!ident) showHint();
}
/** Пауза: замолкает на полуслове и продолжает с него же. */
function freeze(on: boolean) {
  if (on && (!voice.paused || silenced())) {
    clearTimeout(talking);
    voice.pause();
    tv.classList.remove("open");
    frozen = true;
  } else if (!on && frozen) speak();
}
function speak() {
  if (phone?.idle()) return void (frozen = true);
  frozen = uttered = false;
  spoken = true;
  spot = voice.currentTime;
  lineAt = Date.now(); // звук могли разрешить не сразу: три секунды на начало считаем с этой попытки
  voice.volume = voiceVolume();
  muffle(piece(), true); // голос вступает только при немом клипе, иначе Safari остановит то одно, то другое
  voice.onended = finishTalk;
  const { src } = voice;
  const failed = () => {
    if (voice.src !== src) return; // об одной беде говорят и play(), и error, а запись мы уже сменили
    if (!spoken || voice !== speaker || !byAddress(speaker, record)) return readInstead("error");
    clearTimeout(talking);
    if (!frozen) speak(); // на паузе ждёт freeze()
  };
  voice.onerror = () => !frozen && tv.classList.contains("talk") && failed();
  talking = setTimeout(finishTalk, 40_000);
  if (S?.mode === "game" && S.game?.phase === "react") {
    reaction = S.sayn;
    post({ reaction, speaking: true });
  }
  voice.play().catch((e: Error) => {
    if (e.name === "AbortError") return;
    if (e.name === "NotAllowedError" && !demo && !inPhone) {
      if (heir && giveUp("no voice")) return;
      blocked = true;
      warn(ASK_SOUND);
    }
    if (e.name === "NotAllowedError") readInstead();
    else failed();
  });
}
/** Записи нет: остаток реплики дочитают сами, с того места, где она замолчала.
 *  why: что случилось. Пусто: запись цела, это браузер не дал звук */
function readInstead(why = "") {
  if (!spoken) return; // об одной беде говорят и play(), и error
  if (why) torn(why);
  const done = heard();
  const whole = reading(line) * 1000;
  clearTimeout(talking);
  spoken = false;
  voice.pause();
  unspoken();
  lineAt = Date.now() - done * whole;
  talking = setTimeout(finishTalk, (1 - done) * whole);
}
/** Реплика идёт, а запись остановил браузер. Раньше Аркадий молча открывал рот, пока не кончатся 40 секунд */
const silenced = () => spoken && !frozen && tv.classList.contains("talk") && stopped(voice);
/** Поднимает её с того же места. На телевизоре голос и клип могут делить один плеер: там не спорим, а уходим мимо него.
 *  Остановили и там: дочитываем */
function relight() {
  if (heard() > 0.97) return finishTalk(); // пауза в самом конце это уже конец
  if (telly && !inPhone && !document.hidden && voice === speaker) return remix();
  if (telly || lifts >= LIFTS) return readInstead("paused");
  if (Date.now() - lifted < 500) return;
  lifts++;
  lifted = Date.now();
  clearTimeout(talking);
  speak();
}
/** Остаток этой реплики и все следующие играем через Web Audio, а плеер оставляем клипу. В журнале это видно один раз */
function remix() {
  torn("paused, mixing");
  const { src, currentTime } = speaker;
  speaker.onended = speaker.onerror = null;
  unload(speaker);
  voice = makeMixed();
  voice.src = src;
  voice.currentTime = currentTime;
  clearTimeout(talking);
  speak();
}
/** Какая доля записи прозвучала */
const heard = () => Math.min(1, voice.currentTime / voice.duration || 0);
/** В журнал, тихой записью: реплика оборвалась, и никто этого не просил. Слов не шлём */
function torn(why: string) {
  const sec = (x: number) => (x || 0).toFixed(1);
  const { message = "" } = voice.error || {};
  const words = message && ` (${brief(message).slice(0, 120)})`;
  // Не пришло даже начало: сеть это или сам браузер, видно по состоянию плеера
  const from = voice.src.indexOf("blob:") ? "network" : "memory";
  const state = voice.duration ? "" : `, ${from}, net ${voice.networkState}, ready ${voice.readyState}`;
  const fail = `Voice cut: ${why}, ${sec(voice.currentTime)} of ${sec(voice.duration)} s${state}${words}`;
  send({ fail, page: inPhone ? "phone" : "screen" });
}
/** Голоса уже не будет: договорил, оборвался, или записи нет. На iPad и iPhone звук клипа возвращается сейчас, и следующая
 *  песня не ждёт: под субтитрами стояла бы полная тишина */
function unspoken() {
  if (uttered) return;
  uttered = true;
  if (jealous) gentleUntil = Date.now() + 3000;
}
/** Договорил сам: короткая пауза, как у живого ведущего, потом музыка. */
function finishTalk() {
  clearTimeout(talking);
  unspoken();
  tv.classList.remove("talk", "open");
  talking = setTimeout(() => {
    finished = saying;
    said();
    hush();
  }, 600);
}
/** Пульт должен знать, что перебивку договорили. Это не act(): нажатия тут не было, и соседний экран не замолкает */
function said() {
  const end = ending(S, finished);
  if (end) post({ do: end });
}
function say(p: View) {
  clearTimeout(talking);
  frozen = false;
  voice.pause();
  tv.classList.remove("talk", "open");
  aside = true;
  saying = p.sayn;
  announcing = p.intro;
  uttered = true;
  lifts = lifted = 0;
  duck(true);
  const text = p.say!;
  const file = p.voice;
  const arriving = tv.dataset.m === "clip" || tv.dataset.m === "menu";
  setStage();
  if (file) voice.src = tape.url((record = file));
  // Сначала стихает музыка и приезжает студия, потом Аркадий открывает рот
  const start = () => {
    line = text;
    lineAt = Date.now();
    spoken = !!file;
    follows();
    tv.classList.add("talk");
    if (!file) talking = setTimeout(finishTalk, reading(text) * 1000);
    else if (S && S.paused) frozen = true;
    else speak();
  };
  if (opening) {
    uttered = !file; // приветствие вступает сразу за клипом, и глушить его тогда поздно: он начинает немым
    return void (entrance = start);
  }
  const delay = ident ? IDENT + 300 : arriving || jealous ? MOVE + 250 : 450;
  if (!jealous || !file) return void (talking = setTimeout(start, delay)); // здоровается сразу после заставки
  // На iPad и iPhone клип замолкает, только когда запись приехала: иначе вместо неё стояла бы тишина. Клипу надо успеть
  // стихнуть, а новому пойти, не то он щёлкнет под голосом. Не дождались: говорим так
  const since = Date.now();
  let came = 0;
  const calm = () => {
    const now = Date.now();
    if (!came && (voice.readyState || now - since > COMING)) {
      came = now;
      uttered = false;
    }
    const opens = leaving || video.ended || (!video.paused && !(moving() && video.muted));
    if (!came || now - since < delay || (opens && now - came < delay + 2000)) talking = setTimeout(calm, 100);
    else start();
  };
  calm();
}

/** Длинная реплика закрыла бы ведущему лицо: показываем её частями вслед за голосом. */
function subtitle(text: string, done: number) {
  // Под доской сбора на телефоне помещаются две крупные строки, у Сони оставляем одну.
  const limit = inPhone && tv.classList.contains("collecting") ? 44 : stage() === "rest" ? 56 : 78;
  write(child("sub", 0), pieceAt(text, done, limit));
}
function follows() {
  if (frozen) lineAt = Date.now();
  if (silenced()) relight();
  // Запись ещё едет или встала посередине: держим ту же строчку. Слишком долго: дочитают сами, с начала не повторяем
  if (spoken && !voice.paused) {
    if (voice.currentTime !== spot) lineAt = Date.now();
    spot = voice.currentTime;
    if (!spot || Date.now() - lineAt > 500) tv.classList.remove("open");
    if (Date.now() - lineAt > STUCK) readInstead(spot ? "stall" : "late");
  }
  const done = spoken ? heard() : (Date.now() - lineAt) / 1000 / reading(line);
  subtitle(line, done);
}

// Плеер: подсказки и настройки. Что делает второе нажатие стрелки
const SECOND = { left: "Ещё раз ◀  прошлая песня", right: "Ещё раз ▶  следующая песня", down: "Ещё раз ▼  меню" };
let hideHud: ReturnType<typeof setTimeout> | undefined;
/** До этого момента первое же нажатие на телевизоре разворачивает экран: с телефона об этом уже попросили */
let wanted = 0;
function hud(text: string, ms = 2400) {
  if (Date.now() < wanted) return; // просьбу о нажатии другие подсказки не перебивают
  if (text) write($("hud"), text);
  $("hud").classList.toggle("on", !!text);
  clearTimeout(hideHud);
  if (text) hideHud = setTimeout(() => $("hud").classList.remove("on"), ms);
}
const minutes = (t: number) => `${Math.floor(t / 60)}:${`0${Math.floor(t % 60)}`.slice(-2)}`;
for (const { name } of PANEL) {
  const row = document.createElement("div");
  row.innerHTML = "<span></span><b></b>";
  row.firstElementChild!.textContent = name;
  $("panel").append(row);
}
let idlePanel: ReturnType<typeof setTimeout> | undefined;
function drawPlayer(p: View, old: View | null) {
  if (!p.again) peek = 0;
  else if (!old || !old.again || old.again.n !== p.again.n) peek = p.again.a === "right" ? Date.now() + 5000 : 0;
  if (old && old.mode !== p.mode) hud("");
  if (p.again && (!old || !old.again || old.again.n !== p.again.n))
    hud(p.again.a === "down" && p.mode === "rest" ? "Ещё раз ▼  вернуться к клипу" : SECOND[p.again.a]);
  else if (old && old.again && !p.again) hud("");
  else if (old && old.seek !== p.seek && p.dur && !p.again) hud(`${minutes(p.pos)} из ${minutes(p.dur)}`, 1500);
  const rows = $("panel").children;
  $("panel").classList.toggle("on", p.panel !== null);
  if (p.panel === null) return clearTimeout(idlePanel);
  const yes = (x: boolean) => (x ? "Да" : "Нет");
  const country = p.midnight?.country ?? "ru";
  const midnight = country === "ru" ? "Президент · Россия" : "Аркадий · " + COUNTRIES[country];
  const value = {
    kar: yes(p.kar),
    talks: yes(p.talks),
    vol: `◀ ${p.vol} ▶`,
    eve: `◀ ${(p.eve ?? DEFAULT) === "show" ? midnight : NAMES[p.eve ?? DEFAULT]} ▶`,
  };
  PANEL.forEach(({ key }, i) => {
    rows[i + 1]!.classList.toggle("on", p.panel === i);
    write(rows[i + 1]!.lastElementChild!, value[key]);
  });
  // Настроили и забыли: закрываются сами
  clearTimeout(idlePanel);
  idlePanel = setTimeout(() => act("panel"), 12_000);
}

let hint = false;
function showHint() {
  if (hint && S && S.mode === "clip" && !eve.scene) hud("▶▶ дальше   ▲ настройки   ▼▼ меню", 7000);
  hint = false;
}
function playIdent() {
  ident = true;
  $("ident").classList.add("on");
  $("ident").lastElementChild!.textContent = document.title;
  sound("ident", master());
  setTimeout(() => {
    ident = false;
    $("ident").classList.remove("on");
    tillUntil = Date.now() + 13_000;
    run();
    // Телефона нет, пульт от телевизора: рассказываем, что умеют стрелки
    hint = !!S && !S.remotes;
    if (!aside) showHint();
  }, IDENT);
}

/** Опенинг кончается кадром нашей студии, дальше она живая: в телевизоре уже идёт клип вечера, Аркадий здоровается,
 *  и клип сам вылетает на весь экран. */
function armOpener() {
  if (opening || spoiled) return;
  opening = "armed";
  loaded = 0;
  if (jealous && !blocked) video.muted = false; // новый вечер начали, пока говорил Аркадий: кино идёт со звуком
  if (!demo) video.src = address("opener"); // на лендинге многие так и не нажмут «Начать»: качаем только после
}
/** Выяснили, что этому браузеру нужен особый адрес, а клип уже открыт по обычному */
if (!demo)
  void weigh().then(() => {
    if (!bent(video.src)) return;
    if (opening === "armed") video.src = address("opener");
    else if (!opening && !heir && player === video && playing) reopen(true);
  });
function playOpener() {
  opening = "on";
  prelude.start();
  if (demo) video.src = address("opener");
  tv.classList.add("opener", "wait", "power");
  tillUntil = Date.now() + 13_000;
  // Темно, пока кино не тронулось: вспышка и первый кадр приходят вместе. Зовёт step()
  video.volume = master();
  run();
  patience();
}
/** Интернет не тянет: лучше заставка, чем чёрный экран. Телефон, который ждёт касания, не торопим */
function patience() {
  setTimeout(() => opening === "on" && !video.paused && video.currentTime < 0.2 && noOpener(), 6000);
}
/** Страницу открыли посреди вечера: тоже начинаем с кино. Студия на пару секунд, и песня идёт с того же места */
function rejoin() {
  armOpener();
  if (!opening) return;
  joined = aside = true;
  setStage();
  entrance = () => (talking = setTimeout(hush, 1500));
  playOpener();
}
/** Пускает кино. Вечер включили с телефона, а телевизор ждёт нажатия: идёт немым, ОК включит звук */
function roll() {
  video.play().catch((e: Error) => {
    if (opening !== "on" || e.name === "AbortError") return;
    if (e.name !== "NotAllowedError") return noOpener();
    blocked = true;
    if (inPhone) return; // поверх кадра встанет кнопка «Продолжить», после неё кино пойдёт со звуком
    video.muted = true;
    warn(demo ? ASK_TAP : ASK_SOUND);
    video.play().catch(noOpener);
  });
}
/** Телевизор включается: щелчок, полоска, картинка. Сама анимация в tv.css */
function lightUp() {
  if (opening !== "on") return;
  save("opener", "1");
  tv.classList.add("lit");
  if (!video.muted) sound("power", master());
  setTimeout(() => tv.classList.remove("power", "lit"), 800);
}
/** Какой песне вступить ещё в кино. Пусто: она идёт не с начала, или это iPhone, он тихо не умеет */
const early = () =>
  !S || (joined && S.tvs > 1) || (S.pos > 3 && !prelude.on()) || moment.on || (inPhone && (!phone || phone.fixed))
    ? ""
    : S.song.clip;
/** Кино кончилось, а песня из него и дальше в эфире */
const continues = () =>
  !!S &&
  S.on &&
  !S.paused &&
  S.mode !== "tv" &&
  prelude.at(playing) !== null &&
  !(moment.on || eve.scene || ident || halted || silence() || (phone && phone.idle()));
/** Освобождает видео. Песню поставит тот, кто позвал */
function dropOpener() {
  if (S && beside && S.tvs > 1) S.pos = Date.now() / 1000 - beside;
  beside = 0;
  opening = "";
  joined = false;
  cue = "";
  if (S && prelude.at(S.song.clip) === null) prelude.drop(); // не успела зазвучать
  stood = -1;
  tv.classList.remove("opener", "power", "lit");
}
/** Кино идёт: пропускаем. Больше пропускать нечего: false */
function skip(ok = true) {
  if (opening !== "on" || blocked) return false;
  if (S?.paused) act("play");
  // Пока телевизор разгорался, могли нажать ОК ещё раз. «Вперёд» работает сразу.
  else if (!ok || video.currentTime >= 2.5) closeOpener();
  return true;
}
function closeOpener() {
  if (opening !== "on") return;
  dropOpener();
  cue = `song${S!.n}`;
  change();
  enter();
}
/** Клип за спиной пошёл, теперь слово Аркадию. Не пошёл за три секунды: говорит без него */
function enter() {
  const start = entrance;
  entrance = null;
  if (!start) return;
  clearTimeout(talking);
  const patience = (talking = setTimeout(start, 3000));
  const go = () => {
    off();
    if (talking !== patience) return;
    clearTimeout(talking);
    talking = setTimeout(start, 350);
  };
  const off = tie(video, "playing", go);
}
function noOpener() {
  const was = opening;
  spoiled = true;
  dropOpener();
  prelude.drop();
  tv.classList.remove("wait");
  if (!S) return;
  if (was === "on") playIdent();
  cue = `song${S.n}`;
  void load(S);
  run();
  const start = entrance;
  entrance = null;
  if (start) talking = setTimeout(start, IDENT + 300);
}

let hideVolume: ReturnType<typeof setTimeout> | undefined;
function showVolume(p: View) {
  const v = $("vol");
  v.style.setProperty("--v", `${p.mute ? 0 : p.vol}%`);
  v.firstElementChild!.textContent = p.mute ? "Без звука" : `Громкость ${p.vol}`;
  v.classList.add("on");
  clearTimeout(hideVolume);
  hideVolume = setTimeout(() => v.classList.remove("on"), p.mute ? 4000 : 1500);
}

let link = "";
function drawLink(next: string) {
  if (next === link) return;
  link = next;
  if (demo) parent.postMessage(link, location.origin); // лендинг рисует из него свой код
  const q = qrcode(0, "M");
  q.addData(link);
  q.make();
  const svg = q.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
  for (const e of all(".qr")) e.innerHTML = svg;
}

const collect = $("collect");
for (const [n, t] of TILES.entries()) {
  const e = document.createElement("div");
  e.className = "tile";
  e.dataset.n = String(n);
  const { art } = CHANNELS[n]!;
  e.innerHTML = `<svg viewBox="0 0 200 140" preserveAspectRatio="xMidYMin slice" aria-hidden="true">${art}</svg><i>${n + 1}</i><b>${t.name}</b><u></u>`;
  // На телевизорах с курсором ОК это щелчок
  e.onclick = (x) => {
    x.stopPropagation();
    unblock();
    act("tile", tileKey(t));
  };
  collect.before(e);
}
collect.onclick = (e) => {
  e.stopPropagation();
  unblock();
  act("collect");
};

// Шаг сетки: 15rem плитка и 1rem зазор. Колесо и касания прокручивают её сами.
function scrollTiles(sel: number, animate: boolean) {
  const view = $("tileWindow");
  const row = Math.floor(sel / 3);
  const from = Math.max(0, Math.min(row - 1, Math.ceil(TILES.length / 3) - 2.5));
  view.scrollTo({
    top: sel >= COLLECT ? view.scrollHeight : (from * 16 * tv.clientWidth) / 100,
    behavior: animate && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto",
  });
}
pin(window, "resize", () => {
  if (S?.mode === "menu") scrollTiles(S.sel, false);
});

/** Полночь: игра, меню и передача прячутся, но остаются на своих местах. */
function drawEve(p: View, old: View | null) {
  if (tv.dataset.eve !== eve.scene) {
    if (!tv.dataset.eve) hush();
    tv.dataset.eve = eve.scene;
  }
  setStage();
  tv.classList.remove("bg", "off", "idle", "think", "film", "empty", "art", "shown", "cinema");
  for (const id of ["board", "hello", "card", "code", "panel"]) $(id).classList.remove("on");
  if (padOpen()) openPad(false);
  // Кадр остановленной песни за спиной ведущего ни к чему
  $("board").classList.toggle("on", eve.scene === "host");
  if (eve.scene === "host") {
    $("card").classList.add("on");
    $("card").innerHTML = p.midnight?.announcement
      ? "<span>До Нового года полчаса</span><small>В полночь — Аркадий и куранты</small>"
      : "<span>С наступающим!</span><small>Осталось совсем чуть-чуть</small>";
  }
  const m = piece();
  if (m && cue !== `eve${m.clip}`) {
    cue = `eve${m.clip}`;
    clearTimeout(talking);
    void load(p);
  }
  run();
  if (old && (old.vol !== p.vol || old.mute !== p.mute)) {
    showVolume(p);
    gentleUntil = 0;
  }
}

function show(p: View) {
  const old = S;
  S = p;
  drawWeak();
  if (old && old.n !== p.n) {
    peek = 0;
    beside = 0;
    prelude.drop();
  }
  // Ноль на пульте — сразу тишина, даже если в фоновой вкладке таймер плеера спит.
  if ((p.mute || p.vol === 0) && player.volume !== 0) player.volume = 0;
  const film = p.midnight && p.midnight.rec;
  note([p.song, ...p.next, p.game && p.game.media, film ? { clip: film.id, v: `${film.size}` } : null]);
  guide(p.mirrors);
  if (p.soon) tape.take(p.soon);
  // Пробу на лендинге открыли снова: она стоит на прошлой песне и ждёт большую кнопку
  if (demo && !old && p.on && !p.paused) {
    p.paused = true;
    act("play", 0);
  }
  openSources(); // на лендинге нажимают в соседней рамке
  setZone(p.zone);
  if (old && old.sms !== p.sms) bubble.step(!moment.on && smsFree(), true); // переключили с пульта: на экране видно сразу
  // Игру и передачу на слух не ведём: возвращаем видео
  if (p.mode === "game" || p.mode === "story" || p.mode === "menu") unlisten();
  const was = moment.on;
  if (moment.show(p)) {
    if (!was) {
      unlisten();
      gentleUntil = Date.now() + 4000;
      hush();
    }
    return;
  }
  if (was) gentleUntil = Date.now() + 4000;
  const night = eve.scene;
  eve.show(p);
  if (night !== eve.scene) gentleUntil = Date.now() + 4000;
  if (eve.scene) {
    listen(null); // паузы у полуночи нет, просить о ней незачем
    if (opening) dropOpener();
    return drawEve(p, old);
  }
  // За режимом следят титры и шторка. Повторная запись даже пустой строки будит наблюдателей.
  if (tv.dataset.eve) tv.dataset.eve = "";
  const g = p.mode === "game" ? p.game : null;
  const studio = p.mode === "studio";
  setStage();
  tv.classList.toggle("think", p.thinking);
  write($("pause"), p.remotes > 0 ? "Пауза" : "Пауза. ОК: продолжить");
  tv.classList.toggle("off", p.on && p.paused && p.mode !== "tv");
  tv.classList.toggle("idle", !p.on);
  tv.classList.toggle(
    "bg",
    p.on && (p.mode === "menu" || !!g || (p.mode === "story" && !cat()) || (studio && p.card !== null)),
  );
  // Начали новый вечер: прошлая песня могла идти одной дорожкой или ждать, пока откроется её клип
  if (old && old.on && !p.on) {
    unlisten();
    if (halted) warn();
    resume();
  }
  if (!p.on && p.opener) armOpener();
  if (!old && p.on && p.opener && p.mode === "clip" && !p.paused && !demo) rejoin();
  // Телефон, уходя со страницы, ставит вечер на паузу: кино ждёт, пока его снимут
  if (inPhone && !old) later = p.on && p.paused;
  else if (later && !p.paused) {
    later = false;
    if (p.opener && p.mode === "clip") rejoin();
  }
  if (old && !old.on && p.on) {
    // Вернули прошлый вечер: он идёт с того же места, без кино и заставки
    const back = old.evening === "back" && p.evening !== "back";
    if (opening && p.mode === "clip" && !back) playOpener();
    else {
      if (opening) dropOpener();
      // Начали по ссылке на песню: Аркадий молчит, и заставка тоже ни к чему
      if (!back && (p.say || p.mode !== "clip")) playIdent();
    }
  } else if (opening === "on" && (p.mode !== "clip" || (!p.say && !joined) || (old && old.n !== p.n))) {
    // С пульта нажали что-то другое: кино уступает
    dropOpener();
    enter();
  }
  stay();
  // На «На ТВ» музыка уходит за три секунды и так же мягко возвращается
  if (old && old.mode !== p.mode && (p.mode === "tv" || old.mode === "tv")) gentleUntil = Date.now() + 4000;
  // Пока идёт опенинг, готовую подводку к песне может сменить свежая
  const rewritten = opening === "on" && !!old && (old.say !== p.say || old.voice !== p.voice);
  const aloud = voicing(p, old, finished, rewritten);
  const m = piece();
  const nextCue = m ? `${g ? g.step : ""}${m.clip}${m.at}${m.mute}` : `song${p.n}`;
  drawMonitor(p);
  // Возвращать песню эфира незачем, пока в уроке тишина
  if (nextCue !== cue && !silence()) {
    // После игры или «Особого момента» возвращается всё та же песня, или её место на экране было занято
    const turned = !!old && old.n !== p.n && old.mode === "clip" && cue.indexOf("song") === 0 && !m;
    cue = nextCue;
    change(turned, turned && isAd(old.song) !== isAd(p.song));
    if (swap.passing) return; // остальное нарисует уже новая страница
    // При ручном переключении полотно не успело выехать заранее. Уже идущий проезд live-cut не повторяет.
    if (adCut) {
      ahead(isAd(p.song));
      setTimeout(
        () => {
          if (stage() === "clip" && cue === nextCue) cross(isAd(p.song));
        },
        leaving ? 50 : 0,
      );
    }
  } else if (old && !m && !leaving && loaded > 0 && p.seek !== old.seek) {
    prelude.drop();
    player.currentTime = p.pos;
  }
  if (old && p.on && !p.paused && (!old.on || old.paused || old.mode !== p.mode)) again(true);
  if (p.paused && !opening) {
    if (loaded) prelude.drop();
    else prelude.pause(); // ещё последний кадр: место песни понадобится при открытии клипа
  }
  run();
  if (p.remotes) hideCall();
  if (pc && !demo && !inPhone && p.on) followSong(p.song);
  drawLink(`${location.protocol}//${p.home ?? location.host}/remote#${demo ? "demo-" : ""}${room}`);

  // Между песнями за Аркадием доигрывает клип. Название следующей уже показали в углу.
  $("board").classList.toggle("on", studio && (!p.on || p.card !== null));
  $("hello").classList.toggle("on", !p.on);
  const ready = p.remotes > 0 && !p.qr;
  $("hello").classList.toggle("ready", ready);
  if (!ready && chosen === "again") choose("");
  const [title, text] = child("hello", 1).children as unknown as HTMLElement[];
  title!.textContent = demo ? "" : ready ? "Пульт на связи" : "Это пульт";
  // Камеры нет или она не читает QR: то же самое цифрами
  const codes = p.code ? `Код ${p.code.slice(0, 3)}\u00a0${p.code.slice(3)}, пароль\u00a0${p.pin}` : "";
  // Невидимые пробелы: адрес стоит своей строкой, а не влез, переносится по точкам
  const address = `${p.home ?? location.host}/remote`.replace(".dorblu", ".\u200bdorblu").replace("/", "\u200b/");
  for (const e of all(".codes")) write(e, codes);
  if (old && p.on && old.mode !== p.mode) openPad(false);
  if (old && !old.on && p.on) openPad(false);
  // Одного ОК мало и здесь (ASK_SOUND): первое нажатие лишь зовёт курсор
  const remote = pc ? "" : `\n${ready ? "На пульте ТВ" : "Без телефона"}: стрелка, потом\u00a0ОК`;
  text!.textContent = demo
    ? "" // на лендинге поверх доски лежит большая кнопка
    : ready
      ? `Нажмите «Окей», и начнём${remote}`
      : seen
        ? "Здесь уже был эфир. Продолжить: наведите тот же телефон или нажмите ▼ и введите код вечера"
        : p.home
          ? `Наведите камеру в том же Wi-Fi или откройте\n${address}${remote}`
          : pc
            ? "Наведите камеру телефона. Или управляйте с клавиатуры: Enter и стрелки"
            : `Наведите камеру или откройте на телефоне\n${address}${remote}`;
  $("code").classList.toggle("on", p.on && p.qr);
  if (old && old.wide !== p.wide) void toggleFull(false, p.full);

  const menu = p.mode === "menu";
  const collecting = studio && p.card === TILES.length;
  const tile = p.card === null ? null : TILES[p.card];
  $("card").classList.toggle("on", !!tile || collecting);
  tv.classList.toggle("collecting", collecting);
  if (menu || collecting) {
    const count = p.ownCount ?? 0;
    const enough = count >= OWN_MIN;
    const collected = enough ? `Вопросов: ${count}` : `${count} из ${OWN_MIN}`;
    if (menu) {
      collect.classList.toggle("ready", enough);
      write(collect.lastElementChild!, `${enough ? "Можно играть" : "Добавьте вопросы на пульте"} · ${collected}`);
      if (old?.mode !== "menu" || old.sel !== p.sel) {
        $("learn").classList.toggle("on", p.sel === TILES.length);
        $("pair").classList.toggle("on", p.sel === TILES.length + 1);
        $("wide").classList.toggle("on", p.sel === WIDE);
        write($("about"), p.sel >= COLLECT ? "Игра про вас" : (TILES[p.sel]?.about ?? ""));
        [...$("tiles").children].forEach((e, i) =>
          e.classList.toggle("on", e === collect ? p.sel >= COLLECT : i === p.sel),
        );
        if (p.sel < TILES.length || p.sel >= COLLECT) scrollTiles(p.sel, old?.mode === "menu");
      }
    } else {
      // Пока телефон передают по кругу, меняются только число и подсказка.
      if (!$("collected"))
        $("card").innerHTML = `<span>Вопросы от своих</span>
          <small>Пульт → Игры → Вопросы от своих</small>
          <strong>Передайте телефон по кругу</strong>
          <small>Пусть каждый напишет вопрос и ответ.<br>Можно добавить несколько.</small>
          <b id="collected"></b><small id="ownHint"></small>`;
      const start = count >= OWN_MAX ? "Нажмите ОК, чтобы начать" : "Добавьте ещё вопросы или нажмите ОК, чтобы начать";
      write($("collected"), collected);
      write($("ownHint"), enough ? start : "Для старта нужно три вопроса");
    }
  } else if (tile) {
    const note = tile.action === "orders" ? "Откройте на пульте «Музыка» и выберите песню" : "Ещё репетируем";
    $("card").innerHTML = `${icon(tile.icon)}<span>${tile.name}</span><small>${note}</small>`;
  }

  // Аркадий смотрит на выбранную плитку
  const extra = p.sel >= TILES.length;
  const col = p.sel >= COLLECT ? 1 : extra ? p.sel - TILES.length : p.sel % 3;
  const row = extra ? 2 : Math.min(Math.floor(p.sel / 3), 1.5);
  tv.style.setProperty("--px", menu ? `${col - 7}px` : "0px");
  tv.style.setProperty("--py", menu ? `${(row - 1) * 4}px` : "0px");
  if (menu && old && old.sel !== p.sel) {
    tv.classList.add("hey");
    setTimeout(() => tv.classList.remove("hey"), 350);
  }
  if (old && old.mode === "game" && old.game && g) cheer(old.game, g);
  if (p.mode === "tv") drawDial();
  drawPlayer(p, old);
  drawGame(g);
  drawStory(p);
  if (stage() !== "clip") drawPlate();
  // Телефон убрали посреди перебивки, а телевизор её договорил: потом она прозвучала бы не к месту
  const missedIt = announcing && !p.intro && !!phone?.idle();
  if (aloud === "stop" || missedIt) hush();
  else if (aloud === "start") say(p);
  freeze(p.paused);
  if (old && (old.vol !== p.vol || old.mute !== p.mute)) {
    showVolume(p);
    voice.volume = voiceVolume();
    gentleUntil = 0;
  }
}

// Игра

/** В «Вопросах от своих» вместо гонга оставляем песню, только если она уже звучит. */
const songAudible = () =>
  loaded > 0 &&
  !player.paused &&
  !player.muted &&
  player.volume > 0 &&
  !player.ended &&
  !player.seeking &&
  !player.error &&
  player.readyState >= 3 &&
  !stands();

/** Звук на каждый поворот игры. Поверх отрывка из клипа молчим: его надо угадать. */
function cheer(was: Game, g: Game) {
  if (was.phase === g.phase && was.step === g.step) return;
  if (g.name === "own" && g.phase === "ask" && songAudible()) return;
  const scored = g.score[0] + g.score[1] > was.score[0] + was.score[1];
  const kind =
    g.phase === "react"
      ? scored
        ? "win"
        : "miss"
      : g.phase === "ask" && g.media
        ? null
        : g.phase === "rules"
          ? null
          : g.phase;
  // Последний вопрос сразу ведёт к итогам: победный марш важнее
  if (kind) effect(kind, master() * 1.4);
}

function drawGame(g: Game | null) {
  tv.classList.toggle("film", !!piece());
  if (piece() && loaded >= 0) tv.classList.add("dull"); // в видео ещё песня: на доске она не мелькнёт
  tv.classList.toggle("empty", silence());
  const cinema = g?.name === "frame" && !!g.picture;
  tv.classList.toggle("cinema", cinema);
  tv.classList.toggle("wizard", g?.name === "potter");
  drawPicture(g && g.picture, g && g.soon, !!g && g.phase !== "answer" && g.phase !== "react");
  if (!g) return;
  const end = g.phase === "end";
  const [a, b] = g.score;
  const box = $("game");
  // Свой вопрос бывает длинным: мельче, иначе он ляжет на ответ
  const long = g.name === "own" && g.text.length > 90;
  // Пять исполнителей и ремикс в названии: под клипом столько крупно не поместить
  const dense = (g.answer || "").length > 90 || (g.note || "").length > 215;
  // Ребус под клип не ужимаем: из одних значков, с дивана мелкие не разобрать
  const icons = !!g.big && !/[a-zа-яё]/i.test(g.text);
  box.className = `${g.phase}${g.big ? " big" : ""}${icons ? " icons" : ""}${long ? " long" : ""}${!g.big && g.text.length > 100 ? " wordy" : ""}${dense ? " dense" : ""}${g.again ? " again" : ""}`;
  box.classList.toggle("club", g.name === "frame" && g.phase === "rules");
  box.classList.toggle("options", cinema);
  const potter = g.name === "potter" && !end && g.phase !== "rules" && g.phase !== "title";
  box.classList.toggle("potter", potter);
  write($("topic"), g.topic ?? "");
  write(box.querySelector("header b")!, end ? "Итоги" : (g.source ?? g.kind));
  write(box.querySelector("header span")!, `${g.teams[0]} ${a} : ${b} ${g.teams[1]}`);
  // Заставка рубрики с эмблемой
  const top = $("emblem");
  const emblem = g.phase === "title" ? EMBLEMS[g.kind] || "" : "";
  if (top.dataset.kind !== (emblem && g.kind)) {
    top.dataset.kind = emblem && g.kind;
    top.innerHTML = emblem && `<svg viewBox="-4 -8 208 150">${emblem}</svg><b></b>`;
    if (emblem) top.lastElementChild!.textContent = g.kind;
  }
  // Перед игрой накрываем стол: кто где сидит, видно без слов
  const start = g.phase === "rules" ? g.name : "";
  if ($("intro").dataset.name !== start) {
    $("intro").dataset.name = start;
    $("intro").innerHTML = start && intro(g);
  }
  // В правилах две строки: что угадываем и за что очко
  const [text, point] = start ? g.text.split("\n") : [g.text];
  if (potter) potterQuestion($("ask"), g.text);
  else if (cinema && g.phase === "ask") frameQuestion($("ask"), g.text);
  else write($("ask"), end ? (a === b ? "Ничья!" : `Победа: ${g.teams[a > b ? 0 : 1]}`) : text!);
  write($("ans"), point ?? g.answer ?? "");
  write($("note"), g.note ?? "");
  // Подсказываем те кнопки, что сейчас в руках: на телефоне они называются по-своему
  const phone = !!S && S.remotes > 0;
  const place = `Вопрос ${g.step + 1} из ${g.total}`;
  const hint = {
    rules: phone
      ? "На телефоне: «Мы готовы» или «Повторить правила»"
      : "ОК: мы готовы   ◀ повторить правила   Назад: меню",
    ask: `${place}. ${phone ? "На телефоне: «Показать ответ»" : "ОК: показать ответ"}`,
    answer: phone
      ? "Какая команда угадала? Отметьте на телефоне"
      : `Какая команда угадала?  ◀ ${g.teams[0]}   ▶ ${g.teams[1]}   ▲ все   ОК: никто`,
    title: phone ? "" : "ОК: сразу к вопросу",
    react: phone ? "На телефоне: «Дальше»" : "ОК: дальше",
    end: phone ? "" : "ОК: дальше, к песне",
  };
  write(box.querySelector("footer")!, hint[g.phase]);
  // Вопрос уже на экране, субтитры его не повторяют
  const say = (S && S.say) || "";
  const readsOwn =
    g.name === "own" && g.phase === "answer" && g.answer && say === `${g.answer.replace(/[.!?]+$/, "")}.`;
  tv.classList.toggle(
    "shown",
    // Вопрос и варианты уже на экране, Аркадий читает их без номеров.
    cinema ||
      potter ||
      !!readsOwn ||
      (!!say && (g.phase === "rules" || g.phase === "title" || g.phase === "react")) ||
      (!!say && !end && (say.endsWith(g.text) || (!!g.note && say.endsWith(g.note)))),
  );
}

/** В узкой колонке каждый вариант переносится отдельно от соседних. */
function frameQuestion(box: HTMLElement, text: string) {
  if (box.textContent === text && box.firstElementChild) return;
  box.textContent = "";
  for (const [i, line] of text.split("\n").entries()) {
    const row = document.createElement(i ? "span" : "b");
    row.textContent = line;
    if (i) box.append("\n");
    box.append(row);
  }
}

// Кадры с золотой рамкой должны обновиться и на ТВ с суточным кэшем фотографий.
const pictureUrl = (name: string) => `/art/${name}${name.startsWith("potter") ? "?gold" : ""}`;
let picture = "";
// Одна запасная картина: вместе с той, что на экране, в памяти их не больше двух
const spare = new Image();
let coming = "";
/** Берёт картины заранее, по одной и по порядку */
function takeAhead(names: (string | null)[]) {
  const line = names.filter((x): x is string => !!x);
  if (!line.length || line.join() === coming) return;
  coming = line.join();
  const next = () => {
    const name = line.shift();
    if (name) spare.src = pictureUrl(name);
  };
  spare.onload = spare.onerror = next;
  next();
}
/** asks: вопрос ещё без ответа, картина в нём своя */
function drawPicture(name: string | null, soon: string | null, asks: boolean) {
  tv.classList.toggle("art", !!name);
  if (!name) {
    picture = ""; // ушли с картины: сорванную больше не просим
    return takeAhead([soon]); // правила или вопрос без картины: самое время взять следующую
  }
  if (name === picture) return;
  picture = name;
  const pic = $<HTMLImageElement>("pic");
  // Картина прошлого вопроса под новым сбивает с толку: пока своя едет, место пустое. Кадр до ответа ждёт на экране
  if (asks) pic.classList.add("late");
  pic.onload = () => {
    pic.classList.remove("late");
    // В «Что за кадром?» ответ это тот же кадр целиком, имена у них парные (server/frames.ts)
    takeAhead([name.indexOf("frame") ? null : name.replace("frame", "scene"), soon]);
  };
  // Связь моргнула: без повтора картины не было бы до конца вопроса
  pic.onerror = () => setTimeout(() => picture === name && (pic.src = pictureUrl(name)), 2000);
  pic.src = pictureUrl(name);
}

// Передача

const SONYA = "Соня, наш корреспондент. Пока без изменений";
function drawStory(p: View) {
  const s = p.mode === "story" ? p.story : null;
  const live = $("live").lastChild!;
  const news = s && s.slide && s.slide.kind === "live" ? s.slide.text || s.slide.title : SONYA;
  if (live.textContent !== news) live.textContent = news;
  // В игре это уже решил drawGame. В остальных режимах не сбрасываем и не возвращаем класс дважды.
  const c = s?.slide;
  if (p.mode !== "game" || !p.game)
    tv.classList.toggle("shown", !!(c && (c.toon || (c.text && p.say && p.say.endsWith(c.text)))));
  if (!s) return;
  const box = $("story");
  const classes = `${(c && c.kind) || "plain"}${c && c.text ? "" : " bare"}`;
  if (box.className !== classes) box.className = classes;
  const [head, title, text, note, foot] = box.children as unknown as HTMLElement[];
  write(head!.children[0]!, c ? c.tag : s.title);
  write(head!.children[1]!, s.total ? `${s.step + 1} из ${s.total}` : "");
  write(title!, c ? c.title : "Минуту, поправляю галстук");
  write(text!, (c && c.text) || "");
  write(note!, (c && c.note) || "");
  note!.classList.toggle("on", !!c && !!c.note);
  write(foot!, !c ? "" : p.remotes > 0 ? "На телефоне: «Дальше»" : "◀ ▶ листать   ОК: дальше   Назад: меню");
}

// Плашка с названием песни

/** Нажали ▶ один раз: до этого времени показываем, какая песня следующая */
let peek = 0;
let plateSong = "";
let previewing = false;
function drawPlate(ahead = false) {
  if (!S) return;
  // Без связи запас песен может кончиться, тогда объявлять нечего
  // «Дальше» пропускает и рекламу: обещаем песню после неё
  const next = ahead && S.next.find((x) => !isAd(x));
  const song = next || S.song;
  if (plateSong === song.id && previewing === !!next) return;
  const [label, title, artist] = child("now", 0).children as unknown as HTMLElement[];
  write(label!, next ? "Дальше в эфире" : "Сейчас играет");
  previewing = !!next;
  // Включилась та песня, которую анонсировали: название и исполнитель уже на месте.
  if (plateSong === song.id) return;
  plateSong = song.id;
  write(title!, song.title);
  write(artist!, song.artist);
}
/** Нулевой канал раз в минуту подмигивает. */
function hello() {
  $("logo").classList.add("hi");
  setTimeout(() => $("logo").classList.remove("hi"), 700);
}
function announce() {
  if (!S || stage() !== "clip" || ident) return;
  // Очередь уже сдвинулась, но в плеере ещё предыдущая песня. Держим её титр до первого нового кадра.
  if (leaving || fresh || loaded !== S.n) return;
  const t = video.currentTime;
  // Поверх рекламы дальше ничего: внизу кадра у неё условия и адрес
  const ad = isAd(S.song);
  const last = (!ad && video.duration - t < 9) || Date.now() < peek;
  const visible = $("now").classList.contains("show");
  // Уже показанный анонс не прячем в первую секунду новой песни.
  const on = last || (visible ? t < (ad ? 4 : 9.5) : t > 0.8 && t < (ad ? 3 : 6.5));
  // После одиночного ▶ анонс уезжает со своим текстом, даже когда класс show уже снят.
  if (on || !previewing) drawPlate(last);
  if (on === visible) return;
  $("now").classList.toggle("show", on);
}

// Отсчёт

let shown = "";
function tick() {
  const c = countdown();
  const [title, text] = child("till", 0).parentElement!.children as unknown as HTMLElement[];
  write(title!, c.title);
  write(text!, c.text);
  if (S?.on && !eve.scene && c.due && shown !== c.text) {
    shown = c.text;
    tillUntil = Date.now() + 13_000;
  }
  $("till").classList.toggle("on", !S?.on || Date.now() < tillUntil);
}
// Ход эфира. Таймеры вместо кадров: слабому телевизору 12 раз в секунду хватает с запасом

const count = () => {
  const { clip } = S!.song;
  const talk = !aside ? "" : announcing && !jealous ? "song" : "answer";
  gap.step(
    place(),
    S!.n,
    loaded === S!.n && !leaving,
    talk,
    player,
    () => !!ready(clip),
    () => headed(clip),
  );
};
let crossed = 0;
let parked = 0;
/** Полотно рисует air/live-cut.js: сначала ставит за край экрана, потом везёт */
function ahead(intoAd: boolean) {
  tv.dispatchEvent(new CustomEvent("ahead", { detail: { direction: intoAd ? 1 : -1 } }));
}
function cross(intoAd: boolean, previous?: number) {
  const detail = { direction: intoAd ? 1 : -1, ready: () => loaded !== previous && !fresh && !leaving };
  tv.dispatchEvent(new CustomEvent("cross", { detail }));
}
/** Глушит клип под голосом и возвращает звук после него. now: ждать, пока клип стихнет, уже некогда. Немым отрывком и
 *  запретом браузера ведают другие. В полночь и в «Особый момент» клип стихает и уходит: вернули бы звук «Немому клипу»,
 *  он выдал бы ответ */
function muffle(m: Media | null, now = locked) {
  if (!jealous || blocked || opening || moment.on || eve.scene || player !== video || (m && m.mute)) return;
  if (video.muted === hushed()) return;
  // Оборвать волну на полной громкости значит громко щёлкнуть. Сначала клип стихает в step(), и возвращается тоже с тишины
  if (!now && hushed() && !video.paused && video.volume > FAINT) return;
  if (!hushed()) video.volume = Math.min(video.volume, FAINT);
  video.muted = hushed();
  // Вернуть звук без нажатия Safari может не дать и остановит клип: run() тогда попросит нажать
  if (!video.muted) setTimeout(run, 150);
}

function step() {
  if (!S || swap.passing) return;
  count();
  if ((document.hidden ? player : video).readyState > 1) fresh = false; // кадр важен, только пока на него смотрят
  const left = player.duration - player.currentTime;
  // На стыке с рекламой вместо затемнения закрываем экран полотном до конца клипа.
  const ending = loaded > 0 && left < 0.7;
  const edge = loaded === S.n && stage() === "clip" && isAd(S.song) !== isAd(S.next[0]);
  // При пропуске ролик ещё 700 мс стихает. До смены видео его закрывает полотно, без затемнения.
  const wipe = (ending && edge) || (leaving && adCut);
  if (edge && left < 2.5 && parked !== loaded) {
    parked = loaded;
    ahead(isAd(S.next[0]));
  }
  if (edge && left < 0.85 && !player.paused && crossed !== loaded) {
    crossed = loaded;
    cross(isAd(S.next[0]), loaded);
  }
  tv.classList.toggle("swap", ((leaving || ending) && !wipe) || (loaded > 0 && fresh));
  if (tv.classList.contains("wait") && loaded && moving() && !tv.classList.contains("swap"))
    tv.classList.remove("wait");
  if (opening === "on" && video.currentTime > 0 && tv.matches(".power:not(.lit)")) lightUp();
  const m = piece();
  if (m && m.mute && !video.muted) video.muted = true;
  let want = target();
  if (hushed()) want = Math.min(want, 0.01);
  let now = false;
  if (opening === "on") want = prelude.under(early(), want, master() * S.song.gain);
  else if (prelude.on() && loaded) [want, now] = prelude.hand(player, want, continues());
  muffle(m);
  want = Math.min(1, want);
  const delta = want - player.volume;
  if (S.mute && player.volume) player.volume = 0;
  else if (delta !== 0)
    // Последний шаг доводим точно до цели. У звуковой дорожки в фоне таймер слишком редкий для плавности.
    player.volume =
      now || player !== video || Math.abs(delta) <= 0.004
        ? want
        : player.volume + delta * (hushed() ? 0.35 : Date.now() < gentleUntil ? 0.11 : 0.45);
  // Пока отрывок грузится, на доске заставка. Реклама доиграла: на её место возвращается открытый кадр
  const cut = !!m && S.mode === "game" && !eve.scene;
  const over = video.ended && tv.classList.contains("cinema");
  tv.classList.toggle("dull", cut && (loaded >= 0 || video.readyState < 2 || over));
  monitor.step(
    loaded < 0 && S.on && !S.paused && !moment.on && !eve.scene,
    loaded > 0 && !fresh && !video.seeking && video.readyState > 2,
  );
  moment.step();
  // «Особый момент» и «На ТВ»: песня плавно стихает и только потом замирает
  if ((moment.on || (eve.scene && eve.scene !== "film") || S.mode === "tv") && !player.paused && player.volume < 0.02) {
    report();
    player.pause();
  }
  eve.step();
  if (tv.classList.contains("talk")) {
    // На паузе молчит и рот. У полуночи и «Особого момента» паузы нет
    const mute = frozen || (S.paused && !eve.scene && !moment.on);
    tv.classList.toggle("open", !mute && Math.random() < 0.55);
    if (!eve.scene && !moment.on) follows();
  }
  if (moment.on || eve.scene) return;
  nearEnd();
  const lyricsOn = S.kar && stage() === "clip" && loaded === S.n && !leaving && !fresh;
  drawKaraoke(lyricsOn ? video.currentTime - S.song.shift + 0.1 : null);
  announce();
}
/** Соня спит: иногда поведёт ухом, махнёт хвостом или проверит одним глазом, на месте ли все. */
let nextIdle = 0;
function idle() {
  if (seconds < nextIdle) return;
  nextIdle = seconds + 5 + Math.floor(Math.random() * 6);
  const dice = Math.random();
  const [move, ms] = dice < 0.4 ? ["twitch", 700] : dice < 0.8 ? ["flick", 1600] : ["peek", 2600];
  tv.classList.add(move as string);
  setTimeout(() => tv.classList.remove(move as string), ms as number);
}
let seconds = 0;
/** СМС-чат живёт поверх клипа и в студии, в играх и передачах молчит, уступает место отсчёту под часами.
 */
const smsFree = () =>
  !!S &&
  S.on &&
  S.sms &&
  !isAd(S.song) &&
  (S.mode === "clip" || S.mode === "studio") &&
  !$("board").classList.contains("on") && // доска с названием стоит там же, где облако
  !S.paused &&
  !opening &&
  !ident &&
  !eve.scene &&
  !S.weak && // на телефоне она закрыла бы облако
  Date.now() > tillUntil;
/** Когда экран трогали в последний раз. Курсор отмечает onpointermove */
let touched = 0;
for (const x of ["keydown", "pointerdown"]) pin(window, x, () => (touched = performance.now()), true);
/** Вечер не включён, и рядом никого: терять нечего, новую версию берём простым обновлением */
const restful = () =>
  quiet({
    off: !!S && !S.on && linked(),
    wide: filled(),
    open: padOpen() || asks(),
    calm: performance.now() - touched,
  });
/** Новая страница уже сказала, что эфир у неё идёт */
let settled = false;
/** Песня пошла со звуком, или ей и не положено идти: пока подключались, включили игру, выключили вечер.
 *  На паузе ждём её кадра: не откроется, и вечер вернётся к прежней странице, пока она ещё здесь */
const fine = () => {
  if (!S || blocked || halted) return false;
  if (!S.on || moment.on || eve.scene) return true;
  const parked = S.paused && (S.mode === "clip" || S.mode === "menu");
  if (!parked && (S.paused || S.mode !== "clip")) return true;
  if (loaded !== S.n || player.error) return false;
  return parked ? player.readyState > 1 : !player.paused && (!player.muted || hushed()) && moving();
};
function settle() {
  // Оборвалась связь: прежнюю не отпускаем, пока она у нас не живая. linked() верит в неё ещё несколько секунд
  if (settled || !here || !post.open() || !fine()) return;
  if (!welcome() && giveUp("not wanted any more")) return;
  settled = true;
  claim();
  sing();
}
const swap = makeSwap({
  room: () => room,
  picture: tv,
  calm: () => video.currentTime > 10 && video.readyState > 3 && !!S?.next[0] && enough(S.next[0].clip),
  now: () => ({
    linked: linked(),
    seen: !document.hidden,
    clip: !!S && S.on && S.mode === "clip" && !S.paused,
    paused: !!S && S.on && S.paused && (S.mode === "clip" || S.mode === "menu"),
    still: performance.now() - Math.max(touched, posed.at),
    woke: woke(),
    // frozen: пауза застала его на полуслове, и договорить он должен здесь
    talk: aside || frozen || !voice.paused || !!S?.thinking,
    open: !!S && (S.panel !== null || S.card !== null || S.qr || padOpen() || asks()),
    held: !!held,
    scene: !!opening || ident || moment.on || !!eve.scene || !!S?.midnight?.drill || joined,
    at: local(),
  }),
  give() {
    count(); // песня могла смениться только что
    gap.pass();
    const kit = { stock: bequeath(), shown: bubble.shown() };
    // На паузе песня та же, и продолжать её с того места, где она стоит
    const same = loaded === S!.n && !!player.duration;
    if (same) report();
    miss(same ? { ...S!, pos: player.currentTime } : S!);
    moment.clear();
    tv.classList.add("swap");
    loaded = 0;
    playing = "";
    lift(video);
    return kit;
  },
  stay() {
    const { view, at } = missed!;
    missed = S = null;
    spoiled = true;
    cue = "";
    claim();
    seat(video);
    seated();
    drawLock?.watch();
    // Один экран песню не начинал, и она ждёт нас там, где стояла. На соседнем она шла и без нас
    const gone = view.tvs > 1 && !view.paused ? (Date.now() - at) / 1000 : 0;
    take({ ...view, pos: view.pos + gone });
  },
  leave() {
    if (held) release();
    post.end();
    unpin();
    onclick = onkeydown = onkeyup = onpopstate = onpointermove = null;
    drawLock?.end();
    drawLock = undefined;
    closeStock();
    eve.close();
    tape.close();
    closeSound();
    // Остальное заводится на один раз и без эфира ничего не найдёт. Перебирать все таймеры окна нельзя: среди них чужие
    for (const x of beats) clearInterval(x);
    S = null;
  },
});
/** На экране просьба нажать на пульте телевизора */
const asks = () => blocked || !!halted || $("warn").classList.contains("on") || Date.now() < wanted;
/** Что на экране и с какого времени: меню на паузе листают и с телефона */
let posed = { is: "", at: 0 };
function second() {
  if (pulse()) {
    // Связь и тишина, что были до сна, уже не в счёт
    unheard();
    posed.at = performance.now();
  }
  const is = S ? [S.on, S.paused, S.mode, S.n, S.seek, S.sel, S.card, S.vol, S.mute].join() : "";
  if (posed.is !== is) posed = { is, at: performance.now() };
  const fresh = demo || inPhone ? "" : stale("tv");
  const mark = fresh && queue(fresh) ? fresh : "";
  if (mark) void renew("tv", mark, restful, () => reloadRoom("room", room));
  swap.second(mark);
  if (swap.passing || (heir && !S)) return;
  const on = !!S && S.on && !S.paused;
  if (heir) {
    // Гостя, его минуты и Метрику ведёт внешнее окно: страница для них всё та же
    inform(home, "tick", { on });
    settle();
  } else {
    watching(on);
    metrika(on);
  }
  if (moment.on) return bubble.step(false);
  seconds++;
  tick();
  bubble.step(smsFree());
  drawClock();
  if (S && S.mode === "tv") drawDial();
  if (seconds % 60 === 20) hello();
  if (!S || stage() === "clip" || S.mode === "tv") return;
  if (stage() === "rest") return idle();
  tv.classList.toggle("tw", seconds % 2 === 0);
  if (seconds % 5) return;
  tv.classList.add("blink");
  setTimeout(() => tv.classList.remove("blink"), 140);
}
makeFlakes();
every(step, 80);
every(second, 1000);
// На телефоне и главной часто листают песни. Берём одну следующую со второй половины текущей.
const oneAhead = !!(demo || inPhone);
const saver = !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
// Начала берём на телефоне и компьютере. На слабый телевизор память и диск не тратим, на лендинге песни только пробуют
const begins = (inPhone || (pc && !telly)) && !saver && /^Google/.test(navigator.vendor);
// Без уборки запаса и клип из обхода остался бы на странице до конца вечера.
const stocking = !oneAhead || !saver;
if (stocking) {
  // Видео из WebKit по ссылке из воркера здесь не проверить, а беда с местом бывает только на Android
  if (!/^Apple/.test(navigator.vendor)) carry(home as typeof window, carrier);
  every(() => {
    // Эфир ещё не наш: запасом распоряжается прежняя страница
    if (!S?.on || (heir && !settled)) return;
    // Пока идёт опенинг, первый клип вечера скачивается целиком: в студии он пойдёт сразу
    if (opening) {
      if (!demo && opening === "on" && video.currentTime > 3 && video.readyState > 3) stock([], [S.song], true);
      return;
    }
    if (leaving || !playing) return;
    const calm = oneAhead
      ? !document.hidden && !video.paused && loaded === S.n && video.currentTime > video.duration / 2
      : video.currentTime > 4 || video.paused;
    // Песня идёт звуком, экран телефона погас: в видео ещё стоит прошлый клип
    const ours = [playing, filmed, S.song.clip];
    const seen = !document.hidden && player === video && loaded === S.n && !video.paused && video.readyState > 2;
    const first = begins && heads(ours, S.next, { n: S.n, left: lead(video), goes: seen && headsOn(), at: local() });
    stock(ours, oneAhead ? S.next.slice(0, 1) : S.next, video.readyState > 3 && calm && !first);
  }, 1000);
}
if (inPhone)
  void lazy(() => import("./solo.ts"), true).then((x) => {
    const trouble = () => (minor() ? "" : halted);
    phone = x.mount({
      tv,
      video,
      voice: speaker,
      state: () => S,
      songHeld: () => ident || moment.on,
      run,
      unblock,
      freeze,
      master,
      skip,
      trouble,
      again,
      listen,
      film,
      player: () => player,
    });
    if (S) phone.show(S);
  });
// У телевизора экрана блокировки нет, а кнопки его пульта и так приходят клавишами
if (!telly)
  void Promise.all([lazy(() => import("./lock.ts")), aired]).then(([x]) => {
    if (swap.passing) return; // ехал так долго, что эфир уже не у нас
    const busy = () => (moment.on || eve.scene ? "away" : opening === "on" || ident ? "film" : "");
    drawLock = x.mount({
      video,
      player: () => player,
      state: () => S,
      run,
      act,
      skip: () => skip(false),
      busy,
      asleep,
    });
  });
if (!heir) second();

// Весь экран. Браузер разрешает его только по нажатию на самом телевизоре

type Full = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
async function fullscreen() {
  if (!canFull()) return;
  const e = whole as Full;
  try {
    await (e.requestFullscreen ?? e.webkitRequestFullscreen)?.call(e);
  } catch {
    // Некоторые телевизоры и так показывают сайт на весь экран
  }
}
/** TV Bro на просьбу о полном экране открывает в своём плеере один клип: ни кода, ни Аркадия, ни меню */
function canFull() {
  return !("TVBro" in window) && whole.ownerDocument.fullscreenEnabled !== false && !!whole.requestFullscreen;
}
/** e: развернули или свернули прямо сейчас */
function sizeChanged(e?: Event) {
  const on = filled();
  document.body.classList.toggle("wide", on || !canFull());
  write($("wide"), `${on ? "Выйти из полноэкранного режима" : "На весь экран"}${pc ? " (F)" : ""}`);
  if (e && on && pc) hud("F: выйти из полноэкранного режима", 4000);
  if (sized()) post({ full: on });
}
/** Можно ли разворачивать этот экран с телефона. У эфира в самом телефоне своя рамка */
function sized() {
  return !inPhone && canFull();
}
function grant(e: Event) {
  if (Date.now() > wanted || !e.isTrusted || (e as KeyboardEvent).key === "Escape") return;
  wanted = 0;
  e.preventDefault();
  e.stopImmediatePropagation();
  hud("");
  unblock();
  void fullscreen();
}
pin(window, "keydown", grant, true);
pin(window, "click", grant, true);
/** Кнопка в меню и на пульте. С телефона браузер телевизора войти в полный экран не даёт, только выйти:
 *  просим одно нажатие. was: что видел телефон, экраны могут быть развёрнуты вразнобой */
async function toggleFull(here: boolean, was = filled()) {
  wanted = 0;
  if (was) return void (filled() && whole.ownerDocument.exitFullscreen());
  if (filled()) return;
  if (!canFull()) return hud("Этот браузер не умеет на весь экран", 5000);
  await fullscreen();
  if (filled() || here) return;
  const how = pc ? "нажмите любую клавишу" : demo ? "нажмите на телевизор" : "нажмите ОК на пульте телевизора";
  hud(`На весь экран: ${how}`, 15_000);
  wanted = Date.now() + 15_000;
}
if (!heir) pin(whole.ownerDocument, "fullscreenchange", sizeChanged);
sizeChanged();
$("full").onclick = (e) => {
  e.stopPropagation();
  unblock();
  void fullscreen();
};
if (demo) {
  // «Начать вечер» нажимает за гостя лендинг. На своём экране щелчок по ней ловит onclick всей страницы
  $("big").onclick = (e) => {
    e.stopPropagation();
    unblock();
    if (!S?.on) act("ok");
    else if (S.paused) act("play");
  };

  $("big").style.display = $("again").style.display = $("first").style.display = "none";
}

// Пульт потерялся: показываем код заново. На стартовом экране кнопка выбирается стрелками телевизора
let chosen = "";
function choose(what: string) {
  chosen = what;
  $("again").classList.toggle("on", what === "again");
  $("big").classList.toggle("off", !!what); // жёлтая та, которую нажмёт ОК
  if (!demo) $("ways").firstElementChild!.classList.toggle("pick", what === "home");
}
for (const id of ["again", "again2", "pair"])
  $(id).onclick = (e) => {
    e.stopPropagation();
    unblock();
    act("qr");
  };

$("wide").onclick = (e) => {
  e.stopPropagation();
  unblock();
  void toggleFull(true);
};
for (const id of ["first", "learn"])
  $(id).onclick = (e) => {
    e.stopPropagation();
    unblock();
    act("guide");
  };

/** Указатель и кнопка видны, только пока двигают мышь или курсор пульта. */
let still: ReturnType<typeof setTimeout> | undefined;
onpointermove = () => {
  touched = performance.now();
  document.body.classList.remove("still");
  clearTimeout(still);
  still = setTimeout(() => document.body.classList.add("still"), 3000);
};
document.body.classList.add("still");

// Клавиатура

// key, а не code: пульты телевизоров code не присылают
const KEYS: Record<string, string> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Enter: "ok",
  Escape: "back",
  Backspace: "back",
  " ": "play",
  MediaPlayPause: "play",
  MediaTrackNext: "next",
  MediaTrackPrevious: "prev",
  "+": "vp",
  "=": "vp",
  "-": "vm",
};
// А на клавиатуре важно место клавиши: в любой раскладке она делает одно и то же
const CODES: Record<string, string> = {
  KeyM: "mute",
  KeyN: "next",
  KeyQ: "qr",
  KeyR: "qr",
  KeyK: "kar",
  Space: "play",
  Equal: "vp",
  Minus: "vm",
};
const meant = (e: KeyboardEvent) => CODES[e.code] ?? KEYS[e.key];
function unblock() {
  if (!blocked) return false;
  blocked = false;
  warn();
  if (!demo || opening || jealous) video.muted = !opening && !!piece()?.mute;
  if (!again(true)) run();
  if (inPhone && opening === "on") patience();
  // Нажатие браузеру не подошло, и он остановил клип: снова пускаем без звука
  setTimeout(run, 150);
  // Аркадий начал без звука: повторяет ту же фразу
  if (S?.voice && aside && tv.classList.contains("talk") && voice.paused && !frozen) {
    clearTimeout(talking);
    speak();
  }
  return true;
}
/** «Назад» на многих телевизорах не клавиша, а «прошлая страница»: ушли бы с эфира посреди песни.
 *  Держим в истории свою ступеньку. До начала вечера уйти можно, а на компьютере это обычная кнопка браузера */
function stay() {
  if (S?.on && !demo && !inPhone && !pc && home.history.state !== "эфир") home.history.pushState("эфир", "");
}
onpopstate = () => {
  if (!S?.on || history.state === "эфир") return;
  stay();
  dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
};
onclick = (e) => {
  openSources(true);
  stay();
  moment.poke();
  eve.poke();
  if (S && !S.on) return begin(e);
  // Телевизор с курсором вместо ОК присылает щелчок. Если прислал и то и другое, считаем один раз.
  // На паузе щелчок это «играть»: сломанный клип откроем заново, когда сервер её снимет
  if (
    unblock() ||
    (!S?.paused && again(true)) ||
    !telly ||
    demo ||
    inPhone ||
    !S?.on ||
    (S.mode === "menu" && !S.paused) ||
    Date.now() - okAt < 800
  )
    return;
  dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
};
/** До начала вечера щелчок куда угодно это ОК: TV Bro клавишу Enter странице не отдаёт, только щелчок под курсором.
 *  Мимо меню внизу и доски с кодом не считаем: метили в них. Двойной щелчок не должен поставить вечер на паузу */
function begin(e: Event) {
  if (demo || inPhone || padOpen() || (e.target as Element).closest("#ways") || Date.now() - okAt < 800) return;
  choose("");
  dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
  okAt = Date.now();
}
let okAt = 0;
/** Стрелка плеера, которую ещё держат: коротко это кнопка, долго это перемотка */
let held = "";
/** Какая песня шла, когда её нажали */
let heldOn = 0;
let heldTimer: ReturnType<typeof setTimeout> | undefined;
let wound = 0;
let woundAt = 0;
let windTo = 0;
function wind(a: string) {
  clearTimeout(heldTimer);
  if (Date.now() - woundAt < 450) return;
  if (!wound) windTo = player.currentTime;
  woundAt = Date.now();
  windTo += (a === "left" ? -1 : 1) * (wound++ < 5 ? 10 : 25);
  windTo = Math.max(0, Math.min(player.duration - 12, windTo));
  if (loaded > 0 && player.duration) act("seek", windTo, heldOn);
}
const isPlayer = () =>
  !!S && !moved && S.on && !S.paused && !moment.on && (S.mode === "clip" || S.mode === "rest") && S.panel === null;
/** Отпустили. Сюда же приходим по таймеру: не все пульты сообщают об этом */
function release() {
  clearTimeout(heldTimer);
  if (held && !wound) act(held, undefined, heldOn);
  held = "";
}
onkeyup = (e) => {
  if (held && KEYS[e.key] === held) release();
};
onkeydown = (e) => {
  // Нажатие, которое в рамку передал shell.ts, такое же настоящее. Свои щелчки мы шлём окну, а он странице
  if (e.key === "Enter" && (e.isTrusted || (heir && e.target === document.body))) okAt = Date.now();
  openSources(true);
  stay();
  moment.poke();
  eve.poke();
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.repeat && e.key === "Enter") return e.preventDefault(); // ОК держат: это одно нажатие, а не вечер и сразу пауза
  if (padOpen()) {
    e.preventDefault();
    return padKey(e.key);
  }
  if (e.code === "KeyF" && !e.repeat) {
    // На лендинге весь экран занимает не рамка, а телевизор вокруг неё
    if (demo) return parent.postMessage({ key: e.key, code: e.code }, location.origin);
    return void (filled() ? whole.ownerDocument.exitFullscreen() : fullscreen());
  }
  if (eve.scene) {
    const a = meant(e);
    if (a) e.preventDefault();
    if (unblock()) return;
    if ((a === "next" || a === "right") && !e.repeat && eve.scene === "film") return act("next");
    return a === "back" ? eve.back() : a === "vp" || a === "vm" || a === "mute" ? act(a) : undefined;
  }
  if (S && S.on && S.qr && e.key === "ArrowDown" && !demo) {
    e.preventDefault();
    return openPad(true);
  }
  if (S && !S.on) {
    const ready = $("hello").classList.contains("ready");
    if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      if (e.key === "ArrowUp") {
        void fullscreen();
        return act("guide");
      }
      if (e.key === "ArrowDown") return demo ? undefined : openPad(true);
      const stops = ready ? ["again", "home"] : ["home"];
      const next = stops.indexOf(chosen) + (e.key === "ArrowLeft" ? -1 : 1);
      return choose(next < -1 ? stops[stops.length - 1]! : (stops[next] ?? ""));
    }
    if (/^\d$/.test(e.key) && !demo) {
      openPad(true);
      return padKey(e.key);
    }
    if (e.key === "Enter" && chosen) {
      e.preventDefault();
      if (chosen === "home") return ($("ways").firstElementChild as HTMLElement).click();
      return act("qr");
    }
  }
  // Любая кнопка, кроме громкости и паузы, пропускает опенинг. Если звук ждал нажатия, первая его включает
  if (opening === "on" && !/^(vp|vm|mute)$/.test(meant(e) ?? "")) {
    e.preventDefault();
    if (!e.repeat && !unblock()) {
      if (meant(e) === "play") act("play");
      else if (!S?.paused || e.key === "Enter") skip(e.key === "Enter");
    }
    return;
  }
  const wasBlocked = unblock();
  if (e.key === "Enter" && (wasBlocked || !S?.on)) void fullscreen();
  if (wasBlocked) return;
  // Нумерация каналов на экране начинается с единицы. Ноль на пульте — десятый.
  if (S?.mode === "menu" && !S.paused && !moment.on && !eve.scene && !moved && /^\d$/.test(e.key)) {
    e.preventDefault();
    const tile = TILES[(Number(e.key) || 10) - 1];
    if (tile && !e.repeat) act("tile", tileKey(tile));
    return;
  }
  const jump = { BracketLeft: -15, BracketRight: 15 }[e.code];
  // Дальше не идём: в немецкой и испанской раскладке на месте «]» стоит «+»
  if (jump) return void (loaded > 0 && player.duration && act("seek", player.currentTime + jump));
  const a = meant(e);
  if (!a) return;
  e.preventDefault();
  if (a === "ok" && S && S.mode === "menu" && S.sel === WIDE && !moved && !S.paused && !moment.on)
    return void toggleFull(true);
  // На паузе кнопки не листают вслепую: ОК продолжает, стрелки ждут
  if ((a === "ok" || a === "play") && isPlayer() && again(true)) return;
  const waits = S && S.on && S.paused && S.mode !== "tv" && !moment.on && /^(up|down|left|right|ok|back)$/.test(a);
  if (waits && a !== "ok") return;
  if ((a === "left" || a === "right") && isPlayer()) {
    if (held === a) return wind(a);
    held = a;
    heldOn = S!.n;
    wound = woundAt = 0;
    clearTimeout(heldTimer);
    heldTimer = setTimeout(release, 900);
    return;
  }
  act(waits ? "play" : a);
};

// Нас держит в рамке прежняя версия страницы: грузимся молча, а в эфир выходим, когда позовут (swap.ts)
if (heir) {
  // Она уходит на полном экране и в темноте между песнями: с этого и начинаем
  tv.classList.remove("idle");
  tv.classList.add("covered", "swap");
  tv.dataset.m = "clip";
  wait(
    (kit) => {
      seat(video);
      seated();
      tie(video, "progress", () => settled || video.readyState > 2 || inform(home, "loads"));
      inherit(kit.stock);
      bubble.recall(kit.shown);
      bubble.step(false); // как после любой смены песни: сначала её название, потом чат
      onAir();
      sizeChanged();
      for (const start of clocks) start();
      post.connect();
    },
    () => {
      // До сих пор внешнее окно не трогали: не вышло бы, убрать за нами было бы некому
      pin(whole.ownerDocument, "fullscreenchange", sizeChanged);
      sizeChanged();
    },
  );
}
