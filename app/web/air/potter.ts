/** На всех трёх шагах оставляем вопрос и номера на месте. Сохраняем исходный
 * textContent с переносами, чтобы при изменении счёта не перестраивать строки. */
export function potterQuestion(ask: HTMLElement, text: string) {
  if (ask.textContent === text && ask.firstElementChild) return;
  const [title, ...lines] = text.split("\n");
  const question = document.createElement("b");
  question.textContent = title!;
  ask.textContent = "";
  ask.append(question);
  ask.classList.toggle("choices", lines.length === 3);
  for (const line of lines) {
    const row = document.createElement("span");
    if (lines.length === 3) {
      const number = document.createElement("i");
      number.textContent = line.slice(0, 2);
      row.append(number, line.slice(2));
    } else row.textContent = line;
    ask.append("\n", row);
  }
}
