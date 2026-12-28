/** Пульт: сообщение в СМС-чат. Ответ модератора остаётся под полем, отклонённый текст можно поправить. */
import { save, stored } from "./storage.ts";
import type { FromServer, ToServer } from "../shared.ts";
import { $ } from "./dom.ts";

type Letter = Extract<ToServer, { sms: unknown }>["sms"];
type Answer = Extract<FromServer, { type: "sent" }>;
/** Связь моргнула, и ответа уже не будет */
const PATIENCE = 20_000;

export function mountTexting(send: (sms: Letter) => boolean) {
  const form = $<HTMLFormElement>("sms");
  const name = form.elements.namedItem("name") as HTMLInputElement;
  const text = form.elements.namedItem("text") as HTMLTextAreaElement;
  const go = form.querySelector("button")!;
  const left = form.querySelector("output")!;
  let waiting: ReturnType<typeof setTimeout> | undefined;

  const say = (title: string, why = "", mood = "") => {
    const line = document.createElement("b");
    line.textContent = title;
    $("sent").className = mood;
    $("sent").replaceChildren(...(title ? [line] : []), ...(why ? [why] : []));
  };
  const count = () => {
    left.textContent = `${text.value.length} из ${text.maxLength}`;
    go.disabled = !!waiting || !text.value.trim();
  };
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
    if (waiting || !text.value.trim()) return;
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

  return ({ ok, say: words, refused }: Answer) => {
    if (ok) text.value = "";
    free();
    if (ok) say("Сообщение принято!", words, "yes");
    else if (refused) say("Сообщение не прошло модерацию", `Причина: ${words}`, "no");
    else say(words, "", "no");
    $("sent").scrollIntoView({ block: "nearest" }); // на низком экране ответ прятался под вкладками
  };
}
