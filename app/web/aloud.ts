import type { Command, View } from "../shared.ts";

/** Что экрану делать с голосом, когда пришло состояние p. stop: замолчать, go on: ничего не менять.
 *  finished: номер реплики, которую здесь уже договорили. rewritten: пока шёл опенинг, слова сменили */
export function voicing(p: View, old: View | null, finished: number, rewritten = false): "start" | "stop" | "go on" {
  if (!p.say || !p.on || p.mode === "tv") return "stop";
  if (old ? old.sayn === p.sayn && !rewritten : !p.intro || p.sayn === finished) return "go on";
  // Связь вернулась, а перебивку уже договорили без нас: начинать её поздно, и прежняя реплика тем более устарела
  return p.told ? "stop" : "start";
}

/** Экран договорил реплику finished: что сказать серверу. null: он и так знает.
 *  Поля told нет: сервер откатили на прежний, said он не поймёт, и intro висел бы до первого нажатия */
export function ending(p: View | null, finished: number): Command | null {
  if (!p || !p.intro || p.sayn !== finished) return null;
  return p.told === undefined ? { a: "hush" } : { a: "said", x: finished };
}

/** Запись стоит, хотя её не доиграли. Кто остановил, решает tv.ts. Safari на iPad и iPhone делает это сам, когда рядом
 *  вступает видео со звуком, и ни ошибки, ни отказа не присылает */
export const stopped = (x: Pick<HTMLMediaElement, "paused" | "ended">) => x.paused && !x.ended;
