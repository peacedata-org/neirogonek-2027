/** Ищет в записи бой курантов: двенадцать ударов через равные промежутки и перезвон перед ними. */
const RATE = 8000;
/** Шаг, с которым смотрим на звук: 20 мс */
const HOP = 160;

export type Chimes = {
  /** Начало перезвона. Равно first, если перезвона не слышно */
  peal: number;
  first: number;
  last: number;
  period: number;
  /** Насколько удары заметнее всего, что между ними. Меньше 2: слушать обязательно */
  sure: number;
};

/** Насколько резко звук стал громче в каждый момент. Полосы отдельно: гул прошлого удара не прячет новый */
async function attacks(file: string): Promise<Float32Array> {
  const bands = ["highpass=f=80,lowpass=f=350", "highpass=f=350,lowpass=f=1100", "highpass=f=1100"];
  const sums = await Promise.all(
    bands.map(async (band) => {
      const args = ["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", String(RATE), "-af", band, "-f", "f32le", "-"];
      const p = Bun.spawn(["ffmpeg", ...args], { stdout: "pipe", stderr: "inherit" });
      const sound = new Float32Array(await new Response(p.stdout).arrayBuffer());
      if (await p.exited) throw new Error("ffmpeg не смог прочитать звук");
      const level = new Float32Array(Math.floor(sound.length / HOP));
      for (let i = 0; i < level.length; i++) {
        let sum = 0;
        for (let k = i * HOP; k < (i + 1) * HOP; k++) sum += sound[k]! ** 2;
        level[i] = 10 * Math.log10(sum / HOP + 1e-7);
      }
      const rise = new Float32Array(level.length);
      const mean = (from: number, to: number) => {
        let sum = 0;
        for (let k = from; k < to; k++) sum += level[k]!;
        return sum / (to - from);
      };
      for (let i = 12; i < level.length - 4; i++)
        rise[i] = Math.min(15, Math.max(0, mean(i, i + 3) - mean(i - 8, i - 1)));
      return rise;
    }),
  );
  const out = new Float32Array(Math.min(...sums.map((x) => x.length)));
  for (let i = 0; i < out.length; i++) out[i] = sums[0]![i]! + sums[1]![i]! + sums[2]![i]!;
  return out;
}

export async function findChimes(file: string): Promise<Chimes | null> {
  const rise = await attacks(file);
  const second = RATE / HOP;
  const n = rise.length;
  // Удар ищем с допуском в 60 мс
  const peak = rise.map((_, i) => Math.max(...rise.subarray(Math.max(0, i - 3), i + 4)));
  let best = { score: 0, at: 0, period: 0 };
  for (let period = 1.8 * second; period <= 6 * second; period += 0.25)
    for (let at = 0; at + 11 * period < n; at++) {
      if (peak[at]! < 4) continue;
      let hits = 0;
      let low = Infinity;
      let between = 0;
      for (let k = 0; k < 12; k++) {
        const x = peak[Math.round(at + k * period)]!;
        hits += x;
        low = Math.min(low, x);
        if (k < 11) between += peak[Math.round(at + (k + 0.5) * period)]!;
      }
      if (low < 2) continue;
      // Ровно двенадцать: на месте нулевого и тринадцатого ударов тихо
      const before = peak[Math.round(at - period)] ?? 0;
      const after = peak[Math.round(at + 12 * period)] ?? 0;
      const score = hits / 12 - between / 11 - (before + after) / 6;
      if (score > best.score) best = { score, at, period };
    }
  if (!best.score) return null;
  // Уточняем каждый удар по самому резкому месту рядом
  const sharp = (i: number) => {
    let top = i;
    for (let k = Math.max(0, i - 5); k <= Math.min(n - 1, i + 5); k++) if (rise[k]! > rise[top]!) top = k;
    return top;
  };
  const first = sharp(best.at);
  const last = sharp(Math.round(best.at + 11 * best.period));
  // Перезвон: заметные удары перед первым, между соседними не больше четырёх секунд, всего не дальше 30
  const loud = Math.max(6, best.score * 0.4);
  let peal = first;
  for (let i = first - Math.round(0.3 * second); i > 0 && peal - i < 4 * second && first - i < 30 * second; i--)
    if (rise[i]! >= loud && rise[i]! >= rise[i - 1]! && rise[i]! >= rise[i + 1]!) peal = i;
  const strokes = Array.from({ length: 12 }, (_, k) => peak[Math.round(best.at + k * best.period)]!);
  const typical = [...rise.subarray(first, last)].sort((a, b) => a - b)[Math.floor((last - first) * 0.9)]!;
  const sure = Math.min(...strokes) / Math.max(1, typical);
  const at = (i: number) => Math.round((i / second) * 100) / 100;
  return { peal: at(peal), first: at(first), last: at(last), period: at(best.period), sure: Math.round(sure * 10) / 10 };
}
