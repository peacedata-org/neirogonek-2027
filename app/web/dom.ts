export const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
export const all = (selector: string) => document.querySelectorAll<HTMLElement>(selector);
export const icon = (path: string) =>
  `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
