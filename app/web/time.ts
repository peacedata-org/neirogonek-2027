/** Точное время по серверу. Часы телевизора бывают подведены руками и врут на минуты. */
let samples: number[] = [];
let ahead: number | null = null;
let heard = -1e9;

/** Сервер прислал своё время. Сообщение могло задержаться в пути, поэтому верим самому быстрому из последних. */
export function sync(server: number) {
  heard = performance.now();
  samples = [...samples, server - performance.now()].slice(-15);
  ahead = Math.max(...samples);
}
/** Считаем от счётчика, который не скачет, если часы телевизора подведут посреди вечера */
export const now = () => (ahead === null ? Date.now() : performance.now() + ahead);
/** Сервер на связи: он подаёт голос раз в четыре секунды. Wi-Fi пропадает молча, и сокет узнаёт об этом позже */
export const linked = () => performance.now() - heard < 6000;
/** Телевизор спал. Счётчик во сне мог стоять, и связь, пропавшая час назад, казалась бы живой: ждём, пока сервер отзовётся */
export const unheard = () => void (heard = -1e9);
