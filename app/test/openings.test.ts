import { expect, test } from "vite-plus/test";
import { OPENINGS } from "../server/openings.ts";

test("подводка к первой песне короткая и кончается названием", () => {
  for (const [id, text] of Object.entries(OPENINGS)) {
    const [artist, title] = id.split(" — ");
    expect(text).toMatch(/!$/);
    expect(text.endsWith(`${artist}, «${title}»!`), id).toBe(true);
    expect(text.length, id).toBeLessThan(150);
  }
});
