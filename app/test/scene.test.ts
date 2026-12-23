import { readFile } from "node:fs/promises";
import { expect, test } from "vite-plus/test";

test("под клипом студия, снег и гирлянды выключены: телевизор их не рисует", async () => {
  const css = await readFile(`${import.meta.dirname}/../web/tv.css`, "utf8");
  for (const what of [".covered .scene", ".covered #snow", ".covered .lights"]) {
    const rule = css.slice(css.indexOf(what)).split("}")[0];
    expect(rule, what).toContain("display: none");
  }
});
