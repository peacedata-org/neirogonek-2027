/** «Мы едим»: огонь, Соня, снег и нолик шевелятся от одного таймера.
 *  Десяток CSS-анимаций шагал вразнобой, и телевизор собирал экран 58 раз в секунду. Здесь все слои сдвигаются разом. */
import { $, all } from "./dom.ts";

const TICK = 100;
/** Туда и обратно: 0, 1 и снова 0. way: секунд в одну сторону */
const swing = (t: number, way: number) => 1 - Math.abs(((t / way) % 2) - 1);
const mix = (a: number, b: number, x: number) => Math.round((a + (b - a) * x) * 1000) / 1000;

/** Язычок пламени: секунд в одну сторону, откуда и куда: ширина, высота, наклон */
type Shape = [wide: number, tall: number, lean: number];
const FLAMES: [way: number, from: Shape, to: Shape][] = [
  [0.9, [1, 0.86, -3], [0.94, 1.05, 3]],
  [0.7, [1, 1.05, 4], [1.05, 0.84, -3]],
  [0.55, [0.94, 1.05, 3], [1, 0.86, -3]],
];
/** Одна «z» живёт столько секунд, следующая вылетает через треть */
const SNORE = 5.4;

export function makeRest() {
  const one = (at: string) => document.querySelector<HTMLElement>(at)!;
  const [glow, body, head, logo] = [$("glow"), one("#cat .body"), one("#cat .head"), one("#logo svg")];
  const [flames, snores, flakes] = [[...all("#fire svg")], [...all("#cat b")], [...all("#snow i")]];
  let t = 0;
  function tick() {
    t += TICK / 1000;
    FLAMES.forEach(([way, a, b], i) => {
      const [wide, tall, lean] = a.map((x, k) => mix(x, b[k]!, swing(t, way)));
      flames[i]!.style.transform = `scale(${wide},${tall}) skewX(${lean}deg)`;
    });
    glow.style.opacity = String(mix(0.65, 1, swing(t, 1.7)));
    const breath = swing(t, 2.4);
    body.style.transform = `scale(${mix(1, 1.008, breath)},${mix(0.97, 1.03, breath)})`;
    head.style.transform = `translateY(${mix(0.12, -0.2, breath)}rem) rotate(${mix(0, -0.8, breath)}deg)`;
    snores.forEach((e, i) => {
      const x = ((t + SNORE - (i * SNORE) / 3) % SNORE) / SNORE;
      const up = Math.min(1, x / 0.7);
      e.style.opacity = String(x < 0.25 ? mix(0, 0.9, x / 0.25) : mix(0.9, 0, Math.min(1, (x - 0.25) / 0.45)));
      e.style.transform = `translate(${mix(0, 3.5, up)}rem,${mix(1.5, -6, up)}rem) scale(${mix(0.6, 1.3, up)})`;
    });
    flakes.forEach((e, i) => (e.style.transform = `translate3d(0,${mix(0, 28, (t / (i ? 32 : 16)) % 1)}rem,0)`));
    logo.style.transform = `scale(${mix(0.96, 1.04, swing(t, 1.9))})`;
  }
  let timer: ReturnType<typeof setInterval> | undefined;
  return (on: boolean) => {
    if (on === !!timer) return;
    clearInterval(timer);
    timer = on ? setInterval(tick, TICK) : undefined;
    if (on) tick();
  };
}
