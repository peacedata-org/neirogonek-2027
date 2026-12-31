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

/** Дольше этого запись в 100 КБ не едет: закачка зависла, просим заново. Перебивка готова секунд за пятьдесят до конца песни */
const HUNG = 15_000;
const TRIES = 3;

/** Запись следующей реплики, взятая заранее: перебивки или того, что Аркадий скажет в игре. Он вступает, когда экран
 *  качает новый клип: по медленной сети запись не успевала начаться за три секунды или обрывалась посередине.
 *  Держим её и ту, что была до неё: в игре следующая приезжает, пока прежняя звучит или ещё только ждёт своей очереди.
 *  Каждая около 100 КБ */
export function makeTape() {
  let kept: { name: string; url: string }[] = [];
  let asked = "";
  let stop: AbortController | undefined;

  const find = (name: string) => kept.filter((x) => x.name === name)[0];
  async function load(name: string, tries: number): Promise<void> {
    const mine = (stop = new AbortController());
    const hung = setTimeout(() => mine.abort(), HUNG);
    try {
      const r = await fetch(`/voice/${name}`, { signal: mine.signal });
      const blob = r.ok ? await r.blob() : null;
      if (stop !== mine) return;
      asked = "";
      if (!blob) return;
      kept.push({ name, url: URL.createObjectURL(blob) });
      if (kept.length > 2) URL.revokeObjectURL(kept.shift()!.url);
    } catch {
      if (stop !== mine) return; // закачку сняли сами
      if (tries > 1) return load(name, tries - 1);
      asked = "";
    } finally {
      clearTimeout(hung);
    }
  }
  function drop() {
    const old = stop;
    asked = "";
    stop = undefined;
    if (old) old.abort();
  }

  return {
    /** Сервер назвал запись, которая скоро прозвучит. Не скачалась: попробуем ещё раз, когда он её назовёт снова */
    take(name: string) {
      if (refused || name === asked) return;
      if (asked) drop();
      const have = find(name);
      // Уже здесь и снова нужна: пусть следующая вытеснит не её
      if (have) return void (kept = kept.filter((x) => x !== have).concat(have));
      asked = name;
      void load(name, TRIES);
    },
    /** Откуда играть. Не успела скачаться: по адресу, как любую другую, а закачка плееру не мешает */
    url(name: string) {
      const have = find(name);
      if (have && !refused) return have.url;
      if (name === asked) drop();
      return voiceAt(name);
    },
    /** Страница уходит из эфира */
    close() {
      drop();
      for (const { url } of kept) URL.revokeObjectURL(url);
      kept = [];
    },
  };
}
