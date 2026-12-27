/** Снимает экраны настоящего пульта для мультиков лендинга. Изменился пульт — запустите ещё раз.
 *  Запуск: bun test/phones.ts http://адрес-тестового-сервера [songs,host] */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";

const [base = "http://127.0.0.1:2077", only = "remote,songs,host,moment"] = process.argv.slice(2);
const out = new URL("../web/hello", import.meta.url).pathname;
const dir = await mkdtemp(`${tmpdir()}/phones-`);
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
try {
  const tv = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await tv.goto(`${base}/tv?new`);
  await tv.locator("#tiles .tile").first().waitFor({ state: "attached" });
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  const phone = await browser.newPage({ viewport: { width: 390, height: 750 }, deviceScaleFactor: 1.5 });
  await phone.addInitScript(() => {
    localStorage.setItem("taught", "1");
    for (const x of ["screen", "guests", "more"]) localStorage.setItem(`tip-${x}`, "1");
  });
  await phone.goto(`${base}/remote#${room}`);
  await phone.waitForTimeout(1200);
  const tab = (name: string) => phone.locator(`.dock [data-t=${name}]`).click();
  const shoot = async (name: string) => {
    if (!only.split(",").includes(name)) return;
    await phone.waitForTimeout(500);
    await phone.screenshot({ path: `${dir}/${name}.png` });
    await Bun.$`magick ${dir}/${name}.png -quality 74 ${out}/ph-${name}.webp`;
    console.log(name, Bun.file(`${out}/ph-${name}.webp`).size);
  };

  await phone.locator("#start").click();
  await tab("screen");
  await phone.waitForTimeout(1500);
  /** Песни придуманные: чужие названия в мультике ни к чему */
  const now = () => {
    const box = document.querySelector("#now")!;
    box.querySelector("b")!.textContent = "Тает салат";
    box.querySelector("span")!.textContent = "Дальше: Мандарины";
  };
  await phone.evaluate(now);
  await shoot("remote");

  await tab("music");
  await phone.locator("#lists [data-l=all]").click();
  await phone.waitForTimeout(900); // список доезжает до верха
  await phone.evaluate(() => {
    const songs = [
      ["Тает салат", "Группа «Майонез»"],
      ["Мандарины", "ВИА «Долька»"],
      ["Ёлки-моталки", "Гирлянда"],
      ["Оливье, вернись", "Ложка и вилка"],
      ["Шуба-дуба", "Селёдка-бэнд"],
      ["Снег по колено", "Валенки"],
      ["Бой посуды", "Дежурные по кухне"],
      ["Гирлянда моргает", "Старая розетка"],
      ["Ещё по чаю", "Соседи снизу"],
    ];
    const rows = [...document.querySelectorAll<HTMLElement>("#list .row:not(.on)")];
    document.querySelector("#list")!.replaceChildren(...rows.slice(0, songs.length));
    songs.forEach(([title, who], i) => {
      rows[i]!.querySelector("b")!.textContent = title!;
      rows[i]!.querySelector("small")!.textContent = who!;
      rows[i]!.querySelector("span > i")?.remove();
    });
    // Вкладки липнут к самому краю, а на снимке им нужен воздух
    document.querySelector("#rack")!.scrollIntoView({ block: "start" });
    scrollBy(0, -14);
  });
  await shoot("songs");

  await tab("home");
  await phone.evaluate(() => scrollTo(0, 0));
  await phone.locator("#home [data-open=host]").last().click();
  await phone.locator("#text").fill("Вера печёт пирог. Напомни!");
  // Реплика в одну строку: пальцы в мультике стоят по местам кнопок
  await phone.evaluate(() => {
    (document.activeElement as HTMLElement).blur();
    document.querySelector("#reply")!.textContent = "Ответит с экрана";
  });
  await shoot("host");

  await tab("more");
  await phone.locator("#toGuests").click();
  await phone.locator("#moment .quiet").click();
  const fields = phone.locator("#moment .prep :is(input:not([name=find]), textarea):visible");
  const words = ["Вера", "Гена", "Ты вкуснее любого пирога"];
  for (let i = 0; i < Math.min(words.length, await fields.count()); i++) await fields.nth(i).fill(words[i]!);
  await phone.evaluate(() => {
    (document.activeElement as HTMLElement).blur();
    document.querySelector("#moment .quiet")!.scrollIntoView({ block: "start" });
    scrollBy(0, -14);
  });
  await shoot("moment");
} finally {
  await browser.close();
  await rm(dir, { recursive: true });
}
