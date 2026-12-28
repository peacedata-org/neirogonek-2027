/** Старый телефон из нынешнего Chrome: отнимаем у страницы то, чего нет в Chrome 79 и в Safari на iOS до 15.4 */
import type { BrowserContext, Page } from "playwright-core";

/** Методы и свойства. Выполняется в странице раньше её скриптов: context.addInitScript(methods) */
export function methods() {
  const drop = (from: object, ...names: string[]) => names.forEach((x) => Reflect.deleteProperty(from, x));
  for (const kind of [Array, String, Uint8Array]) drop(kind.prototype, "at");
  drop(Array.prototype, "findLast", "findLastIndex", "toSorted", "toReversed", "toSpliced", "with");
  drop(Object, "hasOwn", "groupBy");
  drop(String.prototype, "replaceAll");
  drop(Element.prototype, "replaceChildren");
  drop(AbortSignal, "timeout");
  drop(globalThis, "structuredClone");
  drop(HTMLFormElement.prototype, "requestSubmit");
  drop(HTMLDialogElement.prototype, "show", "showModal", "close");
  drop(Animation.prototype, "finished", "ready");
  // b.ariaPressed = "true" остаётся просто полем, атрибута нет
  drop(Element.prototype, ...Object.getOwnPropertyNames(Element.prototype).filter((x) => /^(role$|aria[A-Z])/.test(x)));
  // Свойство есть не в обоих крайних кадрах: до Chrome 84 это ошибка
  const { animate } = Element.prototype;
  Element.prototype.animate = function (this: Element, frames, options) {
    const all = frames as Keyframe[];
    const [first, last] = [all[0]!, all[all.length - 1]!];
    const names = all.flatMap(Object.keys).filter((x) => !["offset", "easing", "composite"].includes(x));
    if (names.some((x) => !(x in first && x in last)))
      throw new DOMException("Partial keyframes are not supported.", "NotSupportedError");
    return animate.call(this, frames, options);
  };
}

/** Чего браузер не поймёт в стилях: портим слово, и правило он отбросит сам, как настоящий старый */
const WORDS: [RegExp, string][] = [
  [/([{;])(inset|aspect-ratio|container-type|rotate|translate|scale):/g, "$1x-$2:"],
  [/([\d.])([sdl]vh|cqw|cqh)\b/g, "$1x$2"],
  [/(overflow(-[xy])?):clip/g, "$1:x-clip"],
  [/:(has|is)\(/g, ":x-$1("],
  [/:focus-visible/g, ":x-focus"],
];
/** dialog до iOS 15.4 незнакомый тег: ни места, ни рамки, и закрытый не спрятан */
const DIALOG =
  "dialog{display:inline;position:static;margin:0;padding:0;border:0;width:auto;height:auto;max-width:none;max-height:none;background:none;color:inherit;overflow:visible}";

/** Методы и стили вместе. Просветы между кнопками (gap во flex) так не убрать: до iOS 14.5 их нет */
export async function old(context: BrowserContext) {
  await context.addInitScript(methods);
  await context.route(/\.css$/, async (route) => {
    const response = await route.fetch();
    const css = WORDS.reduce((text, [from, to]) => text.replace(from, to), await response.text());
    await route.fulfill({ response, body: DIALOG + css });
  });
}

/** Свойства aria, которые до атрибута не дошли: их нет в web/old.ts */
export const mute = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("*")].flatMap((e) =>
      Object.keys(e)
        .filter((x) => /^(role$|aria[A-Z])/.test(x))
        .map((x) => `${x} у ${e.id || e.className || e.tagName}`),
    ),
  );
