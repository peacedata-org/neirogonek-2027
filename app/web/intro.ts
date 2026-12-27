import { TILES } from "../tiles.ts";
import type { Game, GameName } from "../shared.ts";
import { CHANNELS } from "./channels.ts";

/** У «Вопросов от своих» плитки в меню нет */
const OWN =
  '<path fill="#0b3f98" d="M0 0h200v140H0z"/><path d="M36 20h76q12 0 12 12v34q0 12-12 12H72L52 94V78H36q-12 0-12-12V32q0-12 12-12z" fill="#fff3d9"/><path d="M118 36h46q12 0 12 12v28q0 12-12 12v14l-16-14h-30q-12 0-12-12V48q0-12 12-12z" fill="#ffcf4a"/><text x="74" y="66" text-anchor="middle" font-size="48" font-weight="800" fill="#e52320">?</text><text x="141" y="77" text-anchor="middle" font-size="40" font-weight="800" fill="#0a2a63">!</text>';
const art = (name: GameName) => {
  const k = TILES.findIndex((t) => t.game === name);
  // Меню спрятано вместе со своими градиентами: имена меняем
  return k < 0 ? OWN : CHANNELS[k]!.art.replace(/(id="|url\(#)/g, "$1i-");
};
/** Кубик салата */
const bit = (x: number, y: number, turn: number, color: string) =>
  `<rect x="-6.500" y="-6.500" width="13" height="13" rx="2.500" transform="translate(${x} ${y}) rotate(${turn})" fill="${color}"/>`;
// Блюда команд, те же, что в мультике про битву. Середина и низ блюда в нуле
const SALAD = `<path d="M-64-44q2-22 24-28 12-20 38-16 30-8 42 14 22 6 24 30z" fill="#ffe9b0"/>${[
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
const FUR = `<path d="M-52-32q-26 0-42 13 14 14 42 11zM52-26l16 1 24-15q-8 17 0 32l-24-9-16 1z" fill="#8fb8e6"/><circle cx="-73" cy="-21" r="4" fill="#0a2a63"/><path d="M-64-12q0-10 3-19H61q3 9 3 19z" fill="#ffe08a"/><path d="M-63-21q1-6 3.500-12h119q2.500 6 3.500 12z" fill="#ff9d5c"/><path d="M-61-30q10-50 61-50t61 50z" fill="#b8265e"/><path d="M-46-44q7.700-9 15.400 0t15.400 0 15.400 0 15.400 0 15.400 0 15.400 0M-31-61q7.700-9 15.400 0t15.400 0 15.400 0 15.400 0" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M-90-13H90q-9 13-32 13H-58q-23 0-32-13z" fill="#dff1ff"/>`;

/** Стол перед игрой: телевизор с заставкой, по сторонам блюда команд. Рисуется один раз и стоит */
export function intro({ name, casual, teams: [left, right] }: Game): string {
  if (casual) return `<svg viewBox="0 0 200 94" preserveAspectRatio="xMidYMin meet">${art(name)}</svg>`;
  return `<svg viewBox="0 0 625 145" aria-hidden="true"><path d="M250 108l-13 14M340 108l13 14" stroke="#8a4b22" stroke-width="9" stroke-linecap="round"/><path fill="#fff3d9" d="M0 122h625v23H0z"/><path d="M0 122h625v14q-31.250 18-62.500 0${"t-62.500 0".repeat(9)}z" fill="#d8283c"/><rect x="201" y="0" width="188" height="112" rx="13" fill="#8a4b22"/><svg x="211" y="10" width="168" height="92" viewBox="10 0 180 98.500" preserveAspectRatio="xMidYMin slice">${art(name)}</svg><g transform="translate(103 130) scale(1.100)">${SALAD}</g><g transform="translate(496 130) scale(.96)">${FUR}</g></svg><p>Кто слева, тот<b>${left}</b></p><p>Кто справа, тот<b>${right}</b></p>`;
}
