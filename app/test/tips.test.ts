/** Страница донатов: что кладут в data/tips.txt и что из этого видит гость */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { dressTips, PAYS, ways } from "../server/tips.ts";

const html = readFileSync(new URL("../web/tips.html", import.meta.url), "utf8");
const wallet = "4100100000000000";
const link = "https://pay.cloudtips.ru/p/abc123";

test("кошелёк и ссылка в файле стоят в любом порядке, мусор не берём", () => {
  expect(ways(`${wallet}\n${link}\n`)).toEqual({ wallet, link, nets: [] });
  expect(ways(`${link}\r\n${wallet}`)).toEqual({ wallet, link, nets: [] });
  expect(ways(link)).toEqual({ wallet: undefined, link, nets: [] });
  expect(ways("")).toEqual({ wallet: undefined, link: undefined, nets: [] });
  expect(ways("потом впишу http://pay.cloudtips.ru/p/1 javascript:alert(1) 2200123412341234")).toEqual({
    wallet: undefined,
    link: undefined,
    nets: [],
  });
});

const address = "TXYZabcdefghijkmnopqrstuvwxyz12345";
test("крипта: сеть и адрес, чужая разметка и незнакомая сеть не проходят", () => {
  expect(ways(`${wallet}\nTRON ${address}\nbitcoin ${address}`).nets).toEqual([
    { id: "TRON", address },
    { id: "BITCOIN", address },
  ]);
  expect(ways(`EVM ${address}`).nets.map((x) => x.id)).toEqual(["ETHEREUM", "BSC", "POLYGON", "BASE"]);
  expect(ways(`${address}\nTRON <b>${address}\n<i>TRON ${address}\nTRON коротко\nTORN ${address}`).nets).toEqual([]);
  expect(ways(`constructor ${address}`).nets).toEqual([]);
});

test("у каждой монеты и сети есть свой знак", () => {
  const nets = ways(["TRON", "EVM", "TON", "BITCOIN"].map((x) => `${x} ${address}`).join("\n")).nets;
  const page = dressTips(html, { nets }, false);
  const used = new Set([...page.matchAll(/href="#(coin-\w+)"/g)].map((x) => x[1]!));
  expect(used.size).toBe(9);
  for (const id of used) expect(page).toContain(`<symbol id="${id}"`);
  expect(page).toContain('style="--row:4"');
});

describe("страница", () => {
  test("просит на мандарины: кошелёк в форме, СБП отдельной ссылкой", () => {
    const page = dressTips(html, { wallet, link, nets: [] }, false);
    expect(page).toContain(`name="receiver" value="${wallet}"`);
    expect(page).toContain(`action="${PAYS}/quickpay/confirm"`);
    expect(page).toContain(`href="${link}"`);
    expect(page).toContain("CloudTips");
    expect(page).not.toContain('id="thanks"');
    expect(page).not.toMatch(/WALLET|LINK/);
  });

  test("ссылки CloudTips нет: ни кнопки, ни слов о ней", () => {
    const page = dressTips(html, { wallet, nets: [] }, false);
    expect(page).toContain(wallet);
    expect(page).not.toMatch(/CloudTips|СБП|LINK/);
  });

  test("после оплаты благодарит и больше не просит", () => {
    const page = dressTips(html, { wallet, link, nets: [] }, true);
    expect(page).toContain('id="thanks"');
    expect(page).not.toMatch(/<form|WALLET|LINK|CloudTips/);
    expect(page).not.toContain(wallet);
  });

  test("крипта видна, только когда есть адреса", () => {
    const page = dressTips(html, { wallet, link, nets: [{ id: "TRON", address }] }, false);
    expect(page).toContain("Криптой");
    expect(page).toContain("<small>TRC20</small>");
    expect(page).not.toContain('name="net"'); // выбирать не из чего
    expect(page).toContain(`<code>${address}</code>`);
    for (const x of [
      dressTips(html, { wallet, link, nets: [] }, false),
      dressTips(html, { wallet, link, nets: [] }, true),
    ])
      expect(x).not.toMatch(/Криптой|NETS|MAIN|REST/);
  });
});
