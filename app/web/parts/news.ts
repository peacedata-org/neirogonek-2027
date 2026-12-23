import type { Item, NewsView, Told } from "../../server/parts/news.ts";
import { icon } from "../dom.ts";
import "./news.css";

/** Часть пульта. Возвращает функцию, которая рисует свежие данные; её зовут, только когда они поменялись. */
export function mount(root: HTMLElement, send: (data: unknown) => void): (view: unknown) => void {
  root.innerHTML = `<h2 class="mem">Семейные новости</h2><p class="tip"></p>
<form><input maxlength="140" placeholder="Что у вас нового?" aria-label="Новость" autocomplete="off" enterkeyhint="send"><button>Прислать</button></form><div class="list"></div><details class="told" hidden><summary></summary><div></div></details>`;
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
  const line = (text: string, note = "") => {
    const e = document.createElement("div");
    const span = document.createElement("span");
    e.className = "fact";
    span.textContent = text;
    if (note) {
      const small = document.createElement("small");
      small.textContent = note;
      span.prepend(small);
    }
    e.append(span);
    return e;
  };
  const row = ({ id, text }: Item) => {
    const e = line(text);
    e.append(button(`Убрать: ${text}`, "M6 6l12 12M18 6L6 18", { drop: id }));
    return e;
  };
  /** Что уже прозвучало. Новость гостя можно попросить ещё раз */
  const past = ({ time, title, text, item }: Told, items: Item[]) => {
    const e = line(text, `${time}. ${title}`);
    const again = !!item && items.some((x) => x.id === item && x.aired);
    if (again) e.append(button(`Повторить: ${title}`, "M4 12a8 8 0 1 0 3-6.200M7 2v4h4", { again: item }));
    else e.classList.add("only");
    return e;
  };
  const told = root.querySelector<HTMLElement>(".told")!;

  return (view) => {
    const { list: items, full, said } = (view ?? { list: [], full: false, said: [] }) as NewsView;
    form.hidden = full;
    if (full) tip.textContent = "Больше не помещается. Уберите старые новости";
    else if (items.some((x) => !x.aired))
      tip.textContent = "Аркадий расскажет их между песнями или все сразу, если открыть новости";
    else tip.textContent = "Расскажите, что случилось у вас, и Аркадий объявит это в эфире";
    list.replaceChildren(...items.filter((x) => !x.aired).map(row));
    told.hidden = !said.length;
    told.firstElementChild!.textContent = `Аркадий уже рассказал: ${said.length}`;
    told.lastElementChild!.replaceChildren(...said.map((x) => past(x, items)));
  };
}
