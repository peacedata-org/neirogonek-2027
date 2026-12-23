import type { Item, NewsView } from "../../server/parts/news.ts";
import { icon } from "../dom.ts";
import "./news.css";

/** Часть пульта. Возвращает функцию, которая рисует свежие данные; её зовут, только когда они поменялись. */
export function mount(root: HTMLElement, send: (data: unknown) => void): (view: unknown) => void {
  root.innerHTML = `<h2 class="mem">Семейные новости</h2><p class="tip"></p>
<form><input maxlength="140" placeholder="Что у вас нового?" aria-label="Новость" autocomplete="off" enterkeyhint="send"><button>Прислать</button></form><div class="list"></div>`;
  const tip = root.querySelector("p")!;
  const form = root.querySelector("form")!;
  const input = root.querySelector("input")!;
  const list = root.querySelector<HTMLElement>(".list")!;
  form.onsubmit = (e) => {
    e.preventDefault();
    const add = input.value.trim();
    if (!add) return input.focus();
    send({ add });
    input.value = "";
  };

  const button = (label: string, path: string, data: unknown) => {
    const b = document.createElement("button");
    b.type = "button";
    b.ariaLabel = label;
    b.innerHTML = icon(path);
    b.onclick = () => send(data);
    return b;
  };
  const row = ({ id, text, aired }: Item) => {
    const e = document.createElement("div");
    const span = document.createElement("span");
    e.className = `fact${aired ? " aired" : ""}`;
    span.textContent = text;
    e.append(span);
    if (aired) {
      const small = document.createElement("small");
      small.textContent = "Уже была в выпуске";
      span.append(small);
      e.append(button(`Повторить: ${text}`, "M4 12a8 8 0 1 0 3-6.200M7 2v4h4", { again: id }));
    }
    e.append(button(`Убрать: ${text}`, "M6 6l12 12M18 6L6 18", { drop: id }));
    return e;
  };

  return (view) => {
    const { list: items, full } = (view ?? { list: [], full: false }) as NewsView;
    form.hidden = full;
    if (full) tip.textContent = "Больше не помещается. Уберите старые новости";
    else if (items.some((x) => !x.aired)) tip.textContent = "Аркадий расскажет их в ближайших выпусках";
    else tip.textContent = "Расскажите, что случилось у вас, и Аркадий объявит это в эфире";
    list.replaceChildren(...items.map(row));
  };
}
