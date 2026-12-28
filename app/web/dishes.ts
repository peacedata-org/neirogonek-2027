/** На пульте и в показе из справки у команд те же блюда, что на столе в студии. */
export function addDishes(who: HTMLElement) {
  for (const k of [0, 1] as const) {
    const box = k ? "-99 -86 198 90" : "-76 -97 152 102";
    who.children[k]!.lastElementChild!.insertAdjacentHTML(
      "beforebegin",
      `<svg viewBox="${box}" aria-hidden="true">${k ? FUR : SALAD}</svg>`,
    );
  }
}

/** Кубик салата */
const bit = (x: number, y: number, turn: number, color: string) =>
  `<rect x="-6.500" y="-6.500" width="13" height="13" rx="2.500" transform="translate(${x} ${y}) rotate(${turn})" fill="${color}"/>`;
// Блюда команд, те же, что в мультике про битву. Середина и низ блюда в нуле
export const SALAD = `<path d="M-64-44q2-22 24-28 12-20 38-16 30-8 42 14 22 6 24 30z" fill="#ffe9b0"/>${[
  bit(-44, -56, 20, "#ff9d5c"),
  bit(-22, -74, -12, "#ff9d90"),
  bit(2, -60, 32, "#ff9d5c"),
  bit(16, -80, 14, "#fff3d9"),
  bit(30, -58, -20, "#ff9d90"),
  bit(50, -54, 28, "#ff9d5c"),
  bit(-24, -52, 8, "#fff3d9"),
].join(
  "",
)}<g fill="#6fbf4a"><circle cx="-34" cy="-68" r="6"/><circle cx="-8" cy="-78" r="6"/><circle cx="-10" cy="-52" r="6"/><circle cx="15" cy="-52" r="6"/><circle cx="36" cy="-73" r="6"/><circle cx="-55" cy="-49" r="5"/></g><path d="M-70-46H70q0 46-44 46h-52q-44 0-44-46z" fill="#dff1ff"/><path d="M-70-46H70q0 7-1.500 13h-137q-1.500-6-1.500-13z" fill="#7ec8ff"/>`;
export const FUR = `<path d="M-52-32q-26 0-42 13 14 14 42 11zM52-26l16 1 24-15q-8 17 0 32l-24-9-16 1z" fill="#8fb8e6"/><circle cx="-73" cy="-21" r="4" fill="#0a2a63"/><path d="M-64-12q0-10 3-19H61q3 9 3 19z" fill="#ffe08a"/><path d="M-63-21q1-6 3.500-12h119q2.500 6 3.500 12z" fill="#ff9d5c"/><path d="M-61-30q10-50 61-50t61 50z" fill="#b8265e"/><path d="M-46-44q7.700-9 15.400 0t15.400 0 15.400 0 15.400 0 15.400 0 15.400 0M-31-61q7.700-9 15.400 0t15.400 0 15.400 0 15.400 0" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M-90-13H90q-9 13-32 13H-58q-23 0-32-13z" fill="#dff1ff"/>`;
