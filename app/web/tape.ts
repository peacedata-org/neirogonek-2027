import { voiceAt } from "./ahead.ts";

/** Запись следующей перебивки, взятая заранее. Аркадий вступает, когда экран качает новый клип: по медленной сети запись
 *  не успевала начаться за три секунды или обрывалась посередине. Держим одну, это около 100 КБ */
export function makeTape() {
  let kept = { name: "", url: "" };
  let asked = "";
  let stop: AbortController | undefined;

  async function load(name: string) {
    stop = new AbortController();
    const r = await fetch(`/voice/${name}`, { signal: stop.signal });
    const blob = r.ok ? await r.blob() : null;
    if (asked !== name) return;
    asked = "";
    if (!blob) return;
    // Прежняя давно отзвучала: следующую сервер готовит не раньше, чем через полминуты
    if (kept.url) URL.revokeObjectURL(kept.url);
    kept = { name, url: URL.createObjectURL(blob) };
  }
  function drop() {
    asked = "";
    if (stop) stop.abort();
  }

  return {
    /** Сервер назвал запись, которая скоро прозвучит. Не скачалась: попробуем ещё раз, когда он её назовёт снова */
    take(name: string) {
      if (name === kept.name || name === asked) return;
      if (asked) drop();
      asked = name;
      load(name).catch(() => {
        if (asked === name) asked = "";
      });
    },
    /** Откуда играть. Не успела скачаться: по адресу, как любую другую, а закачка плееру не мешает */
    url(name: string) {
      if (name === kept.name) return kept.url;
      if (name === asked) drop();
      return voiceAt(name);
    },
    /** Страница уходит из эфира */
    close() {
      drop();
      if (kept.url) URL.revokeObjectURL(kept.url);
      kept = { name: "", url: "" };
    },
  };
}
