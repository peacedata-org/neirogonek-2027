/** Обработчики, которые страница эфира вешает на окно и документ. Уходя из эфира (swap.ts), она снимает их разом:
 *  окно остаётся жить, и забытый обработчик держал бы в памяти всю прежнюю страницу */
const pins: (() => void)[] = [];
export function pin<E extends Event>(target: EventTarget, type: string, work: (e: E) => void, capture = false) {
  target.addEventListener(type, work as EventListener, capture);
  pins.push(() => target.removeEventListener(type, work as EventListener, capture));
}
export function unpin() {
  for (const off of pins) off();
  pins.length = 0;
}
