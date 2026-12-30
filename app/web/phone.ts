/** Весь вечер на одном телефоне: сверху эфир, под ним тот же пульт.
 *  Эфир это обычная страница телевизора в рамке, поэтому логика у них одна. Здесь только то, чего нет у пульта от телевизора. */
import { type Asked, follow, frame as picture } from "./song-link.ts";
import { save, saveRoom } from "./storage.ts";
import "./phone.css";
import qrcode from "qrcode-generator";
import type { View } from "../shared.ts";
import { $, all, icon } from "./dom.ts";
import { LEGENDS } from "./legend.ts";
import { midnightOn } from "./parts/midnight.ts";
import type { Screen } from "./solo.ts";
import { TOUR } from "./tour.ts";
import { tune } from "./tuning.ts";

type Remote = {
  room: string;
  /** Эфир уже попросили на лендинге: второго нажатия не ждём */
  hurry: boolean;
  /** Пришли по ссылке на песню: эфир начнётся с неё */
  song: Asked | null;
  act: (a: string, x?: string | number) => boolean;
  open: (page: string) => void;
  off: (title?: string, text?: string) => void;
  state: () => View | null;
  /** Команда без вибрации. false: связи нет */
  send: (a: string, x: string | number) => boolean;
};
export type Phone = Awaited<ReturnType<typeof mount>>;

const SMALL = "M21 11V5H3v14h8M13 14h8v6h-8z";
const FULL = "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5";
/** Телефон лежит. По «landscape» не судим: с открытой клавиатурой страница и стоя шире, чем выше. То же условие в phone.css */
const lying = matchMedia("(min-width: 500px) and (min-aspect-ratio: 3/2) and (max-height: 520px)");

function make<K extends keyof HTMLElementTagNameMap>(tag: K, id = "", text = "") {
  const e = document.createElement(tag);
  if (id) e.id = id;
  if (text) e.textContent = text;
  return e;
}

export async function mount({ room, hurry, song: asks, act, open, off, state, send }: Remote) {
  document.title = "Нейрогонёк: эфир на телефоне";
  document.body.classList.add("solo");
  document.documentElement.classList.add("pinned");
  // Рамка браузера сливается с кадром, а клавиатура ужимает страницу, а не ложится поверх поля
  for (const m of document.querySelectorAll<HTMLMetaElement>("meta[name=theme-color]")) m.content = "#000000";
  const viewport = document.querySelector<HTMLMetaElement>("meta[name=viewport]")!;
  viewport.content += ",interactive-widget=resizes-content";

  /** Песня из ссылки, пока она не пошла */
  let song = asks;
  /** Когда её попросили у сервера. Нажатие могло пропасть вместе со связью: не дождались, возвращаем кнопку */
  let called = 0;
  let pressed = false;
  if (song) save("opener", "1"); // рамка кино уже не покажет

  // Кадр
  const air = make("section", "air");
  air.ariaLabel = "Эфир";
  const frame = make("iframe");
  frame.src = `/tv#solo-${room}`;
  frame.title = "Эфир";
  frame.allow = "autoplay; fullscreen; picture-in-picture; screen-wake-lock";
  const tap = make("button", "tap");
  tap.ariaLabel = "Кнопки эфира";
  const over = make("div", "over");
  over.innerHTML = `<button data-a="play" aria-label="Пауза"><svg viewBox="0 0 24 24" aria-hidden="true"><path d=""/></svg></button><button id="small" aria-label="Клип в окошко" hidden>${icon(SMALL)}</button><button id="wide" aria-label="На весь экран">${icon(FULL)}</button>`;
  const veil = make("div", "veil");
  veil.innerHTML = `<div id="from" hidden><img alt=""><b></b><span></span></div><button id="begin"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg><span></span></button><small></small>`;
  const from = veil.firstElementChild as HTMLElement;
  if (song) {
    picture(from.querySelector("img")!, song);
    const name = from.querySelector("b")!;
    name.textContent = song.title;
    name.classList.toggle("long", song.title.length > 12);
    from.querySelector("span")!.textContent = song.artist;
  }
  air.append(frame, tap, over, veil);
  document.querySelector("main")!.before(air);
  const screen = () => (frame.contentWindow as (Window & { screenApi?: Screen }) | null)?.screenApi;
  over.querySelector<HTMLElement>("[data-a]")!.onclick = () => act("play");

  // Пульт: вместо кнопок со стрелками плеер из вкладки «Музыка»
  document.querySelector(".ring")!.before($("seek"), document.querySelector(".acts")!);
  document.querySelector(".acts")!.append($("hush")); // строки с водителем тут нет
  // Круга на этом телефоне нет: Аркадий и СМС-чат встают рядом под громкостью
  const speak = make("div", "speak");
  speak.className = "g g2";
  speak.append($("chat"), $("texts"));
  document.querySelector(".vol")!.after(speak);
  $("chat").lastElementChild!.textContent = "Спросить Аркадия";
  $("texts").lastElementChild!.textContent = "Написать в эфир";
  $("screen").querySelector("[data-a=back]")!.parentElement!.classList.add("away");
  const read = make("div", "read");
  $("play").prepend(read);
  const more = document.querySelector("#evening")!;
  const link = `${location.origin}/remote#${room}`;
  const q = qrcode(0, "M");
  q.addData(link);
  q.make();
  const invite = make("div", "invite");
  invite.innerHTML = `<b>Второй телефон</b><p>Наведите его камеру на код, и он станет вторым пультом</p><div class="qr">${q.createSvgTag({ cellSize: 4, margin: 4, scalable: true })}</div><b>Телевизор</b><p>Откройте на нём <span></span>, нажмите ▼ и наберите код и пароль. Или наведите этот телефон на код с телевизора и нажмите «Продолжить»</p>`;
  invite.querySelector("span")!.textContent = `${location.host}/tv`;
  more.querySelector(".pass")!.before(invite);
  more.querySelector("b")!.textContent = "Позвать телевизор или телефон";
  function callOthers() {
    open("more");
    (more as HTMLDetailsElement).open = true;
    more.scrollIntoView({ block: "start" });
  }
  for (const b of all("[data-a=qr]")) b.onclick = callOthers;
  $("screen").querySelector("[data-a=qr]")!.lastChild!.textContent = "Позвать экран";
  document.querySelector("#learn [data-a=guide]")!.textContent = "Смотреть в эфире";
  document.querySelector("#screen [data-go=tv] b")!.textContent = "Тишина";
  const quiet = LEGENDS.quiet!.steps[1]!;
  Object.assign(quiet, { name: "Тишина", text: "Нажмите «Тишина», эфир замолчит" });
  Object.assign(LEGENDS.start!.steps[1]!, { at: "#screen .acts [data-a=next]", text: "Нажмите «Дальше»" });
  for (const x of TOUR) if (x.at === quiet.at) x.text = "«Тишина»: эфир молчит, пока не позовёте";

  const card = (id: string, title: string, text: string) => {
    const e = make("section", id);
    e.append(make("b", "", title), make("p", "", text));
    return e;
  };
  const has = make("button", "has");
  has.innerHTML = `${icon("M3 6h18v12H3zM8 21h8")}<span><b>Есть телевизор?</b><small>Эфир пойдёт на нём, а телефон станет пультом</small></span>`;
  has.onclick = callOthers;
  $("start").after(has);
  const joined = card("joined", "Телевизор подключился", "Эфир теперь идёт и там, и здесь");
  joined.hidden = true;
  const pair = make("div");
  pair.className = "g g2";
  const remote = make("button", "", "Сделать телефон пультом");
  remote.onclick = () => location.assign(link);
  const both = make("button", "", "Оставить оба");
  let kept = false;
  both.onclick = () => (joined.hidden = kept = true);
  pair.append(remote, both);
  joined.append(pair);
  document.querySelector("main")!.prepend(joined);

  // Звук. Браузер разрешает его только внутри нажатия, поэтому первое же касание отпирает и видео, и голос
  let unlocked = false;
  addEventListener(
    "click",
    () => {
      if (unlocked || !screen()) return;
      unlocked = true;
      asked = "";
      screen()!.unlock();
      drawVeil();
    },
    true,
  );
  /** Нажали раньше, чем появилась связь: начнём, как только она будет */
  let wish = false;
  /** Звук разрешили ещё на лендинге: ждать касания здесь не нужно */
  let free = false;
  /** Эфир попросили на лендинге. try: узнаём, пустит ли браузер звук, и включаем. ask: не пустил, и просим только звук:
   *  вторая «Включить эфир» подряд выглядела так, будто первая не сработала */
  let asked: "" | "try" | "ask" = hurry ? "try" : "";
  /** Браузер пустит звук без нажатия? iPhone обычно нет: тогда вечер не начинаем, а оставляем кнопку */
  async function allowed() {
    const { AudioContext } = frame.contentWindow as unknown as typeof globalThis;
    let probe: AudioContext;
    try {
      probe = new AudioContext();
    } catch {
      return false;
    }
    await Promise.race([probe.resume(), new Promise((ok) => setTimeout(ok, 500))]).catch(() => {});
    const ok = probe.state === "running";
    void probe.close().catch(() => {});
    return ok;
  }
  function begin() {
    const s = state();
    wish = !s;
    if (song) {
      if (!s || !send("song", song.clip)) return void (wish = true);
      called = Date.now();
      pressed = true;
      open("screen");
    } else if (s && !s.on) {
      act("ok");
      open("screen");
    } else if (s?.paused) act("play");
  }
  $("begin").onclick = () => {
    screen()?.unlock();
    begin();
    drawVeil();
    if (!wish) veil.hidden = true;
  };
  let full = false;
  function drawVeil() {
    const s = state();
    const x = screen();
    if (called && Date.now() - called > 8000) {
      called = 0;
      if (s?.on && s.mode !== "clip") song = null; // в эфире полночь или игра, песня туда не вступает
    }
    const need = !!song || !s?.on || (!unlocked && !free && !x?.playing()) || !!x?.stuck();
    veil.hidden = !need;
    from.hidden = !song;
    veil.classList.toggle("song", !!song);
    const trouble = x?.trouble() ?? "";
    const busy = wish || !!called || asked === "try";
    $("begin").lastElementChild!.textContent = busy
      ? "Включаю…"
      : asked && !trouble
        ? "Включить звук"
        : song
          ? "Играть"
          : !s?.on
            ? "Включить эфир"
            : trouble && !s.paused
              ? "Включить снова"
              : "Продолжить";
    ($("begin") as HTMLButtonElement).disabled = !x || busy;
    veil.lastElementChild!.textContent =
      trouble ||
      (asked === "ask"
        ? "Эфир готов. Этот телефон включает звук только по нажатию"
        : s?.on
          ? ""
          : "Со звуком. Без Wi-Fi около 300 МБ в час");
  }
  drawVeil();
  // «Назад» и возврат на ступеньку приносят адрес прежней песни
  addEventListener("popstate", () => {
    const s = state();
    if (s?.on && !song) follow(s.song);
  });
  setInterval(() => {
    if (!document.hidden) drawVeil();
    // Окошко есть, а клип встал: заблокировали экран
    else if (!screen()?.small.on()) asleep();
    else if (!ours && !local && screen()!.stuck()) leave();
  }, 500);

  // Кнопки поверх кадра: показываются по касанию и прячутся сами
  let hide: ReturnType<typeof setTimeout> | undefined;
  function touch(on: boolean) {
    document.body.classList.toggle("touch", on);
    clearTimeout(hide);
    if (on) hide = setTimeout(touch, 4000, false);
  }
  tap.onclick = () => {
    if (!screen()?.skip()) touch(!document.body.classList.contains("touch"));
  };
  addEventListener("pointerdown", (e) => {
    if (lying.matches && document.body.classList.contains("touch") && e.target !== tap) touch(true);
  });
  $("wide").onclick = async () => {
    if (document.fullscreenElement) return void document.exitFullscreen();
    try {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      full = true;
      await (screenOrientation() as { lock?: (x: string) => Promise<void> }).lock?.("landscape");
    } catch {
      // iPhone весь экран странице не даёт, а некоторые телефоны не дают повернуть
      if (!full && !lying.matches) note("Поверните телефон боком");
    }
  };
  const screenOrientation = () => window.screen.orientation as unknown;
  document.onfullscreenchange = () => (full = !!document.fullscreenElement);
  let noted: ReturnType<typeof setTimeout> | undefined;
  const toast = make("p", "toast");
  toast.role = "status";
  air.append(toast);
  function note(text: string) {
    toast.textContent = text;
    clearTimeout(noted);
    noted = setTimeout(() => (toast.textContent = ""), 3500);
  }
  // Лёжа видна только вкладка «Пульт», и то поверх кадра. Встали обратно: открываем ту, что была
  let was = "";
  function turn() {
    // Вопрос и ответ дописывают в обеих ориентациях на том же пульте.
    if (document.body.classList.contains("questions")) {
      was = "";
      touch(false);
      return;
    }
    const now = document.querySelector<HTMLElement>(".dock [aria-selected=true]")?.dataset.t ?? "screen";
    if (lying.matches) {
      was = now;
      open("screen");
    } else if (was) {
      open(was);
      was = "";
    }
    touch(false);
  }
  lying.onchange = turn;
  if (lying.matches) turn();

  // Клавиатура съедает полэкрана: пока печатают, кадр не прилипает к верху, а вкладки спрятаны
  // Робот или расширение присылает focusin прямо в document или window. Фокус при этом никуда не ушёл: пропускаем
  addEventListener("focusin", ({ target }) => {
    if (target instanceof Element)
      document.body.classList.toggle("typing", target.matches("input:not([type=range]),textarea,select"));
  });
  addEventListener("focusout", () => document.body.classList.remove("typing"));
  // Иначе при потере фокуса нижнее меню успевает выехать под палец до click.
  // После подтверждения отправки drawOwn сам отпустит поле и вернёт меню.
  const own = $("own");
  own.querySelector("button")!.addEventListener("mousedown", (e) => {
    if (own.contains(document.activeElement)) e.preventDefault();
  });

  // Экран не гаснет, пока идёт эфир
  let lock: WakeLockSentinel | null = null;
  let asking = false;
  async function awake() {
    const s = state();
    const want = !!s?.on && !s.paused && !document.hidden;
    if (!want) {
      void lock?.release();
      lock = null;
    } else if (!lock && !asking && "wakeLock" in navigator) {
      asking = true;
      lock = await navigator.wakeLock.request("screen").catch(() => null); // батарея почти пуста: не дают
      asking = false;
      lock?.addEventListener("release", () => (lock = null));
    }
  }

  /** Экран заблокировали или телефон убрали: песни идут дальше одним звуком. Игра, передача или браузер не дал звук:
   *  эфир ждёт. Смотрит ещё и телевизор: ему не мешаем. Клип в окошке: телефон ушёл в другую программу, а эфир идёт */
  let ours = false;
  let local = false;
  function leave(sound = true) {
    const s = state();
    if (ours || local || !s?.on || s.paused || s.mode === "tv") return;
    if (midnightOn(s)) return; // полночь идёт по часам, паузы у неё нет
    if (sound && s.tvs < 2 && screen()?.listen(true)) return;
    // Кино местное: общая пауза прервёт его и сразу поставит клип
    ours = !screen()?.opening() && s.tvs < 2 && send("play", 0);
    local = !ours;
    if (local) screen()?.away(true);
  }
  /** Пока экран погашен. Полночь кончилась или паузу сняли с карточки: песни снова идут звуком.
   *  Пришёл телевизор: телефон замолкает. Не сразу: при смене Wi-Fi на мобильный сервер секунд двадцать видит сам телефон дважды */
  let crowd = 0;
  function asleep() {
    const s = state();
    crowd = s && s.tvs > 1 ? crowd || Date.now() : 0;
    if (ours || local || !s?.on || s.paused || s.mode === "tv" || midnightOn(s)) return;
    if (crowd && Date.now() - crowd > 25_000) leave(false);
    else if (!crowd) screen()?.listen(true);
  }
  function comeBack() {
    screen()?.listen(false);
    if (local) screen()?.away(false);
    local = false;
    back(state());
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      void screen()
        ?.small.set(false)
        .catch(() => {});
      comeBack();
    } else if (!screen()?.small.on()) leave();
    void awake();
  });
  /** Окошко открыли или закрыли */
  function smallChanged() {
    const on = !!screen()?.small.on();
    $("small").classList.toggle("on", on);
    if (document.hidden) on ? comeBack() : leave(false); // окошко закрыли сами: значит, хватит
  }
  $("small").onclick = () => {
    const x = screen();
    const s = state();
    if (!x) return;
    if (s?.mode === "game" || s?.mode === "story") return note("В окошко уходит только клип");
    x.small.set(!x.small.on()).catch(() => note("Не вышло. Дождитесь, пока пойдёт клип"));
  };
  function back(s: View | null) {
    if (!ours || (document.hidden && !screen()?.small.on()) || !s?.paused) return;
    if (send("play", 1)) ours = false;
  }

  function drawRead(p: View) {
    const g = p.mode === "game" ? p.game : null;
    const c = p.mode === "story" && p.story?.name !== "moment" ? p.story?.slide : null;
    read.hidden = !g && !c;
    read.classList.toggle("large", !!g?.big && g.phase !== "rules");
    // Как на телевизоре: задание, команды, за что очко
    const rules = g?.phase === "rules" ? g.text.split("\n") : null;
    const home = (x?: string | null) => (x ?? "").replaceAll("«Окей»", "«Дальше»");
    const lines: [string, string | null | undefined][] = g
      ? g.phase === "end"
        ? [["h2", g.score[0] === g.score[1] ? "Ничья!" : `Победа: ${g.teams[g.score[0] > g.score[1] ? 0 : 1]}`]]
        : [
            // Ответ сверху: на маленьком экране вопрос ушёл бы вместе с ним под кнопки
            ["p", g.topic ? `${g.kind} · ${g.topic}` : g.source],
            ["strong", g.phase === "react" ? "" : g.answer],
            [g.answer ? "p" : "h2", g.phase === "react" ? "" : home(rules ? rules[0] : g.text)],
            ["p", rules && `Слева от телефона «${g.teams[0]}», справа\u00a0«${g.teams[1]}»`],
            ["p", rules ? rules[1] : home(g.note)],
          ]
      : c
        ? [
            ["small", c.tag],
            ["h2", home(c.title)],
            ["p", home(c.text)],
            ["i", c.note?.startsWith("Телефон не подключён") ? "" : c.note],
          ]
        : [];
    const key = JSON.stringify(lines);
    if (read.dataset.key === key) return;
    read.dataset.key = key;
    if (!$("screen").hidden) scrollTo(0, 0); // новый вопрос читают с начала
    read.replaceChildren(...lines.filter(([, x]) => x).map(([tag, x]) => make(tag as "p", "", x!)));
  }

  const ready = new Promise<void>((ok) =>
    addEventListener("message", (e) => {
      if (e.origin !== location.origin || e.source !== frame.contentWindow) return;
      if (e.data === "full") {
        tune("full");
        off("Студия полна", "Гостей больше, чем стульев. Место освободится, и эфир откроется сам");
      }
      if (e.data === "small") smallChanged();
      if (e.data === "silent" && document.hidden) leave(false);
      if (e.data === "ready") ok();
    }),
  );
  /** Страница рамки дошла целиком, и это она, а не ошибка сервера. Дальше рамка чинит себя сама (guard.ts, lazy.ts) */
  const whole = () => {
    const page = frame.contentDocument;
    return !!page && page.readyState !== "loading" && !!page.querySelector("meta[name=mark]");
  };
  /** Оборвалась на полпути: браузер об этом молчит, и студия не открылась бы никогда. Вставляем рамку заново, она загрузится сначала */
  let timer: ReturnType<typeof setTimeout>;
  const again = (ms: number) => {
    timer = setTimeout(() => {
      if (whole()) return;
      tune("retry");
      air.prepend(frame);
      again(Math.min(ms * 2, 30_000));
    }, ms);
  };
  again(8000);
  await ready;
  clearTimeout(timer!);
  document.body.classList.toggle("fixed", !!screen()?.fixed);
  $("small").hidden = !screen()?.small.can;
  if (hurry) {
    free = await allowed();
    asked = free ? "try" : unlocked ? "" : "ask";
    if (free) begin();
    // Не включился: пусть нажмут сами
    setTimeout(() => asked === "try" && (asked = ""), 6000);
    drawVeil();
  }

  return {
    /** Сколько места сверху занимает кадр */
    tall: () => (lying.matches ? 0 : air.offsetHeight),
    show(p: View, old: View | null) {
      if (p.on) saveRoom("solo", room);
      if (p.on && asked === "try") asked = "";
      // Пошла она. Или вечер включили большой кнопкой пульта
      if (p.on && ((old && !old.on) || (pressed && p.mode === "clip" && p.song.clip === song?.clip))) {
        song = null;
        called = 0;
      }
      if (p.on && !song) follow(p.song);
      has.hidden = p.on;
      joined.hidden = kept || p.tvs < 2;
      if (p.tvs < 2) kept = false;
      else if (old && old.tvs < 2) scrollTo(0, 0); // карточка стоит над всеми вкладками
      // Меню нарисовано для телевизора. Здесь его место занимает вкладка «Игры»
      if (p.mode === "menu" && p.tvs < 2) {
        act("go", "clip");
        if (old?.mode === "game" || old?.mode === "story") open("home");
      }
      document.body.classList.toggle("gamer", p.mode === "game" || p.mode === "story");
      if (old?.paused && !p.paused) ours = false;
      if (wish) begin();
      drawRead(p);
      drawVeil();
      back(p);
      void awake();
    },
  };
}
