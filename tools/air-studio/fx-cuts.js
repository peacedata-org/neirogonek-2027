// Эфирные перебивки: один буфер на жест. Все времена в миллисекундах, ноль удара — стык в cuts.js.
export function cutEffect(name, rate = 22050) {
  const fast = name === "spark";
  const cut = fast ? 245 : 345;
  const out = new Float32Array(Math.floor((rate * (fast ? 580 : 825)) / 1000));
  let seed = 0x37ed91b3;
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  }

  // Два сглаживания и вычитание низа образуют широкую полосу без резонансного свиста.
  // При пролёте центр полосы меняется с той же огибающей, что и напор воздуха.
  function brush(start, peak, end, low, high, level, sweep = 0) {
    const speed = (2 * Math.PI) / rate;
    const floor = 1 - Math.exp(-low * speed);
    const steady = 1 - Math.exp(-speed * high);
    let air = 0,
      soft = 0,
      bass = 0;
    const last = Math.min(out.length, Math.ceil((end * rate) / 1000));
    for (let i = Math.ceil((start * rate) / 1000); i < last; i++) {
      const t = (i * 1000) / rate;
      const edge = t < peak ? (t - start) / (peak - start) : (end - t) / (end - peak);
      const envelope = edge * edge * (3 - 2 * edge);
      const k = sweep ? 1 - Math.exp(-speed * (high + sweep * envelope)) : steady;
      air += k * (noise() - air);
      soft += k * (air - soft);
      bass += floor * (soft - bass);
      out[i] += (soft - bass) * envelope * level;
    }
  }

  // Короткое смещение и обратный ход мембраны: сухой толчок без звенящего хвоста.
  function knock(at, width, level) {
    const first = Math.round((at * rate) / 1000);
    const count = Math.max(4, Math.round((width * rate) / 1000));
    for (let j = 0; j < count; j++) {
      const x = j / count;
      out[first + j] += level * 20 * x * (1 - x) * (0.5 - x);
    }
  }

  if (name === "orbit") {
    brush(0, 237, 379, 85, 390, 1.15, 660);
    brush(42, 274, 349, 510, 990, 0.34, 2400);
    knock(cut, 8, 0.83);
    brush(cut, cut + 3, 399, 390, 4400, 1.12);
    brush(352, 365, 423, 90, 840, 1.48);
    brush(412, 544, 797, 110, 340, 0.68, 680);
  } else if (name === "cassette") {
    // Клавиша, непостоянный шаг храповика, две половины защёлки.
    knock(11, 3.8, 0.46);
    brush(10, 12, 39, 370, 4600, 0.75);
    brush(28, 122, 329, 210, 1700, 0.56, 1100);
    for (let t = 34; t < cut - 14; t += 10 + 18 * (t / cut) ** 2 + 3 * noise()) {
      brush(t, t + 1, t + 11, 900, 4100, 0.38 + noise() * 0.11);
    }
    knock(cut, 4.1, 0.94);
    brush(cut, cut + 2, 366, 640, 5700, 1.1);
    knock(364, 7.5, 0.55);
    brush(363, 367, 417, 160, 1850, 1.31);
    brush(406, 485, 694, 155, 1100, 0.45);
    brush(522, 526, 556, 570, 3300, 0.38);
  } else if (fast) {
    // Нерегулярные пробои и два коротких движения по шероховатой поверхности.
    brush(0, 193, 223, 1250, 3400, 0.31, 1850);
    for (let t = 16; t < cut - 20; t += 14 + 10 * noise()) {
      brush(t, t + 0.6, t + 7, 540, 6300, 0.52 + noise() * 0.29);
    }
    knock(cut, 5, 0.93);
    brush(cut, cut + 1, 271, 490, 5300, 1.12);
    brush(264, 284, 335, 330, 950, 1.1, 2050);
    brush(349, 414, 540, 220, 810, 0.74, 1500);
  }

  let peak = 0;
  for (const sample of out) peak = Math.max(peak, Math.abs(sample));
  if (peak) {
    const gain = 0.71 / peak;
    for (let i = 0; i < out.length; i++) out[i] *= gain;
  }
  return out;
}
