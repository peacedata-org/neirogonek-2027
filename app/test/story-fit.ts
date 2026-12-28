import type { Page } from "playwright-core";

/** Узор и иллюстрации могут выходить за доску. Текст должен помещаться и во время их появления. */
export async function storyFits(tv: Page) {
  const problem = await tv.evaluate(async () => {
    await document.fonts.ready;
    const story = document.getElementById("story")!;
    const board = story.getBoundingClientRect();
    const frame = document.getElementById("set")!.getBoundingClientRect();
    const video = document.getElementById("clip")!.getBoundingClientRect();
    if (
      !video.width ||
      !video.height ||
      video.left < frame.left ||
      video.right > frame.right ||
      video.top < frame.top ||
      video.bottom > frame.bottom
    )
      return "клип за рамкой монитора";
    const note = story.querySelector(".note")!;
    const rows = ["header", "h1", "p"];
    if (note.classList.contains("on") || note.textContent?.trim()) rows.push(".note");
    rows.push("footer");
    const inside = (r: DOMRect) =>
      r.width > 0 &&
      r.height > 0 &&
      r.left >= board.left - 1 &&
      r.right <= board.right + 1 &&
      r.top >= board.top - 1 &&
      r.bottom <= board.bottom + 1;
    let bottom = board.top;
    for (const selector of rows) {
      const el = story.querySelector<HTMLElement>(":scope > " + selector);
      if (!el || !el.textContent?.trim()) return selector + " отсутствует";
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (!inside(r) || style.visibility !== "visible" || style.opacity === "0") return selector + " не виден целиком";
      // Диагональная подложка может закрыть строку, а прозрачные субтитры — только перехватить клик.
      const top = document
        .elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        .find((layer) => layer.checkVisibility({ checkOpacity: true }));
      if (!top || !el.contains(top)) return selector + " закрыт другим слоем";
      if (el.scrollWidth > el.clientWidth + 1) return selector + " шире места";
      if (r.top < bottom - 1)
        return selector + " перекрывает предыдущую строку на " + Math.round(bottom - r.top) + " px";
      bottom = r.bottom;
    }
    return "";
  });
  if (problem) console.log("  Доска передачи: " + problem);
  return !problem;
}
