/** Настоящая реклама: ролик в эфире между песнями и карточка на пульте. Общее для сервера и страниц.
 *  Когда ролик выходит, решает server/show.ts. Сам файл лежит в data/clips, в git его нет */
export const AD = {
  // «link:» как у клипов гостей: страницы, открытые до обновления, не дадут поделиться роликом как песней
  id: "link:ad-cheese-1",
  clip: "ad-cheese-2",
  title: "Чизкейки от Кирилла",
  artist: "Реклама",
  code: "ОТ САНИ",
  url: "https://vk.com/kirill_vatutin",
};
/** Что было с рекламой на пульте: плашка, карточка в «Ещё», окно, переход по ссылке */
export const SEEN = ["strip", "card", "window", "link"] as const;
export type Seen = (typeof SEEN)[number];
export const isAd = (song: { id: string } | null | undefined) => !!song && song.id === AD.id;
