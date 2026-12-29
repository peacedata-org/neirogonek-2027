/** «Гарри Поттер»: четыре раунда с телефона и телевизора, возврат на тот же снимок и итоговый счёт. */
import { strict as assert } from "node:assert";
import { chromium } from "playwright-core";
import { potter } from "../server/potter.ts";
import { base, shots } from "./site.ts";

const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const tv = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors: string[] = [];
for (const page of [tv, phone]) {
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
}
const enter = () => tv.keyboard.press("Enter");
const shot = (name: string) => tv.screenshot({ path: shots + "/" + name + ".jpg" });
const seen = new Set<string>();

try {
  await tv.goto(base + "/tv?new");
  await tv.locator("#hello.on .codes:not(:empty)").waitFor();
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  await phone.addInitScript(() => localStorage.setItem("taught", "1"));
  await phone.goto(base + "/remote#" + room);
  await phone.locator('#plays [data-air="potter"]', { hasText: "Гарри Поттер" }).click();
  await tv.locator("#tv.wizard #game.rules").waitFor();
  await tv.locator("#ident.on").waitFor({ state: "hidden" });
  await phone.locator("#open", { hasText: "Мы готовы" }).click();
  for (let i = 0; i < 20; i++) {
    const round = Math.floor(i / 5) + 1;
    await tv.locator("#game.potter.ask").waitFor();
    const text = await tv.textContent("#ask");
    const card = potter.find((q) => q.text === text);
    assert.ok(card && !seen.has(card.id), "Нет такого вопроса или повтор: " + text);
    seen.add(card.id);
    assert.ok(card.kind.startsWith(`Раунд ${round} ·`), "Не тот раунд: " + card.kind);
    // Оформление может показывать заголовки прописными, сверяем исходный текст карточки.
    assert.equal(await tv.textContent("#game header b"), card.kind);
    assert.equal(await tv.textContent("#topic"), card.topic);
    assert.equal(await tv.textContent("#ans"), "");
    await phone
      .locator("#ptext", { hasText: `${card.kind} · ${card.topic}` })
      .filter({ hasText: `Вопрос ${i + 1} из 20` })
      .waitFor();
    assert.equal(await tv.locator("#ask span").count(), round === 1 ? 3 : round === 4 ? 1 : 0);
    assert.equal(await tv.isVisible("#pic"), round === 2);
    if (round === 2) {
      await tv.waitForFunction((name) => {
        const pic = document.querySelector<HTMLImageElement>("#pic")!;
        return pic.complete && pic.naturalWidth > 0 && new URL(pic.src).pathname === "/art/" + name;
      }, card.picture);
    }
    if (i === 5) {
      await phone.click("[data-go=rest]");
      await tv.locator("#tv[data-m=rest]").waitFor();
      await phone.click(".dock [data-t=home]");
      await phone.locator("#home .continueGame", { hasText: "6/20" }).click();
      await tv.locator("#tv[data-m=game] #game.ask").waitFor();
      assert.equal(await tv.textContent("#ask"), text);
      assert.equal(await tv.textContent("#game header span"), "Оливье 2 : 1 Шуба");
      assert.equal(
        new URL(await tv.locator("#pic").evaluate((pic: HTMLImageElement) => pic.src)).pathname,
        "/art/" + card.picture,
      );
      console.log("ok «Мы едим»: после возврата тот же вопрос, снимок и счёт");
    }
    if (i % 5 === 0) {
      await shot("round-" + round);
      await phone.locator("#open", { hasText: "Показать ответ" }).click({ delay: 650 });
    } else await enter();
    await tv.locator("#game.answer").waitFor();
    assert.equal(await tv.textContent("#ans"), card.answer);
    assert.equal(await tv.textContent("#note"), card.note);
    if (i === 0) await phone.click('#who [data-x="2"]', { delay: 650 });
    else await tv.keyboard.press(i === 1 ? "ArrowLeft" : "Enter");
    await tv.locator("#game.react").waitFor();
    if (i === 0) await phone.locator("#open", { hasText: "Дальше" }).click({ delay: 650 });
    else await enter();
  }
  await tv.locator("#game.end").waitFor();
  await phone.locator("#ptext", { hasText: "Итог: Оливье 2, Шуба 1" }).waitFor();
  assert.equal(await tv.textContent("#ask"), "Победа: Оливье");
  await phone.click("#stop");
  await tv.locator("#tv[data-m=clip]:not(.wizard)").waitFor();
  assert.deepEqual(errors, []);
  console.log("ok все 20 вопросов и ответов, пять фото, общий итог на двух экранах и возврат к клипу");
} finally {
  await browser.close();
}
