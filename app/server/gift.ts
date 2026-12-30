/** Ссылка из «Поделиться». Открывает обычный лендинг, но мессенджер по ней показывает открытку: Аркадий в подарочной
 *  коробке. Рисует её tools/art/gift.ts. Адрес свой, а не главная: мессенджеры помнят картинку по адресу */
import { GIFT, SITE } from "../tags.ts";
import { meta, retag } from "./song-link.ts";

export const wrap = (html: string) =>
  retag(html, [
    meta("property", "og:type", "website"),
    meta("property", "og:locale", "ru_RU"),
    meta("property", "og:site_name", "Нейрогонёк"),
    meta("property", "og:title", "Вам подарок: новогодний вечер"),
    meta("property", "og:description", "Караоке, 500+ песен и игры на телевизоре или прямо в телефоне. Открывайте!"),
    meta("property", "og:url", SITE + GIFT),
    meta("property", "og:image", `${SITE}/gift.jpg?2`),
    meta("property", "og:image:width", "1200"),
    meta("property", "og:image:height", "630"),
    meta(
      "property",
      "og:image:alt",
      "Ваши песни и готовые квизы! Усатый ведущий в крышке с бантом выглядывает из подарочной коробки",
    ),
    meta("name", "twitter:card", "summary_large_image"),
  ]);
