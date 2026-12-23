/** Ищет в записи бой курантов: двенадцать ударов и перезвон перед ними.
 *  Удары идут не строго ровно: на Спасской башне между ними то 3,4, то 3,8 секунды. */
const RATE = 8000;
/** Шаг, с которым смотрим на звук: 20 мс */
const HOP = 160;
const SECOND = RATE / HOP;
/** От начала перезвона до первого удара, секунды. Часы играют одинаково: на четырёх записях 2025 и 2026 годов вышло 20,92 */
export const PEAL_LONG = 20.92;

export type Chimes = {
  /** Начало перезвона. Если его не слышно, отсчитано от первого удара, и sure меньше 2 */
  peal: number;
  first: number;
  last: number;
  period: number;
  /** Во сколько раз самый слабый удар заметнее всего, что между ударами. Меньше 2: слушать обязательно */
  sure: number;
};
type Hit = { at: number; loud: number };

/** Полосы отдельно: колокол слышно выше речи и гула, а где чище, заранее не знаем */
const BANDS = [
  "highpass=f=1550,highpass=f=1550,lowpass=f=2450",
  "highpass=f=80,lowpass=f=350",
  "highpass=f=350,lowpass=f=1100",
  "highpass=f=1100",
];

/** Насколько резко звук стал громче в каждый момент, в децибелах */
async function attacks(file: string, band: string): Promise<Float32Array> {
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
  const mean = (from: number, to: number) => level.subarray(from, to).reduce((a, b) => a + b, 0) / (to - from);
  const rise = new Float32Array(level.length);
  for (let i = 12; i < level.length - 4; i++) rise[i] = Math.max(0, mean(i, i + 3) - mean(i - 8, i - 1));
  return rise;
}

/** Места, где звук вырос резче, чем рядом */
function hitsOf(rise: Float32Array): Hit[] {
  const near = Math.round(0.2 * SECOND);
  const out: Hit[] = [];
  for (let i = 0; i < rise.length; i++) {
    if (rise[i]! < 3) continue;
    if (rise[i]! >= Math.max(...rise.subarray(Math.max(0, i - near), i + near + 1))) out.push({ at: i, loud: rise[i]! });
  }
  return out;
}

function strokes(rise: Float32Array): Chimes | null {
  const hits = hitsOf(rise);
  /** Самое заметное в промежутке */
  const best = (from: number, to: number) => {
    let top: Hit | null = null;
    for (const h of hits) if (h.at >= from && h.at <= to && (!top || h.loud > top.loud)) top = h;
    return top;
  };
  let found: { score: number; chain: Hit[]; sure: number } | null = null;
  for (const [i, one] of hits.entries())
    for (const two of hits.slice(i + 1)) {
      let step = two.at - one.at;
      if (step < 1.8 * SECOND) continue;
      if (step > 6 * SECOND) break;
      const chain = [one, two];
      const next = () => best(chain.at(-1)!.at + step * 0.88, chain.at(-1)!.at + step * 1.12);
      while (chain.length < 12) {
        const h = next();
        if (!h) break;
        step = h.at - chain.at(-1)!.at;
        chain.push(h);
      }
      if (chain.length < 12) continue;
      const weak = Math.min(...chain.map((h) => h.loud));
      // Между ударами тихо, у речи так не бывает
      const rest: number[] = [];
      const gap = Math.round(0.3 * SECOND);
      for (let k = 0; k < 11; k++) rest.push(...rise.subarray(chain[k]!.at + gap, chain[k + 1]!.at - gap));
      rest.sort((a, b) => a - b);
      const between = rest[Math.floor(rest.length * 0.98)] ?? 0;
      // Ровно двенадцать: ни тринадцатого, ни нулевого
      const extra = Math.max(next()?.loud ?? 0, best(one.at - step * 1.12, one.at - step * 0.88)?.loud ?? 0);
      const score = weak - between - Math.max(0, extra - weak * 0.7);
      if (!found || score > found.score) found = { score, chain, sure: weak / Math.max(3, between, extra * 0.8) };
    }
  if (!found) return null;
  const { chain } = found;
  const [first, last] = [chain[0]!.at, chain[11]!.at];
  const at = (i: number) => Math.round((i / SECOND) * 100) / 100;
  const peal = pealOf(hits, first, Math.min(...chain.map((h) => h.loud)));
  const sure = peal === null ? Math.min(found.sure, 1.5) : found.sure;
  return {
    peal: at(peal ?? Math.max(0, first - PEAL_LONG * SECOND)),
    first: at(first),
    last: at(last),
    period: at((last - first) / 11),
    sure: Math.round(sure * 10) / 10,
  };
}

/** Перезвон: четыре одинаковые фразы через равное время, потом первый удар.
 *  Ищем именно их и только там, где им положено быть: речь перед ними по громкости на колокола похожа. */
function pealOf(hits: Hit[], first: number, loud: number): number | null {
  const early = hits.filter((h) => h.at < first - 3 * SECOND && h.at > first - 32 * SECOND && h.loud > loud * 0.5);
  let top: { score: number; at: number } | null = null;
  for (const a of early) {
    if (Math.abs(first - a.at - PEAL_LONG * SECOND) > SECOND) continue;
    for (const b of early) {
      const step = b.at - a.at;
      if (step < 3 * SECOND || step > 7 * SECOND) continue;
      const rest = [2, 3].map((k) => early.find((h) => Math.abs(h.at - a.at - k * step) <= 0.12 * SECOND * k));
      const end = rest[1];
      if (!rest[0] || !end || first - end.at > 2 * step) continue;
      const score = Math.min(a.loud, b.loud, rest[0].loud, end.loud);
      if (!top || score > top.score) top = { score, at: a.at };
    }
  }
  return top?.at ?? null;
}

export async function findChimes(file: string): Promise<Chimes | null> {
  const all = await Promise.all(BANDS.map(async (band) => strokes(await attacks(file, band))));
  return all.reduce((a, b) => (b && (!a || b.sure > a.sure) ? b : a), null);
}
