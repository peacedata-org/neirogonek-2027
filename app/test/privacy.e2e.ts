/** Браузер с защитой от слежки: пиксели холста закрыты, время по Гринвичу. Часы и снег должны остаться на месте.
 *  Запуск: bun run test privacy */
import { chromium } from "playwright-core";
import { base, shots } from "./site.ts";

const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
let failed = 0;
const check = (what: string, ok: boolean) => {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
};
try {
  const context = await browser.newContext({ timezoneId: "UTC", viewport: { width: 1280, height: 720 } });
  await context.addInitScript(() => {
    const P = CanvasRenderingContext2D.prototype;
    const read = P.getImageData;
    (window as unknown as { read: typeof read }).read = read;
    P.getImageData = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof read>) {
      (window as unknown as { asked: number }).asked = 1;
      const d = read.apply(this, a);
      d.data.fill(255);
      return d;
    };
  });
  const tv = await context.newPage();
  await tv.goto(`${base}/tv?new`);
  const face = tv.locator("#cl svg");
  await face.locator(".drift").waitFor({ state: "attached", timeout: 15_000 });
  const since = Date.now();
  // Минута могла смениться, пока читали экран
  const here = () =>
    [0, 60_000].map((ago) =>
      new Date(Date.now() - ago).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" }),
    );
  // Часы сервера приходят чуть позже первого рисунка
  let shown = await face.getAttribute("aria-label");
  while (!here().includes(shown!) && Date.now() - since < 7000) {
    await tv.waitForTimeout(100);
    shown = await face.getAttribute("aria-label");
  }
  const height = () => face.locator(".drift").evaluate((g) => g.getBoundingClientRect().top);
  const start = await height();
  let end = start;
  // На границе минуты снег опускается. Дальше он снова должен подняться.
  for (let i = 0; i < 6 && end === start; i++) {
    await tv.waitForTimeout(1000);
    end = await height();
  }
  // Пиксели могли бы прочитать и на следующем тике, уже по состоянию с сервера: даём ему пройти
  await tv.waitForTimeout(Math.max(0, 2000 - (Date.now() - since)));
  // Проверка читает снимок браузера, не пиксели на странице. В верхней левой части лежит шапка снега.
  const snapshot = await face.screenshot();
  const { asked, white } = await tv.evaluate(async (png) => {
    const w = window as unknown as { read: CanvasRenderingContext2D["getImageData"]; asked?: number };
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const { data } = w.read.call(ctx, 0, 0, Math.floor(image.width * 0.45), Math.floor(image.height * 0.22));
    image.close();
    let white = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! > 250 && data[i + 1]! > 250 && data[i + 2]! > 250 && data[i + 3]! > 250) white++;
    }
    return { asked: !!w.asked, white };
  }, snapshot.toString("base64"));
  check(`время местное, а не по Гринвичу: ${shown}`, here().includes(shown!));
  check("часы не читают пиксели", !asked);
  check(`снег есть и лежит на цифрах: ${white} белых пикселей`, white > 30);
  check("снег в цифрах поднимается или сбрасывается на новой минуте", end < start || end - start > 20);
  await tv.locator("#clock").screenshot({ path: `${shots}/privacy.png` });
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
