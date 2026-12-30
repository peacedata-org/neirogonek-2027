/** «На мандарины»: своя сумма и цена на кнопке. Готовые суммы работают и без скрипта, это обычная форма */
import { $, all } from "./dom.ts";

const own = $<HTMLInputElement>("own");
const mine = $<HTMLInputElement>("mine");
// На «Спасибо» формы нет
if (own) {
  const draw = () => {
    mine.value = own.value;
    own.required = mine.checked;
    const sum = Number(document.querySelector<HTMLInputElement>("[name=sum]:checked")?.value);
    $("total").textContent = sum ? `, ${sum} ₽` : "";
  };
  own.parentElement!.hidden = false;
  own.onfocus = own.oninput = () => {
    mine.checked = true;
    draw();
  };
  // Забытое в поле число не должно мешать оплатить готовую сумму
  for (const x of all(".pick input"))
    x.onchange = () => {
      own.value = "";
      draw();
    };
  // Вернулись со страницы оплаты: браузер помнит, что было выбрано
  addEventListener("pageshow", draw);
  draw();
}
