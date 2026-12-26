/** «Я здесь»: пока лендинг открыт и виден, раз в 45 секунд говорим об этом серверу, и хозяин видит, сколько людей на сайте.
 *  Номер случайный и живёт, пока открыта страница: в браузере не сохраняем. Ответа не ждём */
import { robot, touch } from "./tag.ts";

const EVERY = 45_000;

/** me: номер на это открытие страницы. room: комната пробы. Пойдёт проба, сервер посчитает её экран, а не нас ещё раз */
export function here(me: string, room: string) {
  if (robot || top !== self) return;
  let timer: ReturnType<typeof setInterval> | undefined;
  const say = (gone: boolean) => {
    try {
      navigator.sendBeacon("/beat?here", JSON.stringify({ reading: me, room, touch, gone }));
    } catch {
      // не ушло и ладно
    }
  };
  /** Со страницы ушли: что бы браузер ни сообщил напоследок, молчим, пока её не вернут */
  let away = false;
  const come = () => {
    if (away || timer || document.hidden) return;
    say(false);
    timer = setInterval(() => say(false), EVERY);
  };
  const leave = () => {
    if (!timer) return;
    clearInterval(timer);
    timer = undefined;
    say(true);
  };
  document.addEventListener("visibilitychange", () => (document.hidden ? leave() : come()));
  addEventListener("pagehide", () => {
    away = true;
    leave();
  });
  // «Назад» в браузере возвращает страницу, не загружая её заново
  addEventListener("pageshow", () => {
    away = false;
    come();
  });
  come();
}
