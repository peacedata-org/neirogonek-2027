/** Звуки эфира: рисуем сами, без файлов.
 *  Громкость сверяем по замеру: звук игры чуть слышнее песни, которая во время игры идёт тихо, и намного тише Аркадия */
type Effect = "title" | "ask" | "answer" | "win" | "miss" | "end";
let last = 0;
/** Тишина в пять сотых секунды: ею отпираем звук и проверяем, пустит ли его браузер */
export const SILENCE = `data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACA${"gICA".repeat(133)}`;
/** Телефон держит одну звуковую систему: iPhone разрешает звук только той, что открыта нажатием */
let kept: AudioContext | null = null;
let nap: ReturnType<typeof setTimeout> | undefined;
export function keepSound() {
  kept ??= audio();
  if (kept) wake(kept);
}
/** Телевизор бывает без звукового выхода, а телефон занят звонком. Наши звуки не главное: промолчим, в следующий раз
 *  попросим снова */
export function audio() {
  try {
    const ctx = new AudioContext();
    contexts = [...contexts.filter((x) => x.state !== "closed"), ctx];
    return ctx;
  } catch {
    return null;
  }
}
/** Всё, чем страница звучит, чтобы замолчать разом */
let contexts: AudioContext[] = [];
const sources: HTMLAudioElement[] = [];
/** Страница уходит из эфира: закрытая звуковая система и пустой плеер отдают память сразу */
export function hushAll() {
  for (const x of contexts) if (x.state !== "closed") void x.close().catch(() => {});
  contexts = [];
  for (const a of sources) unload(a);
}
/** Отпускает файл и декодер */
export function unload(x: HTMLMediaElement) {
  x.pause();
  x.removeAttribute("src");
  x.load();
}
const wake = (ctx: AudioContext) => void ctx.resume().catch(() => {});
/** Часть телевизоров разрешает звук каждому источнику отдельно и только сразу после нажатия на своём пульте.
 *  Заводим источники заранее, и первое же нажатие открывает их все: голос, речь в полночь, музыку «Особого момента» */
const shut = new Set<HTMLAudioElement>();
export function source() {
  const a = new Audio();
  shut.add(a);
  sources.push(a);
  return a;
}
/** pressed: зовут прямо из нажатия. Иначе спрашиваем браузер, было ли оно только что */
export function openSources(pressed = false) {
  const press = navigator.userActivation as UserActivation | undefined;
  if (!shut.size || !(press ? press.isActive : pressed)) return;
  for (const a of shut)
    if (a.paused && !a.currentTime) {
      shut.delete(a);
      a.load();
    }
}
/** Звук игры. Не чаще раза в полсекунды: торопливые нажатия не превращаем в кашу. */
export function effect(kind: Effect, volume: number) {
  if (Date.now() - last < 500) return;
  last = Date.now();
  sound(kind, volume);
}
export function sound(kind: "ident" | "power" | Effect, volume: number) {
  if (volume <= 0) return;
  const ctx = kept ?? audio();
  if (!ctx) return;
  // Открытая звуковая система держит около 25 МБ: слабому телевизору это дорого
  if (kept) {
    wake(kept);
    clearTimeout(nap);
    nap = setTimeout(() => void ctx.suspend().catch(() => {}), 4500);
  } else setTimeout(() => void ctx.close().catch(() => {}), 4500);
  const t = ctx.currentTime + 0.02;
  const out = ctx.createGain();
  out.gain.value = volume;
  out.connect(ctx.destination);

  const note = (freq: number, at: number, length: number, gain: number, type: OscillatorType = "sine") => {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    env.gain.setValueAtTime(0, t + at);
    env.gain.linearRampToValueAtTime(gain, t + at + 0.022);
    env.gain.exponentialRampToValueAtTime(0.0001, t + at + length);
    osc.connect(env).connect(out);
    osc.start(t + at);
    osc.stop(t + at + length);
  };
  const bell = (freq: number, at: number, length: number, gain: number) => {
    note(freq, at, length, gain);
    note(freq * 2.76, at, length / 1.66, gain * 0.2);
    note(freq * 5.4, at, length / 2.32, gain * 0.05);
  };
  /** Медь: два чуть расстроенных голоса, `to` уводит ноту вниз или вверх */
  const brass = (freq: number, at: number, length: number, gain: number, to = freq) => {
    const env = ctx.createGain();
    const soft = ctx.createBiquadFilter();
    soft.type = "lowpass";
    soft.frequency.value = Math.min(2600, freq * 5);
    env.gain.setValueAtTime(0, t + at);
    env.gain.linearRampToValueAtTime(gain, t + at + 0.04);
    env.gain.setValueAtTime(gain, t + at + length * 0.7);
    env.gain.linearRampToValueAtTime(0, t + at + length);
    for (const off of [-4, 4]) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.detune.value = off;
      osc.frequency.setValueAtTime(freq, t + at);
      osc.frequency.linearRampToValueAtTime(to, t + at + length);
      osc.connect(soft);
      osc.start(t + at);
      osc.stop(t + at + length);
    }
    soft.connect(env).connect(out);
  };
  /** Удары по тарелке, барабану или хлопки в ладоши: короткий шум на своей высоте.
   *  `rise`: за сколько секунд удар набирает силу. Без этого динамик телефона громко щёлкает */
  const hit = (at: number, length: number, gain: number, freq: number, rise = 0.005) => {
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++)
      samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 3 * Math.min(1, i / ctx.sampleRate / rise);
    const noise = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const level = ctx.createGain();
    noise.buffer = buffer;
    filter.type = "bandpass";
    filter.Q.value = 0.7;
    filter.frequency.value = freq;
    level.gain.value = gain;
    noise.connect(filter).connect(level).connect(out);
    noise.start(t + at);
  };
  const wind = (length: number, gain: number, from: number, to: number) => {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * length, ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();
    noise.buffer = buffer;
    filter.type = "bandpass";
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + length);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(gain, t + length * 0.45);
    env.gain.linearRampToValueAtTime(0.0001, t + length);
    noise.connect(filter).connect(env).connect(out);
    noise.start(t);
  };

  if (kind === "power") {
    // Телевизор включили: щелчок кнопки и тёплый удар кинескопа
    hit(0, 0.03, 0.3, 2600, 0.003);
    note(72, 0.03, 0.45, 0.3);
    note(1240, 0.16, 0.3, 0.02);
  } else if (kind === "title") {
    // Заставка рубрики: взмах и две ноты
    wind(0.6, 0.2, 400, 3200);
    brass(392, 0.35, 0.16, 0.05);
    brass(587, 0.52, 0.5, 0.06);
    hit(0.52, 0.6, 0.07, 4000, 0.012);
  } else if (kind === "ask") {
    // Гонг и две ноты вверх
    bell(262, 0, 1.6, 0.12);
    bell(523, 0.16, 1, 0.065);
    bell(784, 0.3, 1.1, 0.065);
  } else if (kind === "answer") {
    // Барабанная дробь и «та-дам»
    for (let i = 0; i < 9; i++) hit(i * 0.05, 0.06, 0.1 + i * 0.02, 420);
    [262, 330, 392].forEach((f) => brass(f, 0.5, 0.14, 0.04));
    [349, 440, 523].forEach((f) => brass(f, 0.68, 0.6, 0.045));
    hit(0.68, 0.7, 0.07, 4200, 0.012);
  } else if (kind === "win") {
    // Монетки и хлопки
    [988, 1319, 1568, 2093].forEach((f, i) => bell(f, i * 0.08, 0.9, 0.06));
    for (let i = 0; i < 26; i++)
      hit(0.2 + i * 0.045 + Math.random() * 0.03, 0.05, 0.1 * (1 - i / 34), 1100 + Math.random() * 900);
  } else if (kind === "miss") {
    // Грустный тромбон
    brass(294, 0, 0.26, 0.085, 288);
    brass(277, 0.3, 0.26, 0.085, 271);
    brass(262, 0.6, 0.26, 0.085, 256);
    brass(247, 0.9, 0.9, 0.095, 208);
  } else if (kind === "end") {
    // Туш и овация
    [392, 392, 392].forEach((f, i) => brass(f, i * 0.14, 0.11, 0.05));
    [523, 659, 784].forEach((f) => brass(f, 0.44, 1.1, 0.045));
    hit(0.44, 1, 0.07, 4200, 0.015);
    [1047, 1319, 1568, 2093].forEach((f, i) => bell(f, 0.6 + i * 0.1, 1.6, 0.05));
    for (let i = 0; i < 60; i++)
      hit(0.5 + i * 0.045 + Math.random() * 0.04, 0.05, 0.09 * (1 - i / 75), 1000 + Math.random() * 1100);
  } else {
    wind(1.6, 0.3, 180, 2600);
    [196, 294, 392].forEach((f) => note(f, 1.25, 2.4, 0.11, "triangle"));
    [784, 988, 1175, 1568, 2349].forEach((f, i) => bell(f, 1.3 + i * 0.13, 2.2, 0.075));
  }
}
