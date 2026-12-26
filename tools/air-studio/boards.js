// Координаты двух листов в карте заданы в 1080 × 608.
// Как на телевизоре, ширина рабочего пространства всегда равна 100rem.
const rem = (px) => px / 10.8 + "rem";

const samples = [
  ["Название песни", "3,6 rem"],
  ["СМС-чат", "1,5 rem  /  700"],
  ["Караоке", "4 rem"],
  ["Субтитры", "2,7 rem"],
  ["Особый момент", "Vow"],
  ["Пульт", "Golos"],
];

const palette = [
  ["Эфир", ["Ночь", "#0B1C3A"], ["Золото", "#F3C465"], ["Сливки", "#FFF3D9"]],
  ["Слои", ["Субтитры", "#050A16"], ["Доска", "#7A1730"], ["Кнопки", "#2CC4B0"]],
  ["СМС-чат", ["Автор", "#D9BD7C"], ["Сообщение", "#E9E4D6"], ["Хозяин", "#C9263A"]],
  ["Пульт", ["Карточка", "#F3F2F0"], ["Действие", "#FFDD00"], ["Шкала", "#CFE6FF"]],
];

export function boards(doc, id) {
  if (id !== "D1" && id !== "D2") return [];
  const tv = doc.getElementById("tv");
  const layers = [];
  // Убираем сцену из кадра, но оставляем узлы, с которыми работает общий модуль часов.
  tv.dataset.m = "board";
  tv.querySelectorAll(".board-part").forEach((el) => el.remove());
  tv.style.background = id === "D1" ? "#14141b" : "#14151a";
  const css = doc.createElement("style");
  css.textContent = `
    #tv[data-m="board"] > :not(.board-part) { display:none !important }
    .board-part {
      font-family:"Noto Sans",system-ui,sans-serif;
      color:#faf9f2;
      white-space:nowrap;
      font-weight:700;
      line-height:1.2;
      display:flex;
      align-items:center;
    }
  `;
  doc.head.append(css);

  function part(name, x, y, w, h, text = "", size = 20) {
    const el = doc.createElement("div");
    el.className = "board-part";
    el.textContent = text;
    Object.assign(el.style, {
      left: rem(x),
      top: rem(y),
      width: rem(w),
      height: rem(h),
      fontSize: rem(size),
    });
    tv.append(el);
    layers.push([name, el]);
    return el;
  }

  if (id === "D1") {
    const green = "#e1fa53";
    part("Метка ТВ", 22, 10, 48, 46, "ТВ", 19).style.color = green;
    part("Шрифты ТВ", 76, 10, 580, 46, "PT Sans   →   Noto Sans   →   system-ui", 24);
    const scale = part("Единица измерения", 670, 10, 384, 46, "100 rem = ширина кадра", 17);
    Object.assign(scale.style, { justifyContent: "flex-end", color: "#b3b3bd", fontWeight: "400" });
    part("Разделитель", 24, 64, 1032, 1).style.backgroundColor = "#48484f";

    // Из исходного листа берём только шесть фрагментов кадров. Заголовки и размеры — живой текст.
    samples.forEach(([name, value], i) => {
      const x = 24 + (i % 2) * 522;
      const y = 74 + Math.floor(i / 2) * 175;
      const sample = part(name + " · образец", x, y + 41, 510, 119);
      Object.assign(sample.style, {
        backgroundImage: "url(/img/typeboard.webp)",
        backgroundRepeat: "no-repeat",
        backgroundSize: rem(1080) + " " + rem(608),
        backgroundPosition: rem(-x) + " " + rem(-y - 41),
      });
      part(name + " · заголовок", x + 45, y, 295, 38, name);
      const spec = part(name + " · " + (i < 4 ? "размер" : "шрифт"), x + 345, y, 160, 38, value, 17);
      Object.assign(spec.style, { justifyContent: "flex-end", color: i < 4 ? green : "#ff89b8" });
    });
  } else {
    // Образец вместе с подписью перемещается как одно целое. В подложке нет изображения палитры.
    palette.forEach(([label, ...colors], row) => {
      const y = 16 + row * 146;
      part("Раздел · " + label, 22, y, 152, 130, label, 26);
      colors.forEach(([name, color], column) => {
        const card = part(label + " · " + name, 182 + column * 295, y, 281, 130, "", 26);
        Object.assign(card.style, {
          backgroundColor: color,
          color: ["#0B1C3A", "#050A16", "#7A1730", "#C9263A"].includes(color) ? "#faf9f2" : "#12131e",
          border: rem(1) + " solid #50535e",
          borderRadius: rem(11),
          flexDirection: "column",
          alignItems: "flex-start",
          justifyContent: "center",
          paddingLeft: rem(15),
          gap: rem(4),
        });
        const title = doc.createElement("span");
        const hex = doc.createElement("code");
        title.textContent = name;
        hex.textContent = color;
        Object.assign(hex.style, { fontFamily: "monospace", fontSize: rem(24), fontWeight: "400" });
        card.append(title, hex);
      });
    });
  }
  return layers;
}
