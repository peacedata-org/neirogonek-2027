import { TILES } from "../tiles.ts";
import type { Game, GameName } from "../shared.ts";
import { CHANNELS } from "./channels.ts";
import { FUR, SALAD } from "./dishes.ts";

/** У «Вопросов от своих» плитки в меню нет */
const OWN =
  '<path fill="#0b3f98" d="M0 0h200v140H0z"/><path d="M36 20h76q12 0 12 12v34q0 12-12 12H72L52 94V78H36q-12 0-12-12V32q0-12 12-12z" fill="#fff3d9"/><path d="M118 36h46q12 0 12 12v28q0 12-12 12v14l-16-14h-30q-12 0-12-12V48q0-12 12-12z" fill="#ffcf4a"/><text x="74" y="66" text-anchor="middle" font-size="48" font-weight="800" fill="#e52320">?</text><text x="141" y="77" text-anchor="middle" font-size="40" font-weight="800" fill="#0a2a63">!</text>';
const art = (name: GameName) => {
  const k = TILES.findIndex((t) => t.game === name);
  // Меню спрятано вместе со своими градиентами: имена меняем
  return k < 0 ? OWN : CHANNELS[k]!.art.replace(/(id="|url\(#)/g, "$1i-");
};

/** Стол перед игрой: телевизор с заставкой, по сторонам блюда команд. Рисуется один раз и стоит */
export function intro({ name, teams: [left, right] }: Game): string {
  const teams = `<p>Кто слева, тот<b>${left}</b></p><p>Кто справа, тот<b>${right}</b></p>`;
  if (name === "frame") return teams;
  return `<svg viewBox="0 0 625 145" aria-hidden="true"><path d="M250 108l-13 14M340 108l13 14" stroke="#8a4b22" stroke-width="9" stroke-linecap="round"/><path fill="#fff3d9" d="M0 122h625v23H0z"/><path d="M0 122h625v14q-31.250 18-62.500 0${"t-62.500 0".repeat(9)}z" fill="#d8283c"/><rect x="201" y="0" width="188" height="112" rx="13" fill="#8a4b22"/><svg x="211" y="10" width="168" height="92" viewBox="10 0 180 98.500" preserveAspectRatio="xMidYMin slice">${art(name)}</svg><g transform="translate(103 130) scale(1.100)">${SALAD}</g><g transform="translate(496 130) scale(.96)">${FUR}</g></svg>${teams}`;
}
