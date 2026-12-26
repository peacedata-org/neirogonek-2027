/** Одни и те же ссылки доступны мышью, пальцем и с пульта телевизора. */
export function ways(compact: MediaQueryList) {
  const bar = document.querySelector(".bar")!;
  const fold = document.querySelector<HTMLElement>(".where")!;
  const nav = fold.querySelector<HTMLElement>(".ways")!;
  const links = [...nav.querySelectorAll("a")];
  const place = () => {
    fold.hidden = !compact.matches;
    (compact.matches ? fold : bar).append(nav);
  };
  place();
  compact.addEventListener("change", place);

  // Клавиши разной ширины. Та, над которой отпустили палец, и открывается.
  const at = (x: number) => links.find((a) => x < a.getBoundingClientRect().right) ?? links[links.length - 1]!;
  for (const link of links) link.draggable = false;
  let grab: PointerEvent | null = null;
  let over: HTMLAnchorElement | null = null;
  const release = () => {
    over?.classList.remove("aim");
    nav.classList.remove("drag");
    over = null;
    grab = null;
  };
  nav.onpointerdown = (e) => {
    if (e.isPrimary && !e.button) grab = e;
  };
  nav.onpointermove = (e) => {
    if (e.pointerId !== grab?.pointerId) return;
    if (!over) {
      if (Math.abs(e.clientX - grab.clientX) < 5) return;
      nav.setPointerCapture(e.pointerId);
      nav.classList.add("drag");
    }
    const next = at(e.clientX);
    if (next === over) return;
    over?.classList.remove("aim");
    over = next;
    over.classList.add("aim");
  };
  nav.onpointerleave = (e) => {
    if (!nav.hasPointerCapture(e.pointerId)) release();
  };
  nav.onpointercancel = release;
  nav.onpointerup = (e) => {
    if (e.pointerId !== grab?.pointerId) return;
    const target = over && at(e.clientX);
    release();
    // Без перетаскивания браузер сам откроет ссылку, в том числе в новой вкладке.
    target?.click();
  };
}
