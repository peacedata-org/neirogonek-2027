// Два акцента одной секции. Второй приходится на остановку плашки (155 мс).
export function brass(rate = 22050) {
  const ms = (t) => Math.round((t * rate) / 1000);
  const out = new Float32Array(ms(570));
  const step = (2 * Math.PI) / rate;
  let seed = 8094;
  const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1;

  // Тромбоны чуть отстают от труб. С ослаблением выдоха первыми уходят верхние гармоники.
  function horn(at, hz, length, level, lift) {
    const start = ms(at);
    const rise = hz < 240 ? 23 : 14;
    const count = Math.min(20, Math.floor(5700 / hz));
    const body = [];
    for (let k = 1; k <= count; k++) {
      const band = (k * hz - (hz < 240 ? 890 : 1330)) / 840;
      body[k] = (0.25 + 0.9 / (1 + band * band)) * (k === 1 ? 0.64 : 1);
    }
    let phase = noise() * 3;
    for (let i = 0; i < ms(length); i++) {
      const t = (i * 1000) / rate;
      const attack = Math.min(1, t / rise);
      const release = Math.min(1, (length - t) / (length * 0.34));
      const breath = attack * release * (0.68 + 0.32 * Math.exp(-t / 70));
      const pitch = 1 - lift * Math.exp(-t / 16) + 0.003 * Math.sin(t * 0.035 + at) - 0.011 * (1 - release);
      phase += hz * step * (pitch + 0.001 * noise());
      const s = Math.sin(phase),
        c = 2 * Math.cos(phase);
      let a = 0,
        b = s,
        tone = 0,
        gain = 1;
      for (let k = 1; k <= count; k++) {
        tone += gain * body[k] * b;
        const next = c * b - a;
        a = b;
        b = next;
        gain *= 0.57 + 0.31 * breath;
      }
      out[start + i] += level * breath * tone;
    }
  }
  horn(0, 391, 92, 0.39, 0.031);
  horn(4, 328, 86, 0.38, 0.043);
  horn(9, 130, 101, 0.45, 0.048);
  horn(147, 525, 249, 0.52, 0.039);
  horn(151, 439, 282, 0.63, 0.022);
  horn(155, 349, 273, 0.67, 0.029);
  horn(158, 261, 257, 0.64, 0.054);
  horn(163, 174, 302, 0.89, 0.045);

  // Малый барабан с короткой атакой палочки и бочкой на сильной доле.
  const hit = ms(155);
  let low = 0,
    high = 0,
    phase = 0;
  for (let i = 0; i < ms(270); i++) {
    const t = (i * 1000) / rate;
    low += 0.1 * (noise() - low);
    high += 0.69 * (low - high);
    const crack = (low - high) * 46 * Math.exp(-t / 39);
    phase += step * (79 + 215 * Math.exp(-t / 14));
    out[hit + i] += Math.min(1, t / 2) * (crack + 2.2 * Math.sin(phase) * Math.exp(-t / 61));
  }
  for (const delay of [ms(17), ms(29), ms(43), ms(71)])
    for (let i = delay; i < out.length; i++) out[i] += 0.14 * out[i - delay];
  let energy = 0;
  for (const v of out) energy += v * v;
  const gain = 0.11 / Math.sqrt(energy / out.length);
  for (let i = 0; i < out.length; i++)
    out[i] = 0.84 * Math.tanh((gain * out[i]) / 0.84) * Math.min(1, (out.length - 1 - i) / ms(32));
  return out;
}
