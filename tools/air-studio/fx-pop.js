// Шорохи и удары для входа плашек. Все отметки от начала анимации, в миллисекундах.
export function popEffect(name, rate = 22050) {
  const ms = (n) => Math.round((rate * n) / 1000);
  const duration = { title: 425, sms: 295, stamp: 475, ride: 695 }[name];
  if (!Number.isFinite(duration)) return new Float32Array(0);
  const out = new Float32Array(ms(duration));
  const step = (2 * Math.PI) / rate;
  let seed = 0x53fac51;
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  }
  const ease = (u) => u * u * (3 - 2 * u);

  // Трение: две скользящие границы шумовой полосы. Широкая полоса даёт шелест,
  // более узкая и низкая — движение воздуха перед предметом.
  function rub(start, peak, end, from, to, gain) {
    const first = ms(start),
      middle = ms(peak),
      last = ms(end);
    let fast = 0,
      slow = 0,
      soft = 0;
    for (let i = first; i < last; i++) {
      const t = (i - first) / (last - first);
      const env = ease(i < middle ? (i - first) / (middle - first) : (last - i) / (last - middle));
      const freq = from + (to - from) * ease(t);
      const high = 1 - Math.exp(-step * freq);
      const low = 1 - Math.exp(-step * 0.21 * freq);
      const r = noise();
      fast += high * (r - fast);
      slow += low * (r - slow);
      soft += high * (fast - slow - soft);
      out[i] += soft * env * gain;
    }
  }

  // Короткое сжатие и отскок материала. Частота быстро падает, атака не щёлкает на стыке.
  function tap(start, hz, decay, gain) {
    const first = ms(start),
      last = Math.min(out.length, first + ms(6 * decay));
    let phase = 0;
    for (let i = first; i < last; i++) {
      const t = ((i - first) * 1000) / rate;
      const damp = Math.exp(-t / decay);
      phase += step * hz * (0.63 + 1.15 * damp * damp);
      const wave = Math.sin(phase) + 0.32 * damp * Math.sin(phase * 2.67);
      out[i] += gain * wave * damp * Math.min(1, t * 1.6);
    }
  }

  if (name === "title") {
    // Маленькие всплески клеевой кромки, пролёт и прилегание на 64% от 420 мс.
    rub(0, 172, 271, 2750, 430, 1.9);
    rub(35, 213, 280, 590, 2900, 1.15);
    for (let t = 14; t < 249; t += 16 + 9 * noise()) {
      rub(t, t + 2, t + 11, 3600, 1350, 0.61 + 0.23 * noise());
    }
    rub(258, 266, 300, 3850, 700, 1.6);
    tap(264, 198, 13, 1.15);
    tap(269, 312, 8, 0.51);
    rub(269, 280, 345, 920, 435, 1.5);
    rub(308, 329, 412, 1780, 590, 0.41);
  } else if (name === "sms") {
    // Сгибы свёртка расправляются всё быстрее, в конце мягко защёлкивается уголок.
    rub(0, 102, 202, 800, 2300, 0.67);
    for (const t of [9, 61, 99, 131, 156, 175]) {
      rub(t, t + 4, t + 30, 3100, 1000, 0.89);
      rub(t + 6, t + 8, t + 17, 4300, 1900, 0.54);
      tap(t + 2, 430 + 120 * noise(), 3.2, 0.21);
    }
    rub(196, 200, 220, 2900, 880, 1.14);
    tap(199, 390, 9.2, 0.92);
    tap(205, 235, 6, 0.31);
    rub(209, 219, 285, 2200, 570, 0.52);
  } else if (name === "stamp") {
    // Щелчок направляющей, сдавленный воздух, удар резины и дребезг корпуса.
    rub(92, 130, 165, 1560, 780, 0.58);
    tap(121, 320, 4, 0.26);
    rub(128, 293, 323, 345, 1080, 1.86);
    rub(185, 302, 328, 1850, 420, 1.05);
    tap(318, 113, 24, 1.42);
    tap(321, 282, 14, 0.78);
    rub(317, 322, 365, 3170, 710, 2.25);
    rub(324, 336, 425, 680, 290, 1.99);
    tap(363, 166, 11, 0.39);
    rub(364, 369, 401, 1900, 700, 0.86);
    tap(389, 175, 8, 0.21);
  } else {
    // Неровные вспышки мотора нарастают, затем при торможении обороты срываются.
    let phase = 0;
    const start = ms(93),
      top = ms(385),
      stop = ms(518);
    for (let i = start; i < stop; i++) {
      const u = ease(i < top ? (i - start) / (top - start) : (stop - i) / (stop - top));
      phase += step * (57 + 99 * u + 12 * noise());
      const combustion = Math.sin(phase) + 0.64 * Math.sin(phase * 2) + 0.28 * Math.sin(phase * 4);
      out[i] += u * 0.26 * Math.tanh(combustion * (1.15 + noise() * 0.24));
    }
    rub(96, 352, 518, 790, 2500, 0.72);
    rub(131, 411, 532, 2430, 295, 1.55);
    rub(363, 454, 535, 3700, 975, 1.01);
    tap(508, 153, 19, 1.02);
    rub(503, 513, 556, 1780, 390, 1.23);
    rub(520, 548, 639, 985, 485, 0.74);
    tap(577, 183, 15, 0.37);
    rub(580, 585, 666, 1630, 325, 0.42);
  }

  // Срезаем инфраниз, сводим хвост в ноль и оставляем запас общей громкости.
  const k = 1 - Math.exp(-step * 54),
    fade = ms(12);
  let dc = 0,
    peak = 0,
    energy = 0;
  for (let i = 0; i < out.length; i++) {
    dc += k * (out[i] - dc);
    out[i] = Math.tanh(out[i] - dc) * Math.min(1, (out.length - 1 - i) / fade);
    peak = Math.max(peak, Math.abs(out[i]));
    energy += out[i] * out[i];
  }
  const rms = Math.sqrt(energy / out.length);
  const gain = Math.min(0.78 / peak, Math.max(0.62 / peak, 0.116 / rms));
  for (let i = 0; i < out.length; i++) out[i] *= gain;
  return out;
}
