/** Девять игр за столом. Меню пультом и мышью, переходы с телевизора и телефона, размеры карточек. */
import { chromium } from "playwright-core";
import { base, shots } from "./site.ts";
import { makeQuiz } from "../server/game.ts";
import { menuPage, TILES } from "../tiles.ts";
import { strict as assert } from "node:assert";
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const tv = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const remote = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors: string[] = [];
for (const page of [tv, remote]) {
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => errors.push(e.message));
}
async function card(id: string, phase: string) {
  await tv.locator("#game." + phase).waitFor();
  if (await tv.locator("#pic").isVisible())
    await tv.waitForFunction(() => !!document.querySelector<HTMLImageElement>("#pic")!.naturalWidth);
  if (id.startsWith("potter") && phase !== "rules") {
    assert.match(await tv.innerText("#topic"), /^(Кино|Книги|Сериал HBO|Съёмки)$/);
    assert.ok(await tv.isVisible("#topic"));
    assert.equal((await tv.innerText("#game header b")).split(" · ").length, 2);
  } else assert.equal(await tv.isVisible("#topic"), false);
  await tv.waitForTimeout(70);
  await tv.screenshot({ path: shots + "/" + id + "-" + phase + ".jpg" });
  const issue = await tv.evaluate(() => {
    const box = document.querySelector("#game")!.getBoundingClientRect();
    const seen = [
      ...document.querySelectorAll<HTMLElement>("#game header,#topic,#pic,#ask,#ans,#note,#game footer"),
    ].filter((e) => e.offsetHeight);
    for (const [i, e] of seen.entries()) {
      const r = e.getBoundingClientRect();
      if (r.bottom > box.bottom + 1 || e.scrollWidth > e.clientWidth + 2) return e.id + " за рамкой";
      for (const other of seen.slice(i + 1)) {
        const b = other.getBoundingClientRect();
        if (
          Math.min(r.right, b.right) - Math.max(r.left, b.left) > 1 &&
          Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 1
        )
          return e.id + " поверх " + other.id;
      }
    }
    return "";
  });
  if (issue) errors.push(id + " " + phase + " " + issue);
}
/** Очко обеим: счёт на экране и слова Аркадия */
async function score(want: string) {
  assert.equal(await tv.innerText("#game header span"), `Оливье ${want} Шуба`);
  assert.equal(await tv.innerText("#note"), "По очку обеим командам!");
}
async function vote(key: string) {
  assert.equal(await remote.isVisible("#open"), false);
  for (const cue of ["3", "2", "1", "Показывайте!"]) {
    await tv.locator("#ans", { hasText: cue }).waitFor({ timeout: 10000 });
    await remote.locator("#ptext", { hasText: cue }).waitFor();
    if (key === "who") {
      await card(key + "-cue-" + cue, "ask");
      if (cue === "3") {
        await remote.click("[data-go=rest]");
        await tv.locator('#tv[data-m="rest"]').waitFor();
        await tv.waitForTimeout(1300);
        await remote.click("#screen .continueGame");
        await tv.locator("#game.ask").waitFor();
        assert.equal(await tv.innerText("#ans"), "3");
        await tv.keyboard.press("Space");
        await tv.waitForTimeout(1250);
        assert.equal(await tv.innerText("#ans"), "3");
        await tv.keyboard.press("Space");
      }
    }
  }
}
try {
  await tv.goto(base + "/tv?new");
  await tv.waitForFunction(() => localStorage.getItem("room"));
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  await remote.addInitScript(() => localStorage.setItem("taught", "1"));
  await remote.goto(base + "/remote#" + room);
  await remote.locator("#start").click();
  await tv.waitForTimeout(4700);
  await tv.keyboard.press("Escape");
  await tv.locator("#menu").waitFor();
  await tv.waitForTimeout(400);
  await tv.screenshot({ path: shots + "/first.jpg" });
  const cinema = tv.locator(".tile").filter({ hasText: "Кино наоборот" });
  const full = (await tv.locator(".tile").first().boundingBox())!.height;
  const peek = await cinema.evaluate((e) => {
    const bottom = document.querySelector("#tileWindow")!.getBoundingClientRect().bottom;
    return bottom - e.getBoundingClientRect().top;
  });
  assert.ok(peek > full * 0.4 && peek < full * 0.6);
  for (let i = 0; i < 2; i++) await tv.keyboard.press("ArrowDown");
  await tv.locator(".tile.on").filter({ hasText: "Кино наоборот" }).waitFor();
  await tv.waitForTimeout(400);
  assert.ok(
    await cinema.evaluate(
      (e) => e.getBoundingClientRect().bottom <= document.querySelector("#tileWindow")!.getBoundingClientRect().bottom,
    ),
  );
  await tv.screenshot({ path: shots + "/third.jpg" });
  await tv.keyboard.press("ArrowDown");
  await tv.locator(".tile.on").filter({ hasText: "Что за кадром?" }).waitFor();

  await tv.waitForTimeout(400);
  await tv.screenshot({ path: shots + "/menu.jpg" });
  await tv.click("#menuPage");
  await tv.locator(".tile.on").filter({ hasText: "Не как все" }).waitFor();
  await tv.waitForTimeout(300);
  const position = (name: string) => tv.locator(".tile").filter({ hasText: name }).boundingBox();
  const potter = (await position("Гарри Поттер"))!;
  const minority = (await position("Не как все"))!;
  assert.ok(Math.abs(potter.y - minority.y) < full * 0.05 && minority.x > potter.x);
  await tv.keyboard.press("ArrowDown");
  await tv.locator(".tile.on").filter({ hasText: "Угадай по лицу" }).waitFor();
  await tv.waitForTimeout(380);
  await tv.screenshot({ path: shots + "/casual.jpg" });
  await tv.click("#menuPage");
  await tv.locator(".tile.on").filter({ hasText: "Музыкальная битва" }).waitFor();
  await tv.click("#menuPage");
  for (const [k, t] of TILES.entries()) {
    if (k < 9) continue;
    const id = t.game!;
    if (id === "minority") {
      await tv.click("#menuPage");
      await tv.waitForTimeout(300);
    }
    if (id === "faces") {
      await remote.click(".dock [data-t=home]");
      await remote.click('[data-air="faces"]');
    } else await tv.locator(".tile").filter({ hasText: t.name }).click();
    await card(id, "rules");
    await remote.click("#open");
    if (id === "faces") {
      await card(id, "pose");
      const guest = await browser.newPage();
      await guest.addInitScript(() => localStorage.setItem("taught", "1"));
      await guest.goto(base + "/remote#" + room);
      await guest.click(".dock [data-t=screen]");
      await guest.locator("#open", { hasText: "Я актёр" }).waitFor();
      await remote.click("#open");
      await remote.locator("#ptext", { hasText: "Ваша роль:" }).waitFor();
      const secret = (await remote.innerText("#ptext")).split("Ваша роль: ")[1]!.split(". Покажите")[0]!;
      await guest.locator("#ptext", { hasText: "уже у актёра" }).waitFor();
      assert.ok(secret && !(await guest.innerText("#screen")).includes(secret));
      assert.ok(!(await tv.innerText("#game")).includes(secret));
      await guest.close();
      await remote.click("#open");
      await tv.locator("#game.ask #ask", { hasText: secret }).waitFor();
    }
    await card(id, "ask");
    if (["frame", "world", "fib", "potter"].includes(id)) {
      // Аркадий читает то, что и так на экране: подпись закрыла бы варианты.
      // У вопроса с вариантами своя озвучка. Ждём начала речи на карточке вопроса.
      await tv.waitForFunction(
        () => !!document.querySelector("#tv.talk #game.ask") && !!document.querySelector("#sub")?.textContent?.trim(),
      );
      await tv.waitForTimeout(300);
      if (await tv.locator("#sub").isVisible()) errors.push(id + " подпись повторяет вопрос");
      await tv.screenshot({ path: shots + "/" + id + "-talk.jpg" });
    }
    if (id === "frame") {
      const source = await tv.innerText("#game header b");
      assert.ok(source && source !== "Что за кадром?");
      assert.ok((await remote.innerText("#ptext")).includes(source));
      await remote.screenshot({ path: shots + "/frame-phone.jpg" });
      assert.match(await tv.innerText("#ask"), /\?\n1\. /);
      assert.equal(await tv.innerText("#ans"), "");
      assert.equal(await remote.innerText("#open"), "Показать ответ");
      await remote.click("#open", { delay: 650 });
    }
    if (id === "minority" || id === "fingers") {
      const count = makeQuiz([], new Map())(id, [], Math.random).length;
      for (let i = 1; i < count; i++) {
        await tv.keyboard.press("Enter");
        await tv
          .locator("#game header span")
          .filter({ hasText: `${i + 1} / ${count}` })
          .waitFor();
        await card(id + "-" + i, "ask");
      }
      await remote.click("#open");
      await card(id, "end");
      if (id === "fingers") assert.match(await tv.innerText("#ask"), /Человек, который умеет жить/);
    } else {
      if (id === "who") await vote(id);
      else if (id === "faces") await remote.click("#open", { delay: 650 });
      else if (id !== "frame") await tv.keyboard.press("Enter");
      await card(id, "answer");
      if (id === "frame") assert.ok(await tv.innerText("#ans"));
      assert.equal(await remote.isVisible("#who"), menuPage(k) === 1);
      if (menuPage(k) === 1) {
        await remote.click('#who [data-x="2"]', { delay: 650 });
        await card(id, "react");
        await score("1 : 1");
      }
    }
    if (menuPage(k) === 1 || id === "who" || id === "faces") {
      const total = makeQuiz([], new Map())(id, [], Math.random).length;
      for (let i = 1; i < total; i++) {
        await tv.keyboard.press("Enter");
        const key = id + "-" + i;
        if (id === "faces") {
          await card(key, "pose");
          await remote.locator("#open", { hasText: "Я актёр" }).click();
          await remote.locator("#open", { hasText: "Показать варианты" }).click();
        }
        await card(key, "ask");
        if (id === "frame" && i === 1) {
          const question = await tv.innerText("#ask");
          const score = await tv.innerText("#game header span");
          for (const mode of ["clip", "studio", "rest"]) {
            await remote.click(`[data-go=${mode}]`);
            await tv.locator(`#tv[data-m="${mode}"]`).waitFor();
          }
          await remote.click(".dock [data-t=home]");
          await remote.click("#home .continueGame");
          await tv.locator("#game.ask").waitFor();
          assert.equal(await tv.innerText("#ask"), question);
          assert.equal(await tv.innerText("#game header span"), score);
          await remote.locator("#open").waitFor();
        }
        if (id === "who") await vote(key);
        else await tv.keyboard.press("Enter");
        await card(key, "answer");
        if (menuPage(k) === 1) {
          await tv.keyboard.press(i === 1 ? "ArrowUp" : "Enter");
          await card(key, "react");
          if (i === 1) await score("2 : 2");
        }
      }
    }
    await tv.keyboard.press("Escape");
    await tv.locator("#menu").waitFor();
    console.log("ok", t.name);
  }
  // Без телефона кнопки подсказывает сам экран
  await remote.close();
  await tv.click("#menuPage");
  await tv.locator(".tile.on").filter({ hasText: "Музыкальная битва" }).waitFor();
  await tv.click("#menuPage");
  await tv.locator(".tile").filter({ hasText: "Мировой огонёк" }).click();
  await card("alone", "rules");
  await tv.keyboard.press("Enter");
  await card("alone", "ask");
  await tv.keyboard.press("Enter");
  await tv.locator("#game footer", { hasText: "▲ все" }).waitFor();
  await card("alone", "answer");
  await tv.keyboard.press("ArrowUp");
  await card("alone", "react");
  await score("1 : 1");
  console.log("ok «Все» с пульта телевизора");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
