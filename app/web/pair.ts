/** Лендинг: «Подключить пульт». Окно с кодом, а телефон, который его прочёл, ведёт этот самый эфир.
 *  Эфир под окном идёт дальше. Телефон подключился: окно говорит об этом и закрывается само */
import { $ } from "./dom.ts";

/** Столько мс читают «Пульт подключён» */
const BOW = 2600;
const PHONE = "M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z";

/** plain: простой код с телевизора. Выручает, если нарядный не загрузился */
export function pairing(plain: () => string) {
  let url = "";
  let box: HTMLDialogElement | null = null;
  /** Телефонов на связи сейчас, и сколько их было при открытом окне */
  let now = 0;
  let before = 0;

  async function draw() {
    if (!box || !url) return;
    const place = box.querySelector(".code")!;
    place.innerHTML = await import("./qr.ts").then(({ plate }) => plate(url, "party"), plain);
    place.classList.add("on");
  }
  function close() {
    box?.remove();
    box = null;
    $("pair").focus({ preventScroll: true });
  }
  function open() {
    if (box) return;
    before = now;
    box = document.createElement("dialog");
    box.className = "pairing";
    box.setAttribute("aria-labelledby", "pairing");
    box.innerHTML = `<div class="card"><button type="button" aria-label="Закрыть"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></button>
<div role="status"><h2 id="pairing">Наведите камеру телефона</h2><p>И он станет пультом от этого эфира</p></div>
<div class="plate"><div class="code"></div><svg class="yes" viewBox="0 0 24 24" aria-hidden="true"><path d="${PHONE}" fill="#1d8a5b"/><path d="M8.700 12.300l2.300 2.300 4.400-4.800" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></div></div>`;
    box.onclick = (e) => {
      if (e.target === box || (e.target as Element).closest("button")) close(); // щелчок мимо карточки
    };
    box.oncancel = close;
    document.body.append(box);
    if (box.showModal) box.showModal();
    else box.setAttribute("open", "");
    void draw();
  }
  $("pair").onclick = open;

  return {
    link(to: string) {
      url = to;
      void draw();
    },
    phones(n: number) {
      now = n;
      before = Math.min(before, n);
      const mine = box;
      if (!mine || n <= before || mine.classList.contains("done")) return;
      mine.classList.add("done");
      mine.querySelector("h2")!.textContent = "Пульт подключён";
      mine.querySelector("p")!.textContent = "Песни, игры и пауза теперь в телефоне";
      setTimeout(() => box === mine && close(), BOW);
    },
  };
}
