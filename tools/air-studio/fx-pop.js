// Один короткий щелчок кнопки: упругий корпус и более быстрый отклик защёлки.
export function popEffect(name, rate = 22050) {
  if (name === "sms") return sms(rate);
  if (name !== "click") return new Float32Array(0);
  const out = new Float32Array(Math.round(rate * 0.028));
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const phase = 2 * Math.PI * t;
    const body = Math.sin(phase * 387) + 0.64 * Math.sin(phase * 618);
    const latch = Math.sin(phase * 1421) + 0.47 * Math.sin(phase * 2085);
    const attack = 1 - Math.exp(-t * 2700);
    out[i] = attack * (0.117 * body * Math.exp(-t * 247) + 0.095 * latch * Math.exp(-t * 575));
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
