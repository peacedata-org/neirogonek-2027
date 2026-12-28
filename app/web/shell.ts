/** Внешнее окно: держит рамку с эфиром, когда страница сменилась на новую. На весь экран развёрнуто именно оно, и плееры,
 *  которым браузер разрешил звук, тоже его, поэтому саму страницу не перезагружаем, а меняем рамку внутри.
 *  Рамка в рамке не появляется: эфир из рамки просит следующую у этого же окна.
 *  Пока новая не заиграла, прежняя ждёт рядом: не вышло, плееры возвращаются к ней. Договор: home.ts */
import { complain } from "./fail.ts";
import { hear, tell } from "./home.ts";
import { clear } from "./players.ts";
import { metrika, watching } from "./visit.ts";

/** Столько ждём, пока новая загрузится */
const LOAD = 60_000;
/** Столько, пока она подключится. Всё это время на экране темно */
const JOIN = 3000;
/** И столько, пока в ней пойдёт песня */
const PLAY = 9000;
/** Данные клипа едут, но медленно: ждём ещё, а всего не дольше этого */
const SLOW = 30_000;
/** Прежнюю картинку убираем чуть позже: слабому телевизору нужно время нарисовать новую */
const COVER = 1000;

/** Рамка, в которой эфир. null: он ещё в самом этом окне */
let air: HTMLIFrameElement | null = null;
let next: HTMLIFrameElement | null = null;
/** Плееры уже у новой */
let given = false;
/** Новая уже на экране, хотя ещё не заиграла */
let shown = false;
/** Номер попытки и до какого времени её терпим */
let turn: unknown;
let patience = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let open = false;
const inside = (x: HTMLIFrameElement | null) => (x ? x.contentWindow : null);
const current = () => (air ? air.contentWindow! : window);
/** Слово той, что в эфире */
const answer = (word: string, more: object = {}) => tell(current(), word, { turn, ...more });

function frame(url: string) {
  const x = document.createElement("iframe");
  x.allow = "autoplay; fullscreen; picture-in-picture";
  x.title = "Эфир";
  // Невидимая, но в полный размер: страница заранее разложит себя на экране. Слой выше всего, что есть в tv.css
  x.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;border:0;visibility:hidden;z-index:99";
  x.src = url;
  // Сервер такой страницы не отдал, или связь пропала: ждать минуту незачем
  x.onload = () => {
    const page = x.contentDocument;
    if (x === next && !(page && page.querySelector("meta[name=mark]"))) fall("no such page");
  };
  document.body.append(x);
  return x;
}
function drop() {
  clearTimeout(timer);
  if (!next) return;
  if (given) clear(); // пока рамка цела: вместе с ней пропало бы и видео
  given = shown = false;
  next.remove();
  next = null;
}
/** Новая не вышла: прежняя играет дальше */
function fall(why: string) {
  if (!next) return;
  const word = given ? "stay" : "lost";
  drop();
  complain(`Fresh page: ${why}`);
  current().focus();
  answer(word);
}
/** Фокус остался снаружи: нажатие передаём внутрь, той странице, что на экране, и отдаём туда же фокус */
function forward(type: string, x: KeyboardEventInit) {
  const w = inside(shown ? next : air) as (Window & typeof globalThis) | null;
  if (!w) return true;
  w.focus();
  return w.document.body.dispatchEvent(new w.KeyboardEvent(type, { ...x, bubbles: true, cancelable: true }));
}
function show(x: HTMLIFrameElement) {
  x.style.visibility = "visible";
  x.focus();
  x.contentWindow!.focus();
}

/** Ждём, пока в новой пойдёт песня */
function expect() {
  clearTimeout(timer);
  timer = setTimeout(fall, Math.min(PLAY, patience - Date.now()), "does not play");
}
/** Прежняя страница в этом же окне своё нажатие уже не увидит. Щелчки и клавиши, которые страница шлёт себе сама, не наши */
function press(e: KeyboardEvent) {
  if (!e.isTrusted || !(shown || air)) return;
  e.stopImmediatePropagation();
  const { key, code, repeat, ctrlKey, altKey, metaKey } = e;
  if (!forward(e.type, { key, code, repeat, ctrlKey, altKey, metaKey })) e.preventDefault();
}

/** leave: страница, которая живёт в этом же окне, прощается и убирает за собой всё, кроме картинки. picture: сама картинка */
export function makeShell(leave: () => void, picture: HTMLElement) {
  if (open) return;
  open = true;
  addEventListener("keydown", press, true);
  addEventListener("keyup", press, true);
  hear(current, {
    ask({ room, path, turn: now }) {
      drop();
      turn = now;
      next = frame(`${String(path)}#fresh-${String(room)}`);
      timer = setTimeout(fall, LOAD, "did not open");
    },
    drop,
    pass({ kit }) {
      if (!next) return answer("stay");
      clearTimeout(timer);
      given = true;
      timer = setTimeout(fall, JOIN, "did not connect");
      tell(next.contentWindow!, "go", { kit });
    },
    tick({ on }) {
      watching(on === true);
      metrika(on === true);
    },
  });
  hear(() => inside(next), {
    ready({ mark }) {
      clearTimeout(timer);
      answer("set", { mark });
    },
    fail: ({ why }) => fall(String(why)),
    here() {
      if (!given) return;
      patience = Date.now() + SLOW;
      expect();
      shown = true;
      show(next!);
    },
    loads: () => shown && expect(),
    // Слово here могло и не прийти: важно, что эфир у неё идёт
    plays() {
      if (!given) return;
      clearTimeout(timer);
      const old = air;
      air = next!;
      next = null;
      given = shown = false;
      show(air);
      if (old) tell(old.contentWindow!, "bye");
      else {
        leave();
        // Ступеньку «эфир» ставит страница, а сойти с неё браузер даёт только нам
        addEventListener("popstate", () => history.state === "эфир" || forward("keydown", { key: "Escape" }));
      }
      tell(air.contentWindow!, "yours");
      setTimeout(() => {
        (old || picture).remove();
        picture.textContent = ""; // прежний код ещё держит этот слой, а содержимое ему ни к чему
      }, COVER);
    },
  });
}
