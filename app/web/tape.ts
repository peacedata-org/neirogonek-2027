import { voiceAt } from "./ahead.ts";
import { send } from "./fail.ts";

/** Часть телевизоров не открывает звук из памяти, а по адресу играет ту же запись. Так на форуме LG описывают webOS 22
 *  (Chrome 87), и 31 декабря 2026 с Chrome 87 пришла та же ошибка: «Format error». Узнаём по первой неудаче, и дальше
 *  весь голос идёт по адресу */
let refused = false;
/** Можно ли давать этому браузеру запись из памяти */
export const remembers = () => !refused;
/** Запись не открылась. Была из памяти: ставит её же по адресу, и её можно играть снова. false: дело не в памяти */
export function byAddress(voice: HTMLMediaElement, name: string) {
  if (!voice.error || voice.readyState || !voice.src.startsWith("blob:")) return false;
  const why = (voice.error.message || "no words").slice(0, 120);
  if (!refused) send({ fail: `Voice by address: memory refused (${why})`, page: "screen" });
  refused = true;
  voice.src = voiceAt(name);
  return true;
}

/** Запись следующей реплики, взятая заранее: перебивки или того, что Аркадий скажет в игре. Он вступает, когда экран
 *  качает новый клип: по медленной сети запись не успевала начаться за три секунды или обрывалась посередине.
 *  Держим её и ту, что ещё может звучать, каждая около 100 КБ */
export function makeTape() {
  let kept = { name: "", url: "" };
  let last = "";
  let asked = "";
  let stop: AbortController | undefined;

  async function load(name: string) {
    stop = new AbortController();
    const r = await fetch(`/voice/${name}`, { signal: stop.signal });
    const blob = r.ok ? await r.blob() : null;
    if (asked !== name) return;
    asked = "";
    if (!blob) return;
    // В игре прежняя реплика ещё звучит, когда приходит следующая. Отпускаем ту, что была до неё
    if (last) URL.revokeObjectURL(last);
    last = kept.url;
    kept = { name, url: URL.createObjectURL(blob) };
  }
  function drop() {
    asked = "";
    if (stop) stop.abort();
  }

  return {
    /** Сервер назвал запись, которая скоро прозвучит. Не скачалась: попробуем ещё раз, когда он её назовёт снова */
    take(name: string) {
      if (refused || name === kept.name || name === asked) return;
      if (asked) drop();
      asked = name;
      load(name).catch(() => {
        if (asked === name) asked = "";
      });
    },
    /** Откуда играть. Не успела скачаться: по адресу, как любую другую, а закачка плееру не мешает */
    url(name: string) {
      if (name === kept.name && !refused) return kept.url;
      if (name === asked) drop();
      return voiceAt(name);
    },
    /** Страница уходит из эфира */
    close() {
      drop();
      for (const url of [last, kept.url]) if (url) URL.revokeObjectURL(url);
      last = "";
      kept = { name: "", url: "" };
    },
  };
}
