import { expect, test } from "vite-plus/test";
import { HELLOS } from "../server/hello.ts";
import { pieces } from "../web/pieces.ts";

test("подпись на телефоне: ничего не теряем, куски короткие и без огрызков", () => {
  const long = "Слово ".repeat(60).trim();
  for (const text of [...HELLOS, long, "Да", "Песня. ".repeat(20).trim()]) {
    const list = pieces(text);
    expect(list.join(" ")).toBe(text);
    for (const x of list) expect(x.length).toBeLessThanOrEqual(90);
    if (text.length > 60) for (const x of list) expect(x.length).toBeGreaterThan(8);
  }
});
