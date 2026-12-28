/** Воркер одного клипа из запаса: качает его и держит у себя, странице отдаёт только ссылку. Выключили воркер, и место на
 *  диске свободно сразу, а не после сборки мусора. Сам Blob наружу не отдаём: у страницы он снова ждал бы её */
import { blank, haul, PULSE } from "./haul.ts";

/** Вопросы страницы по порядку: null (запустился?), откуда качать, true (забирай целиком). pieces: качать кусками. Клип
 *  сорвался, а куски от него есть: страница спросит этот же воркер ещё раз, и он продолжит с того же места */
export type Ask = null | true | { url: string; room: number; pieces?: boolean };
/** alive: ответа пока нет, но воркер жив. grew: и ещё один кусок лёг */
export type Answer = { size?: number; url?: string; why?: string; alive?: true; grew?: true };

const part = blank();
const grew = () => postMessage({ alive: true, grew: true } satisfies Answer);
let clip: Awaited<ReturnType<typeof haul>>;
async function answer(ask: Ask): Promise<Answer> {
  if (!ask) return {};
  if (ask !== true) {
    clip = await haul(ask.url, ask.room, undefined, ask.pieces ? part : undefined, grew);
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
