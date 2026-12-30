/** Донаты, страница /tips. Кошелёк ЮMoney, ссылку CloudTips и адреса криптой хозяин кладёт в data/tips.txt,
 *  каждое своей строкой. У крипты сначала монета и сеть: «USDT TRC20 адрес».
 *  Есть кошелёк: своя страница «На мандарины». Только ссылка: сразу ведём по ней. Нет ничего: открываем сайт как обычно */
export const PAYS = "https://yoomoney.ru";
export type Coin = { name: string; address: string };
export type Ways = { wallet?: string; link?: string; coins: Coin[] };

export function ways(text: string): Ways {
  const lines = text.split("\n").map((x) => x.trim());
  // И имя, и адрес идут в разметку как есть, поэтому только буквы и цифры
  const coins = lines.flatMap((x) => {
    const [, name, address] = /^([A-Za-z][A-Za-z0-9 -]{1,30}) +([A-Za-z0-9_:-]{20,120})$/.exec(x) ?? [];
    return name && address ? [{ name, address }] : [];
  });
  const link = lines.find((x) => URL.canParse(x) && new URL(x).protocol === "https:");
  return { wallet: lines.find((x) => /^4100\d{7,16}$/.test(x)), link: link && new URL(link).href, coins };
}

/** Куски страницы помечены парами <!--имя-->…<!--/имя--> */
const cut = (html: string, name: string) => html.replace(new RegExp(`<!--${name}-->[^]*?<!--/${name}-->`, "g"), "");

/** thanks: гость вернулся после оплаты */
export function dressTips(html: string, { wallet, link, coins }: Ways, thanks: boolean) {
  if (!link) html = cut(html, "sbp");
  if (!coins.length) html = cut(html, "coins");
  const list = coins.map(
    ({ name, address }, i) =>
      `<li><details name="coin"${i ? "" : " open"}><summary>${name}</summary><i class="qr"></i><code>${address}</code><button type="button">Скопировать</button></details></li>`,
  );
  return cut(html, thanks ? "ask" : "thanks")
    .replace("COINS", list.join(""))
    .replace('value="WALLET"', () => `value="${wallet}"`)
    .replace('href="LINK"', () => `href="${link?.replaceAll("&", "&amp;")}"`);
}
