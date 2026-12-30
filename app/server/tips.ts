/** Донаты, страница /tips. Кошелёк ЮMoney и ссылку CloudTips хозяин кладёт в data/tips.txt, каждое своей строкой.
 *  Есть кошелёк: своя страница «На мандарины». Только ссылка: сразу ведём по ней. Нет ничего: открываем сайт как обычно */
export const PAYS = "https://yoomoney.ru";
export type Ways = { wallet?: string; link?: string };

export function ways(text: string): Ways {
  const lines = text.split(/\s+/);
  const link = lines.find((x) => URL.canParse(x) && new URL(x).protocol === "https:");
  return { wallet: lines.find((x) => /^4100\d{7,16}$/.test(x)), link: link && new URL(link).href };
}

/** Куски страницы помечены парами <!--имя-->…<!--/имя--> */
const cut = (html: string, name: string) => html.replace(new RegExp(`<!--${name}-->[^]*?<!--/${name}-->`, "g"), "");

/** thanks: гость вернулся после оплаты */
export function dressTips(html: string, { wallet, link }: Ways, thanks: boolean) {
  if (!link) html = cut(html, "sbp");
  return cut(html, thanks ? "ask" : "thanks")
    .replace('value="WALLET"', () => `value="${wallet}"`)
    .replace('href="LINK"', () => `href="${link?.replaceAll("&", "&amp;")}"`);
}
