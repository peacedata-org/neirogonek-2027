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
  await tv.waitForTimeout(3500);
  const look = () =>
    tv.evaluate(() => {
      const w = window as unknown as { read: CanvasRenderingContext2D["getImageData"]; asked?: number };
      const c = document.querySelector<HTMLCanvasElement>("#cl")!;
      const { data } = w.read.call(c.getContext("2d")!, 0, 0, c.width, c.height);
      /** Где лежит чисто белый снег, долями высоты */
      const rows: number[] = [];
      for (let y = 0; y < c.height; y++)
        for (let x = 0; x < c.width; x++) {
          const i = (y * c.width + x) * 4;
          if (data[i]! > 250 && data[i + 1]! > 250 && data[i + 3]! > 250) rows.push(y / c.height);
        }
      return { shown: c.getAttribute("aria-label"), asked: !!w.asked, white: rows };
    });
  let seen = await look();
  // Компьютер занят другими проверками, и снег ещё не выпал: подождём
  for (let i = 0; i < 6 && seen.white.length <= 30; i++) {
    await tv.waitForTimeout(1000);
    seen = await look();
  }
  const { shown, asked, white } = seen;
  const top = Math.min(...white);
  // Минута могла смениться, пока читали экран
  const here = [0, 60_000].map((ago) =>
    new Date(Date.now() - ago).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" }),
  );
  check(`время местное, а не по Гринвичу: ${shown}`, here.includes(shown!));
  check("часы не читают пиксели", !asked);
  check(`снег есть и лежит на цифрах: ${white.length}, сверху ${top.toFixed(2)}`, white.length > 30 && top > 0.12);
  await tv.locator("#clock").screenshot({ path: `${shots}/privacy.png` });
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
