/** «На мандарины»: ползунок сыплет мандарины в ящик, фраза растёт вместе с суммой. Без скрипта это обычная форма */
import { copy } from "./copy.ts";
import { $, all } from "./dom.ts";

const STEP = 2; // друг даёт по два рубля
const LEAST = 50;
const MOST = 5000; // край ползунка, вписать можно больше
const LIMIT = 15_000; // больше картой ЮMoney за раз не возьмёт
/** С какой суммы в ящике лежит столько мандаринов. Четырнадцать это полный ящик, дальше гора закрывает Аркадия */
const HEAP = [
  ...[LEAST, 80, 110, 150, 180, 220, 280, 350, 430, 520, 620, 740, 870, 1000],
  ...[1200, 1400, 1650, 1900, 2200, 2500, 2800, 3100, 3500, 3900, 4300, 4700, MOST],
];
const NAMES: [number, string][] = [
  [LEAST, "Мандарин"],
  [80, "Парочка"],
  [110, "На троих"],
  [150, "Почти кило"],
  [180, "Кило"],
  [350, "Авоська"],
  [620, "Ведро"],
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
/** Сколько мандаринов положено за сумму, столько и лежит */
const pour = (sum: number) => {
  const count = HEAP.filter((from) => sum >= from).length;
  for (const x of heap) x.classList.toggle("in", Number(x.dataset.n) < count);
};
// На «Спасибо» формы нет, а ящик полный
if (!range) pour(1000);
else {
  const own = $<HTMLInputElement>("own");
  const hero = document.querySelector(".hero")!;
  const track = range.parentElement!;
  let sum = 0;
  let touched = false;
  const touch = () => {
    touched = true;
    track.classList.remove("hint");
  };
  /** p: место на ползунке от 0 до 1. Шкала не ровная: у мелких сумм она подробная, иначе между мандарином
   *  и кило был бы один миллиметр */
  const place = (p: number) => {
    if (!range.matches(":active")) range.value = String(p * 1000);
    range.style.setProperty("--p", String(p));
  };
  const placeOf = (sum: number) => Math.min(1, Math.log(sum / LEAST) / Math.log(MOST / LEAST));
  const sumAt = (p: number) => LEAST * (MOST / LEAST) ** p;
  /** keep: гость ещё печатает, поле не трогаем */
  const set = (x: number, keep = false) => {
    touch();
    sum = even(x);
    place(placeOf(sum));
    if (!keep) own.value = String(sum);
    const name = NAMES.filter(([from]) => sum >= from).pop()![1];
    pour(sum);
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

  range.oninput = () => set(sumAt(Number(range.value) / 1000));
  // Взяли мандарин посреди подсказки: под пальцем его не двигаем. Отпустили, не сдвинув: встаёт на свою сумму
  range.onpointerdown = touch;
  range.onpointerup = range.onpointercancel = () => setTimeout(() => set(sum));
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
  addEventListener("pageshow", (e) => {
    const early = touched;
    set(Number(own.value) || 200);
    if (!early && !(e as PageTransitionEvent).persisted) hint();
  });
  set(Number(own.value) || 200);
  touched = false;

  /** Подсказка, что мандарин тянут: он сам отъезжает вправо и назад, а в ящик сыплется ещё. Сумма при этом
   *  прежняя. Тронули что угодно: подсказка кончилась */
  const hint = () => {
    const from = placeOf(sum);
    if (from > 0.7) return; // правее ехать некуда
    touched = false;
    track.classList.add("hint");
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const [WAIT, GO, TIMES] = [900, 1900, 5];
    let start = 0;
    const tick = (now: number) => {
      if (touched) return;
      start ||= now;
      const t = now - start;
      const part = Math.max(0, (t % (WAIT + GO)) - WAIT) / GO;
      const over = t > (WAIT + GO) * TIMES;
      const p = over ? from : from + 0.22 * Math.sin(Math.PI * part) ** 2;
      place(p);
      pour(sumAt(p) + 0.01);
      if (!over) requestAnimationFrame(tick);
    };
    // На маленьком телефоне ползунок ниже экрана: ждём, пока до него долистают
    const seen = new IntersectionObserver((list) => {
      if (!list.some((x) => x.isIntersecting)) return;
      seen.disconnect();
      requestAnimationFrame(tick);
    });
    seen.observe(range);
  };
}

const coins = $<HTMLDetailsElement>("coins");
if (coins) {
  const tiles = coins.querySelectorAll<HTMLInputElement>(".nets input");
  const show = () => {
    for (const tile of tiles) coins.querySelector<HTMLElement>(`[data-net=${tile.value}]`)!.hidden = !tile.checked;
  };
  for (const tile of tiles) tile.onchange = show;
  addEventListener("pageshow", show); // после «Назад» браузер помнит выбранную сеть
  show();
  // Плитки открываются ниже края окна: подъезжаем к ним
  coins.addEventListener("toggle", () => {
    if (coins.open) coins.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
  coins.ontoggle = async () => {
    coins.ontoggle = null;
    const { default: qrcode } = await import("qrcode-generator");
    for (const x of coins.querySelectorAll("section")) {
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
