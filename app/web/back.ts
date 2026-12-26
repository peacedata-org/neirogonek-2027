/** «Назад» на телефоне закрывала пульт одним случайным движением, а открывать его снова это идти к телевизору за кодом.
 *  Держим в истории одну свою ступеньку. Сошли с неё: пульт закрывает верхний слой или вкладку и сам встаёт обратно.
 *  Закрывать нечего: просим нажать ещё раз, и второе «Назад» уходит по-настоящему. */

/** Главная и эфир на телефоне бывают одним документом (leap.ts), и по истории между ними браузер ходит, ничего не загружая.
 *  Адрес сменился, а страница нет: открываем ту, что в адресе */
export function keepPath() {
  const mine = location.pathname;
  addEventListener("popstate", (e) => {
    if (location.pathname === mine) return;
    e.stopImmediatePropagation();
    location.reload();
  });
}

/** Сколько ждём второго нажатия */
const AGAIN = 3000;

/** close: закрыть верхнее, что открыто. false: гость уже на главном экране */
export function holdBack(close: () => boolean, text: string) {
  const note = document.createElement("p");
  note.id = "leave";
  note.role = "status";
  document.body.append(note);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const kept = () => !!history.state?.guard;
  let on = kept();
  function calm() {
    clearTimeout(timer);
    note.textContent = "";
  }
  /** Ступеньку браузер засчитывает, только если её поставили внутри нажатия: до первого касания «Назад» просто уходит.
   *  Вернуться на готовую через forward() можно и без касания */
  function step(e: Event) {
    if (!e.isTrusted) return; // нажал сам пульт, а не палец
    calm();
    if (kept() || navigator.userActivation?.isActive === false) return;
    history.pushState({ ...history.state, guard: true }, "");
    on = true;
  }
  for (const e of ["pointerup", "click"]) addEventListener(e, step, true);
  addEventListener("popstate", () => {
    const was = on;
    on = kept();
    if (on) return calm(); // вернулись на ступеньку: сами или кнопкой «Вперёд»
    if (!was) return;
    if (close()) return history.forward();
    note.textContent = text;
    timer = setTimeout(() => {
      calm();
      history.forward();
    }, AGAIN);
  });
}
