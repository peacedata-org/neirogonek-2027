// Снимки состояний эфира для редактора. Каждую сцену открываем в свежем web/index.html.
// Внутри рамки нет сетевого клиента, звука или таймеров. Размеры задают стили самого ТВ.
// Пример одной партии с вопросами гостей: от сбора до счёта 4 : 4.
export const ownTotal = 8;
export const pictureAnswer = "Ворона и Лисица";
export const filmReply = "«Шуба» угадала! Плюс балл. А теперь припев — все вместе!";

export function program(doc, id) {
  const tv = doc.getElementById("tv");
  if (!/^(?:G(?:[06]\+|[0-9]|1[01])|R[1-9]|Z[1-8])$/.test(id)) return [];
  // На кадре нет кнопок наведения. Класс body.still скрыл бы и курсор редактора.
  for (const button of tv.querySelectorAll("#again2, #full")) button.hidden = true;
  const layers = [];
  const node = (selector) => tv.querySelector(selector);
  const layer = (name, target, text) => {
    const el = typeof target === "string" ? node(target) : target;
    if (text !== undefined) el.textContent = text;
    layers.push([name, el]);
    return el;
  };
  const make = (name, className = "") => {
    const el = doc.createElement("div");
    el.id = name;
    el.className = className;
    tv.append(el);
    return el;
  };
  const subtitle = (text) => {
    tv.classList.add("talk");
    node("#sub span").textContent = text;
    layer("Субтитры", "#sub");
  };

  // На снимке нужен только фрагмент внутри окна с видео, а не вся доска.
  // Положение и масштаб окна взяты из tv.css для .film в игре и в уроке.
  function film(key, lesson = false) {
    tv.classList.add("film");
    const clip = layer(lesson ? "Мультфильм" : "Видео на доске", "#clip");
    const video = node("#v");
    const [x, y, scale] = lesson ? [7.7, 7.6, 0.515] : [9.95, 12.5, 0.467];
    const poster = doc.createElement("img");
    if (!lesson) poster.dataset.answerPoster = "";
    poster.src = "/img/" + key + ".webp";
    poster.alt = "";
    Object.assign(poster.style, {
      position: "absolute",
      left: -x / scale + "%",
      top: -y / 0.5625 / scale + "%",
      width: 100 / scale + "%",
      height: 100 / scale + "%",
      pointerEvents: "none",
    });
    clip.style.overflow = "hidden";
    clip.append(poster);
    if (!lesson) {
      const back = make("back", "on");
      back.style.background = "black url(" + JSON.stringify(video.poster) + ") center / contain no-repeat";
      layer("Монитор студии", back);
    }
    video.style.display = "none";
  }

  if (id.startsWith("G")) {
    tv.dataset.m = "game";
    tv.classList.add("bg");
    const game = layer("Игровая доска", "#game");
    const q = "Кто в детстве боялся пылесоса?";
    const decision = "Какая команда угадала? Отметьте на телефоне";
    const next = "На телефоне: «Дальше»";
    const ask = (n, total) => "Вопрос " + n + " из " + total + ". На телефоне: «Показать ответ»";
    const titles = (rubric, score) => {
      if (rubric) layer("Рубрика", "#game header b", rubric);
      layer("Счёт команд", "#game header span", "Оливье " + score + " Шуба");
    };
    const hint = (text) => layer("Подсказка к ходу", "#game footer", text);
    if (id.startsWith("G0")) {
      const ready = id === "G0+";
      game.className = "rules collecting";
      layer("Название игры", "#game header b", "Вопросы от своих");
      layer("Задание", "#ask", ready ? "Можно начинать!" : "Передайте телефон по кругу");
      layer(
        "Подробности",
        "#ans",
        ready
          ? "Добавьте ещё вопросы или нажмите ОК, чтобы начать игру."
          : "Для старта нужно хотя бы 3 вопроса. Каждый может задать несколько.",
      );
      hint(ready ? "На пульте: «Начать игру»" : "Пульт → Игры → Вопросы от своих");
    } else if (id === "G1") {
      game.className = "rules";
      layer("Название игры", "#game header b", "Вопросы от своих");
      node("#intro").before(layer("Задание", "#ask", "Гости задают вопросы.\nАвтор молчит, остальные отвечают!"));
      // Ток-шоу собирается в talk.js после того, как на телефоне появился #wall.
      if (doc.documentElement.dataset.shot === "G1") return layers;
      node("#intro").innerHTML = table();
      layer("Блюда и телевизор", "#intro > svg");
      layer("Команда слева", "#intro p");
      layer("Команда справа", "#intro p + p");
      layer("Как получить очко", "#ans", "Первый верный ответ — очко команде!");
      layer("Ведущий", "#note", "Ведущий и судья Аркадий Мандаринов");
      hint("На телефоне: «Мы готовы» или «Повторить правила»");
    } else if (id === "G2") {
      game.className = "title";
      titles("", "0 : 0");
      node("#emblem").innerHTML = '<svg viewBox="-4 -8 208 150">' + EMBLEM + "</svg><b></b>";
      node("#emblem").style.animation = "none"; // В редакторе первый кадр анимации прозрачен.
      layer("Эмблема рубрики", "#emblem svg");
      layer("Название рубрики", "#emblem b", "Песня языком чиновника");
      layer("Суть раунда", "#ask", "Песню пересказали отчётом. Что за песня?");
    } else if (["G3", "G4", "G5"].includes(id)) {
      game.className = { G3: "ask", G4: "answer", G5: "react" }[id];
      titles("Вопрос от своих", id === "G5" ? "1 : 0" : "0 : 0");
      layer("Вопрос", "#ask", q);
      if (id === "G4") layer("Правильный ответ", "#ans", "Дядя Гена");
      if (id === "G5")
        layer("Реплика об исходе", "#note", "Очко команде Оливье. Всё верно. Быстро вы, я даже пошутить не успел.");
      hint(id === "G3" ? ask(1, ownTotal) : id === "G4" ? decision : next);
    } else if (id === "G6" || id === "G6+") {
      const solved = id === "G6+";
      game.className = solved ? "answer" : "ask";
      tv.classList.add("art");
      titles("Странная живопись", "0 : 0");
      layer("Картина", "#pic").src = "/web/art/p69.webp";
      if (solved) layer("Ответ под рамкой", "#ans", pictureAnswer);
      else layer("Вопрос под рамкой", "#ask", "Какая это басня?");
      hint(solved ? decision : ask(1, 8));
    } else if (id === "G7" || id === "G8") {
      game.className = (id === "G7" ? "ask" : "answer") + " big icons";
      titles("Ребус", "1 : 0");
      layer("Ребус", "#ask", "🛣️🔥😈🎸");
      if (id === "G8") {
        film("c9");
        layer("Разгадка", "#ans", "AC/DC — Highway to Hell");
      }
      hint(id === "G7" ? ask(5, 10) : decision);
    } else if (id === "G9") {
      game.className = "end";
      titles("Итоги", "4 : 4");
      layer("Итог игры", "#ask", "Ничья!");
      subtitle("Ничья. Победил, как обычно, ведущий.");
    } else if (id === "G10" || id === "G11") {
      const reaction = id === "G11";
      game.className = reaction ? "react" : "answer wordy";
      titles("Песня языком чиновника", reaction ? "0 : 1" : "0 : 0");
      film("c1");
      if (reaction) {
        layer("Реплика под клипом", "#note", filmReply);
      } else {
        layer("Исполнитель и название", "#ans", "Нина Бродская — Звенит январская вьюга");
      }
      hint(reaction ? next : decision);
    }
    return layers;
  }

  if (id === "R3") {
    tv.dataset.m = "rest";
    const live = node("#live");
    const report = doc.createElement("span");
    live.lastChild.replaceWith(report);
    live.querySelector("b").style.display = report.style.display = "inline-block";
    layer("Прямое включение", "#live b");
    layer("Строка репортажа", report, "Соня на месте событий. Пока без изменений");
    layer("Соня", "#cat");
    layer("Огонь в камине", "#fire");
    layer("Телевизор у камина", "#clip");
    subtitle("Наш корреспондент на месте событий.");
    return layers;
  }
  if (id.startsWith("R")) {
    tv.dataset.m = "story";
    tv.classList.add("bg");
    const story = layer("Доска передачи", "#story");
    const [kind, tag, page, title, text, note] = stories[id];
    story.className = kind;
    layer("Рубрика", "#story header b", tag);
    layer("Номер кадра", "#story header span", page);
    if (id === "R6") film("t41", true);
    layer("Заголовок", "#story h1", title);
    layer("Текст", "#story p", text);
    if (note) layer("Подпись", "#story .note", note).classList.add("on");
    layer("Дальше", "#story footer", "На телефоне: «Дальше»");
    return layers;
  }

  if (["Z1", "Z2", "Z3", "Z7"].includes(id)) {
    tv.classList.add("eve");
    tv.dataset.eve = { Z1: "host", Z2: "clock", Z3: "party", Z7: "film" }[id];
    tv.dataset.m = id === "Z7" ? "clip" : "studio";
    if (id === "Z1") {
      node("#hello").classList.remove("on");
      node("#board").classList.add("on");
      const card = node("#card");
      card.classList.add("on");
      card.innerHTML = "<span></span><small></small>";
      layer("Репетиция", make("eve-notice", "on"), "Репетиция");
      layer("Поздравление", "#card span", "С наступающим!");
      layer("Подпись", "#card small", "Осталось совсем чуть-чуть");
      subtitle("А если вы встречаете праздник вдвоём со мной, знайте: я очень рад такой компании.");
    } else if (id === "Z7") {
      // Заменитель тестовой записи: титр и цифру можно двигать отдельно от фона.
      tv.classList.add("eve-film");
      const clip = layer("Фон записи", "#clip");
      node("#v").style.display = "none";
      clip.style.background = "#133b68";
      const slide = doc.createElement("div");
      Object.assign(slide.style, {
        position: "absolute",
        inset: "0",
        display: "grid",
        placeContent: "center",
        justifyItems: "center",
        gap: "3.5rem",
        fontSize: "3.4rem",
        color: "white",
        lineHeight: "1.2",
      });
      slide.innerHTML = '<span></span><span style="font-size:12rem"></span><span></span>';
      clip.append(slide);
      layer("Титр записи", slide.children[0], "ТЕСТОВАЯ ЗАПИСЬ");
      layer("Счётчик", slide.children[1], "15");
      layer("Подпись счётчика", slide.children[2], "секунд до полуночи");
      layer("Источник видео", make("eve-credit", "on"), "Запись обращения");
    } else {
      const after = id === "Z3";
      const box = make("eve", after ? "on come" : "on last");
      box.innerHTML = CLOCK;
      const dial = layer("Куранты", "#eve .dial");
      const hands = dial.querySelectorAll("svg > path");
      const angles = after ? [0, 0, 6] : [359.5, 359.3, 318];
      hands.forEach((hand, i) => hand.setAttribute("transform", "rotate(" + angles[i] + ")"));
      layer("Подпись", "#eve .say span", after ? "С Новым" : "До Нового года");
      layer(after ? "Год" : "Последние секунды", "#eve .say b", after ? "2027 годом!" : "7");
      if (after) {
        box.querySelectorAll("i").forEach((spark, i) => {
          spark.innerHTML = '<svg viewBox="-100 -100 200 200">' + RAYS + "</svg>";
          Object.assign(spark.style, { animation: "none", opacity: [0.85, 0.6, 0.38][i] });
          spark.firstChild.style.transform = "scale(" + [0.92, 0.63, 0.42][i] + ")";
          layer("Залп " + (i + 1), spark);
        });
      }
    }
    return layers;
  }

  if (["Z4", "Z5", "Z6", "Z8"].includes(id)) {
    tv.dataset.m = "story";
    tv.classList.add("vowed");
    const box = make("moment-tv", "vow in on");
    box.dataset.k = { Z4: "host", Z5: "ask", Z6: "yes", Z8: "name" }[id];
    box.dataset.s = "s";
    box.innerHTML = VOW;
    const [tag, first, and, second, words] = box.querySelector(".say").children;
    and.hidden = id !== "Z6";
    const stars = box.querySelector(".sky");
    // Собираем оба рисунка в один неподвижный слой, чтобы звёзды перемещались вместе.
    const extra = box.querySelector(".sky.two");
    stars.querySelector("svg").append(extra.querySelector("g"));
    extra.remove();
    layer("Звёздное небо", stars);
    if (id !== "Z4") layer("Сияние", "#moment-tv .glow");
    if (id === "Z4") {
      layer(
        "Вступление Аркадия",
        words,
        "Друзья, я много говорю, такая работа. Но сейчас главное скажут без меня. Немного тишины: передаю слово.",
      );
    } else if (id === "Z5") {
      layer("Вопрос", first, "Давай поженимся?");
      const keys = doc.createElement("p");
      keys.className = "keys on";
      keys.style.opacity = "1";
      box.append(keys);
      layer("Подсказка для телевизора", keys, "ОК: дальше   Назад: к музыке");
    } else if (id === "Z6") {
      layer("Поздравительный титр", tag, "Поздравляем!");
      layer("Первое имя", first, "Вега");
      layer("Союз", and);
      layer("Второе имя", second, "Орион");
      layer(
        "Финальная реплика",
        words,
        "Будьте счастливы! Лучшие слова этого вечера прозвучали, и сказал их не я. Впервые этому рад.",
      );
      box.querySelectorAll(".burst").forEach((star, i) => {
        Object.assign(star.style, { animation: "none", opacity: [0.32, 0.48, 0.24, 0.56, 0.42][i] });
      });
      layer("Праздничный салют", "#moment-tv .shots");
    } else {
      layer("Имя", first, "Вега");
    }
  }
  return layers;
}

// Тип слайда, рубрика, номер, заголовок, основная строка и необязательная подпись.
// Данные из демо-сцен, без чтения комнат зрителей.
const stories = {
  R1: [
    "big",
    "Нулевой канал. Выпуск 1",
    "1 из 8",
    "Семейные новости",
    "Внимание, новости. Я репетировал этот выпуск перед зеркалом, и зеркало осталось довольно. Теперь ваша очередь.",
  ],
  R2: [
    "plain",
    "Новости о нас",
    "2 из 8",
    "Пирог признали успешным",
    "Мария Петровна испекла пирог с вишней, и его хватило всем. Я тоже однажды пёк. Получился отличный кирпич, на нём до сих пор держится наша студия.",
    "Рецепт изучает редакция",
  ],
  R4: [
    "big",
    "Агент 1",
    "3 из 8",
    "Вега",
    "Работа ювелирная. Прошу редакцию показать мне в записи, где я был в этот момент.",
    "✓ Миссия выполнена",
  ],
  R5: [
    "big",
    "«Высокопревосходительство новогоднего сто»",
    "3 из 13",
    "Вега",
    "Заслуженно. Я проверил дважды: искал там своё имя.",
  ],
  R6: [
    "toon",
    "Как это работает",
    "1 из 6",
    "Телефон теперь пульт",
    "Наведите камеру на код. Круг в середине: пауза. Стрелка вправо два раза: следующая песня.",
  ],
  R7: [
    "plain",
    "Тайные миссии",
    "1 из 1",
    "Агентов пока нет",
    "На телефоне откройте «Ещё» → «Гости», впишите всех и раздайте задания",
    "Телефон не подключён? Код: меню, «Показать QR-код»",
  ],
  R8: ["plain", "Агент 1. Задание", "2 из 8", "Рассмешите соседа, не рассказывая анекдот", "Чья это работа?"],
  R9: [
    "plain",
    "В номинации",
    "2 из 13",
    "«Высокопревосходительство новогоднего сто»",
    "За заслуги, которые видны только из-за этого стола. Побеждает…",
  ],
};

// Статичные фрагменты из web/intro.ts и web/rubrics.ts для «Вопросов от своих» и первой рубрики битвы.
const EMBLEM =
  '<path d="M42 14h96l22 22v94H42z" fill="#fff3d9"/><path d="M138 14v22h22z" fill="#d9b98a"/><path d="M58 50h84M58 66h84M58 82h50" stroke="#a9b6cc" stroke-width="6" stroke-linecap="round"/><g transform="rotate(-14 128 100)" fill="none" stroke="#e52320" stroke-width="5"><circle cx="128" cy="100" r="27"/><path d="M116 108a6 6 0 1 1-1-8M115 104V88l22-5v17M137 100a6 6 0 1 1-1-6" stroke-width="4"/></g>';
export function dishes() {
  const bit = (x, y, turn, color) =>
    `<rect x="-6.500" y="-6.500" width="13" height="13" rx="2.500" transform="translate(${x} ${y}) rotate(${turn})" fill="${color}"/>`;
  // Блюда команд, те же, что в мультике про битву. Середина и низ блюда в нуле
  const SALAD = `<path d="M-64-44q2-22 24-28 12-20 38-16 30-8 42 14 22 6 24 30z" fill="#ffe9b0"/>${[
    bit(-44, -56, 20, "#ff9d5c"),
    bit(-22, -74, -12, "#ff9d90"),
    bit(2, -60, 32, "#ff9d5c"),
    bit(16, -80, 14, "#fff3d9"),
    bit(30, -58, -20, "#ff9d90"),
    bit(50, -54, 28, "#ff9d5c"),
    bit(-24, -52, 8, "#fff3d9"),
  ].join(
    "",
  )}<g fill="#6fbf4a"><circle cx="-34" cy="-68" r="6"/><circle cx="-8" cy="-78" r="6"/><circle cx="-10" cy="-52" r="6"/><circle cx="15" cy="-52" r="6"/><circle cx="36" cy="-73" r="6"/><circle cx="-55" cy="-49" r="5"/></g><path d="M-70-46H70q0 46-44 46h-52q-44 0-44-46z" fill="#dff1ff"/><path d="M-70-46H70q0 7-1.500 13h-137q-1.500-6-1.500-13z" fill="#7ec8ff"/>`;
  const FUR = `<path d="M-52-32q-26 0-42 13 14 14 42 11zM52-26l16 1 24-15q-8 17 0 32l-24-9-16 1z" fill="#8fb8e6"/><circle cx="-73" cy="-21" r="4" fill="#0a2a63"/><path d="M-64-12q0-10 3-19H61q3 9 3 19z" fill="#ffe08a"/><path d="M-63-21q1-6 3.500-12h119q2.500 6 3.500 12z" fill="#ff9d5c"/><path d="M-61-30q10-50 61-50t61 50z" fill="#b8265e"/><path d="M-46-44q7.700-9 15.400 0t15.400 0 15.400 0 15.400 0 15.400 0 15.400 0M-31-61q7.700-9 15.400 0t15.400 0 15.400 0 15.400 0" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M-90-13H90q-9 13-32 13H-58q-23 0-32-13z" fill="#dff1ff"/>`;
  return { SALAD, FUR };
}

function table() {
  const OWN =
    '<path fill="#0b3f98" d="M0 0h200v140H0z"/><path d="M36 20h76q12 0 12 12v34q0 12-12 12H72L52 94V78H36q-12 0-12-12V32q0-12 12-12z" fill="#fff3d9"/><path d="M118 36h46q12 0 12 12v28q0 12-12 12v14l-16-14h-30q-12 0-12-12V48q0-12 12-12z" fill="#ffcf4a"/><text x="74" y="66" text-anchor="middle" font-size="48" font-weight="800" fill="#e52320">?</text><text x="141" y="77" text-anchor="middle" font-size="40" font-weight="800" fill="#0a2a63">!</text>';
  const { SALAD, FUR } = dishes();
  return `<svg viewBox="0 0 625 145" aria-hidden="true"><path d="M250 108l-13 14M340 108l13 14" stroke="#8a4b22" stroke-width="9" stroke-linecap="round"/><path fill="#fff3d9" d="M0 122h625v23H0z"/><path d="M0 122h625v14q-31.250 18-62.500 0${"t-62.500 0".repeat(9)}z" fill="#d8283c"/><rect x="201" y="0" width="188" height="112" rx="13" fill="#8a4b22"/><svg x="211" y="10" width="168" height="92" viewBox="10 0 180 98.500" preserveAspectRatio="xMidYMin slice">${OWN}</svg><g transform="translate(103 130) scale(1.100)">${SALAD}</g><g transform="translate(496 130) scale(.96)">${FUR}</g></svg><p>Кто слева, тот<b>Оливье</b></p><p>Кто справа, тот<b>Шуба</b></p>`;
}

// Та же разметка, что в parts/midnight-tv.ts, без проигрывателя и таймеров.
const marks = Array.from({ length: 12 }, (_, i) => `<path d="M0-88v${i % 3 ? 8 : 16}" transform="rotate(${i * 30})"/>`);
const CLOCK = `<div class="dial"><svg viewBox="-100 -100 200 200" aria-hidden="true"><circle r="97" fill="#f3c465"/><circle r="91" fill="#0b1c3a"/><g stroke="#f3c465" stroke-width="5">${marks.join("")}</g><path d="M0 8V-46" stroke="#fff3d9" stroke-width="8" stroke-linecap="round"/><path d="M0 10V-68" stroke="#fff3d9" stroke-width="5" stroke-linecap="round"/><path d="M0 16V-76" stroke="#e52320" stroke-width="2.500"/><circle r="6" fill="#f3c465"/></svg></div><div class="say"><span></span><b></b></div><i></i><i></i><i></i>`;
const RAYS = Array.from({ length: 16 }, (_, i) => {
  const a = (i * Math.PI) / 8;
  const at = (r) => `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
  return `<path d="M${at(i % 2 ? 30 : 42)}L${at(i % 2 ? 78 : 96)}"/>`;
}).join("");

// parts/moment-frame.ts: звёзды и салют с фиксированными координатами.
/** Звёзды рисуем один раз двумя картинками, дальше у слоёв меняется только прозрачность. */
function sky(count, seed) {
  let x = seed;
  const next = () => (x = (x * 48271) % 2147483647) / 2147483647;
  let dots = "";
  for (let i = 0; i < count; i++) {
    const r = (0.9 + next() ** 3 * 2.6).toFixed(1);
    const y = (next() ** 1.4 * 900).toFixed(0); // выше звёзд больше
    dots += `<circle cx="${(next() * 1600).toFixed(0)}" cy="${y}" r="${r}" opacity="${(0.35 + next() * 0.65).toFixed(2)}"/>`;
  }
  return `<svg viewBox="0 0 1600 900" preserveAspectRatio="none"><g fill="#fff3d9">${dots}</g></svg>`;
}
/** Один залп: лучи с искрой на конце. Разлетаются все вместе, движется целый слой */
function burst(color) {
  let rays = "";
  let sparks = "";
  for (const [from, to, count, r] of [
    [62, 92, 20, 2.2],
    [30, 54, 12, 1.7],
  ])
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 2 * Math.PI + from;
      const at = (d) => `${(100 + d * Math.cos(a)).toFixed(1)} ${(100 + d * Math.sin(a)).toFixed(1)}`;
      const [x, y] = at(to).split(" ");
      rays += `M${at(from)}L${at(to)}`;
      sparks += `<circle cx="${x}" cy="${y}" r="${r}"/>`;
    }
  return `<svg class="burst" viewBox="0 0 200 200"><path d="${rays}" stroke="${color}" stroke-width="1.3" stroke-linecap="round" opacity=".55"/><g fill="${color}">${sparks}</g></svg>`;
}
const VOW = `<div class="sky">${sky(70, 11)}</div><div class="sky two">${sky(34, 5)}</div><div class="glow"></div>
<div class="shots">${["#ffd98a", "#ff9db0", "#fff3d9", "#9fc4ff", "#ffd98a"].map(burst).join("")}</div>
<div class="say"><span></span><h1></h1><i>и</i><h1></h1><p></p></div>`;
