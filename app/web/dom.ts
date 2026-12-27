export const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
export const all = (selector: string) => document.querySelectorAll<HTMLElement>(selector);
export const icon = (path: string) =>
  `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
/** Большая кнопка пульта в эфире: значок посередине, подпись по нижней дуге круга. busy: что она сейчас делает */
export const playFace = (paused: boolean, busy = "") =>
  `<svg viewBox="0 0 106 106" role="img" aria-label="${paused ? "Продолжить" : "Пауза"}"><path d="${paused ? "M40 27v42l34-21z" : "M36 28h12v38H36zM58 28h12v38H58z"}"/><path id="arc" class="arc" d="M9 53a44 44 0 0 0 88 0"/><text text-anchor="middle"><textPath href="#arc" startOffset="50%">${busy || (paused ? "Продолжить" : "Пауза")}</textPath></text></svg>`;
export const HEART =
  "M12 20.500C5 15.500 3 12 3 8.700A4.700 4.700 0 0 1 12 6.800a4.700 4.700 0 0 1 9 1.900c0 3.300-2 6.800-9 11.800z";
