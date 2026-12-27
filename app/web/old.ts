/** Пульт и справку открывают и в старых браузерах, даже на телевизоре. Чего нет в Chrome 79, добавляем сами: сборка меняет
 *  только синтаксис. Стоит первым в странице. Телевизору этот файл не нужен: там новых методов нет вовсе */
const add = (where: object, name: string, value: unknown) =>
  name in where || Object.defineProperty(where, name, { value, configurable: true, writable: true });

// Chrome 86, Safari 14
add(Element.prototype, "replaceChildren", function (this: Element, ...kids: (Node | string)[]) {
  while (this.lastChild) this.lastChild.remove();
  this.append(...kids);
});
// Chrome 85, Safari 13.1. У нас ищут только строку, шаблоны сюда не дают
add(String.prototype, "replaceAll", function (this: string, what: string, by: string) {
  return this.split(what).join(by);
});
