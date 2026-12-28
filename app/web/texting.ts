/** Пульт: сообщение в СМС-чат. Ответ модератора остаётся под полем, отклонённый текст можно поправить. */
import { save, stored } from "./storage.ts";
import { type FromServer, SMS_PAUSE, type ToServer } from "../shared.ts";
import { $ } from "./dom.ts";

type Letter = Extract<ToServer, { sms: unknown }>["sms"];
type Answer = Extract<FromServer, { type: "sent" }>;
/** Связь моргнула, и ответа уже не будет */
const PATIENCE = 20_000;
/** Остаток паузы приходит с каждым состоянием и гуляет вместе со связью. На столько мс круг не поправляем */
const CLOSE = 700;

export function mountTexting(send: (sms: Letter) => boolean) {
  const form = $<HTMLFormElement>("sms");
  const name = form.elements.namedItem("name") as HTMLInputElement;
  const text = form.elements.namedItem("text") as HTMLTextAreaElement;
  const go = form.querySelector("button")!;
  const left = form.querySelector("output")!;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  /** До какого мига вечер молчит после своего сообщения, по часам страницы, и когда нарисовали круг */
  let till = 0;
  let drawn = 0;
  let opening: ReturnType<typeof setTimeout> | undefined;
  const pause = () => Math.max(0, till - performance.now());

  const say = (title: string, why = "", mood = "") => {
    const line = document.createElement("b");
    line.textContent = title;
    $("sent").className = mood;
    $("sent").replaceChildren(...(title ? [line] : []), ...(why ? [why] : []));
  };
  const count = () => {
    left.textContent = `${text.value.length} из ${text.maxLength}`;
    go.disabled = !!waiting || pause() > 0 || !text.value.trim();
  };
  /** Круг на кнопке: с того места, где пауза сейчас. Крутит его CSS, здесь только начало и конец */
  const draw = () => {
    clearTimeout(opening);
    go.querySelector(".radar")?.remove();
    const ms = Math.ceil(pause());
    go.classList.toggle("rest", ms > 0);
    if (ms) {
      const radar = document.createElement("i");
      radar.className = "radar";
      radar.innerHTML = "<i></i><i></i>";
      radar.style.setProperty("--turn", `${SMS_PAUSE}ms`);
      radar.style.setProperty("--went", `${ms - SMS_PAUSE}ms`);
      go.append(radar);
      go.setAttribute("aria-label", "Отправить: пауза после прошлого сообщения");
      opening = setTimeout(draw, ms);
    } else go.removeAttribute("aria-label");
    drawn = performance.now();
    count();
  };
  // Вкладку открыли посреди паузы: у спрятанного CSS начинает круг заново. Вторая половина трогается сама, её не слушаем
  go.addEventListener("animationstart", (e) => {
    if ((e.target as Element).matches(".radar i:first-child") && performance.now() - drawn > CLOSE) draw();
  });
  const free = () => {
    clearTimeout(waiting);
    waiting = undefined;
    count();
  };

  name.defaultValue = stored("sms-name") ?? ""; // подставили сами: это не набранный текст, см. renew в remote.ts
  text.oninput = count;
  // Перенос строки в чате не нужен, Enter отправляет
  text.onkeydown = (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    if (!go.disabled) go.click(); // requestSubmit нет до iOS 16
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (waiting || pause() || !text.value.trim()) return;
    save("sms-name", name.value.trim());
    if (!send({ name: name.value, text: text.value })) return;
    say("Модератор читает…");
    waiting = setTimeout(() => {
      free();
      say("Не дождались ответа", "Проверьте связь и отправьте ещё раз", "no");
    }, PATIENCE);
    count();
  };
  count();

  return {
    answer({ ok, say: words, refused, retort }: Answer) {
      if (ok) text.value = "";
      free();
      if (ok) say("Сообщение принято!", words, "yes");
      else if (refused) say("Сообщение не прошло модерацию", `Причина: ${words}`, "no");
      else say(words, "", retort ? "no retort" : "no");
      $("sent").scrollIntoView({ block: "nearest" }); // на низком экране ответ прятался под вкладками
    },
    /** Сколько ещё молчать, по словам сервера. Пауза та же: круг не дёргаем */
    rest(ms = 0) {
      const now = pause();
      if (ms === now || (now && Math.abs(ms - now) < CLOSE)) return;
      till = performance.now() + ms;
      draw();
    },
  };
}
