// Координаты листов стиля заданы в 1080 × 608.
// Как на телевизоре, ширина рабочего пространства всегда равна 100rem.
const rem = (px) => px / 10.8 + "rem";

// Имена красок для листа D2. Значения и коды читаем из той же палитры, что и у эфира.
const editions = {
  chrome: {
    name: "ХРОМ",
    colors: ["Ярко-жёлтый", "Фуксия", "Серебристый", "Угольный", "Белый", "Графит"],
    roles: [
      "Название песни, караоке",
      "Акценты на титрах",
      "Подложка исполнителя",
      "Текст на ярких плашках",
      "Субтитры, СМС-чат",
      "Игровые доски, часы",
    ],
  },
};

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
  if (!/^D[1-3]$/.test(id)) return [];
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

  if (id === "D3") {
    clockBoard(doc, tv, part);
    return layers;
  }
  if (doc.documentElement.dataset.shot) {
    signalBoard(doc, tv, id, part);
    return layers;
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

function heading(doc, tv, part, id) {
  const { skin, shot } = doc.documentElement.dataset;
  const edition = editions[skin];
  const modern = !!shot;
  const clock = id === "D3";
  const ink = modern ? "var(--ink)" : "#0b1c3a";
  const accent = modern ? "var(--lime)" : "#f3c465";
  const title = { D1: "ШРИФТЫ", D2: "ПАЛИТРА", D3: "ЧАСЫ И ОТСЧЁТ" }[id];
  tv.style.background = "radial-gradient(circle,#34343b .095rem,transparent .11rem) 0 0/.88rem .88rem," + ink;
  Object.assign(part("Заголовок листа", 32, 25, clock ? 427 : 300, 58, title, clock ? 36 : 39).style, {
    fontFamily: modern ? "var(--display)" : "inherit",
    fontWeight: modern ? 400 : 700,
    letterSpacing: clock ? "normal" : "-.04em",
    background: accent,
    color: ink,
    justifyContent: "center",
    transform: skin === "chrome" ? "skewX(-7deg)" : "rotate(-2deg)",
    boxShadow: modern ? ".52rem .45rem var(--pink)" : "none",
  });
  const label = edition?.name ?? (modern ? "НУЛЕВЫЕ" : "КЛАССИКА");
  const tag = part("Название оформления", 654, 30, 392, 48, label + "  /  " + id, 23);
  tag.style.justifyContent = "flex-end";
  if (!clock || edition)
    Object.assign(tag.style, {
      fontFamily: "var(--type)",
      color: "var(--paper)",
      fontWeight: 850,
      letterSpacing: ".07em",
    });
  if (edition) {
    // Метки наклонной ленты между названием листа и подписью канала.
    const mark = part("Метка канала", 539, 37, 95, 32);
    Object.assign(mark.style, {
      transform: "skewX(-22deg)",
      background:
        "linear-gradient(90deg, var(--pink) 15%, transparent 15% 21%, var(--lime) 21% 37%, transparent 37% 43%, var(--aqua) 43%)",
    });
  }
}

function clockBoard(doc, tv, part) {
  const { skin, shot } = doc.documentElement.dataset;
  const modern = !!shot;
  const accent = modern ? "var(--lime)" : "#f3c465";
  heading(doc, tv, part, "D3");
  const clock = doc.getElementById("clock"),
    till = doc.getElementById("till");
  function sample(name, x, el, scale, caption, info) {
    const pane = part(name, x, 136, 493, 262);
    pane.style.justifyContent = "center";
    pane.style.background = modern ? "var(--violet)" : "#203b68";
    if (editions[skin]) pane.style.boxShadow = "inset 0 .5rem " + (el === clock ? "var(--pink)" : "var(--aqua)");
    pane.append(el);
    el.style.transform = "scale(" + scale + ")";
    const title = part(name + " · подпись", x, 424, 493, 41, caption, 27);
    title.style.color = accent;
    const note = part(name + " · пояснение", x, 478, 493, 80, info, 21);
    if (editions[skin]) {
      title.style.fontFamily = note.style.fontFamily = "var(--type)";
      note.style.color = "var(--paper)";
    }
    Object.assign(note.style, { fontWeight: 500, whiteSpace: "normal", lineHeight: "1.42", alignItems: "flex-start" });
  }
  sample(
    "Часы",
    33,
    clock,
    modern ? 2.75 : 1,
    "Местное время",
    modern
      ? "За минуту цифры заполняются снегом. В начале следующей снег осыпается."
      : "В правом верхнем углу экрана. Время меняется вместе с часами устройства.",
  );
  sample(
    "Отсчёт до Нового года",
    552,
    till,
    2.1,
    "Обратный отсчёт",
    "Появляется на 13 секунд каждые 15 минут. В последний час — каждые 5 минут.",
  );
  clock.style.width = modern ? "auto" : "36rem";
  if (!modern) {
    // Увеличиваем сам холст с цифрами, а не растягиваем готовую картинку.
    doc.getElementById("cl").style.height = "16rem";
    clock.style.marginRight = "7rem";
  }
  till.classList.add("on", "live");
  till.style.textAlign = "right";
  till.querySelector("span").style.display = "block";
  doc.dispatchEvent(new Event("clockboard"));
}

// Каждый образец — живой текст, включая подписи и коды красок.
function signalBoard(doc, tv, id, part) {
  const { skin } = doc.documentElement.dataset;
  const edition = editions[skin];
  const vars = doc.defaultView.getComputedStyle(doc.documentElement);
  const paint = (key) => "var(--" + key + ")";
  const paper = paint("paper"),
    ink = paint("ink");
  function line(name, x, y, w, h, text, size, style = {}) {
    const node = part(name, x, y, w, h, text, size);
    Object.assign(node.style, { fontFamily: "var(--type)", fontWeight: 700, color: paper, ...style });
    return node;
  }
  heading(doc, tv, part, id);
  if (id === "D1") {
    const samples = [
      ["Название песни", "Dela", 3.35, 400, "СНЕГ ДО УТРА", "ink", "lime"],
      ["Караоке", "Golos", 3.64, 850, "До самого утра", "lime", "ink"],
      ["СМС-чат", "Golos", 1.56, 650, "Включите песню про снег!", "ink", "paper"],
      ["Субтитры", "Golos", 2.7, 750, "Аркадий на связи", "paper", "ink"],
      ["Игра", "Dela", 4.35, 400, "Кто угадал?", "paper", "violet"],
      ["Особый момент", "Vow", 4.2, 600, "Вега и Орион", "paper", edition ? "violet" : "#211845"],
    ];
    samples.forEach(([role, font, size, weight, text, fg, bg], i) => {
      const x = 33 + (i % 2) * 519,
        y = 116 + Math.floor(i / 2) * 157;
      line(role + " · раздел", x, y, 236, 36, role, 21, { fontWeight: 800 });
      line(
        role + " · параметры",
        x + 217,
        y,
        276,
        36,
        font + "   " + String(size).replace(".", ",") + " rem  /  " + weight,
        17,
        {
          color: paint("aqua"),
          justifyContent: "flex-end",
        },
      );
      if (edition && i === 0) {
        // Как в эфире: название и артист на отдельных плашках, каждую можно передвинуть.
        line(role + " · образец", x, y + 43, 480, 60, text, size * 10.8, {
          fontFamily: "var(--display)",
          fontWeight: weight,
          letterSpacing: "-.034em",
          paddingLeft: rem(20),
          color: ink,
          background: paint("lime"),
          boxShadow: ".75rem .55rem var(--pink)",
          transform: "skewX(-6deg)",
        });
        line(role + " · исполнитель", x + 17, y + 101, 240, 35, "Декабрь", 21, {
          paddingLeft: rem(18),
          fontWeight: 850,
          color: ink,
          background: paint("aqua"),
          transform: "skewX(-6deg)",
        });
        return;
      }
      line(role + " · образец", x, y + 42, 493, 97, text, size * 10.8, {
        fontFamily: font + ", sans-serif",
        fontWeight: weight,
        fontStyle: font === "Vow" ? "italic" : "normal",
        letterSpacing: font === "Dela" ? "-.034em" : "-.02em",
        color: paint(fg),
        background: bg.startsWith("#") ? bg : paint(bg),
        paddingLeft: rem(23),
        transform: i === 0 ? "rotate(-1.5deg)" : "none",
        boxShadow: bg === "ink" ? "inset 0 0 0 .18rem #404048" : "none",
      });
    });
    return;
  }
  const colors = [
    ["lime", "Лайм", "Титр песни, активная строка"],
    ["pink", "Розовый", "Имя в чате, акценты"],
    ["aqua", "Мята", "Анонсы, рубрики новостей"],
    ["ink", "Тушь", "Фон титров, игровые доски"],
    ["paper", "Бумага", "Текст, фон сообщений"],
    ["violet", "Фиолетовый", "Заставки, куранты"],
  ];
  colors.forEach(([key, original, role], i) => {
    const name = edition ? edition.colors[i] : original;
    const detail = edition ? edition.roles[i] : role;
    const x = 32 + (i % 3) * 342,
      y = 125 + Math.floor(i / 3) * 235;
    const color = key === "ink" || key === "violet" ? paper : ink;
    line(name + " · цвет", x, y, 329, 218, "", 20, {
      background: paint(key),
      boxShadow: key === "ink" ? "inset 0 0 0 .2rem #4c4c54" : "none",
    });
    line(name + " · название", x + 16, y + 12, 298, 55, name, name.length > 10 ? 28 : 31, {
      fontFamily: "var(--display)",
      fontWeight: 400,
      color,
      letterSpacing: "-.04em",
    });
    line(
      name + " · код",
      x + 18,
      y + 68,
      294,
      36,
      vars
        .getPropertyValue("--" + key)
        .trim()
        .toUpperCase(),
      24,
      { fontFamily: "monospace", color },
    );
    line(name + " · роль", x + 18, y + 138, 294, 68, detail, 20, {
      whiteSpace: "normal",
      color,
      alignItems: "flex-end",
      fontWeight: 650,
    });
  });
}
