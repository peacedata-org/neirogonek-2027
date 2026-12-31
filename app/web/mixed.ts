import { pin } from "./pins.ts";
import { audio } from "./sound.ts";

/** Что эфиру нужно от голоса. Обычный <audio> всё это умеет сам */
export type Speech = Pick<
  HTMLMediaElement,
  | "src"
  | "currentTime"
  | "duration"
  | "paused"
  | "ended"
  | "volume"
  | "error"
  | "readyState"
  | "networkState"
  | "onended"
  | "onerror"
  | "play"
  | "pause"
>;

/** Голос мимо плеера. Телевизор LG не играет <audio> вместе с <video>, так пишет сама LG и советует для звука поверх видео
 *  Web Audio. 31 декабря 2026 на таком (Chrome 79) за десять минут оборвались одиннадцать реплик: голос отнимал звук у клипа,
 *  страница поднимала клип, и тот отнимал его назад. Ведёт себя как <audio>, поэтому tv.ts разницы не видит.
 *  Звуковую систему открываем на одну реплику: открытая держит около 25 МБ */
export function makeMixed(): Speech {
  let ctx: AudioContext | null = null;
  let out: GainNode | null = null;
  let node: AudioBufferSourceNode | null = null;
  let sound: AudioBuffer | null = null;
  let src = "";
  let volume = 1;
  let paused = true;
  let ended = false;
  let error: MediaError | null = null;
  /** С какой секунды записи начали и сколько тогда было на часах звуковой системы. Часы стоят, пока звук не разрешён */
  let from = 0;
  let began = 0;
  /** Который раз играем: запоздалый ответ прошлой попытки уже ничего не решает */
  let turn = 0;

  const at = () => (ctx && node ? Math.min(sound!.duration, from + ctx.currentTime - began) : from);
  function stop(tail = 0) {
    turn++;
    from = at();
    paused = true;
    const old = ctx;
    if (node) node.onended = null;
    ctx = out = node = null;
    if (!old) return;
    const close = () => void old.close().catch(() => {});
    if (tail) setTimeout(close, tail);
    else close(); // при сворачивании страницы таймеры могут уснуть раньше звука
  }
  async function load(to: AudioContext) {
    const r = await fetch(src);
    if (!r.ok) throw new Error(`voice ${r.status}`);
    return to.decodeAudioData(await r.arrayBuffer());
  }
  async function play() {
    if (!paused) return;
    if (ended) from = 0;
    paused = ended = false;
    error = null;
    const mine = ++turn;
    try {
      if (document.hidden) throw new Error("hidden");
      const to = (ctx = audio());
      if (!to) throw new Error("no audio context");
      if (to.state !== "running") void to.resume().catch(() => {});
      const got = sound || (await load(to));
      if (mine !== turn) return;
      sound = got;
      out = to.createGain();
      out.gain.value = volume;
      out.connect(to.destination);
      node = to.createBufferSource();
      node.buffer = got;
      node.connect(out);
      node.onended = () => {
        stop(1000); // LG отдаёт звук с опозданием около полсекунды: последнее слово ещё звучит
        ended = true;
        from = got.duration;
        if (me.onended) me.onended.call(document, new Event("ended"));
      };
      began = to.currentTime;
      node.start(0, from);
    } catch (e) {
      if (mine !== turn) return;
      stop();
      error = { message: e instanceof Error ? e.message : String(e) } as MediaError;
      throw e;
    }
  }

  // Свернули страницу или ушли на другой канал: плеер телевизор остановил бы сам, а этот звук играл бы дальше
  pin(document, "visibilitychange", () => document.hidden && !paused && stop());

  const me: Speech = {
    get src() {
      return src;
    },
    set src(x) {
      stop();
      src = x;
      sound = error = null;
      from = 0;
      ended = false;
    },
    get currentTime() {
      return at();
    },
    set currentTime(x) {
      from = x;
    },
    get volume() {
      return volume;
    },
    set volume(x) {
      volume = x;
      if (out) out.gain.value = x;
    },
    get duration() {
      return sound ? sound.duration : NaN;
    },
    get paused() {
      return paused;
    },
    get ended() {
      return ended;
    },
    get error() {
      return error;
    },
    get readyState() {
      return sound ? 4 : 0;
    },
    get networkState() {
      return paused || sound ? 1 : 2;
    },
    onended: null,
    onerror: null,
    play,
    pause: () => void (paused || stop()),
  };
  return me;
}
