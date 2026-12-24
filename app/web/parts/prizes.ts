/** Шторка с наградами: своя номинация сверху, под ней готовые. */
import { AWARDS } from "../../server/parts/awards.ts";
import type { PartyAct, PartyView } from "../../server/parts/party.ts";
import { icon } from "../dom.ts";

export function picker(send: (x: PartyAct) => void, guests: () => PartyView["guests"]) {
  const box = document.createElement("dialog");
  box.className = "picker";
  // Крестик первым: иначе вместе со шторкой выскочит клавиатура
  box.innerHTML = `<header><h2></h2><button type="button" aria-label="Закрыть">${icon("M6 6l12 12M18 6L6 18")}</button></header>
<form><input maxlength="40" placeholder="Своя номинация" aria-label="Своя номинация" autocomplete="off" enterkeyhint="done"><button>Вручить</button></form>
<div class="all"></div>`;
  document.body.append(box);
  const [head, form, list] = box.children as unknown as [HTMLElement, HTMLFormElement, HTMLElement];
  const title = head.querySelector("h2")!;
  const field = form.querySelector("input")!;
  let id = "";
  // Старый iPhone не знает dialog: там это просто слой поверх страницы
  const close = () => {
    if (box.close) box.close();
    else box.removeAttribute("open");
  };
  head.querySelector("button")!.onclick = close;
  box.onclick = (e) => {
    // Нажали мимо шторки. Enter в поле тоже присылает щелчок, но по кнопке
    if (e.target === box && e.clientY < box.getBoundingClientRect().top) close();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const own = field.value.trim();
    if (!/[\p{L}\p{N}]/u.test(own)) return field.focus();
    send({ do: "own", id, title: own });
    close();
  };
  for (const { id: award, title: name, why } of AWARDS) {
    const b = document.createElement("button");
    b.dataset.award = award;
    b.innerHTML = "<b></b><small></small><i></i>";
    b.children[0]!.textContent = name;
    b.children[1]!.textContent = why;
    b.onclick = () => {
      send({ do: "award", id, award });
      close();
    };
    list.append(b);
  }

  /** Гости меняются и с других телефонов. Недописанное в поле не трогаем */
  function draw() {
    if (!box.hasAttribute("open")) return;
    const guest = guests().find((g) => g.id === id);
    if (!guest) return close();
    title.textContent = `${guest.name}: какая награда?`;
    form.classList.toggle("own", !!guest.own);
    for (const b of list.children as unknown as HTMLElement[]) {
      const { award } = b.dataset;
      b.ariaPressed = String(!guest.own && guest.award === award);
      const other = guests().find((g) => g !== guest && !g.own && g.award === award);
      const note = b.children[2] as HTMLElement;
      note.hidden = !other;
      note.textContent = other ? `Сейчас: ${other.name}. Поменяются` : "";
    }
  }
  return {
    draw,
    open(guest: string) {
      id = guest;
      field.value = guests().find((g) => g.id === id)?.own ?? "";
      if (box.showModal) box.showModal();
      else box.setAttribute("open", "");
      draw();
      list.scrollTop = 0;
      const now = list.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (now) list.scrollTop = now.offsetTop - list.offsetTop - 60;
    },
  };
}
