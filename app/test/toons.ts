/** Рендерит мультики для урока на телевизоре в web/guide/*.mp4: слабому телевизору проще видео, чем анимация.
 *  Запуск: bun test/toons.ts http://адрес-тестового-сервера [start,music] */
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";

const [base = "http://127.0.0.1:2077", keys = "start,music,battle,ask,rest,quiet"] = process.argv.slice(2);
const FPS = 25;
const out = new URL("../web/guide", import.meta.url).pathname;
await mkdir(out, { recursive: true });
const tmp = await mkdtemp(`${tmpdir()}/toons-`);
const args = ["--no-proxy-server", "--mute-audio"];
const browser = await chromium.launch({ channel: "chrome", args });

async function render(key: string) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.route("**/live*", (r) => r.abort());
  await page.route(`${base}/`, async (r) => {
    const res = await r.fetch();
    await r.fulfill({ response: res, body: (await res.text()).replace('data-toon="music"', `data-toon="${key}"`) });
  });
  await page.goto(`${base}/`);
  await page.waitForTimeout(700);
  const lengths = await page.evaluate(async (k) => {
    const box = document.querySelector<HTMLElement>(`[data-toon="${k}"]`)!;
    document.body.replaceChildren(box, document.querySelector(".side")!);
    const css = document.createElement("style");
    css.textContent = `body > :not(.toon){display:none!important} .toon{position:fixed!important;inset:0;margin:0!important;transform:none!important;opacity:1!important;animation:none!important;z-index:99}
.toon .frame{position:fixed!important;inset:0;border-radius:0!important} .toon > :not(.frame){position:fixed;top:200vh}`;
    document.head.append(css);
    const steps = [...box.querySelectorAll<HTMLButtonElement>(".steps button")];
    // Сценка идёт сама, как только попала на экран. Дожидаемся этого и ставим на паузу: дальше кадры листаем мы
    for (let i = 0; i < 100 && !box.classList.contains("play"); i++) await new Promise((ok) => setTimeout(ok, 50));
    box.querySelector<HTMLButtonElement>(".run")!.click();
    if (box.classList.contains("play")) throw new Error("сценка не остановилась");
    /** Когда каждое движение началось, в общем времени ролика */
    const born = new Map<Animation, number>();
    Object.assign(window, {
      seek(step: number, t: number, first: boolean) {
        if (first) steps[step]!.click();
        for (const a of box.getAnimations({ subtree: true })) {
          if (!born.has(a)) {
            born.set(a, t);
            a.pause();
          }
          a.currentTime = t - born.get(a)!;
        }
      },
    });
    return steps.map((b) => Number(b.style.flexGrow));
  }, key);
  await Bun.$`mkdir ${tmp}/${key}`;
  const cdp = await page.context().newCDPSession(page);
  let n = 0;
  let from = 0;
  for (const [step, ms] of lengths.entries()) {
    const frames = Math.round((ms / 1000) * FPS);
    for (let i = 0; i < frames; i++) {
      await page.evaluate(
        ([s, t, first]) => (window as unknown as { seek: (...a: unknown[]) => void }).seek(s, t, first),
        [step, from + (i * 1000) / FPS, i === 0],
      );
      const { data } = await cdp.send("Page.captureScreenshot", {
        format: "jpeg",
        quality: 92,
        optimizeForSpeed: true,
      });
      await Bun.write(`${tmp}/${key}/${String(n++).padStart(4, "0")}.jpg`, Buffer.from(data, "base64"));
    }
    from += ms;
  }
  await page.close();
  await Bun.$`ffmpeg -loglevel error -y -framerate ${FPS} -i ${tmp}/${key}/%04d.jpg -c:v libx264 -profile:v main -level 3.1 -pix_fmt yuv420p -preset slow -crf 24 -g 50 -an -movflags +faststart ${out}/${key}.mp4`;
  console.log(key, `${n} кадров`, `${Math.round(Bun.file(`${out}/${key}.mp4`).size / 1024)} КБ`);
}
try {
  await Promise.all(keys.split(",").map(render));
} finally {
  await browser.close();
  await rm(tmp, { recursive: true });
}
