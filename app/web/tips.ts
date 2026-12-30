/** «На мандарины»: ползунок сыплет мандарины в ящик, фраза растёт вместе с суммой. Без скрипта это обычная форма */
import { copy } from "./copy.ts";
import { $, all } from "./dom.ts";

const STEP = 2; // друг даёт по два рубля
const LEAST = 10;
const MOST = 5000; // край ползунка, вписать можно больше
const LIMIT = 15_000; // больше картой ЮMoney за раз не возьмёт
/** С какой суммы в ящике лежит столько мандаринов. Четырнадцать это полный ящик, дальше гора закрывает Аркадия */
const HEAP = [
  ...[LEAST, 60, 100, 140, 180, 220, 280, 350, 430, 520, 620, 740, 870, 1000],
  ...[1200, 1400, 1650, 1900, 2200, 2500, 2800, 3100, 3500, 3900, 4300, 4700, MOST],
];
const NAMES: [number, string][] = [
  [LEAST, "Мандарин"],
  [60, "Парочка"],
  [100, "На троих"],
  [140, "Почти кило"],
  [180, "Кило"],
  [350, "Авоська"],
  [620, "Полящика"],
  [1000, "Ящик"],
  [1400, "Ящик с горкой"],
  [2500, "Багажник"],
  [3900, "Вагон"],
  [MOST, "Аркадий, вы там?"],
];

const even = (x: number) => Math.min(LIMIT, Math.max(LEAST, Math.round(x / STEP) * STEP));
const saying = (sum: number) => {
  const n = sum / STEP;
  const one = n % 10 === 1 && n % 100 !== 11;
  const count = n === 100 ? "сто" : n;
  return `Не имей ${count} ${one ? "рубля" : "рублей"}, а имей ${count} ${one ? "друга" : "друзей"}! Каждый даст по 2 рубля, будет ${sum} у меня!`;
};

const range = $<HTMLInputElement>("range");
const heap = all(".box i");
const pour = (count: number) => {
  for (const x of heap) x.classList.toggle("in", Number(x.dataset.n) < count);
};
// На «Спасибо» формы нет, а ящик полный
if (!range) pour(14);
else {
  const own = $<HTMLInputElement>("own");
  const hero = document.querySelector(".hero")!;
  let sum = 0;
  /** keep: гость ещё печатает, поле не трогаем */
  const set = (x: number, keep = false) => {
    sum = even(x);
    // Шкала не ровная: у мелких сумм она подробная, иначе между мандарином и кило был бы один миллиметр
    const p = Math.min(1, Math.log(sum / LEAST) / Math.log(MOST / LEAST));
    if (!range.matches(":active")) range.value = String(p * 1000);
    range.style.setProperty("--p", String(p));
    if (!keep) own.value = String(sum);
    const name = NAMES.filter(([from]) => sum >= from).pop()![1];
    pour(HEAP.filter((from) => sum >= from).length);
    hero.classList.toggle("wow", sum >= 1000);
    $("name").textContent = name;
    $("saying").textContent = saying(sum);
    $("total").innerHTML = `${sum} <b>₽</b>`;
    range.setAttribute("aria-valuetext", `${name}, ${sum} ₽`);
  };

  // Без скрипта сумму шлёт сам ползунок, дальше её шлёт точное поле
  range.removeAttribute("name");
  range.min = "0";
  range.max = "1000";
  range.step = "any";
  own.name = "sum";
  own.closest<HTMLElement>(".exact")!.hidden = false;

  range.oninput = () => set(LEAST * (MOST / LEAST) ** (Number(range.value) / 1000));
  range.onkeydown = (e) => {
    const by = { ArrowRight: 2, ArrowUp: 2, ArrowLeft: -2, ArrowDown: -2, PageUp: 100, PageDown: -100 }[e.key];
    if (!by) return;
    e.preventDefault();
    set(sum + by);
  };
  own.oninput = () => {
    if (Number(own.value) >= LEAST) set(Number(own.value), true);
  };
  // Нечётное, мелкое и пустое поправляем сами: ругань браузера тут ни к чему
  own.onchange = () => set(own.value ? Number(own.value) : sum);

  for (const [id, by] of [
    ["less", -STEP],
    ["more", STEP],
  ] as const) {
    const b = $(id);
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Держат кнопку: сумма бежит, всё быстрее
    const run = (wait: number) => {
      set(sum + by);
      timer = setTimeout(run, wait, Math.max(25, wait * 0.93));
    };
    const stop = () => clearTimeout(timer);
    b.onclick = () => set(sum + by);
    b.onpointerdown = () => {
      stop();
      timer = setTimeout(run, 400, 120);
    };
    b.onpointerup = b.onpointerleave = b.onpointercancel = stop;
    b.oncontextmenu = (e) => e.preventDefault(); // долгое нажатие на телефоне
  }
  // Вернулись со страницы оплаты: браузер помнит сумму
  addEventListener("pageshow", () => set(Number(own.value) || 200));
  set(Number(own.value) || 200);
}

const coins = $<HTMLDetailsElement>("coins");
if (coins) {
  coins.ontoggle = async () => {
    coins.ontoggle = null;
    const { default: qrcode } = await import("qrcode-generator");
    for (const x of coins.querySelectorAll("li")) {
      const code = qrcode(0, "M");
      code.addData(x.querySelector("code")!.textContent!);
      code.make();
      x.querySelector(".qr")!.innerHTML = code.createSvgTag({ scalable: true, margin: 12 });
    }
  };
  for (const b of coins.querySelectorAll("button"))
    b.onclick = async () => {
      const code = b.parentElement!.querySelector("code")!;
      if (await copy(code.textContent!)) b.textContent = "Скопировано";
      else getSelection()?.selectAllChildren(code);
    };
}
