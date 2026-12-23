/** Точное время по серверу. Часы телевизора бывают подведены руками и врут на минуты. */
let samples: number[] = [];
let ahead: number | null = null;

/** Сервер прислал своё время. Сообщение могло задержаться в пути, поэтому верим самому быстрому из последних. */
export function sync(server: number) {
  samples = [...samples, server - performance.now()].slice(-15);
  ahead = Math.max(...samples);
}
/** Считаем от счётчика, который не скачет, если часы телевизора подведут посреди вечера */
export const now = () => (ahead === null ? Date.now() : performance.now() + ahead);
