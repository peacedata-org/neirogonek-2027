/** Отдельный запрос за числами одного графика: пока ждём, второй раз не спрашиваем, после сбоя пробуем скорее,
 *  а ответ на прежний выбор новому не мешает. */
const AGAIN = 3000;

/** fresh: как часто спрашивать, мс */
export function asker<T>(fresh: number) {
  let asked = 0;
  /** Когда спрашивать снова */
  let next = 0;
  let busy = false;
  return {
    due: () => !busy && Date.now() >= next,
    /** null: пока ждали, выбрали другое. data пусто: не вышло */
    async ask(url: string): Promise<{ data: T | null; status: number } | null> {
      busy = true;
      const mine = ++asked;
      const got = await fetch(url, { signal: AbortSignal.timeout(9000) })
        .then(async (r) => ({ data: r.ok ? ((await r.json()) as T) : null, status: r.status }))
        .catch(() => ({ data: null, status: 0 }));
      if (mine !== asked) return null;
      busy = false;
      next = Date.now() + (got.data ? fresh : AGAIN);
      return got;
    },
    /** Ответ больше не нужен */
    drop() {
      asked++;
      busy = false;
      next = 0;
    },
  };
}
