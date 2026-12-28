import type { Game } from "../shared.ts";
import { FUR, SALAD } from "./dishes.ts";

/** На доске правил у каждой команды своё блюдо и сторона стола. */
export function intro({ teams: [left, right] }: Game): string {
  return `<p><span>Слева</span><svg viewBox="-76 -97 152 102" aria-hidden="true">${SALAD}</svg><b>${left}</b></p>
    <p><span>Справа</span><svg viewBox="-99 -86 198 90" aria-hidden="true">${FUR}</svg><b>${right}</b></p>`;
}
