import { postcard } from "./emblems.ts";
import { postcards } from "./postcards.ts";

export const TABLE: Record<string, () => string> = {};
postcards.forEach((icons, i) => {
  TABLE["globe" + (7 + i)] = () => postcard(icons, i);
});
