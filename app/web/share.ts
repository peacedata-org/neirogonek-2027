/** «Поделиться», первая кнопка в «Ещё». Зовём на сайт, а не на свой пульт: по ссылке с кодом комнаты чужой человек
 *  управлял бы этим телевизором. Адрес всегда публичный, даже если пульт открыт с домашнего */
import { SITE } from "../tags.ts";
import { copy } from "./copy.ts";
import { $ } from "./dom.ts";

const url = `${SITE}/`;
const text = "Нейрогонёк: караоке и игры на новогодний вечер. Аркадий Мандаринов уже в студии";

export function mountShare() {
  const button = $("share");
  const note = button.querySelector("small")!;
  const about = note.textContent;
  const address = $("share-url");
  let last = 0;
  let back: ReturnType<typeof setTimeout> | undefined;
  button.onclick = async () => {
    // Второе касание подряд: окно уже открывается
    if (Date.now() - last < 1000) return;
    last = Date.now();
    try {
      // Старый браузер или страница без HTTPS: такого метода нет, и это тоже отказ
      return await navigator.share({ title: "Нейрогонёк", text, url });
    } catch (e) {
      if ((e as Error).name === "AbortError") return; // передумали и закрыли окно
    }
    const ok = await copy(url);
    clearTimeout(back);
    note.textContent = ok ? "Ссылка скопирована" : about;
    address.hidden = ok;
    if (!ok) {
      const link = address.querySelector("b")!;
      link.textContent = url;
      getSelection()?.selectAllChildren(link);
      return;
    }
    back = setTimeout(() => (note.textContent = about), 2500);
  };
}
