/** «Поделиться», первые кнопки в «Ещё»: весь сайт или песня, которая играет. Зовём на сайт, а не на свой пульт: по ссылке
 *  с кодом комнаты чужой человек управлял бы этим телевизором. Адрес всегда публичный, даже если пульт открыт с домашнего */
import type { View } from "../shared.ts";
import { GIFT, SITE } from "../tags.ts";
import { copy } from "./copy.ts";
import { $ } from "./dom.ts";
import { linkable, songLink } from "./song-link.ts";

type Card = { title: string; text: string; url: string };

/** Возвращает подпись кнопки: новую покажет сразу или после «Ссылка скопирована» */
function mount(id: string, card: () => Card) {
  const button = $(id);
  const note = button.querySelector("small")!;
  let about = note.textContent;
  const address = $("share-url");
  let last = 0;
  let back: ReturnType<typeof setTimeout> | undefined;
  button.onclick = async () => {
    // Второе касание подряд: окно уже открывается
    if (Date.now() - last < 1000) return;
    last = Date.now();
    const { title, text, url } = card(); // пока окно открыто, песня может смениться
    try {
      // Старый браузер или страница без HTTPS: такого метода нет, и это тоже отказ
      return await navigator.share({ title, text, url });
    } catch (e) {
      if ((e as Error).name === "AbortError") return; // передумали и закрыли окно
    }
    const ok = await copy(url);
    clearTimeout(back);
    back = undefined;
    note.textContent = ok ? "Ссылка скопирована" : about;
    button.classList.toggle("told", ok);
    address.hidden = ok;
    if (!ok) {
      const link = address.querySelector("b")!;
      link.textContent = url;
      getSelection()?.selectAllChildren(link);
      return;
    }
    back = setTimeout(() => {
      back = undefined;
      note.textContent = about;
      button.classList.remove("told");
    }, 2500);
  };
  return (text: string) => {
    if (text === about) return;
    about = text;
    if (!back) note.textContent = text;
  };
}

const SITE_CARD: Card = {
  title: "Вам подарок",
  text: "Вам подарок: новогодний вечер с караоке, играми и Аркадием Мандариновым. Открывайте!",
  url: SITE + GIFT,
};

/** Дальше зовут с каждым новым состоянием эфира */
export function mountShare() {
  let song: View["song"] | null = null;
  const name = () => (song!.artist ? `${song!.artist} — ${song!.title}` : song!.title);
  mount("share", () => SITE_CARD);
  const label = mount("share-song", () => ({ title: name(), text: name(), url: songLink(song!) }));
  return (p: View) => {
    song = p.song;
    const off = !p.on || !linkable(song);
    $("share-song").hidden = off;
    // Кнопки уже нет, а адрес прежней песни ещё висит под соседней
    const address = $("share-url");
    if (off && address.querySelector("b")!.textContent !== SITE_CARD.url) address.hidden = true;
    label(name());
  };
}
