import { readFile } from "node:fs/promises";
import { expect, test } from "vite-plus/test";

test("под клипом студия, снег и гирлянды выключены: телевизор их не рисует", async () => {
  const css = await readFile(`${import.meta.dirname}/../web/tv.css`, "utf8");
  for (const what of [".covered .scene", ".covered #snow", ".covered .lights"]) {
    const rule = css.slice(css.indexOf(what)).split("}")[0];
    expect(rule, what).toContain("display: none");
  }
});

test("постоянные анимации висят не на <svg>: иначе телевизор считает их процессором 60 раз в секунду", async () => {
  const read = (f: string) => readFile(`${import.meta.dirname}/../web/${f}`, "utf8");
  const [css, html] = await Promise.all([read("tv.css"), read("index.html")]);
  const drawn = new Set([...html.matchAll(/<svg [^>]*?class="([^"]+)"/g)].flatMap((m) => m[1]!.split(" ")));
  const rules = [...css.matchAll(/([^{}]+)\{[^{}]*animation:[^;]*infinite/g)].flatMap((m) =>
    m[1]!.replace(/\/\*[^]*?\*\//g, "").split(","),
  );
  expect(rules.length).toBeGreaterThan(2);
  for (const rule of rules) {
    const last = rule
      .trim()
      .split(/[\s>+~]+/)
      .pop()!;
    expect(last === "svg" || drawn.has(last.replace(/^\./, "")), rule.trim()).toBe(false);
  }
});
