/** Для проверки: сервер живёт в другом времени. bun --preload ./test/midnight-clock.ts, NOW_IS: миллисекунды на момент запуска.
 *  Запустили с каналом (ipc): { jump: мс } переводит часы вперёд на ходу, в ответ приходит новое время */
const real = Date.now;
let ahead = Number(process.env.NOW_IS) - real();
Date.now = () => real() + ahead;
// Без канала (так его берёт swap.e2e.ts) сдвиг один на всю жизнь сервера
if (process.send)
  process.on("message", (m: { jump?: number }) => {
    if (!m.jump) return;
    ahead += m.jump;
    process.send!({ now: Date.now() });
  });
export {};
