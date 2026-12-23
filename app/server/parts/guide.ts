/** «Как это работает»: уроки с мультиками на телевизоре. Аркадий рассказывает, текст рядом понятен и без звука. */
import type { Slide } from "../../shared.ts";
import { LESSONS } from "../../lessons.ts";
import { GUIDE } from "../../tiles.ts";
import type { Part } from "./part.ts";

const SLIDES = LESSONS.filter((x) => x.say).map((x): Slide => ({ kind: "toon", tag: GUIDE, stay: 14, ...x }));

export class Guide implements Part {
  receive() {
    return false;
  }
  view() {
    return null;
  }
  async slides() {
    return SLIDES;
  }
  save() {
    return null;
  }
}
