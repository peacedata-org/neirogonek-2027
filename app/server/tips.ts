/** Донаты, страница /tips. Кошелёк ЮMoney, ссылку CloudTips и адреса криптой хозяин кладёт в data/tips.txt,
 *  каждое своей строкой. У крипты сначала сеть: «TRON адрес».
 *  EVM это один адрес на четыре сети: Ethereum, BSC, Polygon и Base.
 *  Есть кошелёк: своя страница «На мандарины». Только ссылка: сразу ведём по ней. Нет ничего: открываем сайт как обычно */
export const PAYS = "https://yoomoney.ru";
/** note: как сеть называют биржи. any: примет и другие монеты этой сети */
type Net = { name: string; note?: string; sign: string; coins: string[]; any?: true };
/** USDC в TRON выпускать перестали, а USDT в Base не родной: их не обещаем. Знаки лежат в tips.html */
const NETS = {
  TRON: { name: "TRON", note: "TRC20", sign: "TRX", coins: ["USDT", "TRX"], any: true },
  ETHEREUM: { name: "Ethereum", note: "ERC20", sign: "ETH", coins: ["USDT", "USDC", "ETH"], any: true },
  BSC: { name: "BSC", note: "BEP20", sign: "BNB", coins: ["USDT", "USDC", "BNB"], any: true },
  POLYGON: { name: "Polygon", sign: "POL", coins: ["USDT", "USDC", "POL"], any: true },
  BASE: { name: "Base", sign: "BASE", coins: ["USDC", "ETH"], any: true },
  TON: { name: "TON", sign: "TON", coins: ["USDT", "TON"], any: true },
  BITCOIN: { name: "Bitcoin", sign: "BTC", coins: ["BTC"] },
} satisfies Record<string, Net>;
type NetId = keyof typeof NETS;
const EVM: NetId[] = ["ETHEREUM", "BSC", "POLYGON", "BASE"];
const isNet = (x: string): x is NetId => Object.hasOwn(NETS, x);
export type Ways = { wallet?: string; link?: string; nets: { id: NetId; address: string }[] };

export function ways(text: string): Ways {
  const lines = text.split("\n").map((x) => x.trim());
  const nets = lines.flatMap((x) => {
    // Адрес идёт в разметку как есть, поэтому только буквы и цифры
    const [, net = "", address = ""] = /^([A-Za-z]+) +([A-Za-z0-9_:-]{20,120})$/.exec(x) ?? [];
    const id = net.toUpperCase();
    return (id === "EVM" ? EVM : isNet(id) ? [id] : []).map((id) => ({ id, address }));
  });
  const link = lines.find((x) => URL.canParse(x) && new URL(x).protocol === "https:");
  return { wallet: lines.find((x) => /^4100\d{7,16}$/.test(x)), link: link && new URL(link).href, nets };
}

const logo = (coin: string) => `<svg class="coin" aria-hidden="true"><use href="#coin-${coin.toLowerCase()}"/></svg>`;
/** Плитки в один-два ряда. Неполный ряд растягивается, дырок нет (tips.css) */
function tiles(nets: Ways["nets"]) {
  if (nets.length < 2) return "";
  const row = nets.length > 4 ? Math.ceil(nets.length / 2) : nets.length;
  const all = nets.map(
    ({ id }, i) =>
      `<label><input type="radio" name="net" value="${id}"${i ? "" : " checked"}><span>${logo(NETS[id].sign)}${NETS[id].name}</span></label>`,
  );
  return `<p>Берём любые монеты. Выберите сеть:</p><div class="nets" style="--row:${row}">${all.join("")}</div>`;
}
function panel({ id, address }: Ways["nets"][number]) {
  const { name, note, coins, any }: Net = NETS[id];
  const take = coins.map((x) => `<span>${logo(x)}${x}</span>`);
  if (any) take.push('<span class="any">и любые другие</span>');
  return `<section data-net="${id}"><h2>${name}${note ? ` <small>${note}</small>` : ""}</h2><div class="take">${take.join("")}</div><i class="qr"></i><code>${address}</code><button type="button">Скопировать</button><p>Только в сети ${name}: из другой перевод может пропасть.</p></section>`;
}

/** Куски страницы помечены парами <!--имя-->…<!--/имя--> */
const cut = (html: string, name: string) => html.replace(new RegExp(`<!--${name}-->[^]*?<!--/${name}-->`, "g"), "");

/** thanks: гость вернулся после оплаты */
export function dressTips(html: string, { wallet, link, nets }: Ways, thanks: boolean) {
  if (!link) html = cut(html, "sbp");
  if (!nets.length) html = cut(html, "coins");
  // В закрытой строке биткоин узнают лучше всех, ещё три монеты стоят справа
  const kinds = [...new Set(nets.flatMap(({ id }): string[] => NETS[id].coins))];
  const main = kinds.includes("BTC") ? "BTC" : kinds[0];
  const others = kinds.filter((x) => x !== main).slice(0, 3);
  return cut(html, thanks ? "ask" : "thanks")
    .replace("NETS", tiles(nets) + nets.map(panel).join(""))
    .replace("MAIN", main ? `<i class="sign">${logo(main)}</i>` : "")
    .replace("REST", others.map(logo).join(""))
    .replace('value="WALLET"', () => `value="${wallet}"`)
    .replace('href="LINK"', () => `href="${link?.replaceAll("&", "&amp;")}"`);
}
