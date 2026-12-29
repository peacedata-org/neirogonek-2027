/** Песни на «Музыке»: поле для поиска и ссылок, очередь, весь список и полоска внизу с ответом на нажатие. */
import type { Asked, Brief, Listed, ToServer, View } from "../shared.ts";
import { clipFrom } from "../sites.ts";
import { $, all, HEART, icon } from "./dom.ts";
import { mountHand, type Place } from "./hand.ts";
import { moodArt, MOODS } from "./moods.ts";
import { word } from "./plural.ts";
import { linkOf, search, warm } from "./search.ts";

/** at: какая кнопка ждёт ответа, null: никакая. still: без отдачи в палец. done: ответ пришёл или его уже не будет */
type More = { after?: string; at?: Element | null; still?: boolean; done?: () => void };
type Tools = {
  /** false: не ушло, кнопка ещё ждёт ответа на прошлое нажатие */
  act: (a: string, x?: string | number, more?: More) => boolean;
  /** false: связи нет */
  post: (m: ToServer) => boolean;
  lost: () => void;
};
type Tab = "up" | "all" | "hist";
/** Очередь глазами этого телефона. Нажали: меняем сразу, а ответ сервера всё поправит */
type Queue = { up: string[]; q: number; loved: string[]; orders: string[] };

const CROSS = "M6 6l12 12M18 6L6 18";
const PLUS = "M12 5v14M5 12h14";
const DONE = "M5 12.500l5 5L19 7.500";
const GRIP = "M5 8h14M5 12h14M5 16h14";
const LOAD = "M12 4v11M7 10.500l5 5 5-5M5 20h14";
const NOWHERE = "Такой песни пока нет. Вставьте сюда ссылку на клип: YouTube, VK Видео, Rutube или OK";

export function button(label: string, onclick?: () => void) {
  const b = document.createElement("button");
  b.ariaLabel = label;
  if (onclick) b.onclick = onclick;
  return b;
}
function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
/** Какая по счёту. male: клип, а не песня */
function nth(k: number, male = false) {
  const names = male
    ? ["следующий", "второй", "третий", "четвёртый", "пятый"]
    : ["следующая", "вторая", "третья", "четвёртая", "пятая"];
  return `${names[k] ?? `${k + 1}-${male ? "й" : "я"}`}${k ? " в очереди" : ""}`;
}
/** Буква, под которой песня стоит в списке: по артисту, у клипа по ссылке по названию */
function letter(s: Brief) {
  const c = /[\p{L}\p{N}]/u.exec((s.artist || s.title).normalize("NFD"))?.[0].toUpperCase() ?? "#";
  return /\d/.test(c) ? "0–9" : c;
}

export function mountMusic({ act, post, lost }: Tools) {
  const page = $("music");
  const list = $("list");
  const lists = $("lists");
  const field = $<HTMLInputElement>("find");
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const songs = new Map<string, Listed>();
  let sorted: Listed[] = [];
  let S: View | null = null;
  let now: Queue = { up: [], q: 0, loved: [], orders: [] };
  let tab: Tab = "up";
  let noTv = false;

  // ——— Очередь ———

  let late: ReturnType<typeof setTimeout> | undefined;
  function trust(p: View) {
    clearTimeout(late);
    now = { up: p.up, q: p.q, loved: p.loved, orders: p.orders ?? [] };
  }
  /** Показываем нажатие сразу. Сервер не согласился и промолчал: возвращаем, как было */
  function guess(change: Partial<Queue>) {
    now = { ...now, ...change };
    clearTimeout(late);
    late = setTimeout(() => !flying && take(), 2500);
    draw();
  }
  /** Сколько нажатий в пути. Пока ответа нет, верим себе: иначе на плохой связи песня то есть в очереди, то нет */
  let flying = 0;
  function send(a: string, id: string, more: More = {}) {
    const done = () => {
      if (!--flying) take();
    };
    if (!act(a, id, { ...more, done })) return false;
    flying++;
    return true;
  }
  /** Очередь снова та, что в эфире */
  function take() {
    if (!S) return;
    const had = now.orders;
    trust(S);
    hear(S.asked ?? [], had);
    draw();
  }
  /** Место среди заказов. -1: не заказана */
  const spot = (id: string) => {
    const k = now.up.indexOf(id);
    return k < now.q ? k : -1;
  };
  const called = (id: string) => `«${songs.get(id)?.title ?? "Клип"}»`;
  function where(id: string, male = false) {
    const k = spot(id);
    return k < 0 ? "" : `${called(id)}${male ? " готов," : ""} ${nth(k, male)}`;
  }
  /** Где песня сейчас */
  function tell(id: string) {
    if (id === S?.song.id) say(`${called(id)} уже играет`);
    else if (spot(id) >= 0) turn(id);
  }
  /** Кнопка на полоске уходит сразу, поэтому ждёт ответа строка песни */
  const at = (id: string) => rows.get(id)?.box.firstElementChild ?? null;
  const right = (id: string) => void act("playNow", id, { at: at(id) });
  const back = (id: string) => () => (spot(id) < 0 ? void act("recall", id, { at: at(id) }) : turn(id));

  function order(id: string) {
    if (!send("add", id)) return;
    const rest = now.up.filter((x) => x !== id);
    guess({ up: [...rest.slice(0, now.q), id, ...rest.slice(now.q)], q: now.q + 1, orders: [...now.orders, id] });
    turn(id);
  }
  function cancel(id: string) {
    if (!send("drop", id)) return;
    guess({ up: now.up.filter((x) => x !== id), q: now.q - 1, orders: now.orders.filter((x) => x !== id) });
    say(`${called(id)} больше не в очереди`, "Вернуть", back(id));
  }
  /** Очередь, если песня встанет сразу после after. Правила те же, что на сервере. null: песни или места уже нет */
  function put(id: string, after: string): Queue | null {
    const k = spot(id);
    const up = now.up.filter((x) => x !== id);
    const at = after === S?.song.id ? 0 : up.indexOf(after) + 1;
    if (up.length === now.up.length || (!at && after !== S?.song.id)) return null;
    const q = k < 0 ? now.q : now.q - 1;
    // Заказ остаётся заказом среди заказов, а песня из автоподбора становится им, только если обогнала чей-то
    const asked = k < 0 ? at < q : at <= q;
    // Без 18+ такой песне место только среди заказов
    if (!asked && songs.get(id)?.adult && S?.tuning?.adult.on === false) return null;
    const orders = now.orders.filter((x) => x !== id || asked);
    if (asked && k < 0) orders.push(id);
    return { ...now, up: [...up.slice(0, at), id, ...up.slice(at)], q: asked ? q + 1 : q, orders };
  }
  function move(id: string, after: string) {
    const next = put(id, after);
    if (!next) return draw();
    const was = spot(id);
    if (!send("place", id, { after, at: null, still: true })) return draw();
    guess(next);
    // Сервер не согласился: песня снова среди заказов, и говорить не о чем
    if (was >= 0 && spot(id) < 0) say(() => (spot(id) < 0 ? `${called(id)} больше не заказ` : ""));
    else if (was < 0 && spot(id) >= 0) turn(id);
  }
  /** Какая заказанная песня по счёту, и кнопка, чтобы не ждать */
  const turn = (id: string) =>
    say(
      () => where(id),
      "Сейчас",
      () => right(id),
    );
  /** Дважды подряд по песне это нетерпение, а не отмена заказа */
  let tapped = { id: "", at: 0 };
  function tap(id: string, what: Deed) {
    if (tapped.id === id && Date.now() - tapped.at < 600) return;
    tapped = { id, at: Date.now() };
    if (what === "add") order(id);
    else if (what === "drop") cancel(id);
    else tell(id);
  }
  function love(id: string) {
    const on = now.loved.includes(id);
    const was = S;
    if (!send("love", id)) return;
    guess({ loved: on ? now.loved.filter((x) => x !== id) : [...now.loved, id] });
    if (on) return hush();
    if (id === S?.song.id || spot(id) >= 0) return tell(id);
    say(() => {
      // Ответ пришёл, а рядом песни нет: под нынешнее настроение сама она не заиграет
      const far = S !== was && !now.up.includes(id);
      if (songs.get(id)?.hidden) return `${called(id)} сама не заиграет. Заказать можно`;
      return far ? `Под это настроение ${called(id)} не подходит. Заказать можно` : `${called(id)} сыграет пораньше`;
    });
  }

  // ——— Палец на кнопке ———

  /** Пока палец на кнопке, другой телефон мог сменить её смысл, а под палец приехать другая строка. Поэтому помним, на
   *  что нажали, и делаем только это. С клавиатуры и из программ для незрячих нажатия приходят без пальца */
  type Press = { at: Element; row: HTMLElement | null; deed: Deed; strip: boolean; go?: () => void };
  let press: Press | null = null;
  let over: ReturnType<typeof setTimeout> | undefined;
  /** Что сказать, когда уберут палец с полоски: под ним она не меняется */
  let next: (() => void) | null = null;
  const inside = (box: DOMRect, { clientX: x, clientY: y }: MouseEvent) =>
    x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  const rowAt = (e: Event) => (e.target as Element).closest<HTMLElement>("#list .row");
  /** Палец убрали. Отвечает, на что он нажимал */
  function release() {
    const was = press;
    clearTimeout(over);
    press = null;
    return was;
  }
  function settle(was = release()) {
    const then = next;
    next = null;
    if (then) then();
    else if (was?.strip && !strip.hidden) {
      clearTimeout(quiet);
      quiet = setTimeout(hush, 6000);
      drawStrip();
    }
  }
  window.addEventListener(
    "pointerdown",
    (e) => {
      settle();
      const at = e.target as Element;
      const row = rowAt(e);
      const mine = strip.contains(at);
      if (mine) clearTimeout(quiet);
      press = { at, row, deed: deed(row?.dataset.id, at), strip: mine, go: mine ? ready() : undefined };
    },
    true,
  );
  window.addEventListener("pointercancel", () => settle(), true);
  window.addEventListener(
    "pointerup",
    () => {
      clearTimeout(over);
      over = setTimeout(settle, 400); // click приходит следом, но не сразу
    },
    true,
  );

  // ——— Полоска внизу: что вышло из нажатия и что можно сделать ещё ———

  const strip = $("strip");
  const knob = strip.lastElementChild as HTMLButtonElement;
  /** Столько не нажимается кнопка, которая только что появилась или сменила смысл: второе касание было не ей */
  const NEW = 550;
  let line: string | (() => string) = "";
  let go: (() => void) | undefined;
  let born = 0;
  const ready = () => (Date.now() - born < NEW ? undefined : go);
  let quiet: ReturnType<typeof setTimeout> | undefined;
  function hush() {
    if (press?.strip) return void (next = hush);
    clearTimeout(quiet);
    line = "";
    strip.hidden = true;
  }
  /** Нажали, и полоска ушла: второе касание туда же не должно попасть в то, что было под ней */
  let left = { at: 0, box: new DOMRect() };
  window.addEventListener(
    "click",
    (e) => {
      if (!e.detail || !strip.hidden || Date.now() - left.at > NEW || !inside(left.box, e)) return;
      e.stopPropagation();
      e.preventDefault();
    },
    true,
  );
  /** Текст функцией живёт вместе с очередью. Вернула пустой: говорить больше не о чем */
  function say(text: string | (() => string), label = "", does?: () => void, ms = 6000) {
    if (press?.strip) return void (next = () => say(text, label, does, ms));
    line = text;
    go = does;
    born = Date.now();
    knob.hidden = !label;
    knob.textContent = label;
    strip.hidden = false;
    clearTimeout(quiet);
    quiet = setTimeout(hush, ms);
    drawStrip();
  }
  function drawStrip() {
    if (strip.hidden || press?.strip) return;
    const text = typeof line === "string" ? line : line();
    const span = strip.firstElementChild!;
    if (!text) hush();
    else if (span.textContent !== text) span.textContent = text;
  }
  knob.onclick = () => {
    const was = release();
    const does = was ? was.go : ready();
    if (does) {
      const still = typeof line === "string" || line(); // песня могла заиграть или уйти, пока держали палец
      left = { at: Date.now(), box: strip.getBoundingClientRect() };
      hush();
      if (still) does();
    }
    settle(was);
  };
  // Ввод держат: это одно нажатие, а не много
  for (const box of [list, strip])
    box.addEventListener("keydown", (e) => e.repeat && e.key === "Enter" && e.preventDefault());

  // ——— Строка песни ———

  type Row = { box: HTMLElement; key: string };
  /** Готовые строки не создаём заново, а поправляем: палец на песне не теряет её, когда заказал кто-то другой */
  const rows = new Map<string, Row>();
  function rowOf(song: Listed, time = "") {
    const name = song.id + (time && ` ${time}`);
    let row = rows.get(name);
    if (!row) {
      const box = make("div", "row");
      box.dataset.id = song.id;
      const main = button("");
      const title = make("span");
      title.append(make("b", "", song.title));
      if (song.adult) title.append(make("i", "", "18+"));
      main.append(title, make("small"));
      const like = button("");
      like.className = "heart";
      like.innerHTML = icon(HEART);
      const side = button("");
      side.className = "side";
      side.innerHTML = icon(PLUS);
      box.append(main, like, side);
      row = { box, key: "" };
      rows.set(name, row);
    }
    drawRow(row, song, time);
    return row.box;
  }
  function drawRow(row: Row, song: Listed, time: string) {
    const up = shown() === "up";
    const k = spot(song.id);
    const on = S?.song.id === song.id && shown() !== "hist";
    const mine = k >= 0 && now.orders.includes(song.id);
    const loved = now.loved.includes(song.id);
    const key = [on && (noTv ? "ждёт" : "играет"), k, mine, loved, up].join();
    if (row.key === key) return;
    row.key = key;
    const [main, like, side] = row.box.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
    row.box.className = `row${on ? " on" : k >= 0 ? " q" : ""}${mine ? " mine" : ""}`;
    const from = song.artist || "Клип по ссылке";
    const turn = k ? `через ${k} ${word(k, "песню", "песни", "песен")}` : "следующая";
    main.lastElementChild!.textContent = on
      ? noTv
        ? "Ждёт телевизор"
        : "Сейчас играет"
      : k < 0
        ? (time && `${time}. `) + from
        : up
          ? (mine ? "Ваш заказ. " : "") + from
          : mine
            ? `Вы заказали, ${k ? "сыграет " : ""}${turn}`
            : `Уже в очереди, ${turn}`;
    main.ariaLabel = `${song.title}, ${main.lastElementChild!.textContent}`;
    // На заказе сердечко ничего не меняет, поэтому в «Очереди» на его месте ручка
    const grip = up && k >= 0;
    like.classList.toggle("grip", grip);
    like.classList.toggle("heart", !grip);
    like.querySelector("path")!.setAttribute("d", grip ? GRIP : HEART);
    like.ariaLabel = `${grip ? "Передвинуть стрелками вверх и вниз" : loved ? "Убрать сердечко" : "Сыграть пораньше"}: ${song.title}`;
    like.ariaPressed = grip ? null : String(loved);
    side.hidden = on;
    side.ariaLabel = `${k < 0 ? "Заказать" : up ? "Убрать из очереди" : mine ? "Отменить заказ" : "Уже в очереди"}: ${song.title}`;
    side.querySelector("path")!.setAttribute("d", k < 0 ? PLUS : up ? CROSS : DONE);
  }
  /** Что сделает кнопка в строке, если нажать на неё сейчас */
  type Deed = "" | "add" | "drop" | "tell" | "love" | "unlove" | "grip";
  function deed(id: string | undefined, at: Element): Deed {
    const b = at.closest("button");
    if (!id || !b) return "";
    if (b.matches(".grip")) return "grip";
    if (b.matches(".heart")) return now.loved.includes(id) ? "unlove" : "love";
    if (id === S?.song.id) return "tell";
    if (spot(id) < 0) return "add";
    // В «Очереди» убирает крестик, в остальных списках второе нажатие снимает свой заказ
    return (shown() === "up" ? b.matches(".side") : now.orders.includes(id)) ? "drop" : "tell";
  }

  /** Нажали на кнопку at. was: какой она была, когда на неё лёг палец */
  function hit(at: Element, was?: Deed) {
    const id = at.closest<HTMLElement>(".row")?.dataset.id;
    // Второе касание по полю не должно заказать песню, которая встала под палец
    if (!id || !songs.has(id) || Date.now() - moved < 450) return;
    const what = deed(id, at);
    if (was && was !== what) return tell(id);
    if (what === "grip") return say("Потяните вверх или вниз, и песня встанет на другое место");
    if (what === "love" || what === "unlove") love(id);
    else if (what) tap(id, what);
    // Сейчас строки поедут, и второе касание попало бы в соседнюю
    if (shown() === "up" && what !== "tell") moved = Date.now();
  }
  list.addEventListener(
    "click",
    (e) => {
      if (!press || press.row === rowAt(e)) return;
      e.stopPropagation();
      e.preventDefault();
      // Поверх строки мог проехать заголовок, а сама она под пальцем и осталась
      const { row, at, deed } = release()!;
      if (row?.isConnected && deed && inside(row.getBoundingClientRect(), e)) hit(at, deed);
    },
    true,
  );
  list.addEventListener("click", (e) => {
    const was = release();
    if (was?.deed) hit(was.at, was.deed);
    else hit(e.target as Element);
  });

  list.addEventListener("keydown", (e) => {
    const grip = (e.target as Element).closest<HTMLElement>(".grip");
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!grip || !by || !S) return;
    e.preventDefault();
    e.stopPropagation(); // на лендинге стрелки уходят ещё и телевизору
    const { id = "" } = grip.parentElement!.dataset;
    const to = spot(id) + by;
    if (to < 0 || to >= now.q) return;
    move(id, to ? now.up.filter((x) => x !== id)[to - 1]! : S.song.id);
    grip.focus();
    turn(id);
  });

  // ——— Клипы по ссылке ———

  const clips = new Map<string, { box: HTMLElement; key: string }>();
  /** Клип, который ещё качается или не вышел */
  function clipRow(x: Asked) {
    let row = clips.get(x.id);
    const key = [x.title, x.note, x.state, x.mine].join();
    if (row?.key === key) return row.box;
    const box = row?.box ?? make("div");
    box.className = `row clip${x.state === "fail" ? " fail" : ""}`;
    const text = make("span");
    text.append(make("b", "", x.title), make("small", "", x.note ?? ""));
    const mark = make("i");
    mark.innerHTML = icon(LOAD);
    box.replaceChildren(text, mark);
    if (x.mine || x.state === "fail") {
      const b = button(`${x.state === "wait" ? "Не качать" : "Убрать"}: ${x.title}`, () => {
        if (!post({ drop: x.id })) return lost();
        hush();
      });
      b.className = "side";
      b.innerHTML = icon(CROSS);
      box.append(b);
    }
    row = { box, key };
    clips.set(x.id, row);
    return box;
  }
  /** Что стало с клипами с прошлого раза. Первый раз только запоминаем */
  let known: Map<string, string> | null = null;
  function hear(asked: Asked[], had: string[]) {
    const was = known;
    known = new Map(asked.map((x) => [x.id, x.state]));
    let more = false;
    for (const x of asked) {
      if (x.state === "ready" && !songs.has(x.id)) {
        songs.set(x.id, { id: x.id, artist: x.artist, title: x.title, moods: [] });
        more = true;
      }
      // Ролик из нашего каталога готов сразу, поэтому смотрим и на то, что он встал в заказы
      const placed = x.state === "ready" && now.orders.includes(x.id) && !had.includes(x.id);
      if (!was || !x.mine || (was.get(x.id) === x.state && !placed)) continue;
      if (x.state === "ready" && x.id === S?.song.id) say(`${called(x.id)} уже играет`);
      else if (x.state === "ready")
        say(
          () => where(x.id, x.id.startsWith("link:")) || `${called(x.id)} готов`,
          "Сейчас",
          () => right(x.id),
          9000,
        );
      if (x.state === "fail") say(`Клип не добавился. ${x.note ?? ""}`, "", undefined, 9000);
    }
    if (more) sort();
  }

  // ——— Списки ———

  const { compare } = new Intl.Collator("ru");
  function sort() {
    const names = new Map([...songs.values()].map((s) => [s, `${letter(s) > "9" ? 1 : 0}${s.artist || s.title}`]));
    sorted = [...names.keys()].sort((a, b) => compare(names.get(a)!, names.get(b)!) || compare(a.title, b.title));
    spread = "";
  }
  let mood = "";
  /** Что в списке сейчас: вкладка, найденное или весь список под пустым полем */
  const shown = () => (finding ? (field.value.trim() ? "found" : "all") : tab);
  /** Куски длинного списка. Пустой держит место, строки появляются, когда до него почти долистали */
  type Part = { box: HTMLElement; songs: Listed[] };
  let parts: Part[] = [];
  const AHEAD = 700;
  const LINE = 60;
  const HEAD = 34;
  function fill() {
    if (!parts.length || !list.offsetParent) return;
    const near = parts.filter((p) => {
      const { top, bottom } = p.box.getBoundingClientRect();
      return bottom > -AHEAD && top < innerHeight + AHEAD;
    });
    parts = parts.filter((p) => !near.includes(p));
    for (const p of near) {
      p.box.append(...p.songs.map((s) => rowOf(s)));
      p.box.style.height = "";
    }
  }
  addEventListener("scroll", fill, { passive: true });
  function part(songs: Listed[], head = "") {
    const box = make("div", "part");
    if (head) box.append(make("h3", "", head));
    box.style.height = `${songs.length * LINE + (head ? HEAD : 0)}px`;
    parts.push({ box, songs });
    return box;
  }
  function byLetter(songs: Listed[]) {
    const out: [string, Listed[]][] = [];
    for (const s of songs) {
      const at = letter(s);
      const last = out[out.length - 1];
      if (last?.[0] === at) last[1].push(s);
      else out.push([at, [s]]);
    }
    return out.map(([at, songs]) => part(songs, at));
  }
  function byTens(songs: Listed[]) {
    const out: HTMLElement[] = [];
    for (let i = 0; i < songs.length; i += 20) out.push(part(songs.slice(i, i + 20)));
    return out;
  }

  const heads = { asked: make("div", "head"), rest: make("div", "head") };
  heads.asked.append(make("h3", "", "Заказали"));
  const mix = button("Перемешать то, что дальше", () => void act("shuffle"));
  mix.id = "mix";
  mix.textContent = "Перемешать";
  heads.rest.append(make("h3", "", "Дальше сами"), mix);
  function queue(p: View, now: Queue) {
    const get = (ids: string[]) => ids.flatMap((id) => (songs.has(id) ? [rowOf(songs.get(id)!)] : []));
    const asked = get(now.up.slice(0, now.q)).concat(
      (p.asked ?? []).filter((x) => x.state !== "ready").map((x) => clipRow(x)),
    );
    const rest = get(now.up.slice(now.q));
    return [
      ...get([p.song.id]),
      ...(asked.length ? [heads.asked, ...asked] : []),
      ...(rest.length ? [heads.rest, ...rest] : []),
    ];
  }

  /** Меняет только то, что поменялось: строка под пальцем остаётся той же */
  function place(next: HTMLElement[]) {
    const keep = new Set<Element>(next);
    for (const e of [...list.children]) if (!keep.has(e)) e.remove();
    let at = list.firstElementChild;
    for (const e of next)
      if (e === at) at = at.nextElementSibling;
      else list.insertBefore(e, at);
  }
  /** Песня доиграла или её переставили: очередь едет, а не подменяется на глазах. was: где строки были до этого */
  function slide(next: HTMLElement[], was?: Map<Element, number>) {
    if (!was && next.length === list.children.length && next.every((e, k) => e === list.children[k])) return;
    if (calm.matches || drawn !== "up") return place(next);
    const tops = was ?? new Map([...list.children].map((e) => [e, e.getBoundingClientRect().top]));
    place(next);
    const zero = list.getBoundingClientRect().top;
    const to = next.map((e) => zero + e.offsetTop);
    next.forEach((e, k) => {
      const from = tops.get(e);
      if (from !== undefined && Math.abs(from - to[k]!) < 1) return;
      // Оба кадра полные: до Chrome 84 иначе ошибка. Сдвиг у новой строки не трогаем: её уже могут смахивать
      const frames =
        from === undefined
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [{ transform: `translateY(${from - to[k]!}px)` }, { transform: "none" }];
      e.animate(frames, { duration: 420, easing: "cubic-bezier(0.3, 1, 0.4, 1)" });
    });
  }
  let drawn = "";
  /** По чему разложен длинный список. То же самое: только поправляем строки */
  let spread = "";
  function draw() {
    drawStrip();
    if (!S || hand.held() || page.hidden) return;
    const p = S;
    const at = shown();
    const text = field.value.trim();
    const link = finding ? linkOf(text) : null;
    lists.querySelector("button")!.textContent = now.q ? `Очередь · ${now.q}` : "Очередь";
    $("clear").hidden = !field.value;
    $("sift").hidden = at !== "all";
    drawLink(link);
    let none = "";
    if (link) place([]);
    else if (at === "up") slide(queue(p, now), landed);
    else if (at === "hist") {
      const hist = p.hist.flatMap(([id, time]) => (songs.has(id) ? [rowOf(songs.get(id)!, time)] : []));
      place(hist);
      if (!hist.length) none = "Здесь появятся сыгранные песни";
    } else {
      const key = [at, at === "all" ? mood : text, songs.size].join();
      if (drawn !== at || key !== spread) {
        const found =
          at === "found" ? search(sorted, text) : sorted.filter((s) => !s.hidden && (!mood || s.moods.includes(mood)));
        parts = [];
        place(at === "found" ? byTens(found) : byLetter(found));
        if (!found.length) none = at === "found" ? NOWHERE : "Таких песен пока нет";
        spread = key;
        fill();
      } else {
        none = $("tip").textContent;
        for (const e of list.querySelectorAll<HTMLElement>(".row")) rowOf(songs.get(e.dataset.id!)!);
      }
    }
    if (link || at === "up" || at === "hist") parts = [];
    landed = undefined;
    drawn = link ? "" : at;
    hand.listen(at === "up" && !link);
    list.className = at;
    $("tip").textContent = none;
    $("tip").hidden = !none;
  }

  // ——— Вкладки списка ———

  const spots: Partial<Record<Tab, number>> = {};
  /** Прокрутка, на которой вкладки прижимаются к верху */
  const edge = () =>
    Math.round($("rack").getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(lists).top || "0"));
  function pick(next: Tab) {
    const top = edge();
    const deep = scrollY >= top - 1;
    if (next !== tab) spots[tab] = scrollY;
    tab = next;
    for (const b of all("#lists [data-l]")) b.setAttribute("aria-selected", String(b.dataset.l === next));
    draw();
    // Список открыли, значит его и хотят видеть: поднимаем вкладки к верху. В туториале страницу ведёт рука
    if (deep) scrollTo(0, Math.max(top, spots[next] ?? 0));
    else if (!document.querySelector("#lesson:not([hidden])"))
      scrollTo({ top, behavior: calm.matches ? "auto" : "smooth" });
    fill();
  }
  for (const b of all("#lists [data-l]")) b.onclick = () => pick(b.dataset.l as Tab);

  const chips = $("sift");
  function drawChips() {
    const has = new Set(sorted.flatMap((s) => (s.hidden ? [] : s.moods)));
    const list = Object.entries(MOODS).filter(([key]) => has.has(key));
    chips.replaceChildren(
      ...list.map(([key, [title]]) => {
        const b = document.createElement("button");
        b.innerHTML = `${moodArt(key)}<span></span>`;
        b.lastElementChild!.textContent = title;
        b.ariaPressed = "false";
        b.onclick = () => {
          mood = mood === key ? "" : key;
          for (const x of chips.children) x.ariaPressed = String(x === b && !!mood);
          draw();
          if (scrollY > edge() && !finding) scrollTo(0, edge());
          if (finding) scrollTo(0, 0);
          fill();
        };
        return b;
      }),
    );
  }

  // ——— Поле: поиск и ссылки ———

  let finding = false;
  /** Когда список встал на новое место: касания сразу после этого не считаем */
  let moved = 0;
  let before = 0;
  const vv = window.visualViewport;
  /** Клавиатура ложится поверх страницы: поднимаем над ней полоску */
  function lift() {
    const kb = finding && vv && vv.scale === 1 ? innerHeight - vv.height - vv.offsetTop : 0;
    document.body.style.setProperty("--kb", `${Math.max(0, Math.round(kb))}px`);
  }
  vv?.addEventListener("resize", () => finding && lift());
  function find() {
    if (finding) return;
    before = scrollY;
    finding = true;
    moved = Date.now();
    hush();
    document.body.classList.add("finding");
    draw();
    scrollTo(0, 0);
    fill();
  }
  /** true: было из чего выходить */
  function leave() {
    if (!finding) return false;
    finding = false;
    moved = Date.now();
    field.value = "";
    field.blur();
    document.body.classList.remove("finding");
    lift();
    hush();
    draw();
    scrollTo(0, before);
    fill();
    return true;
  }
  field.onfocus = find;
  // Поле уже выбрано, а поиск закрыт: события focus не будет
  field.onclick = find;
  field.oninput = () => {
    hush(); // разговор уже о другой песне
    draw();
    if (scrollY) scrollTo(0, 0);
  };
  field.onkeydown = (e) => {
    if (e.key === "Escape") leave();
  };
  $("out").onclick = leave;
  $("clear").onclick = () => {
    field.value = "";
    field.focus();
    hush();
    draw();
    scrollTo(0, 0);
  };
  // Листают найденное: клавиатура больше не нужна, а места станет вдвое больше
  list.addEventListener("touchmove", () => finding && field.blur(), { passive: true });
  $<HTMLFormElement>("finder").onsubmit = (e) => {
    e.preventDefault();
    const link = linkOf(field.value.trim());
    if (link && "site" in link) add();
    else field.blur();
  };
  function drawLink(link: ReturnType<typeof linkOf>) {
    const box = $("link");
    box.hidden = !link;
    if (!link) return;
    const ok = "site" in link;
    box.children[0]!.textContent = ok ? clipFrom(link.site) : "Этот сайт не подойдёт";
    box.children[1]!.textContent = ok
      ? "Скачаем и поставим в очередь, обычно это минута"
      : "Берём клипы с YouTube, VK Видео, Rutube и OK";
    (box.children[2] as HTMLElement).hidden = !ok;
  }
  function add() {
    const link = linkOf(field.value.trim());
    if (!link || !("site" in link)) return;
    if (!post({ link: field.value.trim() })) return lost();
    leave();
    pick("up");
    scrollTo(0, edge()); // видно, как клип качается
  }
  ($("link").lastElementChild as HTMLElement).onclick = add;

  // ——— Рукой по очереди: вбок, песня уходит в самый конец, вверх и вниз, встаёт на новое место ———

  /** Где строки были на глазах, когда песню отпустили */
  let landed: Map<Element, number> | undefined;
  const idOf = (row: HTMLElement) => row.dataset.id ?? "";
  const hand = mountHand({
    list,
    free: (row) => shown() === "up" && !row.classList.contains("on"),
    places(row): Place[] {
      const p = S!;
      const spots = [p.song.id, ...now.up.filter((x) => x !== idOf(row) && songs.has(x))];
      return spots.flatMap((after) => {
        const next = put(idOf(row), after);
        return next ? [{ after, order: queue(p, next) }] : [];
      });
    },
    view: () => [lists.getBoundingClientRect().bottom, document.querySelector(".dock")!.getBoundingClientRect().top],
    took: hush,
    swept(row, gone) {
      release(); // палец увёл строку, а не нажал на неё
      if (!gone) return draw();
      const id = idOf(row);
      send("later", id, { at: null });
      say(`${called(id)} теперь в конце очереди`, "Вернуть", back(id));
      // Строка ещё пригодится: убираем её из списка и возвращаем на место, а не оставляем за краем
      // Обещания finished нет до Chrome 84
      gone.onfinish = () => {
        guess({
          up: now.up.filter((x) => x !== id),
          q: now.q - (spot(id) < 0 ? 0 : 1),
          loved: now.loved.filter((x) => x !== id),
        });
        gone.cancel();
      };
    },
    placed(row, after, was) {
      release();
      landed = was;
      if (after === null) draw();
      else move(idOf(row), after);
    },
  });

  /** Где стояла страница и где на ней начинался список: над ним могла появиться карточка */
  let stay = { y: 0, from: 1 };
  return {
    songs,
    load(all: Listed[]) {
      for (const s of all) songs.set(s.id, s);
      sort();
      drawChips();
      draw();
      setTimeout(warm, 0, sorted);
    },
    show(p: View, gone: boolean) {
      const same = S?.n === p.n;
      S = p;
      noTv = gone;
      if (flying && same) draw();
      else take();
    },
    say,
    /** «Назад» на телефоне: закрывает поиск */
    leave,
    /** Вкладку пульта открыли: список там же, где его оставили */
    open() {
      draw();
      scrollTo(0, stay.y >= stay.from ? stay.y + edge() - stay.from : stay.y);
      fill();
    },
    /** Уходят на другую вкладку */
    close() {
      hand.drop();
      leave();
      hush();
      stay = { y: scrollY, from: edge() };
    },
  };
}
