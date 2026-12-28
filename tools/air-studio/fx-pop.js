// У передачи один короткий жест на остановке рисунка. До него — тишина:
// fx-actions.js начинает звук вместе с анимацией и учитывает её смещение.
export function popEffect(name, rate = 22050) {
  if (name === "sms") return sms(rate);
  const ms = (n) => Math.round((n * rate) / 1000);
  const duration = { land: 433, stamp: 376, ride: 578 }[name];
  if (!duration) return new Float32Array(0);
  const out = new Float32Array(ms(duration));

  // Приглушённое касание: мягкая атака, два быстро затухающих призвука.
  function tap(at, length, hz, level) {
    const start = ms(at);
    const n = ms(length);
    const step = (2 * Math.PI * hz) / rate;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const phase = i * step;
      const envelope = Math.sin(Math.PI * 0.5 * Math.min(1, t * 9)) ** 2 * (1 - t) ** 4;
      const body = Math.sin(phase);
      const touch = 0.36 * Math.sin(phase * 2.64) + 0.17 * Math.sin(phase * 4.13);
      out[start + i] += level * envelope * (body + (1 - t) ** 3 * touch);
    }
  }

  if (name === "land") {
    // Лёгкий отскок плашки на 65% от 540 мс.
    tap(342, 90, 478, 0.22);
    tap(394, 38, 521, 0.055);
  } else if (name === "stamp") {
    // Сухая кнопка камеры или штампа.
    tap(302, 73, 614, 0.19);
  } else {
    // Два колеса мягко касаются пола.
    tap(451, 61, 425, 0.095);
    tap(503, 74, 440, 0.2);
  }
  return out;
}

function sms(rate) {
  const ms = (n) => Math.round((n * rate) / 1000);
  const out = new Float32Array(ms(355));
  const tau = Math.PI * 2;
  const { sin, exp } = Math;

  // Контур скорости задаёт высоту. Второй, нелинейный осциллятор
  // даёт характерный переход от открытого «ва» к округлому «у».
  function sweep(at, length, level, hz, env, depth, ratio = 2) {
    const start = ms(at),
      n = ms(length);
    let p = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      p += (tau * hz(t)) / rate;
      const body = sin(p + depth(t) * sin(p * ratio));
      const edge = sin(p * 2.013 + 0.42 * sin(p * 3));
      const gate = Math.min(1, i / ms(2), (n - 1 - i) / ms(7));
      out[start + i] += level * gate * env(t) * (0.79 * body + 0.21 * edge);
    }
  }
  const swell = (t) => sin(Math.PI * t);
  const snap = (t) => exp(-4.3 * t);
  function punch(at, base, strength) {
    sweep(
      at,
      164,
      strength,
      (t) => base + 310 * exp(-19 * t) + 68 * exp(-5 * t),
      snap,
      (t) => 0.5 + 1.6 * exp(-10 * t),
      1.01,
    );
    sweep(
      at,
      60,
      strength * 0.46,
      (t) => 240 + 920 * exp(-7 * t),
      snap,
      (t) => 1.3 * (1 - t),
      1.47,
    );
  }

  // Надувается и пружинит, как пузырь SMS-чата.
  sweep(
    0,
    156,
    0.67,
    (t) => 260 + 585 * t * t,
    swell,
    (t) => 0.8 * (1 - t),
    2.02,
  );
  sweep(
    108,
    96,
    0.37,
    (t) => 443 + 218 * t,
    swell,
    (t) => 0.62 * t,
    1.53,
  );
  punch(196, 193, 0.86);
  sweep(
    196,
    134,
    1,
    (t) => 685 + 144 * exp(-6 * t) * sin(15 * t),
    snap,
    (t) => 0.45 * (1 - t),
    2.91,
  );

  // Два очень коротких отражения без фонового шлейфа.
  const a = ms(34),
    b = ms(58);
  let energy = 0;
  for (let i = out.length - 1; i >= 0; i--) {
    out[i] =
      (out[i] + (i >= a ? 0.19 * out[i - a] : 0) - (i >= b ? 0.085 * out[i - b] : 0)) *
      Math.min(1, (out.length - 1 - i) / ms(15));
    energy += out[i] * out[i];
  }
  const gain = 0.15 / Math.sqrt(energy / out.length);
  for (let i = 0; i < out.length; i++) out[i] = 0.81 * Math.tanh((gain * out[i]) / 0.81);
  return out;
}
