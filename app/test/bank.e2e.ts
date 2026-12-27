/** Текст всех карточек командных игр в телевизионной вёрстке, включая длинные пояснения. */
import { chromium } from "playwright-core";
import { base } from "./site.ts";
import { decks, faceCards } from "../server/table.ts";
import { strict as assert } from "node:assert";
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
try {
  const tv = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await tv.goto(base + "/tv?new");
  await tv.evaluate(async () => {
    await document.fonts.ready;
  });
  const cards = [
    ...decks.world,
    ...decks.percent,
    ...decks.fib,
    ...decks.potter,
    ...decks.frame,
    ...decks.who,
    ...decks.fingers,
    ...faceCards(Math.random),
  ];
  const errors = await tv.evaluate(async (list) => {
    const screen = document.querySelector<HTMLElement>("#tv")!;
    screen.dataset.m = "game";
    const box = document.querySelector<HTMLElement>("#game")!;
    const put = (key: string, text: string) => {
      box.querySelector<HTMLElement>(key)!.textContent = text;
    };
    const errors: string[] = [];
    for (const q of list) {
      const game = q.id.split(":")[0]!;
      screen.className = q.picture ? "shown art" : "shown";
      put("#topic", q.topic ?? "");
      put("header span", "Оливье 10 : 10 Шуба");
      if (game === "potter" && q.picture) {
        const pic = box.querySelector<HTMLImageElement>("#pic")!;
        pic.src = "/art/" + q.picture;
        await pic.decode();
      }
      let start: DOMRect | undefined;
      for (const phase of game === "fingers"
        ? ["ask"]
        : game === "potter"
          ? ["ask", "answer", "react"]
          : ["ask", "answer"]) {
        put("#ask", phase === "answer" && q.lead ? q.lead : q.text);
        put("header b", phase === "ask" ? (q.source ?? q.kind) : q.kind);
        screen.classList.toggle("art", !!q.picture || (phase === "answer" && !!q.reveal));
        box.className = phase;
        box.classList.toggle("casual", ["fingers", "faces", "who"].includes(game));
        box.classList.toggle("wordy", q.text.length > 100);
        box.classList.toggle("options", q.text.includes("\n"));
        box.classList.toggle("potter", game === "potter");
        box.classList.toggle("choices", !!q.picture && (game === "potter" || game === "frame"));
        box.classList.toggle("globe", game === "world");
        put("#ans", phase === "answer" ? q.answer : "");
        put("#note", phase === "react" ? "Счёт остаётся прежним" : phase === "answer" ? (q.note ?? "") : "");
        put(
          "footer",
          phase === "answer"
            ? "Какая команда угадала?  ◀ Оливье   ▶ Шуба   ▲ все   ОК: никто"
            : "Вопрос 10 из 20. ОК: показать ответ",
        );
        const visible = [...box.querySelectorAll<HTMLElement>("header,#topic,#pic,#ask,#ans,#note,footer")].filter(
          (e) => e.offsetHeight,
        );
        if (game === "potter") {
          const subject = box.querySelector(q.picture ? "#pic" : "#ask")!;
          const rect = subject.getBoundingClientRect();
          start ??= rect;
          if (
            !rect.height ||
            rect.top !== start.top ||
            rect.left !== start.left ||
            rect.height !== start.height ||
            rect.width !== start.width
          )
            errors.push(q.id + " сдвиг карточки на этапе " + phase);
          if (q.picture && getComputedStyle(subject).objectFit !== "contain")
            errors.push(q.id + " картинка может обрезаться на этапе " + phase);
        }
        const target = phase === "react" ? "#note" : phase === "answer" ? "#ans" : "#ask";
        if (!box.offsetHeight || !box.querySelector<HTMLElement>(target)!.offsetHeight)
          throw new Error("Не видно карточку " + q.id + " " + phase);
        const bottom = box.getBoundingClientRect().bottom;
        for (const [i, e] of visible.entries()) {
          const a = e.getBoundingClientRect();
          const fail = (reason: string) =>
            errors.push([q.id, phase, e.id || e.tagName, reason, q.text.slice(0, 40)].join(" "));
          if (a.bottom > bottom + 1 || e.scrollWidth > e.clientWidth + 2) fail("за рамкой");
          for (const other of visible.slice(i + 1)) {
            const b = other.getBoundingClientRect();
            if (
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
            )
              fail("поверх " + (other.id || other.tagName));
          }
        }
      }
    }
    return errors;
  }, cards);
  assert.deepEqual(errors, []);
  console.log(`ok Все ${cards.length} карточки до и после раскрытия, позиции вопросов при подсчёте очков`);
} finally {
  await browser.close();
}
