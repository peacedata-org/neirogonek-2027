/** Карточка под ответом Аркадия: точные шаги из справки, «Показать кнопку» и ссылка на нужное место справки. */
import type { Help } from "../shared.ts";
import "./aid.css";

/** go: подсветить кнопку на этом пульте. can: умеем ли показать дорогу */
export function mountAid(reply: HTMLElement, can: (path: string) => boolean, go: (path: string) => void) {
  const box = document.createElement("section");
  box.id = "aid";
  box.hidden = true;
  box.innerHTML = `<b></b><p></p><div class="g g2"><button type="button">Показать кнопку</button><a target="_blank" rel="noopener">Показать в справке</a></div>`;
  reply.after(box);
  const [title, text, row] = box.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
  const [show, more] = row.children as unknown as [HTMLButtonElement, HTMLAnchorElement];
  return {
    hide: () => (box.hidden = true),
    show(m: Help) {
      title.textContent = m.title;
      text.textContent = m.text;
      const path = m.show && can(m.show) ? m.show : "";
      show.hidden = !path;
      row.classList.toggle("g2", !!path);
      show.onclick = () => go(path);
      more.href = `/help#${m.id}`;
      box.hidden = false;
    },
  };
}
