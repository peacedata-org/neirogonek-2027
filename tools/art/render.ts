/** Рисует картины для «Нейросеть сошла с ума» в app/web/art. Запуск из app/: bun ../tools/art/render.ts [p01 p02] */
import { chromium } from "../../app/node_modules/playwright-core";
import { paint } from "./kit.ts";
import { SCENES } from "./scenes.ts";

const out = `${import.meta.dir}/../../app/web/art`;
const only = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
for (const [name, scene] of Object.entries(SCENES)) {
  if (only.length && !only.includes(name)) continue;
  await page.setContent(`<body style="margin:0">${paint(scene(), Number(name.slice(1)))}</body>`);
  const png = await page.screenshot({ path: `/tmp/art-${name}.png` });
  const webp = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 720;
    canvas.getContext("2d")!.drawImage(img, 0, 0);
    // Подбираем качество, чтобы файл был не тяжелее 150 КБ
    for (let q = 0.86; ; q -= 0.05) {
      const url = canvas.toDataURL("image/webp", q);
      if (url.length * 0.75 < 148_000 || q < 0.4) return url;
    }
  }, `data:image/png;base64,${png.toString("base64")}`);
  await Bun.write(`${out}/${name}.webp`, Buffer.from(webp.split(",")[1]!, "base64"));
}
await browser.close();
