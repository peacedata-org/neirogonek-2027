/** Картины, нарисованные Codex: обрезает до 16:9, вешает раму с лаком, как в kit.ts, и сжимает в app/web/art.
 *  Запуск из app/: bun ../tools/art/frame.ts data/art/raw/s04.png=p25 … Оригиналы лежат в data/, не в git. */
import { chromium } from "../../app/node_modules/playwright-core";
import { paint } from "./kit.ts";

const root = `${import.meta.dir}/../..`;
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
// Мазки у этих картин свои: из kit берём только виньетку, определения и раму
const frame = paint("", 1).replace(/<g filter="url\(#oil\)">.*?<rect width="1280" height="720" fill="#e09a3a"[^>]*\/>/s, "");
for (const job of process.argv.slice(2)) {
  const [from, name] = job.split("=") as [string, string];
  const src = `data:image/png;base64,${Buffer.from(await Bun.file(`${root}/${from}`).arrayBuffer()).toString("base64")}`;
  await page.setContent(
    `<style>body{margin:0}img,svg{position:absolute;inset:0;width:1280px;height:720px;object-fit:cover}</style><img src="${src}">${frame}`,
  );
  await page.evaluate(() => document.querySelector("img")!.decode());
  const png = await page.screenshot();
  const webp = await page.evaluate(async (url) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: 1280, height: 720 });
    canvas.getContext("2d")!.drawImage(img, 0, 0);
    for (let q = 0.86; ; q -= 0.04) {
      const out = canvas.toDataURL("image/webp", q);
      if (out.length * 0.75 < 148_000 || q < 0.3) return { out, q };
    }
  }, `data:image/png;base64,${png.toString("base64")}`);
  await Bun.write(`${root}/app/web/art/${name}.webp`, Buffer.from(webp.out.split(",")[1]!, "base64"));
  console.log(name, webp.q.toFixed(2));
}
await browser.close();
