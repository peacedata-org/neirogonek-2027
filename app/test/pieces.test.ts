import { expect, test } from "vite-plus/test";
import { HELLOS } from "../server/hello.ts";
import { EVE_LINES } from "../server/parts/midnight-plan.ts";
import { pieceAt, pieces } from "../web/pieces.ts";

test("подпись на телефоне: ничего не теряем, куски короткие и без огрызков", () => {
  const long = "Слово ".repeat(60).trim();
  for (const text of [...HELLOS, long, "Да", "Песня. ".repeat(20).trim()]) {
    const list = pieces(text);
    expect(list.join(" ")).toBe(text);
    for (const x of list) expect(x.length).toBeLessThanOrEqual(90);
    if (text.length > 60) for (const x of list) expect(x.length).toBeGreaterThan(8);
  }
});

test("часть реплики идёт за голосом: по порядку, без пропусков, последняя стоит до конца", () => {
  for (const text of [...HELLOS, ...EVE_LINES, "Да"]) {
    const seen: string[] = [];
    for (let done = 0; done < 1.3; done += 0.01) {
      const x = pieceAt(text, done);
      if (seen[seen.length - 1] !== x) seen.push(x);
    }
    expect(seen.join(" ")).toBe(text);
  }
  expect(pieceAt("", 0)).toBe("");
});
