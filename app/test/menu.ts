import type { Page } from "playwright-core";
import type { GameName, StoryName, Tile } from "../shared.ts";
import { TILES } from "../tiles.ts";

type Channel = GameName | StoryName | NonNullable<Tile["action"]>;

export function tileIndex(name: Channel) {
  const index = TILES.findIndex((t) => (t.game ?? t.story ?? t.action) === name);
  if (index < 0) throw new Error(`Нет плитки: ${name}`);
  return index;
}

/** Доходим до нужной плитки стрелками телевизора или кнопками пульта. */
export async function selectTile(tv: Page, name: Channel, remote?: Page) {
  await tv.locator("#menu").waitFor();
  const from = Number(await tv.locator("#tiles .tile.on").getAttribute("data-n"));
  const to = tileIndex(name);
  const move = async (delta: number, backward: string, forward: string) => {
    const key = delta < 0 ? backward : forward;
    for (let i = 0; i < Math.abs(delta); i++) {
      if (remote) await remote.click(`.pad [data-a=${key.toLowerCase()}]`);
      else await tv.keyboard.press("Arrow" + key);
    }
  };
  // В неполном последнем ряду может не быть плитки под текущей колонкой.
  const sideways = (to % 3) - (from % 3);
  if (sideways < 0) await move(sideways, "Left", "Right");
  await move(Math.floor(to / 3) - Math.floor(from / 3), "Up", "Down");
  if (sideways > 0) await move(sideways, "Left", "Right");
  await tv.locator(`#tiles .tile.on[data-n="${to}"]`).waitFor();
}
