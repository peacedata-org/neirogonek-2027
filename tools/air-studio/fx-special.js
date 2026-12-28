// Редактор: одна короткая проба на кадр. Время вступления Аркадия и уровни из moment-tv.ts.
const cues = {
  G1: { label: "Правила Аркадия", file: "G1" },
  Z1: { label: "Обращение Аркадия", file: "Z1" },
  Z2: { label: "Отсчёт", strikes: 7 },
  Z3: { label: "Бой курантов", strikes: 2 },
  Z4: { label: "Вступление Аркадия", file: "theme", gain: 0.8, enter: 2, duration: 11 },
  Z5: { label: "Музыка вопроса", file: "theme", gain: 0.55, start: 24, duration: 8 },
  Z6: { label: "Поздравление", file: "finale", enter: 3.2, duration: 12 },
  Z7: { label: "Тестовый отсчёт", strikes: 4 },
  Z8: { label: "Музыка послания", file: "theme", gain: 0.55, start: 15, duration: 8 },
};

// Как в midnight-tv.ts: короткий сигнал раз в секунду и два удара из двенадцати через 3 с.
// Строим одну пробу вне реального времени. Для тестовой записи — одиночный гудок из stub.ts.
const partials = [
  [0.5, 0.5, 1],
  [1, 1, 0.9],
  [1.19, 0.6, 0.6],
  [1.5, 0.35, 0.5],
  [2, 0.6, 0.45],
  [2.74, 0.35, 0.25],
  [5.4, 0.12, 0.08],
];
const rate = 22050;
function bells(scene, strikes) {
  const chime = scene === "Z3";
  const test = scene === "Z7";
  const [hz, tail, gain] = chime ? [131, 6, 0.3] : test ? [180, 0.22, 0.12] : [880, 0.12, 0.06];
  const ctx = new OfflineAudioContext(1, (chime ? 9 : strikes) * rate, rate);
  for (let k = 0; k < strikes; k++) {
    const at = k * (chime ? 3 : 1);
    for (const [ratio, level, length] of test ? [[1, 1, 1]] : partials) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.frequency.value = hz * ratio;
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(gain * level, at + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, at + tail * length);
      osc.connect(env).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + tail * length);
    }
  }
  return ctx.startRendering();
}

async function decode(name, signal) {
  const folder = name === "G1" ? "/samples/" : "/special/";
  const response = await fetch(folder + name + ".mp3", { signal });
  if (!response.ok) throw new Error("Нет записи " + name);
  const bytes = await response.arrayBuffer();
  if (!signal.aborted) return new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes);
}

export function specialSounds(player) {
  let scene, screen, active;
  function stop() {
    if (!active) return;
    const job = active;
    active = null;
    job.controller.abort();
    if (job.started) player.stop();
    api.onchange?.();
  }
  const api = {
    onchange: null,
    get available() {
      return !!cues[scene] && (!cues[scene].file || ["localhost", "127.0.0.1"].includes(location.hostname));
    },
    get label() {
      return cues[scene]?.label || "";
    },
    get playing() {
      return !!active;
    },
    show(id, doc) {
      if (scene !== id || screen !== doc) stop();
      scene = id;
      screen = doc;
    },
    stop,
    async play() {
      if (active || !api.available || !player.audible) return;
      const { file, strikes, gain, start, duration, enter } = cues[scene];
      const job = { controller: new AbortController(), started: false };
      const { signal } = job.controller;
      const ended = () => {
        if (job !== active) return;
        active = null;
        api.onchange?.();
      };
      active = job;
      api.onchange?.();
      try {
        const [audio, voice] = await Promise.all([
          file ? decode(file, signal) : bells(scene, strikes),
          enter ? decode(scene, signal).catch(() => null) : null,
        ]);
        if (signal.aborted || !player.audible) return ended();
        job.started = true;
        player.playSample(audio, { start, duration, gain, voice, enter, ended });
      } catch {
        job.controller.abort();
        ended();
      }
    },
  };
  return api;
}
