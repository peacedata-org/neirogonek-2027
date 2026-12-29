/** Часы телевизора вперёд: сроки, которые его страница считает от Date.now(), проходят без ожидания.
 *  page.clock из Playwright сюда не годится: он подменяет и таймеры, и performance.now, а рядом играет настоящее видео,
 *  и двигает он сразу все рамки, а нам нужна одна */
import type { Frame, Page } from "playwright-core";

type Skip = { ahead: number; ws: WebSocket | null };

/** Выполняется в странице раньше её скриптов: context.addInitScript(skippable). Трогает только телевизор, и в рамке тоже */
export function skippable() {
  if (!location.pathname.startsWith("/tv")) return;
  const skip: Skip = { ahead: 0, ws: null };
  Object.assign(window, { skip });
  const now = Date.now.bind(Date);
  Date.now = () => now() + skip.ahead;
  window.WebSocket = class extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      skip.ws = this;
    }
  };
}

/** Шаг короче самого короткого облака: между двумя взглядами оно не проскочит */
const STEP = 2000;
/** Ждёт условия и, пока его нет, понемногу двигает часы. go: с какого мига двигать, до него просто ждём */
export async function soon(at: Page | Frame, what: () => Promise<boolean>, ms: number, go = () => true) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(300)) {
    if (await what()) return true;
    if (!go()) continue;
    await at.evaluate((step) => {
      const { skip } = window as unknown as { skip?: Skip };
      if (!skip) throw new Error("часы не сдвинуть: странице не дали skippable");
      // Связи сейчас нет: ждём её по-настоящему
      if (skip.ws?.readyState !== WebSocket.OPEN) return;
      skip.ahead += step;
      // По сдвинутым часам сервер давно молчит, и страница порвала бы связь (web/live.ts). Подаём голос за него
      skip.ws.dispatchEvent(new MessageEvent("message", { data: '{"type":"ping"}' }));
    }, STEP);
  }
  return false;
}
