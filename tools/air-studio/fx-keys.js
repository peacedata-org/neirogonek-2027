// Механика кассетной деки. Время в мс, каждая кнопка отдаёт готовый моносигнал.
export function keyEffect(name, rate = 22050) {
  const ms = (t) => Math.round((t * rate) / 1000);
  const length = { move: 53, ok: 139, back: 148, pause: 178 }[name];
  if (!length) return new Float32Array(0);
  const samples = new Float32Array(ms(length));
  let seed = 76231;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  };

  // Удар об ограничитель: корпус, более звонкий пластик и короткое трение места контакта.
  function hit(at, level, body, decay) {
    const start = ms(at);
    const end = Math.min(samples.length, start + ms(6 * decay));
    let felt = 0;
    const soften = 1 - Math.exp((-2 * Math.PI * 3650) / rate);
    for (let i = start; i < end; i++) {
      const t = (i - start) / rate;
      const damp = Math.exp((-1000 * t) / decay);
      const phase = 2 * Math.PI * body * t;
      felt += soften * (noise() - felt);
      const shell = Math.sin(phase) + 0.6 * Math.sin(2.73 * phase);
      const cap = 0.52 * Math.sin(5.9 * phase) + 1.65 * felt;
      samples[i] += level * Math.min(1, t * 3600) * damp * (shell + damp * cap);
    }
  }

  // Шорох направляющей. Разность двух сглаживаний срезает гул и стеклянный верх.
  function scrape(at, duration, level, reverse = false) {
    const start = ms(at);
    const count = ms(duration);
    const fast = 1 - Math.exp((-2 * Math.PI * 2700) / rate);
    const slow = 1 - Math.exp((-2 * Math.PI * 430) / rate);
    let hi = 0;
    let lo = 0;
    for (let j = 0; j < count; j++) {
      const r = noise();
      hi += fast * (r - hi);
      lo += slow * (r - lo);
      const u = j / count;
      const env = Math.sin(Math.PI * u) * (reverse ? u * u : 1 - u);
      samples[start + j] += level * env * (hi - lo);
    }
  }

  if (name === "move") {
    hit(0, 0.91, 435, 3.2);
    hit(6, 0.36, 726, 1.65);
    hit(10, 0.32, 235, 5.2);
  } else if (name === "ok") {
    hit(0, 0.46, 580, 2.8);
    scrape(1, 34, 0.8);
    hit(15, 0.52, 813, 1.55);
    hit(21, 1, 245, 6.4);
    hit(25, 0.65, 476, 3);
    // Пружина успокаивается за три всё более коротких касания.
    hit(53, 0.24, 1055, 2.65);
    hit(74, 0.135, 970, 2.2);
    hit(88, 0.075, 873, 1.8);
  } else if (name === "back") {
    hit(0, 0.47, 221, 5);
    scrape(3, 54, 1.25, true);
    hit(29, 0.22, 404, 2.6);
    hit(44, 0.4, 589, 2.9);
    hit(52, 1, 493, 4.5);
    hit(55, 0.56, 819, 1.8);
    hit(85, 0.23, 306, 4.2);
  } else {
    hit(0, 0.68, 294, 6);
    hit(4, 0.48, 562, 2.3);
    scrape(7, 62, 0.8);
    hit(51, 0.36, 673, 2);
    hit(64, 1.1, 162, 8.6);
    hit(66, 0.83, 446, 4.8);
    hit(74, 0.3, 335, 3.5);
    hit(107, 0.12, 624, 2.2);
  }

  // Убираем постоянную составляющую и добавляем два тихих отражения внутри корпуса.
  const a = Math.max(1, ms(6.7)),
    b = Math.max(1, ms(16.1)),
    fade = Math.max(1, ms(8));
  let peak = 0;
  let low = 0;
  const cutoff = 1 - Math.exp((-2 * Math.PI * 64) / rate);
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] + (i >= a ? 0.14 * samples[i - a] : 0) - (i >= b ? 0.085 * samples[i - b] : 0);
    low += cutoff * (v - low);
    samples[i] = (v - low) * Math.min(1, (samples.length - 1 - i) / fade);
    peak = Math.max(peak, Math.abs(samples[i]));
  }
  const gain = (name === "move" ? 0.34 : 0.72) / (peak || 1);
  for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  return samples;
}
