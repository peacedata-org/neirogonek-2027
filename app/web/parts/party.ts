import { AWARDS } from "../../server/parts/awards.ts";
import type { PartyAct, PartyView } from "../../server/parts/party.ts";
import { icon } from "../dom.ts";
import { sure } from "../sure.ts";
import { picker } from "./prizes.ts";
import "./party.css";

const HTML = `<h2 class="mem">Гости</h2>
<p class="tip" role="status"></p>
<form class="add"><input maxlength="20" placeholder="Имя гостя" aria-label="Имя гостя" autocomplete="off" enterkeyhint="done"><button>Добавить</button></form>
<div class="list"></div>
<section class="spy"><h2 class="mem">Тайные миссии</h2><div class="mine"></div><p class="tip"></p><div class="g g2 free"></div>
<button class="wide" data-do="reset">Раздать всё заново</button></section>
<section class="gala"><h2 class="mem">Премия</h2><p class="tip">Награды уже разложены, у каждого своя. Вручение на телевизоре: плитка «Премия»</p>
<button class="wide" data-do="peek" aria-expanded="false">Подсмотреть и поменять</button>
<div class="prizes" hidden><button class="wide" data-do="shuffle">Аркадий, разложи по-своему</button></div></section>`;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") {
  const e = document.createElement(tag);
  e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function button(text: string, onclick: () => void, cls = "") {
  const b = make("button", text, cls);
  b.onclick = onclick;
  return b;
}

/** Часть пульта. Возвращает функцию, которая рисует свежие данные; её зовут, только когда они поменялись. */
export function mount(root: HTMLElement, post: (data: unknown) => void): (view: unknown) => void {
  const send = (x: PartyAct) => post(x);
  root.innerHTML = HTML;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const tip = $("p");
  const field = $<HTMLInputElement>("input");
  let S: PartyView = { guests: [], mine: [], full: false };

  const hint = () => {
    tip.textContent = S.full
      ? "Список полон: 24 гостя. Это уже не стол, а банкет"
      : S.guests.length
        ? `За столом: ${S.guests.length}`
        : "Впишите всех, кто за столом. Телефон нужен не каждому";
  };
  $("form").onsubmit = (e) => {
    e.preventDefault();
    const name = field.value.replace(/\s+/g, " ").trim();
    if (!name) return field.focus();
    const plain = (t: string) => t.toLowerCase().replace(/ё/g, "е");
    if (S.guests.some((g) => plain(g.name) === plain(name))) {
      tip.textContent = `${name} уже в списке. Для тёзки добавьте прозвище или букву фамилии`;
      return;
    }
    send({ do: "add", name });
    field.value = "";
    field.focus();
  };
  $("[data-do=reset]").onclick = async () => {
    const text = "Нынешние задания пропадут, каждый получит новое";
    if (await sure("Раздать всё заново?", "Раздать", text)) send({ do: "reset" });
  };
  $("[data-do=shuffle]").onclick = () => send({ do: "shuffle" });
  $("[data-do=peek]").onclick = () => {
    const box = $(".prizes");
    box.hidden = !box.hidden;
    $("[data-do=peek]").ariaExpanded = String(!box.hidden);
    $("[data-do=peek]").textContent = box.hidden ? "Подсмотреть и поменять" : "Спрятать награды";
  };

  const card = ({ id, name, text, swap, done }: PartyView["mine"][number]) => {
    const box = make("div", "", "card");
    box.append(make("b", text ? `${name}, ваше задание` : `${name}: задание спрятано`));
    if (text) box.append(make("p", text));
    const row = make("div", "", "g g2");
    const mark = button(done ? "✓ Выполнено" : "Отметить «Выполнено»", () => send({ do: "done", id, on: !done }));
    mark.ariaPressed = String(done);
    row.append(text ? button("Помню, спрятать", () => send({ do: "hide", id }), "main") : remind(id, name), mark);
    if (text && swap) row.append(button("Другое задание (можно один раз)", () => send({ do: "swap", id }), "both"));
    box.append(row);
    return box;
  };
  const remind = (id: string, name: string) =>
    button("Напомнить", async () => {
      const text = `Задание тайное, видеть его может только ${name}`;
      if (await sure(`${name}, телефон у вас?`, "Да, показать", text)) send({ do: "show", id });
    });

  const prize = (g: PartyView["guests"][number]) => {
    const b = button("", () => pick.open(g.id), "prize");
    b.ariaHasPopup = "dialog";
    b.append(make("small", g.name), make("b", g.own ?? AWARDS.find((a) => a.id === g.award)?.title));
    return b;
  };
  const pick = picker(send, () => S.guests);

  return (view) => {
    S = (view as PartyView | null) ?? S;
    const { guests, mine } = S;
    hint();
    $("form").hidden = S.full;
    $(".list").replaceChildren(
      ...guests.map((g) => {
        const row = make("div", "", "fact");
        const drop = button("", async () => {
          const text = "Вместе с заданием и наградой";
          if (await sure(`${g.name}: убрать из списка?`, "Убрать", text)) send({ do: "drop", id: g.id });
        });
        drop.ariaLabel = `Убрать: ${g.name}`;
        drop.innerHTML = icon("M6 6l12 12M18 6L6 18");
        row.append(make("span", g.name), drop);
        return row;
      }),
    );
    $(".spy").hidden = $(".gala").hidden = !guests.length;

    const free = guests.filter((g) => g.agent === "free");
    const busy = guests.filter((g) => g.agent === "busy").map((g) => g.name);
    $(".mine").replaceChildren(...mine.map(card));
    $(".spy > .tip").textContent = [
      free.length ? "Нажмите на своё имя и получите задание на вечер. Нет телефона? Дайте гостю этот" : "",
      busy.length ? `Получили на других телефонах: ${busy.join(", ")}` : "",
      free.length ? "" : "Все в деле. Разоблачение на телевизоре: плитка «Тайные миссии»",
    ]
      .filter(Boolean)
      .join(". ");
    $(".free").replaceChildren(...free.map((g) => button(g.name, () => send({ do: "take", id: g.id }))));
    $("[data-do=reset]").hidden = free.length === guests.length;

    for (const e of root.querySelectorAll(".prizes .prize")) e.remove();
    $(".prizes").prepend(...guests.map(prize));
    pick.draw();
  };
}
