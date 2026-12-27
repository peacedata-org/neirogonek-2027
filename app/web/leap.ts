/** «Включить эфир» в Firefox на телефоне: открываем /m, не уходя со страницы.
 *  Firefox пускает звук только документу, которого уже коснулись, а переход создаёт новый, и эфир просил нажать ещё раз.
 *  Поэтому документ оставляем, а всё его содержимое меняем на /m. Рамки нет, дальше это обычная страница. */
import { watch } from "./beat.ts";
import { hangUp } from "./consent.ts";
import { guard } from "./guard.ts";
import { leave } from "./visit.ts";

let going = false;

/** Зовём внутри касания. false: браузер переносит разрешение сам или не даст его и так, нужен обычный переход.
 *  Узнаём по методу, который есть только у Firefox */
export function leap(): boolean {
  if (!("getAutoplayPolicy" in navigator)) return false;
  if (going) return true;
  going = true;
  history.pushState(null, "", "/m#play"); // внутри касания, иначе «Назад» пропустит главную
  fetch("/m")
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
    .then(swap)
    .catch(() => location.reload()); // адрес уже нужный: откроется как обычно, с кнопкой
  return true;
}

function swap(page: string) {
  // Главная прощается так же, как при настоящем уходе: её перестают считать открытой
  dispatchEvent(new Event("pagehide"));
  hangUp();
  leave();
  stop(); // что не докачалось, уже не нужно
  // Обработчики страницы снимет open(), а таймеры, снег и часы живут, пока жив документ
  for (let i = Number(setTimeout(() => {})); i > 0; i--) clearTimeout(i);
  for (let i = requestAnimationFrame(() => {}); i > 0; i--) cancelAnimationFrame(i);
  document.open();
  document.write(page);
  document.close();
  // Общие файлы второй раз не выполняются: своё слежение за ошибками они сами не вернут
  watch();
  guard();
}
