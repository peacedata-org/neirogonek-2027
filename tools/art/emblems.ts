/** Только для печати в render.ts. Иллюстрации Twemoji © Twitter и соавторы,
 * https://github.com/jdecked/twemoji, https://creativecommons.org/licenses/by/4.0/
 * Меняем заливки, объединяем предметы, добавляем рамки, фон и фактуру живописи.
 */
import names from "../../app/node_modules/@iconify-json/twemoji/chars.json";
import icons from "../../app/node_modules/@iconify-json/twemoji/icons.json";
import { c, flakes, g, glow, sky, sparkle, vol } from "./kit.ts";

export function emblem(code: string, x: number, y: number, width: number) {
  const [first, second] = code.split("+");
  const draw = (s: string, dx: number, dy: number, w: number) => {
    const key = Array.from(s)
      .filter((a) => a !== "️")
      .map((a) => a.codePointAt(0)!.toString(16))
      .join("-");
    const name = names[key as keyof typeof names];
    const body = icons.icons[name as keyof typeof icons.icons]?.body;
    if (!body) throw new Error(s);
    return g(
      x + dx - w / 2,
      y + dy - w / 2,
      w / 36,
      body.replace(/fill="(#[0-9a-f]{6})"/gi, (_, color) => 'fill="' + vol(color) + '"'),
    );
  };
  return second
    ? draw(first!, -0.09 * width, -0.14 * width, 0.79 * width) + draw(second, 0.19 * width, 0.24 * width, 0.57 * width)
    : draw(first!, 0, 0, width);
}

export function postcard(code: string, seed: number) {
  return (
    sky("#182344", ["#ab4648", "#2b7771", "#5a5687", "#406997"][seed % 4]!, "#211733") +
    glow(640, 354, 260, "#ffe4b9", 0.31) +
    flakes(seed, 195, 30, 685) +
    c(640, 360, 301, "url(#gilt)") +
    c(640, 360, 292, "#653342") +
    c(640, 360, 280, "#f8dfaf") +
    emblem(code, 640, 354, 416) +
    sparkle(404, 184, 30) +
    sparkle(865, 539, 22)
  );
}
