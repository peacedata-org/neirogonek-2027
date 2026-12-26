import icon from "./brand/icon.svg?url";
type Entry = {
  title: string;
  artist: string;
  adult: boolean;
  cover: string;
  n: number;
  p: number;
  ordered: number;
  skipped: number;
  later: number;
  recalled: number;
  opening: { early: number; ended: number; played: number };
  broken: number;
  rate: number | null;
};
async function image(src: string) {
  if (!src) return null;
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
    return img;
  } catch {
    return null;
  }
}
export async function poster(
  songs: Entry[],
  single: boolean,
  order: string,
  first: boolean,
  format: number,
  ret: boolean,
  period: string,
  title: string,
  scope: string,
) {
  const t = single ? songs[0] : undefined;
  const imgs = await Promise.all(songs.map((x) => image(x.cover ? "/cover/" + encodeURIComponent(x.cover) : "")));
  const logo = await image(icon);
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  const c = canvas.getContext("2d")!,
    h = (canvas.height = format === 4 ? 1350 : 1920);
  const pct = (s: Entry) =>
    s.rate === null ? "—" : (s.rate * 100).toLocaleString("ru", { maximumFractionDigits: 1 }) + "%";
  const css = getComputedStyle(document.documentElement),
    ink = (k: string) => css.getPropertyValue("--" + k).trim();
  function box(x: number, y: number, w: number, height: number, r: number, bg: string) {
    c.fillStyle = ink(bg);
    c.beginPath();
    c.roundRect(x, y, w, height, r);
    c.fill();
  }
  function text(
    v: string,
    x: number,
    y: number,
    px: number,
    w = 600,
    col = "ink",
    max = 900,
    align: CanvasTextAlign = "left",
  ) {
    v = String(v);
    c.textAlign = align;
    c.fillStyle = ink(col);
    c.font = w + " " + px + "px Golos";
    while (c.measureText(v).width > max && px > 23) {
      px--;
      c.font = w + " " + px + "px Golos";
    }
    if (c.measureText(v).width > max) {
      while (c.measureText(v + "…").width > max && v.length) v = v.slice(0, -1);
      v += "…";
    }
    c.fillText(v, x, y);
  }
  function art(i: number, x: number, y: number, s: number) {
    box(x, y, s, s, s * 0.16, "track");
    const img = imgs[i];
    if (img) {
      const side = Math.min(img.width, img.height);
      c.save();
      c.clip();
      c.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, x, y, s, s);
      c.restore();
    } else text(songs[i]!.adult ? "18+" : "♪", x + s / 2, y + s * 0.63, s * 0.32, 680, "s1", s, "center");
  }
  box(0, 0, 1080, h, 0, "bg");
  c.save();
  c.translate(0, format === 9 ? 210 : 0);
  if (logo) c.drawImage(logo, 60, 40, 58, 68);
  text("Нейрогонёк", 132, 89, 40, 730);
  text(period, 1015, 86, 37, 500, "dim", 500, "right");
  const extra = format === 9 ? 40 : 0;
  if (t) {
    box(54, 162, 972, 1020 + extra, 42, "card");
    art(0, 109, 218, 180);
    text(t.title, 320, 295, 58, 730, "ink", 646);
    text(t.artist, 320, 363, 43, 500, "dim", 646);
    const { n: a, p } = t;
    text(
      ret ? "Слушали эфир от пяти минут" : first ? "Пропустили первую песню" : "Пропустили песню",
      108,
      518,
      45,
      560,
    );
    text(pct(t), 101, 740 + extra / 2, 196, 740, ret ? "good" : "ink");
    box(109, 795 + extra / 2, 855, 39, 13, "track");
    if (t.rate) box(109, 795 + extra / 2, (855 * a) / p, 39, 13, ret ? "s3" : "s2");
    text(
      t.rate === null ? "Недостаточно данных" : (ret ? "Вечера: " : "Пропуски: ") + a + " из " + p,
      109,
      920 + extra,
      50,
      640,
    );
    text(
      ret ? "Среди вечеров с этой первой песней" : t.rate === null ? "" : "Без пропуска: " + (p - a),
      109,
      1020 + extra,
      40,
      520,
      "dim",
    );
    if (p > 0 && p < 5) text("Мало данных для сравнения", 109, 1092 + extra, 38, 500, "dim");
    else if (!ret && !first) text("Заказы: " + t.ordered, 109, 1092 + extra, 38, 500, "dim");
  } else {
    text(title, 61, 225, 68, 750, "ink", 960);
    text(scope, 63, 288, 34, 470, "dim", 950);
    songs.forEach((s, i) => {
      const y = 338 + i * (170 + extra / 5),
        { n: a, p } = s;
      box(54, y, 972, 155 + extra / 5, 27, "card");
      art(i, 80, y + 23, 108);
      text(s.title, 215, y + 61, 40, 670, "ink", 550);
      text(s.artist, 215, y + 108, 32, 470, "dim", 550);
      const counts = {
        ordered: s.ordered,
        skipped: s.skipped,
        later: s.later,
        recalled: s.recalled,
        broken: s.broken,
        early: s.opening.early,
        ended: s.opening.ended,
        played: first ? s.opening.played : p,
      };
      const count = Object.hasOwn(counts, order) ? counts[order as keyof typeof counts] : null;
      text(
        count === null ? pct(s) : count.toLocaleString("ru"),
        985,
        y + 65,
        49,
        680,
        ret ? "good" : "ink",
        195,
        "right",
      );
      text(
        count === null ? (s.rate === null ? "Нет доли" : a + " из " + p) : (ret ? "От 5 мин: " : "Пропуск: ") + pct(s),
        985,
        y + 110,
        29,
        500,
        "dim",
        190,
        "right",
      );
    });
  }
  text(
    ret
      ? "Слушали эфир хотя бы 5 минут за вечер"
      : first
        ? "Пропуски первой песни без учебных переключений"
        : "Доля пропусков без учебных переключений",
    62,
    1260 + extra,
    36,
    500,
    "dim",
    965,
  );
  text("neirogonek.dorblustudio.ru", 62, 1310 + extra, 34, 570, "s1");
  c.restore();
  return canvas;
}
