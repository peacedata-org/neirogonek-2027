/** Студия уже на экране, а страница ещё не ожила: слабый телевизор разбирает код и ждёт первого ответа сервера.
 *  ОК в эту секунду раньше пропадал. Запоминаем его здесь: этот файл маленький и приходит с guard.ts раньше остального */
let pressed = -Infinity;
/** TV Bro пускает звук пять секунд после нажатия. Опоздали: вечер начался бы немым, лучше пусть нажмут ещё раз */
const FRESH = 4000;

function keep(e: Event) {
  // TV Bro вместо ОК присылает щелчок. У остальных кнопок свои дела: набор кода и весь экран ответа не ждут
  const what = e.target instanceof Element && e.target.closest("button, a, #ways");
  if (e.type === "keydown" ? (e as KeyboardEvent).key === "Enter" : !what || what.id === "big")
    pressed = performance.now();
}
const KINDS = ["keydown", "click"];
// Лендинг, телефон и новая страница посреди вечера держат эфир в рамке, начинают его там по-своему
if (parent === window && document.getElementById("tv")) for (const x of KINDS) addEventListener(x, keep, true);

/** Сервер ответил, дальше нажатия слушает сама страница. true: ОК только что нажали */
export function eager() {
  for (const x of KINDS) removeEventListener(x, keep, true);
  const was = performance.now() - pressed < FRESH;
  pressed = -Infinity;
  return was;
}
