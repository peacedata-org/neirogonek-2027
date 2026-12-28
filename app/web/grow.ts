/** «Включить эфир» на лендинге: телевизор вырастает со своего места и выталкивает надписи.
 *  Раскладка меняется сразу, а движутся только transform и opacity готовых слоёв: браузеру это легко. */
import { all } from "./dom.ts";

const TIME = 850;
const move = { duration: TIME, easing: "cubic-bezier(0.45, 0, 0.12, 1)" };
/** Место на странице, а не в окне: прокрутка не сбивает */
function place(e: Element) {
  const { left, top, width } = e.getBoundingClientRect();
  return { x: left + scrollX, y: top + scrollY, w: width };
}

export function grow(change: () => void) {
  const hero = document.querySelector<HTMLElement>(".hero")!;
  const stage = document.querySelector<HTMLElement>(".stage")!;
  const texts = [...all(".pitch h1, .pitch > p, .toys, .rope")].map((e) => ({
    e: e as HTMLElement,
    at: place(e),
  }));
  const logo = {
    e: document.querySelector<HTMLElement>(".hero .logo")!,
    at: place(document.querySelector(".hero .logo")!),
  };
  // Эти остаются на странице и просто переезжают
  const stay = [...all(".bar > :not(.garland), .hats a")].map((e) => ({ e, at: place(e) }));
  const was = place(stage);
  // Надписи в новой раскладке скрыты, поэтому уезжают их копии
  const ghosts = [logo, ...texts].map(({ e, at }) => {
    const ghost = e.cloneNode(true) as HTMLElement;
    const { font, color, textShadow, lineHeight, whiteSpace } = getComputedStyle(e);
    Object.assign(ghost.style, { font, color, textShadow, lineHeight, whiteSpace });
    ghost.classList.add("ghost");
    ghost.ariaHidden = "true";
    return { ghost, at, logo: e === logo.e };
  });
  change();
  const now = place(stage);
  const base = place(hero);
  const [dx, dy] = [now.x - was.x, now.y - was.y];
  stage.animate(
    [
      { transformOrigin: "0 0", transform: `translate(${-dx}px, ${-dy}px) scale(${was.w / now.w})` },
      { transformOrigin: "0 0", transform: "none" },
    ],
    move,
  );
  for (const { ghost, at, logo } of ghosts) {
    Object.assign(ghost.style, {
      left: `${at.x - base.x}px`,
      top: `${at.y - base.y}px`,
      width: `${Math.ceil(at.w)}px`,
    });
    hero.append(ghost);
    // Ровно на столько же, на сколько сдвинулся край телевизора: он их толкает
    const to = logo ? `translateY(${Math.min(dy, -at.y / 2)}px)` : `translateX(${Math.min(dx, 0)}px)`;
    // До Chrome 84 всё, что меняется, должно быть и в первом кадре, и в последнем, иначе ошибка
    const frames = [
      { transform: "none", opacity: 1 },
      { opacity: 0.9, offset: 0.5 },
      { transform: to, opacity: 0 },
    ];
    ghost.animate(frames, { ...move, fill: "forwards" });
    setTimeout(() => ghost.remove(), TIME);
  }
  const parents = new Map<Element, { x: number; y: number }>();
  for (const { e, at } of stay) {
    const to = place(e);
    const shift = { x: at.x - to.x, y: at.y - to.y };
    // Клавиши стоят внутри шапки: сдвиг родителя уже учтён
    const up = parents.get(e.parentElement!) ?? { x: 0, y: 0 };
    parents.set(e, shift);
    e.animate([{ transform: `translate(${shift.x - up.x}px, ${shift.y - up.y}px)` }, { transform: "none" }], move);
  }
  for (const e of all("#go, #full, #pair"))
    e.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], move);
}
