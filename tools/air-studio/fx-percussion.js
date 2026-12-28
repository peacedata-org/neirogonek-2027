// Малая дробь и короткая хлопушка для доски ответов. Миллисекунды до сильной доли.
export const answerCues = [
  ["drum", "Дробь", 260],
  ["slap", "Хлопок", 0],
  ["brass", "Та-дам", 155],
];

export function percussion(roll, rate) {
  const ms = (n) => Math.round((n * rate) / 1000);
  const out = new Float32Array(ms(roll ? 645 : 305));
  const tau = 2 * Math.PI;
  let seed = 1987;
  function noise() {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0;
    return seed / 2147483648;
  }
  // Небольшой провал высоты после удара палочки. У обода своя частота.
  function skin(at, hz, weight, decay, drop) {
    const start = ms(at),
      n = Math.min(ms(6 * decay), out.length - start);
    const fall = Math.exp(-1 / ms(12)),
      loss = Math.exp(-1 / ms(decay));
    let phase = 0;
    for (let i = 0; i < n; i++) {
      phase += (tau * (hz + drop)) / rate;
      out[start + i] += weight * Math.min(1, i / ms(0.9)) * Math.sin(phase);
      weight *= loss;
      drop *= fall;
    }
  }
  // Отдельно — пружины под мембраной и короткий треск в момент контакта.
  function crack(at, hz, q, weight, decay) {
    const start = ms(at),
      n = Math.min(ms(6 * decay), out.length - start);
    const w = (tau * hz) / rate,
      alpha = Math.sin(w) / (2 * q);
    const a = (2 * Math.cos(w)) / (1 + alpha),
      b = (1 - alpha) / (1 + alpha);
    const loss = Math.exp(-1 / ms(decay));
    let y1 = 0,
      y2 = 0,
      x1 = 0,
      x2 = 0;
    for (let i = 0; i < n; i++) {
      const x = noise(),
        y = a * y1 - b * y2 + ((x - x2) * alpha) / (1 + alpha);
      out[start + i] += y * weight * Math.min(1, i / ms(0.65));
      y2 = y1;
      y1 = y;
      x2 = x1;
      x1 = x;
      weight *= loss;
    }
  }

  if (roll) {
    // Разные руки, чуть разная сила и место удара. Короткая пауза перед акцентом.
    [0, 37, 71, 103, 134, 161, 193, 252, 260].forEach((at, i) => {
      const power = [0.28, 0.19, 0.32, 0.29, 0.43, 0.35, 0.54, 0.34, 1][i];
      const f = 184 + 4 * (i % 2) + 2 * i;
      skin(at, f, power * 0.68, 34, 38);
      skin(at, f * 1.68, power * 0.32, 24, 19);
      crack(at, 1640, 0.72, power * 1.1, 16);
      crack(at + 1, 4100, 0.6, power * 0.93, i === 8 ? 56 : 25);
    });
    skin(260, 82, 0.97, 52, 140);
    crack(263, 6350, 1.1, 0.52, 72);
  } else {
    // Деревянная хлопушка, плотная середина даже на динамике телефона.
    skin(0, 142, 1, 32, 180);
    skin(1, 389, 0.43, 17, 81);
    skin(1, 634, 0.3, 10, 4);
    crack(0, 2260, 0.94, 1.25, 7);
    for (const [at, level] of [
      [3, 0.68],
      [10, 0.94],
      [16, 0.56],
      [22, 0.74],
    ]) {
      crack(at, 940 + at * 13, 1.13, level * 1.65, 17);
      crack(at, 3100, 0.6, level, 11);
    }
    crack(24, 1550, 0.86, 0.74, 39);
  }
  const room = [
    [ms(23), 0.18],
    [ms(39), 0.12],
    [ms(67), 0.08],
    [ms(94), 0.05],
  ];
  let sum = 0;
  for (let i = out.length - 1; i >= 0; i--) {
    for (const [d, g] of room) if (i >= d) out[i] += out[i - d] * g;
    out[i] *= Math.min(1, (out.length - 1 - i) / ms(22));
    sum += out[i] * out[i];
  }
  const gain = 0.136 / Math.sqrt(sum / out.length);
  for (let i = 0; i < out.length; i++) out[i] = 0.86 * Math.tanh(gain * out[i]);
  return out;
}
