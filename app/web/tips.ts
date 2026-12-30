/** «На мандарины»: своя сумма и цена на кнопке. Готовые суммы работают и без скрипта, это обычная форма */
import { $, all } from "./dom.ts";

const own = $<HTMLInputElement>("own");
const mine = $<HTMLInputElement>("mine");
// На «Спасибо» формы нет
if (own) {
  /** Своя сумма выбрана, только когда её вписали: пройти мимо поля клавишей Tab можно, и готовая останется.
   *  Пока не вписали, переключатель выключен, иначе стрелки попадали бы на пустой */
  const draw = () => {
    if (own.value) {
      mine.disabled = false;
      mine.checked = true;
    }
    mine.disabled = !mine.checked;
    mine.value = own.value;
    own.required = mine.checked;
    const sum = Number(document.querySelector<HTMLInputElement>("[name=sum]:checked")?.value);
    $("total").innerHTML = sum ? `${sum} <b>₽</b>` : "";
  };
  own.parentElement!.hidden = false;
  own.oninput = draw;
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
