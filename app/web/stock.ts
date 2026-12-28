/** Воркер одного клипа из запаса: качает его и держит у себя, странице отдаёт только ссылку. Выключили воркер, и место на
 *  диске свободно сразу, а не после сборки мусора. Сам Blob наружу не отдаём: у страницы он снова ждал бы её */
import { haul, PULSE } from "./haul.ts";

/** Вопросы страницы по порядку: null (запустился?), откуда качать, true (забирай целиком) */
export type Ask = null | true | { url: string; room: number };
/** alive: ответа пока нет, но воркер жив */
export type Answer = { size?: number; url?: string; why?: string; alive?: true };

let clip: Awaited<ReturnType<typeof haul>>;
async function answer(ask: Ask): Promise<Answer> {
  if (!ask) return {};
  if (ask !== true) {
    clip = await haul(ask.url, ask.room);
    return { size: clip.size };
  }
  const blob = await clip.take();
  return { size: blob.size, url: URL.createObjectURL(blob) };
}
onmessage = (e: MessageEvent<Ask>) => {
  const pulse = setInterval(() => postMessage({ alive: true } satisfies Answer), PULSE);
  void answer(e.data)
    .catch((x): Answer => ({ why: String(x) }))
    .then((x) => {
      clearInterval(pulse);
      postMessage(x);
    });
};
