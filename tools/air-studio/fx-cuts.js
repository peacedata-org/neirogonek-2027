// Перебивки студии. Время в мс; стык и длительность соответствуют двум фазам cuts.js.
export function cutEffect(name, rate = 22050) {
  const fast = name === "spark";
  const cut = fast ? 245 : 345;
  const out = new Float32Array(Math.floor((rate * (fast ? 580 : 825)) / 1000));
  const step = (2 * Math.PI) / rate;
  const { sin, exp } = Math;

  // Плавная огибающая вокруг максимума. Частота со знаком: при перемотке
  // разворачивается вся волна, включая модулятор и вторую гармонику.
  function sweep(start, crest, end, gain, speed, ratio, depth) {
    let phase = 0;
    const last = Math.min(out.length, Math.ceil((end * rate) / 1000));
    for (let i = Math.ceil((start * rate) / 1000); i < last; i++) {
      const t = (i * 1000) / rate;
      const x = (t - start) / (end - start);
      const a = t < crest ? (t - start) / (crest - start) : (end - t) / (end - crest);
      const amp = a * a * (3 - 2 * a);
      phase += step * speed(x);
      const fm = depth * (0.25 + 0.75 * amp) * sin(phase * ratio);
      out[i] += gain * amp * (sin(phase + fm) + 0.3 * sin(2 * phase - fm));
    }
  }

  if (name === "orbit") {
    // Скруглённый разгон и вираж вниз. Второй луч догоняет первый у стыка.
    sweep(0, 211, cut, 0.59, (x) => 124 + 355 * sin(2.84 * x) ** 3, 1.59, 1.2);
    sweep(76, 254, cut, 0.31, (x) => 225 + 560 * sin(2.72 * x) ** 2, 0.51, 0.78);
    sweep(425, 515, 810, 0.37, (x) => 185 + 545 * (1 - exp(-5 * x)) - 290 * x, 1.4, 0.88);
  } else if (name === "cassette") {
    // Вверх-вниз одним движением, торможение до нуля, пауза и отмотка.
    sweep(0, 102, 194, 0.58, (x) => 610 * sin(4.4 * x + 0.52), 1.65, 1.48);
    sweep(143, 191, 320, 0.59, (x) => -664 * (1 - x) ** 1.75, 2.12, 1.6);
    sweep(439, 535, 749, 0.49, (x) => 595 * sin(3.87 * x), 1.65, 1.3);
  } else if (fast) {
    // Лазер с двумя обрывами цифрового буфера.
    sweep(0, 14, 158, 0.62, (x) => 154 + 1260 * exp(-4.3 * x), 0.62, 1.43);
    for (const at of [153, 198]) {
      sweep(at, at + 3, at + 37, 0.47, (x) => 788 - 450 * x, 1.42, 0.92);
    }
    sweep(331, 349, 558, 0.38, (x) => 218 + 760 * sin(2.96 * x), 0.52, 1.06);
  } else {
    return out;
  }

  // Упругий логотипный удар: бас и вторая атака в середине, слышимая на телефоне.
  sweep(cut, cut + 2, cut + 116, 1.05, (x) => 114 + 287 * exp(-11 * x), 2, 0.59);
  sweep(cut, cut + 2, cut + 95, 0.82, (x) => 256 + 433 * exp(-8 * x), 1.46, 0.94);
  sweep(cut + 50, cut + 58, cut + 125, 0.24, (x) => 735 + 764 * x ** 2, 0.47, 1.08);

  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.tanh(0.54 * out[i]);
    peak = Math.max(peak, Math.abs(out[i]));
  }
  if (peak) {
    const gain = 0.78 / peak;
    for (let i = 0; i < out.length; i++) out[i] *= gain;
  }
  return out;
}
