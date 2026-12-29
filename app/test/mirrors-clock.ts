/** Для проверки: сервер осматривает зеркала раз в секунду, а не в пять. bun --preload ./test/mirrors-clock.ts
 *  Сколько нужно удач и отказов, не меняется: торопим один только таймер turn из server/mirrors.ts */
const real = globalThis.setTimeout;
let turns = 0;
const quick = (fn: (...x: unknown[]) => void, ms?: number, ...rest: unknown[]) => {
  const ours = ms === 5000 && fn.name === "turn";
  if (ours) turns++;
  return real(fn, ours ? 1000 : ms, ...rest);
};
globalThis.setTimeout = Object.assign(quick, real) as unknown as typeof setTimeout;
// Функцию или срок поменяли, и ускорение пропало бы молча
real(() => {
  if (!turns) console.error("ВНИМАНИЕ: mirrors-clock.ts не нашёл таймер turn на 5000 мс, осмотры зеркал идут не спеша");
}, 10_000).unref();
export {};
