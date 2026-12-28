import { phone } from "./phone.js";

// Эфир по-прежнему занимает свой кадр 1440 × 900. Только его видимая рамка и масштаб
// меняются вместе, поэтому указатель, слой и ручки выделения остаются в одних координатах.
export function pcDock(refit, available) {
  const page = document.getElementById("page");
  const base = document.getElementById("pc-base");
  const dock = document.getElementById("pc-dock");
  const panel = document.getElementById("pc-panel");
  const show = document.getElementById("pc-show");
  const hide = document.getElementById("pc-hide");
  const remote = document.getElementById("pc-remote");
  let scene, animation;
  let open = false;

  function mount() {
    if (remote.dataset.scene === scene) return;
    const frame = document.createElement("iframe");
    frame.title = "Макет пульта";
    frame.src = "/frame/remote";
    frame.onload = () => {
      if (!frame.isConnected || !frame.contentDocument) return;
      const doc = frame.contentDocument;
      phone(doc, scene, true);
      doc.addEventListener("keydown", shortcut);
      doc.addEventListener("submit", (event) => event.preventDefault());
      frame.style.visibility = "";
    };
    frame.style.visibility = "hidden";
    remote.textContent = "";
    remote.dataset.scene = scene;
    remote.append(frame);
  }

  function place(next) {
    open = next;
    show.hidden = open;
    show.setAttribute("aria-expanded", String(open));
    panel.inert = !open;
    panel.setAttribute("aria-hidden", String(!open));
    dock.classList.toggle("open", open);
    if (open) mount();
  }
  function toggle() {
    if (dock.hidden || !available()) return;
    const before = page.getBoundingClientRect();
    animation?.cancel();
    place(!open);
    refit();
    const after = page.getBoundingClientRect();
    if (page.animate && after.width && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      const from = `translate(${dx}px,${dy}px) scale(${before.width / after.width})`;
      animation = page.animate([{ transform: from }, { transform: "none" }], {
        duration: 260,
        easing: "cubic-bezier(.2,.8,.2,1)",
      });
    }
    (open ? hide : show).focus({ preventScroll: true });
  }
  function shortcut(e) {
    if (
      dock.hidden ||
      e.defaultPrevented ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.repeat ||
      e.target.isContentEditable ||
      e.target.closest?.("input,textarea,select") ||
      document.querySelector("dialog[open],aside.open")
    )
      return;
    if (e.code !== "KeyP" && !/^[pPзЗ]$/.test(e.key)) return;
    e.preventDefault();
    toggle();
  }
  show.onclick = hide.onclick = toggle;
  document.addEventListener("keydown", shortcut);
  // Клики по пульту не двигают слой в редакторе и не включают звук на мониторе.
  for (const name of ["pointerdown", "pointermove", "wheel", "click"]) {
    dock.addEventListener(name, (e) => e.stopPropagation());
  }
  dock.addEventListener("keydown", (e) => {
    e.stopPropagation();
    shortcut(e);
  });
  // Перед началом перетаскивания координаты должны совпадать с расчётом fit().
  page.addEventListener("pointerdown", () => animation?.cancel());

  return {
    show(device, id) {
      animation?.cancel();
      // На кадрах отдельного пульта он уже занимает весь экран.
      const enabled = device === "pc" && !/^(P|M[89]$|A[78]$)/.test(id);
      base.hidden = dock.hidden = !enabled;
      scene = id;
      if (!enabled) place(false);
      if (remote.dataset.scene !== id || !enabled) {
        remote.textContent = "";
        delete remote.dataset.scene;
      }
      if (open) mount();
    },
    fit(scale, w, h) {
      if (dock.hidden) return scale;
      const { left, top, width, height } = page.style;
      Object.assign(base.style, { left, top, width, height });
      Object.assign(dock.style, { left, top, width: w + "px", height: h + "px", transform: `scale(${scale})` });
      if (!open) return scale;
      const factor = (scale * (w - panel.offsetWidth)) / w;
      page.style.top = parseFloat(top) + (h * (scale - factor)) / 2 + "px";
      page.style.width = w * factor + "px";
      page.style.height = h * factor + "px";
      return factor;
    },
  };
}
