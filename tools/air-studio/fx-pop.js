// Короткие эфирные отбивки. У каждой свой жест высоты, а у всех четырёх —
// одинаковый упругий низ и короткое цифровое отражение после остановки.
export function popEffect(name, rate = 22050) {
  const ms = (n) => Math.round((n * rate) / 1000);
  const duration = { title: 535, sms: 355, stamp: 540, ride: 725 }[name];
  if (!duration) return new Float32Array(0);
  const out = new Float32Array(ms(duration));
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

  if (name === "title") {
    // Переключение канала: короткий подхват, разворот скретча и удар
    // в момент, когда плашка пролетает точку остановки (64% от 420 мс).
    sweep(
      0,
      83,
      0.52,
      (t) => 630 - 492 * t,
      swell,
      (t) => 1.7 - t,
      1.52,
    );
    sweep(
      54,
      211,
      0.62,
      (t) => 128 + 425 * sin(Math.PI * 0.86 * t) ** 3,
      (t) => swell(t) * (0.85 + 0.15 * sin(tau * 4 * t)),
      (t) => 1.4 + 0.98 * sin(tau * t),
      2.02,
    );
    sweep(
      188,
      83,
      0.54,
      (t) => 1150 - 940 * t,
      swell,
      (t) => 0.9 * (1 - t),
      1.03,
    );
    punch(265, 119, 1.42);
    sweep(
      269,
      193,
      0.87,
      (t) => 332 + 139 * exp(-13 * t) - 64 * exp(-6 * t) * sin(11 * t),
      snap,
      (t) => 1.22 * exp(-6 * t),
      2.7,
    );
  } else if (name === "sms") {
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
  } else if (name === "stamp") {
    // Короткое цифровое заикание, всасывание и плотная печать в кадр.
    for (const start of [82, 119, 150])
      sweep(
        start,
        32,
        0.51,
        (t) => 548 - 222 * t,
        swell,
        (t) => 1.35 - t,
        1.43,
      );
    sweep(
      161,
      160,
      0.67,
      (t) => 90 + 340 * t * t,
      (t) => t * t,
      (t) => 0.5 + 1.6 * t,
      1.49,
    );
    punch(318, 93, 1.65);
    sweep(
      318,
      171,
      0.94,
      (t) => 168 + 226 * exp(-16 * t),
      snap,
      (t) => 1.97 * exp(-4 * t),
      3.14,
    );
    sweep(
      368,
      92,
      0.46,
      (t) => 420 - 240 * t,
      snap,
      (t) => 1.2 - t,
      2.1,
    );
  } else {
    // Синтетический разгон с переключением передачи и короткий визг тормозов.
    for (const detune of [0.991, 1.011]) {
      sweep(
        90,
        421,
        0.4,
        (t) => detune * (82 + 202 * t + 55 * sin(11 * t - 1) * t),
        (t) => Math.min(1, t * 5) * (1 - 0.52 * exp(-((t - 0.53) ** 2) * 1300)),
        (t) => 1.1 + 1.8 * t,
        1.997,
      );
    }
    sweep(
      344,
      170,
      0.43,
      (t) => 695 + 215 * sin(t * Math.PI) - 124 * t + 11 * sin(60 * t),
      swell,
      (t) => 0.7 * (1 - t),
      1.46,
    );
    punch(508, 112, 1.4);
    sweep(
      509,
      168,
      0.8,
      (t) => 200 + 110 * exp(-4 * t) * sin(14 * t + 1),
      snap,
      (t) => 1.4 * exp(-5 * t),
      2.33,
    );
  }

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
