// Три быстрых касания одной подвески: различаются сила и призвуки, не высота.
// Низ даёт дерево, чуть разошедшиеся обертоны — две стеклянные стенки.
export const chimes = [
  ["spice", "Мандарин"],
  ["wood", "Корица"],
  ["glass", "Льдинки"],
];

export const gameSounds = [
  ["round", "Рубрика"],
  ["ask", "Вопрос"],
  ["answer", "Ответ"],
  ["win", "Очко"],
  ["miss", "Промах"],
  ["end", "Финал"],
];

export function chimeEffect(name, rate = 22050) {
  const ms = (t) => Math.round((t * rate) / 1000);
  // Длина, интервал трёх ударов, частота, дерево, стекло, средняя громкость.
  const preset = {
    spice: [425, 88, 835, 1, 0.75, 0.113],
    wood: [392, 82, 712, 1.35, 0.36, 0.113],
    glass: [361, 75, 997, 0.42, 1, 0.113],
    ok: [130, 0, 756, 1, 0.36, 0.047],
    round: [465, 0, 683, 1.12, 0.65, 0.092],
    ask: [230, 0, 601, 1.45, 0.22, 0.066],
    answer: [308, 0, 876, 0.84, 0.63, 0.085],
    miss: [255, 0, 478, 1.62, 0.06, 0.07],
    end: [715, 0, 784, 0.8, 0.72, 0.104],
  }[name];
  if (!preset) return new Float32Array(0);
  const [length, step, hz, wood, shine, rms] = preset;
  const out = new Float32Array(ms(length));
  function ring(at, f, weight, decay, rise) {
    const start = ms(at),
      end = Math.min(out.length - start, ms(6 * decay));
    const attack = ms(rise),
      loss = Math.exp(-1000 / (rate * decay));
    const speed = (f * 2 * Math.PI) / rate;
    for (let i = 0; i < end; i++) {
      out[start + i] += weight * Math.min(1, i / attack) * Math.sin(i * speed);
      weight *= loss;
    }
  }
  function tap(at, level, sustain, edge) {
    const f = hz * edge;
    ring(at, f * 0.5, level * 0.53 * wood, 25, 2.4);
    ring(at + 0.6, f * 0.76, level * 0.19 * wood, 10, 1.3);
    ring(at + 1, f, level * 0.66, sustain, 3.8);
    ring(at + 2, f * 1.005, level * 0.32, sustain * 0.78, 3.3);
    ring(at, f * 2.035, level * 0.28 * shine, sustain * 0.52, 1.7);
    ring(at + 1, f * 2.72, level * 0.28 * shine, 19, 1);
    ring(at + 1, f * 3.93, level * 0.16 * shine, 14, 1.5);
    // Вторая игрушка слегка задевает первую после удара.
    ring(at + 9, f * 1.493, level * 0.29 * shine, sustain * 0.66, 4);
    ring(at + 11, f * 2.987, level * 0.14 * shine, 24, 2);
  }
  // Один взмах бубенцов: разные стенки звенят с небольшой задержкой.
  function sleigh(at, level) {
    [1587, 2371, 1842, 3130, 2716, 1320, 3625].forEach((f, i) => {
      const start = at + i * 3;
      ring(start, f, level, 32 + 3 * i, 1.2);
      ring(start + 3, f * 1.013, level * 0.53, 21, 1);
      ring(start + 14, f * 1.92, level * 0.28, 12, 1);
    });
  }
  if (name === "round") {
    sleigh(0, 0.15);
    tap(26, 0.68, 31, 0.75);
    sleigh(123, 0.19);
    tap(154, 1, 62, 1);
  } else if (name === "ask") {
    tap(0, 0.92, 25, 1);
    tap(82, 0.54, 30, 1.19);
  } else if (name === "answer") {
    tap(0, 1, 52, 1);
    sleigh(19, 0.055);
    ring(34, hz * 1.5, 0.31, 57, 6);
  } else if (name === "miss") {
    // Два приглушённых касания, без насмешливой фанфары.
    tap(0, 0.85, 19, 1);
    tap(92, 0.69, 26, 0.76);
  } else if (name === "end") {
    // Один праздничный курант подходит и для ничьей.
    sleigh(0, 0.13);
    tap(4, 0.59, 38, 0.75);
    sleigh(145, 0.14);
    tap(151, 1, 85, 1);
    ring(153, hz * 0.5, 0.53, 121, 5);
    ring(154, hz * 0.751, 0.35, 96, 7);
    ring(155, hz * 1.25, 0.25, 110, 8);
    sleigh(298, 0.067);
  } else if (step) {
    tap(0, 0.84, 36, 1);
    tap(step, 0.63, 31, 0.994);
    tap(step * 2 + 9, 1, 55, 1.003);
  } else tap(0, 1, 28, 1);

  const early = ms(22),
    late = ms(37);
  let energy = 0;
  for (let i = out.length - 1; i >= 0; i--) {
    out[i] += (i >= early ? 0.092 * out[i - early] : 0) - (i >= late ? 0.054 * out[i - late] : 0);
    out[i] *= Math.min(1, (out.length - 1 - i) / ms(26));
    energy += out[i] * out[i];
  }
  const gain = rms / Math.sqrt(energy / out.length);
  for (let i = 0; i < out.length; i++) out[i] = 0.79 * Math.tanh((gain * out[i]) / 0.79);
  return out;
}
