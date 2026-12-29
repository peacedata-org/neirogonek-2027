/** «Как это работает» на телефоне: ролик, пара слов и «Попробовать», которая показывает кнопку на самом пульте. */
import { type Lesson, LESSONS } from "../lessons.ts";

/** Ролик идёт, только пока он на экране */
const seen = new IntersectionObserver(
  (list) => {
    for (const { target, isIntersecting } of list) {
      const v = target as HTMLVideoElement;
      if (isIntersecting) v.play().catch(() => {});
      else v.pause();
    }
  },
  { threshold: 0.4 },
);

export function card({ toon, title, text }: Lesson, go?: () => void) {
  const box = document.createElement("article");
  const video = document.createElement("video");
  Object.assign(video, { muted: true, loop: true, playsInline: true, preload: "none", src: `/clip/toon.${toon}` });
  video.setAttribute("aria-label", title);
  video.onclick = () => (video.paused ? void video.play().catch(() => {}) : video.pause());
  const head = document.createElement("h3");
  const line = document.createElement("p");
  head.textContent = title;
  line.textContent = text;
  box.append(video, head, line);
  if (go) {
    const b = document.createElement("button");
    b.textContent = "Попробовать";
    b.onclick = go;
    box.append(b);
  }
  seen.observe(video);
  return box;
}

export function mountLearn(root: HTMLElement, go: (toon: string) => void) {
  root.append(...LESSONS.map((x) => card(x, () => go(x.toon))));
}

/** Урок идёт на телевизоре: тот же ролик и слова в руках у гостя */
export function follow(root: HTMLElement, toon = "") {
  if (root.dataset.toon === toon) return;
  root.dataset.toon = toon;
  const lesson = LESSONS.find((x) => x.toon === toon);
  root.replaceChildren(...(lesson ? [card(lesson)] : []));
}
