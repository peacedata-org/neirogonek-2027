/** Для проверки: сервер живёт в другом времени. bun --preload ./test/midnight-clock.ts, NOW_IS: миллисекунды на момент запуска */
const real = Date.now;
const ahead = Number(process.env.NOW_IS) - real();
Date.now = () => real() + ahead;
export {};
