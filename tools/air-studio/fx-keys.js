// Эфирные отбивки кнопок. Каждый всплеск — один плавный изгиб частоты.
// Время в миллисекундах, высота в Гц, глубина FM убывает быстрее самого звука.
export function keyEffect(name, rate = 22050) {
  const ms = (t) => Math.round((t * rate) / 1000);
  const duration = { move: 82, ok: 216, back: 187, pause: 173 }[name];
  if (!duration) return new Float32Array(0);
  const samples = new Float32Array(ms(duration));
  const edge = (x) => (x >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * x));

  function zap(at, length, gain, attack, decay, depth, bend) {
    const start = ms(at);
    const count = Math.min(ms(length), samples.length - start);
    const release = Math.min(13, length * 0.34);
    let phase = 0;
    for (let i = 0; i < count; i++) {
      const t = (i * 1000) / rate;
      const body = Math.exp(-t / decay);
      const envelope = edge(t / attack) * body * edge(((count - 1 - i) * 1000) / (rate * release));
      const mod = depth * body * body * Math.sin(phase * 1.56);
      samples[start + i] += gain * envelope * (Math.sin(phase + mod) + 0.31 * Math.sin(2 * phase));
      phase += (2 * Math.PI * bend(t)) / rate;
    }
  }

  if (name === "move") {
    // Короткое скольжение вниз с мягким отскоком.
    zap(0, 82, 1, 1.7, 18, 0.53, (t) => 376 + 519 * Math.exp(-t / 7) - 96 * Math.sin(t / 7));
  } else if (name === "ok") {
    // Взлёт с лёгким перелётом, в хвосте — отблеск.
    zap(0, 181, 1, 1.9, 35, 1.34, (t) => 336 + 411 * (1 - Math.exp(-t / 27)) - 130 * Math.sin(t / 13));
    zap(59, 157, 0.29, 4, 33, 0.56, (t) => 1075 - 450 * Math.exp(-t / 15));
  } else if (name === "back") {
    // Торможение: густой заход, при остановке скорость резко проваливается.
    zap(0, 187, 1, 2, 33, 0.85, (t) => 112 + 605 / (1 + (t / 37) ** 2.25) + 127 * Math.exp(-t / 8));
  } else {
    // Два повтора одного «застрявшего» фрагмента с укорачивающимся окном, затем стоп.
    const slice = (t) => 422 + 195 * Math.exp(-t / 4) + 124 * Math.sin(t / 5);
    zap(0, 38, 1, 1.8, 20, 1.35, slice);
    zap(43, 26, 0.59, 1, 15, 1.57, slice);
    zap(73, 16, 0.39, 1, 10, 1.7, slice);
    zap(94, 79, 0.54, 2, 16, 1.26, (t) => 265 + 245 * Math.exp(-t / 8));
  }
  let peak = 0;
  for (const x of samples) peak = Math.max(peak, Math.abs(x));
  const gain = (name === "move" ? 0.4 : 0.77) / (peak || 1);
  for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  return samples;
}
