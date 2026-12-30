/** Реклама на пульте: карточка в «Ещё», плашка внизу, пока ролик на экране, и окно с роликом и промокодом */
import "./ad.css";
import { AD, isAd } from "../ad.ts";
import type { View } from "../shared.ts";
import { copy } from "./copy.ts";
import { $ } from "./dom.ts";
import { send } from "./fail.ts";
import { robot } from "./tag.ts";

/** Ролик кончился: столько плашка и огонёк ещё ждут тех, кто не успел взять телефон */
const STAYS = 60_000;

/** Для счёта на странице хозяина: только сколько раз, без номеров и имён */
const tell = (ad: "strip" | "card" | "window" | "link") => !robot && send({ ad });

/** trial: проба на лендинге, её не считаем. solo: эфир в этом же телефоне. Второе видео перебило бы ему звук, поэтому в окне только картинка */
export function mountAd(solo: boolean, trial: boolean) {
  const count = (what: Parameters<typeof tell>[0]) => void (!trial && tell(what));
  const card = $("ad");
  const picture = card.querySelector("img")!.src;

  function open() {
    if (document.querySelector("dialog.advert")) return;
    const box = document.createElement("dialog");
    box.className = "sure advert";
    box.innerHTML = `<div class="film"></div><h2></h2><p>Скажите промокод, и к каждому чизкейку будет бесплатное клубничное конфи.</p><div class="promo-wrap"><button type="button" class="promo"><b></b><span aria-live="polite">Скопировать</span></button></div><div class="g g2"><button type="button" class="no">Закрыть</button><a class="yes" target="_blank" rel="noopener">Заказать</a></div>`;
    const film = document.createElement(solo ? "img" : "video");
    if (film instanceof HTMLVideoElement) {
      film.poster = picture;
      film.preload = "none";
      film.controls = true;
      film.setAttribute("playsinline", "");
      film.src = `/clip/${AD.clip}`;
    } else {
      film.src = picture;
      film.alt = "";
    }
    box.querySelector(".film")!.append(film);
    box.querySelector("h2")!.textContent = AD.title;
    box.querySelector(".promo b")!.textContent = AD.code;
    const link = box.querySelector("a")!;
    link.href = AD.url;
    link.addEventListener("click", () => count("link"));
    count("window");
    const close = () => {
      if (film instanceof HTMLVideoElement) film.pause();
      box.remove();
    };
    box.querySelector<HTMLElement>(".promo")!.onclick = async () => {
      const ok = await copy(AD.code);
      box.querySelector(".promo span")!.textContent = ok ? "Скопирован" : "Просто назовите его";
    };
    box.onclick = (e) => {
      if (e.target === box || (e.target as Element).matches(".no")) close();
    };
    box.oncancel = close; // «Назад» на Android и Escape
    document.body.append(box);
    if (box.showModal) box.showModal();
    else box.setAttribute("open", ""); // старый iPhone
  }
  card.onclick = open;
  // Карточку увидели: раз за открытие страницы
  if (window.IntersectionObserver) {
    const eye = new IntersectionObserver(
      (list) => {
        if (!list.some((x) => x.isIntersecting)) return;
        eye.disconnect();
        count("card");
      },
      { threshold: 0.5 },
    );
    eye.observe(card);
  }

  const strip = document.createElement("div");
  strip.id = "ad-strip";
  strip.hidden = true;
  strip.innerHTML = `<button type="button" class="more"><img alt=""><span><small>Реклама</small><b></b></span></button><button type="button" class="shut" aria-label="Закрыть рекламу">×</button>`;
  strip.querySelector("img")!.src = picture;
  strip.querySelector("b")!.textContent = `Промокод «${AD.code}»`;
  document.body.append(strip);
  /** «Ещё» светится, как «Пульт» во время игры: голос в ролике зовёт за ссылкой туда. Крестик на плашке огонёк не гасит */
  const tab = document.querySelector('.dock [data-t="more"]')!;
  const light = (on: boolean) => {
    for (const x of [tab, card]) x.classList.toggle("airing", on);
  };
  let hiding: ReturnType<typeof setTimeout> | undefined;
  const hide = () => {
    strip.hidden = true;
    document.body.classList.remove("with-ad");
  };
  strip.querySelector<HTMLElement>(".shut")!.onclick = hide;
  strip.querySelector<HTMLElement>(".more")!.onclick = () => {
    hide();
    open();
  };

  /** Номер показа, для которого плашка уже была: закрыли её, и до следующего показа она не вернётся */
  let shown = -1;
  return (p: View) => {
    if (p.on && isAd(p.song)) {
      if (shown === p.n) return;
      shown = p.n;
      clearTimeout(hiding);
      hiding = undefined;
      light(true);
      strip.hidden = false;
      if (!document.hidden) count("strip"); // телефон с погасшим экраном её не показал
      document.body.classList.add("with-ad");
    } else if (tab.classList.contains("airing"))
      hiding ??= setTimeout(() => {
        hiding = undefined;
        light(false);
        hide();
      }, STAYS);
  };
}
