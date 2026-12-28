/** Внешнее окно: держит рамку с эфиром, когда страница сменилась на новую. На весь экран развёрнуто именно оно, и нажатие,
 *  после которого браузер разрешил звук, тоже его, поэтому саму страницу не перезагружаем, а меняем рамку внутри.
 *  Рамка в рамке не появляется: эфир из рамки просит следующую у этого же окна. Договор: home.ts */
import { complain } from "./fail.ts";
import { hear, tell } from "./home.ts";
import { metrika, watching } from "./visit.ts";

/** Столько ждём, пока новая загрузится */
const LOAD = 60_000;
/** Столько, пока она подключится. Всё это время на экране темно */
const JOIN = 3000;
/** И столько, пока в ней пойдёт песня */
const PLAY = 20_000;
/** Прежнюю картинку убираем чуть позже: слабому телевизору нужно время нарисовать новую */
const COVER = 1000;

/** Рамка, в которой эфир. null: он ещё в самом этом окне */
let air: HTMLIFrameElement | null = null;
let next: HTMLIFrameElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let silent = false;
let open = false;
const inside = (x: HTMLIFrameElement | null) => (x ? x.contentWindow : null);
const current = () => (air ? air.contentWindow! : window);

function frame(url: string) {
  const x = document.createElement("iframe");
  x.allow = "autoplay; fullscreen; picture-in-picture";
  x.title = "Эфир";
  // Невидимая, но в полный размер: страница заранее разложит себя на экране. Слой выше всего, что есть в tv.css
  x.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;border:0;visibility:hidden;z-index:99";
  x.src = url;
  document.body.append(x);
  return x;
}
function drop() {
  clearTimeout(timer);
  if (next) next.remove();
  next = null;
}
/** Новая не вышла: прежняя играет дальше */
function fall(word: "lost" | "stay", why: string) {
  if (!next) return;
  drop();
  complain(`Fresh page: ${why}`);
  tell(current(), word);
}
/** Новая подключилась, но так и не заиграла. Последнее средство, и только пока сервер на месте */
async function rescue() {
  complain("Fresh page: does not play");
  while (silent) {
    const r = await fetch(location.pathname, { cache: "no-store" }).catch(() => null);
    if (silent && r && r.ok) return location.reload();
    await new Promise((ok) => setTimeout(ok, 2000));
  }
}
/** Фокус остался снаружи: нажатие передаём внутрь и отдаём туда же фокус */
function forward(type: string, x: KeyboardEventInit) {
  const w = inside(air) as (Window & typeof globalThis) | null;
  if (!w) return true;
  w.focus();
  return w.document.body.dispatchEvent(new w.KeyboardEvent(type, { ...x, bubbles: true, cancelable: true }));
}

/** leave: страница, которая живёт в этом же окне, прощается и убирает за собой всё, кроме картинки. picture: сама картинка */
export function makeShell(leave: () => void, picture: HTMLElement) {
  if (open) return;
  open = true;
  hear(current, {
    ask({ room, path }) {
      drop();
      next = frame(`${String(path)}#fresh-${String(room)}`);
      timer = setTimeout(fall, LOAD, "lost", "did not open");
    },
    drop,
    pass({ kit }) {
      if (!next) return tell(current(), "stay");
      clearTimeout(timer);
      timer = setTimeout(fall, JOIN, "stay", "did not connect");
      tell(next.contentWindow!, "go", { kit });
    },
    plays() {
      silent = false;
      clearTimeout(timer);
    },
    tick({ on }) {
      watching(on === true);
      metrika(on === true);
    },
  });
  hear(() => inside(next), {
    ready({ mark }) {
      clearTimeout(timer);
      tell(current(), "set", { mark });
    },
    fail: ({ why }) => fall("lost", String(why)),
    here() {
      const old = air;
      air = next!;
      next = null;
      air.style.visibility = "visible";
      if (old) tell(old.contentWindow!, "bye");
      else {
        leave(); // снимает и все таймеры окна, свои заводим после
        const press = (e: KeyboardEvent) => {
          const { key, code, repeat, ctrlKey, altKey, metaKey } = e;
          if (!forward(e.type, { key, code, repeat, ctrlKey, altKey, metaKey })) e.preventDefault();
        };
        addEventListener("keydown", press);
        addEventListener("keyup", press);
        // Ступеньку «эфир» ставит страница, а сойти с неё браузер даёт только нам
        addEventListener("popstate", () => history.state === "эфир" || forward("keydown", { key: "Escape" }));
      }
      air.focus();
      air.contentWindow!.focus();
      setTimeout(() => {
        (old || picture).remove();
        picture.textContent = ""; // прежний код ещё держит этот слой, а содержимое ему ни к чему
      }, COVER);
      silent = true;
      timer = setTimeout(() => void rescue(), PLAY);
    },
  });
}
