/** Читается ли карточка с QR: самая длинная ссылка, мелко, размыто, повёрнуто, бледно. Читает zbarimg, картинку рисует
 *  Chrome, портит ImageMagick: к нашему коду они отношения не имеют. Запуск: bun test/qr.ts [папка для картинок] */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { SITE, urlOf } from "../tags.ts";
import type { Look } from "../web/qr.ts";

// Сборка берёт рисунки текстом, повторяем это для Bun
Bun.plugin({
  name: "raw",
  setup: (b) =>
    void b.onLoad({ filter: /\.svg/ }, async (a) => ({
      exports: { default: await Bun.file(a.path.replace("?raw", "")).text() },
      loader: "object",
    })),
});
const { CARD, LOOKS, poster } = await import("../web/qr.ts");
const keep = process.argv[2];
const dir = keep ?? mkdtempSync(`${tmpdir()}/qr-`);
const long = "w".repeat(40);
const links = {
  короткая: urlOf(SITE, { page: "tv", source: "vk", medium: "social", campaign: "" }),
  длинная: urlOf(SITE, { page: "help", source: long, medium: "social", campaign: long }),
};
/** Ширина карточки в точках и что с ней сделали */
const TRIALS: [string, string[]][] = [
  ["500", ["-resize", "500x"]],
  ["320", ["-resize", "320x"]],
  ["400, размыто", ["-resize", "400x", "-blur", "0x1"]],
  ["500, на 12° и размыто", ["-resize", "500x", "-background", "#888", "-rotate", "12", "-blur", "0x0.9"]],
  [
    "600, боком и под углом",
    [
      "-resize",
      "600x",
      "-virtual-pixel",
      "edge",
      "-distort",
      "Perspective",
      "0,0 40,20 600,0 570,0 0,762 0,762 600,762 600,720",
      "-rotate",
      "90",
    ],
  ],
  ["500, бледно и JPEG", ["-resize", "500x", "+level", "25%,80%", "-quality", "35"]],
];
let failed = 0;
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: CARD.wide, height: CARD.tall } });
try {
  for (const [name, url] of Object.entries(links))
    for (const look of Object.keys(LOOKS) as Look[]) {
      const file = `${dir}/${look}-${name}.png`;
      await page.setContent(`<style>body{margin:0}</style>${poster(url, "Телеграм", look)}`);
      await page.screenshot({ path: file });
      const out = await Promise.all(
        TRIALS.map(async ([what, how], i) => {
          const spoiled = file.replace(".png", `-${i}.jpg`);
          await Bun.spawn(["magick", file, ...how, spoiled]).exited;
          const read = await new Response(
            Bun.spawn(["zbarimg", "-q", "--raw", spoiled], { stdout: "pipe" }).stdout,
          ).text();
          return [what, read.trim() === url] as const;
        }),
      );
      const bad = out.filter(([, ok]) => !ok).map(([what]) => what);
      if (bad.length) failed++;
      console.log(
        bad.length ? "FAIL" : "  ok",
        `${LOOKS[look].name}, ссылка ${name} (${url.length} знаков):`,
        bad.length ? `не читается ${bad.join("; ")}` : `все ${out.length} испытаний`,
      );
    }
} finally {
  await browser.close();
  if (!keep) rmSync(dir, { recursive: true });
}
process.exit(failed ? 1 : 0);
