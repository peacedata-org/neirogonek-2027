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

/** Знаки монет лежат в tips.html, сети подписаны знаком своей монеты. Незнакомой монете хватит первой буквы */
const LOGOS = ["BTC", "ETH", "USDT", "TRX", "TON"];
const NETS: Record<string, string> = { TRC20: "TRX", ERC20: "ETH", TON: "TON" };
const use = (coin: string, kind: string) =>
  `<svg class="${kind}" aria-hidden="true"><use href="#coin-${coin.toLowerCase()}"/></svg>`;
const logo = (coin: string) =>
  LOGOS.includes(coin) ? use(coin, "coin") : `<i class="coin" aria-hidden="true">${coin[0]}</i>`;
const arrow = '<svg class="to" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.500 9l6.500 6.500L18.500 9"/></svg>';
function row(name: string) {
  const [coin = "", ...rest] = name.split(/ +/);
  const net = rest.join(" ");
  const badge = NETS[net.toUpperCase()];
  return `<span class="mark">${logo(coin.toUpperCase())}${badge ? use(badge, "net") : ""}</span><b>${coin}</b>${net && `<small>${net}</small>`}${arrow}`;
}

/** Куски страницы помечены парами <!--имя-->…<!--/имя--> */
const cut = (html: string, name: string) => html.replace(new RegExp(`<!--${name}-->[^]*?<!--/${name}-->`, "g"), "");

/** thanks: гость вернулся после оплаты */
export function dressTips(html: string, { wallet, link, coins }: Ways, thanks: boolean) {
  if (!link) html = cut(html, "sbp");
  if (!coins.length) html = cut(html, "coins");
  const list = coins.map(
    ({ name, address }, i) =>
      `<li><details name="coin"${i ? "" : " open"}><summary>${row(name)}</summary><i class="qr"></i><code>${address}</code><button type="button">Скопировать</button></details></li>`,
  );
  // В закрытой строке биткоин узнают лучше всех, остальные стоят справа
  const kinds = [...new Set(coins.map((x) => x.name.split(" ")[0]!.toUpperCase()))];
  const main = kinds.includes("BTC") ? "BTC" : (kinds[0] ?? "");
  const others = kinds.filter((x) => x !== main).slice(0, 4);
  return cut(html, thanks ? "ask" : "thanks")
    .replace("COINS", list.join(""))
    .replace("MAIN", main && `<span class="sign">${logo(main)}</span>`)
    .replace("REST", others.map(logo).join(""))
    .replace('value="WALLET"', () => `value="${wallet}"`)
    .replace('href="LINK"', () => `href="${link?.replaceAll("&", "&amp;")}"`);
}
