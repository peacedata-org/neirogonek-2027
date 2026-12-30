/** Страница донатов: что кладут в data/tips.txt и что из этого видит гость */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { dressTips, PAYS, ways } from "../server/tips.ts";

const html = readFileSync(new URL("../web/tips.html", import.meta.url), "utf8");
const wallet = "4100100000000000";
const link = "https://pay.cloudtips.ru/p/abc123";

test("кошелёк и ссылка в файле стоят в любом порядке, мусор не берём", () => {
  expect(ways(`${wallet}\n${link}\n`)).toEqual({ wallet, link, coins: [] });
  expect(ways(`${link}\r\n${wallet}`)).toEqual({ wallet, link, coins: [] });
  expect(ways(link)).toEqual({ wallet: undefined, link, coins: [] });
  expect(ways("")).toEqual({ wallet: undefined, link: undefined, coins: [] });
  expect(ways("потом впишу http://pay.cloudtips.ru/p/1 javascript:alert(1) 2200123412341234")).toEqual({
    wallet: undefined,
    link: undefined,
    coins: [],
  });
});

const address = "TXYZabcdefghijkmnopqrstuvwxyz12345";
test("крипта: монета, сеть и адрес, чужая разметка не проходит", () => {
  expect(ways(`${wallet}\nUSDT TRC20 ${address}\nBTC ${address}`).coins).toEqual([
    { name: "USDT TRC20", address },
    { name: "BTC", address },
  ]);
  expect(ways(`${address}\nBTC <b>${address}\n<i>BTC ${address}\nBTC коротко`).coins).toEqual([]);
});

test("незнакомой монете вместо знака первая буква", () => {
  const page = dressTips("<!--coins-->MAIN REST COINS<!--/coins-->", { coins: [{ name: "DOGE", address }] }, false);
  expect(page).toContain('<i class="coin" aria-hidden="true">D</i>');
  expect(page).not.toMatch(/#coin-|undefined|<small>/);
});

describe("страница", () => {
  test("просит на мандарины: кошелёк в форме, СБП отдельной ссылкой", () => {
    const page = dressTips(html, { wallet, link, coins: [] }, false);
    expect(page).toContain(`name="receiver" value="${wallet}"`);
    expect(page).toContain(`action="${PAYS}/quickpay/confirm"`);
    expect(page).toContain(`href="${link}"`);
    expect(page).toContain("CloudTips");
    expect(page).not.toContain('id="thanks"');
    expect(page).not.toMatch(/WALLET|LINK/);
  });

  test("ссылки CloudTips нет: ни кнопки, ни слов о ней", () => {
    const page = dressTips(html, { wallet, coins: [] }, false);
    expect(page).toContain(wallet);
    expect(page).not.toMatch(/CloudTips|СБП|LINK/);
  });

  test("после оплаты благодарит и больше не просит", () => {
    const page = dressTips(html, { wallet, link, coins: [] }, true);
    expect(page).toContain('id="thanks"');
    expect(page).not.toMatch(/<form|WALLET|LINK|CloudTips/);
    expect(page).not.toContain(wallet);
  });

  test("крипта видна, только когда есть адреса", () => {
    const page = dressTips(html, { wallet, link, coins: [{ name: "USDT TRC20", address }] }, false);
    expect(page).toContain("Криптой");
    for (const x of [
      'href="#coin-usdt"',
      'class="net" aria-hidden="true"><use href="#coin-trx"',
      "<small>TRC20</small>",
    ])
      expect(page).toContain(x);
    expect(page).toContain(`<code>${address}</code>`);
    for (const x of [
      dressTips(html, { wallet, link, coins: [] }, false),
      dressTips(html, { wallet, link, coins: [] }, true),
    ])
      expect(x).not.toMatch(/Криптой|COINS|MAIN|REST/);
  });
});
