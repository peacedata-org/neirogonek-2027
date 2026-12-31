type Media = { sounded: string[]; denied: string[] };

/** Телевизор, который ничего не открывает из памяти: так на форуме LG описывают webOS 22. Вместо blob: подсовываем пустую
 *  ссылку, и Chrome отвечает тем же «Format error», а страница видит адрес, который просила. Для addInitScript */
export const refuse = () => {
  const of = HTMLMediaElement.prototype;
  const src = Object.getOwnPropertyDescriptor(of, "src")!;
  const play = Object.getOwnPropertyDescriptor(of, "play")!.value as () => Promise<void>;
  const asked = new WeakMap<HTMLMediaElement, string>();
  const { sounded, denied } = Object.assign(window, { sounded: [], denied: [] } as Media);
  Object.defineProperty(of, "src", {
    ...src,
    get(this: HTMLMediaElement) {
      const real = src.get!.call(this) as string;
      return real.endsWith("/refused") ? asked.get(this) : real;
    },
    set(this: HTMLMediaElement, x: string) {
      const memory = x.startsWith("blob:");
      if (memory) asked.set(this, x);
      if (memory) denied.push(this.tagName);
      src.set!.call(this, memory ? `blob:${location.origin}/refused` : x);
    },
  });
  of.play = function () {
    this.addEventListener("playing", () => sounded.push(this.src), { once: true });
    return play.call(this);
  };
};
/** Адреса всего, что на странице с refuse и правда зазвучало */
export const sounded = () => (window as unknown as Media).sounded;
/** Чему отказали: AUDIO или VIDEO. Своего play такая попытка не даёт */
export const denied = () => (window as unknown as Media).denied;
