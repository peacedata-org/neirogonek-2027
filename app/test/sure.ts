import type { Page } from "playwright-core";

/** В своём окошке «точно?» всегда соглашаемся, как раньше с браузерным */
export const agree = (page: Page) =>
  page.addInitScript(() => {
    new MutationObserver(() => document.querySelector<HTMLElement>(".sure[open] .yes")?.click()).observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
  });
