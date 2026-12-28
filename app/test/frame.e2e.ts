/** «Что за кадром?»: телевизор и пульт, возврат из эфира, новая комната на том же телевизоре. */
import { strict as assert } from "node:assert";
import { chromium } from "playwright-core";
import { selectTile, tileIndex } from "./menu.ts";
import { base, shots } from "./site.ts";

const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const tv = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors: string[] = [];
for (const page of [tv, phone]) {
  page.setDefaultTimeout(7000);
  page.on("pageerror", (e) => errors.push(e.message));
}
const seen = new Set<string>();
const enter = () => tv.keyboard.press("Enter");
async function image() {
  await tv.locator("#pic").waitFor();
  await tv.waitForFunction(() => {
    const pic = document.querySelector<HTMLImageElement>("#pic")!;
    return pic.complete && pic.naturalWidth > 0;
  });
  return (await tv.getAttribute("#pic", "src"))!;
}

async function resume() {
  const question = await tv.innerText("#ask");
  for (const mode of ["clip", "studio", "rest"]) {
    await phone.click(`[data-go=${mode}]`);
    await tv.locator(`#tv[data-m=${mode}]`).waitFor();
  }
  await phone.click(".dock [data-t=home]");
  await phone.locator("#home .continueGame", { hasText: "2/10" }).click();
  await tv.locator("#tv[data-m=game] #game.ask").waitFor();
  assert.equal(await tv.innerText("#ask"), question);
  assert.equal(await tv.innerText("#game header span"), "Оливье 1 : 1 Шуба");
  console.log("ok после смены эфира вернулись к тому же вопросу с тем же счётом");
}

async function play(previous?: string) {
  await tv.goto(base + "/tv?new");
  await tv.locator("#hello.on .codes:not(:empty)").waitFor();
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  assert.ok(room && room !== previous);
  if (!previous) {
    await phone.addInitScript(() => localStorage.setItem("taught", "1"));
    await phone.goto(base + "/remote#" + room);
    await phone.click("#start");
    assert.equal(await phone.locator("#plays button").first().getAttribute("data-air"), "frame");
  } else await enter();
  await tv.locator("#tv:not(.idle):not(.opener)").waitFor({ timeout: 25000 });
  await tv.locator("#ident.on").waitFor({ state: "hidden" });
  await tv.keyboard.press("Escape");
  await tv.locator("#tiles .tile:first-child.on", { hasText: "Что за кадром?" }).waitFor();
  if (!previous) {
    const peek = await tv
      .locator("#tiles .tile")
      .nth(6)
      .evaluate((tile) => {
        const row = tile.getBoundingClientRect();
        return (document.querySelector("#tileWindow")!.getBoundingClientRect().bottom - row.top) / row.height;
      });
    assert.ok(peek > 0.4 && peek < 0.6, "В начале видна половина третьего ряда: " + peek);
    await tv.screenshot({ path: shots + "/frame-menu.jpg" });
    for (const name of ["awards", "frame"] as const) {
      await selectTile(tv, name);
      await tv.waitForFunction((n) => {
        const rect = document.querySelectorAll(".tile")[n]!.getBoundingClientRect();
        const view = document.querySelector("#tileWindow")!.getBoundingClientRect();
        return rect.top >= view.top - 1 && rect.bottom <= view.bottom + 1;
      }, tileIndex(name));
    }
    console.log("ok в меню видны два с половиной ряда, стрелками доступны последний и первый");
  }
  await enter();
  await tv.locator("#game.rules.club").waitFor();
  if (!previous) await tv.screenshot({ path: shots + "/frame-rules.jpg" });
  for (let i = 0; i < 10; i++) {
    const first = !previous && i === 0;
    if (first) await phone.locator("#open", { hasText: "Мы готовы" }).click();
    else await enter();
    await tv.locator("#game.ask").waitFor();
    const frame = await image();
    assert.match(frame, /^\/art\/frame\d+\.webp$/);
    assert.ok(!seen.has(frame), "Повтор кадра: " + frame);
    seen.add(frame);
    assert.equal(await tv.innerText("#ans"), "");
    const options = await tv.locator("#ask span").allInnerTexts();
    assert.equal(options.length, 3);
    const fits = await tv.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const pic = box("#pic"),
        ask = box("#ask");
      return (
        pic.width >= innerWidth * 0.65 &&
        ask.left > pic.right &&
        ask.top >= box("#game header").bottom &&
        ask.bottom <= box("#game footer").top + 1
      );
    });
    assert.ok(fits, "Вопрос не поместился рядом с кадром: " + frame);
    if (!previous && i === 1) await resume();
    if (first) {
      const source = await tv.innerText("#game header b");
      assert.ok(source && source !== "Что за кадром?");
      await phone.locator("#ptext", { hasText: source }).waitFor();
      await tv.screenshot({ path: shots + "/frame-ask.jpg" });
      await phone.locator("#open", { hasText: "Показать ответ" }).click({ delay: 650 });
    } else await enter();
    await tv.locator("#game.answer").waitFor();
    assert.equal(await image(), frame.replace("/frame", "/scene"));
    assert.ok(options.includes(await tv.innerText("#ans")));
    if (first) {
      await tv.screenshot({ path: shots + "/frame-answer.jpg" });
      await phone.click('#who [data-x="2"]', { delay: 650 });
    } else await tv.keyboard.press(i === 0 ? "ArrowUp" : "Enter");
    await tv.locator("#game.react").waitFor();
    if (i === 0) {
      assert.equal(await tv.innerText("#game header span"), "Оливье 1 : 1 Шуба");
      assert.equal(await tv.innerText("#note"), "По очку обеим командам!");
    }
  }
  await enter();
  await tv.locator("#game.end").waitFor();
  return room;
}

try {
  const room = await play();
  console.log("ok первая плитка, правила, десять кадров и ответов, «Все» с телефона");
  await phone.close();
  await play(room);
  assert.equal(seen.size, 20);
  assert.deepEqual(errors, []);
  console.log("ok в новой комнате ещё десять кадров без повторов, «Все» с телевизора");
} finally {
  await browser.close();
}
