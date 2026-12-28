/** Верхние кромки цифр, на которых лежит снег. Считаем заранее: на телевизоре это десятая секунды при запуске.
 *  Запуск, если поменялись контуры в app/web/digits.ts: bun tools/clock/ledges.ts */
import { chromium } from "../../app/node_modules/playwright-core";
import { GLYPHS } from "../../app/web/digits.ts";

const out = `${import.meta.dir}/../../app/web/ledges.ts`;
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
/** Крутые склоны рвут кромку. Спрашиваем сам контур, а не пиксели */
const all = await page.evaluate((glyphs) => {
  const cx = document.createElement("canvas").getContext("2d")!;
  const STEP = 10;
  type Line = { from: number; tops: number[] };
  const ledges = ([width, d]: [width: number, path: string]) => {
    const path = new Path2D(d);
    const solid = (x: number, y: number) => cx.isPointInPath(path, x, y);
    const lines: Line[] = [];
    let open: Line[] = [];
    for (let i = 0; i * STEP + STEP / 2 < width; i++) {
      const x = i * STEP + STEP / 2;
      const next: Line[] = [];
      let gap = Infinity;
      for (let y = -800; y < 20; y += STEP) {
        if (!solid(x, y)) {
          gap += STEP;
          continue;
        }
        if (gap > 210) {
          let top = y - STEP;
          let edge = y;
          for (let k = 0; k < 4; k++) {
            const mid = (top + edge) / 2;
            if (solid(x, mid)) edge = mid;
            else top = mid;
          }
          const run = open.find((o) => !next.includes(o) && Math.abs(o.tops[o.tops.length - 1]! - edge) <= STEP * 4);
          const line = run ?? { from: i, tops: [] };
          line.tops.push(edge);
          if (!run) lines.push(line);
          next.push(line);
        }
        gap = 0;
      }
      open = next;
    }
    return lines.filter((o) => o.tops.length * STEP > 97).map((o) => [o.from, ...o.tops.map(Math.round)]);
  };
  return Object.fromEntries(Object.entries(glyphs).map(([sign, glyph]) => [sign, ledges(glyph)]));
}, GLYPHS);
await browser.close();
const rows = Object.entries(all).map(([sign, lines]) => `  ${JSON.stringify(sign)}: ${JSON.stringify(lines)},`);
await Bun.write(
  out,
  `/** Верхние кромки цифр, на них лежит снег. Пишет tools/clock/ledges.ts, руками не правим.
 *  Кромка: номер первого шага по ширине, дальше высоты через каждые 10 тысячных кегля */
export const LEDGES: Record<string, [from: number, ...tops: number[]][]> = {\n${rows.join("\n")}\n};\n`,
);
Bun.spawnSync(["node_modules/.bin/vp", "fmt", "web/ledges.ts"], { cwd: `${import.meta.dir}/../../app` });
