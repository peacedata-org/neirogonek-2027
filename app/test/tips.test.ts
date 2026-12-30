/** Страница донатов: что кладут в data/tips.txt и что из этого видит гость */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { dressTips, PAYS, ways } from "../server/tips.ts";

const html = readFileSync(new URL("../web/tips.html", import.meta.url), "utf8");
const wallet = "4100100000000000";
const link = "https://pay.cloudtips.ru/p/abc123";

test("кошелёк и ссылка в файле стоят в любом порядке, мусор не берём", () => {
  expect(ways(`${wallet}\n${link}\n`)).toEqual({ wallet, link });
  expect(ways(`${link}\r\n${wallet}`)).toEqual({ wallet, link });
  expect(ways(link)).toEqual({ wallet: undefined, link });
  expect(ways("")).toEqual({ wallet: undefined, link: undefined });
  expect(ways("потом впишу http://pay.cloudtips.ru/p/1 javascript:alert(1) 2200123412341234")).toEqual({
    wallet: undefined,
    link: undefined,
  });
});

describe("страница", () => {
  test("просит на мандарины: кошелёк в форме, СБП отдельной ссылкой", () => {
    const page = dressTips(html, { wallet, link }, false);
    expect(page).toContain(`name="receiver" value="${wallet}"`);
    expect(page).toContain(`action="${PAYS}/quickpay/confirm"`);
    expect(page).toContain(`href="${link}"`);
    expect(page).toContain("CloudTips");
    expect(page).not.toContain('id="thanks"');
    expect(page).not.toMatch(/WALLET|LINK/);
  });

  test("ссылки CloudTips нет: ни кнопки, ни слов о ней", () => {
    const page = dressTips(html, { wallet }, false);
    expect(page).toContain(wallet);
    expect(page).not.toMatch(/CloudTips|СБП|LINK/);
  });

  test("после оплаты благодарит и больше не просит", () => {
    const page = dressTips(html, { wallet, link }, true);
    expect(page).toContain('id="thanks"');
    expect(page).not.toMatch(/<form|WALLET|LINK|CloudTips/);
    expect(page).not.toContain(wallet);
  });
});
