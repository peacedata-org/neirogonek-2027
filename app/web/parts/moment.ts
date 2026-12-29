/** Часть пульта: подготовка «Особого момента», репетиция и экран автора. Всё введённое видно только этому телефону. */
import { sure } from "../sure.ts";
import type { Brief, MomentKind, Slide } from "../../shared.ts";
import { ASK, complete, type Draft, EMPTY, SIZE, slidesOf } from "../../server/parts/moment-slides.ts";
import type { Live, MomentAct, MomentView } from "../../server/parts/moment.ts";
import { icon } from "../dom.ts";
import { makeFrame } from "./moment-frame.ts";
import "./moment-remote.css";

const HOLD = 1500; // столько же в moment-remote.css
const RING = `<svg class="art" viewBox="0 0 96 84" aria-hidden="true"><circle cx="48" cy="54" r="23" fill="none" stroke="#e29a00" stroke-width="9"/><path d="M27 47a23 23 0 0 1 14-15" stroke="#ffe08a" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M37 8h22l9 10-20 20-20-20z" fill="#7fd4ff"/><path d="M37 8h22l-3 10H40z" fill="#d9f4ff"/><path d="M40 18h16l-8 20z" fill="#3fb0ee"/><path d="M80 6l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM16 20l1.5 4.5 4.5 1.5-4.5 1.5L16 32l-1.5-4.5L10 26l4.5-1.5z" fill="#fcc521"/></svg>`;
const FORM = `<button class="quiet" aria-expanded="false"><span><b>Особый момент</b><small>Сказать близкому самое важное</small></span>${RING}</button>
<div class="prep" hidden>
<p class="tip">Несколько слов для близкого человека, красиво и на весь экран. До начала их видит только этот телефон</p>
<label>Имя любимого человека<input name="to" maxlength="${SIZE.name}" autocomplete="off"></label>
<label>Ваше имя<input name="from" maxlength="${SIZE.name}" autocomplete="off"></label>
<label>Ваши слова, если хочется<textarea name="words" rows="4" maxlength="${SIZE.words}" placeholder="Появятся на экране, а вслух скажете вы"></textarea></label>
<small class="left"></small>
<label>Вопрос<input name="ask" maxlength="${SIZE.ask}" placeholder="${ASK}" autocomplete="off"></label>
<div class="song"><label>Наша песня, если есть<input name="find" type="search" placeholder="Песня или артист" autocomplete="off"></label>
<div class="found"></div><div class="fact chosen" hidden><span></span><button type="button" aria-label="Убрать песню">${icon("M6 6l12 12M18 6L6 18")}</button></div></div>
<button class="try">Репетиция на этом телефоне</button>
<button class="hold"><i></i><span>Удерживайте, чтобы начать</span></button>
<p class="tip note" role="status"></p>
<div class="g g2"><button class="show">Показать мою заготовку</button><button class="hide">Спрятать</button></div>
<button class="wipe">Стереть</button></div>`;
const LIVE = `<header><b></b><button class="close">Закрыть</button></header><div class="screen"></div>
<p class="now" role="status"></p><p class="prompt"></p>
<footer><button class="next"></button><button class="stop">Вернуться к музыке</button>
<div class="g"><button data-c="play">Пауза</button><button data-c="vm">Тише</button><button data-c="vp">Громче</button></div></footer>`;

/** Что автору делать на каждом кадре */
const NOW: Record<MomentKind, string> = {
  dark: "Музыка стихает, экран темнеет. Подойдите ближе",
  host: "Аркадий просит тишины и передаёт слово вам",
  name: "Имя на экране. Говорите, никто не торопит",
  words: "Ваши слова на экране и здесь",
  ask: "Вопрос на экране",
  yes: "Поздравляем вас обоих!",
};
const NEXT: Record<MomentKind, string> = {
  dark: "Дальше",
  host: "Дальше: слова Аркадия",
  name: "Дальше: имя",
  words: "Дальше: ваши слова",
  ask: "Дальше: вопрос",
  yes: "Сказали «да»!",
};
type Tools = { songs: () => Map<string, Brief>; act: (a: string) => void };

export function mount(
  root: HTMLElement,
  post: (data: unknown) => void,
  tools: Tools,
): (view: unknown, anew: boolean) => void {
  const send = (x: MomentAct) => post(x);
  root.innerHTML = FORM;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const field = (name: string) => $<HTMLInputElement>(`[name=${name}]`);
  let S: MomentView = { draft: null, kept: false, note: null, live: null };
  let song: string | null = null;
  /** Правки, которые ещё не ушли на сервер */
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hint = "";

  const read = (): Draft => {
    const [to, from, words, ask] = ["to", "from", "words", "ask"].map((x) => field(x).value.trim());
    return { to: to!, from: from!, words: words!, ask: ask!, song };
  };
  const filled = () => Object.values(read()).some(Boolean);
  function write(d: Draft) {
    for (const k of ["to", "from", "words", "ask"] as const) field(k).value = d[k];
    song = d.song;
    field("find").value = "";
  }

  // Подготовка

  function flush() {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    send({ do: "save", draft: read() });
  }
  function changed() {
    hint = "";
    clearTimeout(timer);
    // Пока заготовка спрятана, новое в форме никуда не уходит и старое не затирает
    timer = S.kept ? undefined : setTimeout(flush, 500);
    paint();
  }
  const title = (id: string) => {
    const s = tools.songs().get(id);
    return s ? (s.artist ? `${s.artist} — ${s.title}` : s.title) : "Песня уже недоступна";
  };
  const plain = (t: string) => t.toLowerCase().replace(/ё/g, "е");
  function search() {
    const words = plain(field("find").value).split(/\s+/).filter(Boolean);
    const found = words.length
      ? [...tools.songs().keys()].filter((id) => words.every((w) => plain(title(id)).includes(w))).slice(0, 6)
      : [];
    $(".found").replaceChildren(
      ...found.map((id) => {
        const b = document.createElement("button");
        b.textContent = title(id);
        b.onclick = () => {
          song = id;
          field("find").value = "";
          changed();
        };
        return b;
      }),
    );
    if (words.length && !found.length) $(".found").textContent = "Ничего не нашлось";
  }
  function paint() {
    const some = filled();
    $(".left").textContent = field("words").value ? `Осталось знаков: ${SIZE.words - field("words").value.length}` : "";
    $(".song label").hidden = !!song;
    $(".chosen").hidden = !song;
    $(".chosen span").textContent = song ? title(song) : "";
    search();
    // Пустая форма у всех одинаковая, есть заготовка или нет
    $(".hide").hidden = $(".wipe").hidden = !some;
    $(".show").hidden = some;
    $(".note").textContent = hint || S.note || "";
  }
  for (const e of root.querySelectorAll<HTMLElement>("[name]")) {
    if (e === field("find")) e.oninput = search;
    else e.oninput = changed;
    e.onchange = flush;
  }
  document.addEventListener("visibilitychange", () => document.hidden && flush());
  $(".chosen button").onclick = () => {
    song = null;
    changed();
    field("find").focus();
  };
  $(".quiet").onclick = () => {
    const box = $(".prep");
    box.hidden = !box.hidden;
    $(".quiet").ariaExpanded = String(!box.hidden);
    paint();
  };
  $(".show").onclick = () => {
    hint = S.kept ? "" : "На этом телефоне пока ничего нет";
    if (S.kept) send({ do: "show" });
    paint();
  };
  $(".hide").onclick = () => {
    flush();
    if (!S.kept) send({ do: "hide" });
    write(EMPTY);
    hint = "";
    $(".quiet").click();
  };
  $(".wipe").onclick = async () => {
    if (!(await sure("Стереть всё, что здесь написано?", "Стереть"))) return;
    clearTimeout(timer);
    timer = undefined;
    if (!S.kept) send({ do: "wipe" });
    write(EMPTY);
    paint();
  };
  /** Обоих имён хватает. Нет: показываем, что вписать */
  function ready() {
    const d = read();
    if (complete(d)) return true;
    hint = "Впишите оба имени";
    paint();
    field(d.to ? "from" : "to").focus();
    return false;
  }

  // Старт долгим нажатием

  const hold = $(".hold");
  let holding: ReturnType<typeof setTimeout> | undefined;
  function start() {
    release();
    flush();
    navigator.vibrate?.(40);
    send({ do: "start", draft: read() });
  }
  function press() {
    if (holding !== undefined || !ready()) return;
    hold.classList.add("held");
    holding = setTimeout(start, HOLD);
  }
  function release() {
    clearTimeout(holding);
    holding = undefined;
    hold.classList.remove("held");
  }
  hold.onpointerdown = (e) => {
    if (e.button) return;
    e.preventDefault(); // иначе телефон выделяет текст и зовёт меню
    press();
  };
  hold.onpointerup = hold.onpointercancel = hold.onpointerleave = hold.onblur = release;
  hold.oncontextmenu = (e) => e.preventDefault();
  hold.onkeydown = (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (!e.repeat) press();
  };
  hold.onkeyup = release;
  // Программы чтения с экрана долго не нажимают: им хватает вопроса
  hold.onclick = async (e) => {
    if (!e.detail && ready() && (await sure("Начать на телевизоре прямо сейчас?", "Начать"))) start();
  };

  // Экран автора: и репетиция, и сам момент

  const stage = document.createElement("div");
  stage.id = "moment-live";
  stage.hidden = true;
  stage.setAttribute("role", "dialog");
  stage.setAttribute("aria-label", "Особый момент");
  stage.innerHTML = LIVE;
  document.body.append(stage);
  const on = <T extends HTMLElement = HTMLElement>(selector: string) => stage.querySelector<T>(selector)!;
  const frame = makeFrame();
  on(".screen").append(frame.box);
  /** Репетиция: кадры и номер текущего */
  let trial: { slides: Slide[]; i: number } | null = null;
  let shown = "";
  let unlock: ReturnType<typeof setTimeout> | undefined;
  let lamp: WakeLockSentinel | null = null;

  /** Экран телефона не должен погаснуть посреди момента. Работает только на сайте с HTTPS */
  async function light(want: boolean) {
    if (!want) {
      void lamp?.release();
      lamp = null;
    } else if (!lamp || lamp.released) lamp = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
  }
  function drawStage(live: Live | null) {
    const real = !!live && !trial;
    stage.hidden = !live;
    document.body.classList.toggle("vowing", !!live);
    void light(real);
    if (!live) return void (shown = "");
    const fresh = !shown;
    const { slide, next, song: ours, paused } = live;
    const kind = slide.kind as MomentKind;
    frame.box.style.setProperty("--u", `${on(".screen").clientWidth / 100}px`);
    frame.draw(slide, fresh);
    on("header b").textContent = trial ? "Репетиция. На телевизоре ничего нет" : "На телевизоре сейчас";
    on(".close").hidden = !trial;
    on(".now").textContent = NOW[kind];
    on(".prompt").textContent = kind === "words" ? (slide.text ?? "") : "";
    on(".next").textContent = next
      ? NEXT[next]
      : trial
        ? "Закончить репетицию"
        : ours
          ? "Включить нашу песню"
          : "К программе";
    on(".next").classList.toggle("yes", next === "yes");
    on(".stop").hidden = !next;
    on("footer .g").hidden = !!trial;
    on("[data-c=play]").textContent = paused ? "Продолжить" : "Пауза";
    const key = `${!!trial}${live.step}`;
    if (key === shown) return;
    shown = key;
    // Кнопки стоят на одном месте: второе нажатие подряд не должно ответить за человека
    const buttons = [on<HTMLButtonElement>(".next"), on<HTMLButtonElement>(".stop")];
    for (const b of buttons) b.disabled = true;
    clearTimeout(unlock);
    unlock = setTimeout(() => {
      for (const b of buttons) b.disabled = false;
    }, 900);
  }
  function rehearse() {
    if (!trial) return;
    const { slides, i } = trial;
    const next = (slides[i + 1]?.kind as MomentKind | undefined) ?? null;
    drawStage({ step: i, slide: slides[i]!, next, song: !!song, paused: false });
  }
  function endTrial() {
    trial = null;
    drawStage(null);
  }
  const step = (what: "next" | "stop") => () => {
    if (!trial) return S.live && send({ do: what, step: S.live.step });
    if (what === "stop" || ++trial.i >= trial.slides.length) return endTrial();
    rehearse();
  };
  on(".next").onclick = step("next");
  on(".stop").onclick = step("stop");
  on(".close").onclick = endTrial;
  for (const b of stage.querySelectorAll<HTMLElement>("[data-c]")) b.onclick = () => tools.act(b.dataset.c!);
  $(".try").onclick = () => {
    if (!ready()) return;
    flush();
    trial = { slides: slidesOf(read()), i: 0 };
    rehearse();
  };

  paint();
  return (data, anew) => {
    if (anew) {
      // Вечер сменили с другого телефона: недописанное не должно сохраниться в этот, а «Начать», которое ещё держат,
      // запустило бы чужие слова
      release();
      clearTimeout(timer);
      timer = undefined;
      trial = null;
      write(EMPTY);
    }
    if (!data) return;
    const was = S;
    S = data as MomentView;
    if (S.live) trial = null; // настоящее важнее репетиции
    if (S.live && !was.live) {
      write(EMPTY);
      $(".prep").hidden = true;
      $(".quiet").ariaExpanded = "false";
    }
    if (!trial) drawStage(S.live);
    // Пока человек печатает, его текст главнее пришедшего
    if (was.draft && !S.draft && timer === undefined) write(EMPTY);
    const typing = timer !== undefined || root.contains(document.activeElement?.closest("input, textarea") ?? null);
    if (S.draft && (!typing || !filled())) write(S.draft);
    paint();
  };
}
