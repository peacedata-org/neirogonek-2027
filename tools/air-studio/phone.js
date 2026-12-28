// Для каждого макета редактор открывает чистый /frame/remote с разметкой p.html без скриптов.
import { CHANNELS, MOOD_ICONS, TILES, TOWER } from "/menu.js";
import { dishes, filmReply, ownTotal, pictureAnswer } from "./program.js";

const play = "M7 4v16l13-8z";
const pause = "M6 4h4v16H6zM14 4h4v16h-4z";
const icon = (d) => '<svg class="ic" viewBox="0 0 24 24"><path d="' + d + '"/></svg>';
const songs = [
  ["Снег до утра", "Декабрь"],
  ["Тёплые окна", "Фонари"],
  ["Неоновая зима", "Пятый этаж"],
  ["Полночный экспресс", "Платформа"],
  ["Варежки", "Метеосводка"],
  ["Считаем звёзды", "Воздушный змей"],
  ["Первый снег", "Белая линия"],
  ["До весны", "Ледокол"],
  ["Снежное радио", "Волна"],
  ["Мандарины", "Полюс"],
];

export function phone(doc, id, docked = false) {
  const $ = (sel) => doc.querySelector(sel);
  const all = (sel) => [...doc.querySelectorAll(sel)];
  const put = (sel, text) => {
    $(sel).textContent = text;
  };
  const make = (name, html, tag = "div") => {
    const node = doc.createElement(tag);
    node.id = name;
    node.innerHTML = html;
    return node;
  };
  const layers = [];
  function layer(name, target) {
    const node = typeof target === "string" ? $(target) : target;
    if (node && !node.closest("[hidden]")) layers.push([name, node]);
    return node;
  }
  function buttons(sel) {
    for (const b of all(sel)) {
      layer(
        b.querySelector("b")?.textContent ||
          b.getAttribute("aria-label") ||
          b.textContent.trim().replace(/^Команда/, "Команда "),
        b,
      );
    }
  }

  const solo = !docked && !/^(P|M[89]$)/.test(id);
  const wide = id === "M3" || id === "M5";
  const collecting = id.startsWith("G0");
  const page =
    {
      G0: "guests",
      "G0+": "guests",
      M1: "home",
      M9: "texting",
      P1: "home",
      P2: "music",
      P3: "music",
      P4: "music",
      P5: "music",
      P6: "host",
      P7: "guests",
      P8: "learn",
      P9: "home",
    }[id] || "screen";
  const tab = { texting: "screen", host: "home", learn: "more", guests: collecting ? "home" : "more" }[page] || page;
  const paused = id === "U1" || id === "M6";
  const game = /^[GR]/.test(id) || id === "M4" || id === "M5";
  const off = $("#off");
  off.hidden = true;
  for (const b of all(".dock button")) b.setAttribute("aria-selected", String(b.dataset.t === tab));
  for (const section of all("main > div")) section.hidden = section.id !== page;

  let screen = null;
  if (solo) {
    doc.body.classList.add("solo");
    const air = make("air", "", "section");
    $("main").before(air);
    if (id !== "A7" && id !== "M7") {
      screen = make("broadcast", "");
      screen.style.height = "100%";
      air.append(screen);
    }
    layer("Кадр эфира", air);
    const first = id === "M1" || id === "A8";
    if (first || id === "M6" || id === "M7") {
      const label = first ? "Включить эфир" : id === "M6" ? "Продолжить" : "Включить снова";
      const tip = first
        ? "Со звуком. Без Wi-Fi около 300 МБ в час"
        : id === "M7"
          ? "Клип не загрузился. Попробуйте ещё раз"
          : "";
      air.append(
        make(
          "veil",
          '<button id="begin"><svg viewBox="0 0 24 24"><path d="' +
            play +
            '"/></svg><span>' +
            label +
            "</span></button><small>" +
            tip +
            "</small>",
        ),
      );
      layer("Затемнение", "#veil");
      layer(label, "#begin");
      if (tip) layer(first ? "Расход трафика" : "Причина сбоя", "#veil small");
    }
    if (id === "M3") {
      doc.body.classList.add("touch");
      air.append(
        make(
          "over",
          '<button id="wide">' +
            icon("M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5") +
            '</button><button id="small">' +
            icon("M21 11V5H3v14h8M13 14h8v6h-8z") +
            "</button>",
        ),
      );
      layer("Затемнение кадра", "#over");
      layer("Во весь экран", "#wide");
      layer("Клип в окошке", "#small");
    }
    if (id === "A7" || id === "A8") {
      const bar = $("#tuning");
      const retry = id === "A8";
      const pct = retry ? "40%" : "90%";
      if (retry) {
        off.textContent = "";
        off.append(bar);
        off.hidden = false;
        off.classList.add("connecting");
        off.style.cssText = "background:#061d47;padding:8px";
        layer("Фон вместо пульта", off);
        $("main").hidden = $(".dock").hidden = true;
      } else {
        air.style.background = "#061d47";
        air.append(bar);
        bar.style.cssText = "position:absolute;top:50%;left:50%;transform:translate(-50%,-50%)";
      }
      $("#tuning a")?.remove();
      put("#tuning b", pct);
      put("#tuning span", retry ? "Ещё попытка" : "Запускаем");
      bar.style.setProperty("--progress", pct);
      layer("Индикатор целиком", bar);
      layer("Вырезка «Эфир»", "#tuning svg");
      layer("Этап загрузки", "#tuning span");
      layer("Процент", "#tuning b");
      layer("Лента прогресса", "#tuning i");
    }
  }

  function player() {
    put("#now small", paused ? "Пауза" : "Сейчас играет");
    put("#now b", "Декабрь — Снег до утра");
    put("#now span", "Дальше: Фонари — Тёплые окна");
    $("#now").classList.toggle("waits", paused);
    for (const b of all("[data-a=play]")) {
      b.querySelector("path").setAttribute("d", paused ? play : pause);
      b.ariaLabel = paused ? "Продолжить" : "Пауза";
      if (b.querySelector("span")) b.querySelector("span").textContent = b.ariaLabel;
    }
    const bar = $("#bar");
    bar.max = "240";
    bar.value = "78";
    bar.style.setProperty("--p", "32.5%");
    put("#seek span", "1:18");
    put("#seek span + span", "4:00");
    $("#vol").value = "60";
    $("#vol").style.setProperty("--p", "60%");
    put(".vol output", "60");
    put("#smsOn span", "Вкл");
    const mode = id === "S5" ? "rest" : id === "S6" ? "tv" : /^S/.test(id) ? "studio" : "clip";
    $('[data-go="' + mode + '"]').setAttribute("aria-pressed", "true");
  }

  function home() {
    if (id === "P9") {
      const lesson = make(
        "lesson",
        '<strong>Шаг 7 из 7</strong><b>Покажите код тем, кто хочет свой пульт</b><button id="got">Понятно</button><button>Пропустить туториал</button>',
      );
      lesson.className = "now";
      lesson.style.setProperty("--done", "1");
      $("main").prepend(lesson);
      layer("Подсказка", lesson);
      layer("Шаг обучения", "#lesson strong");
      buttons("#lesson button");
      $(".code").style.outline = "3px solid #ff7430";
      $(".code").append(
        make(
          "hand",
          '<svg viewBox="0 0 48 60"><path d="M17 5a5 5 0 0 1 10 0v20l12 3q6 2 5 8l-3 14q-2 8-10 8H20q-5 0-8-5L3 38q-2-4 2-6t7 1l5 5z" fill="#fff" stroke="#21201f" stroke-width="3"/></svg>',
        ),
      );
      $(".code").style.position = "relative";
      $("#hand").style.cssText = "position:absolute;left:45%;top:70%;z-index:5";
      $("#hand svg").style.animation = "none";
      layer("Рука", "#hand");
    }
    layer("Аркадий", "header .ava");
    layer("Логотип", "header picture img");
    layer("Код пульта", "header .code");
    if (solo) {
      $("#start").after(
        make(
          "has",
          icon("M3 5h18v13H3zM8 21h8") +
            "<span><b>Есть телевизор?</b><small>Эфир пойдёт на нём, а телефон станет пультом</small></span>",
          "button",
        ),
      );
      layer("Есть телевизор?", "#has");
    }
    const eve = make(
      "eve-tile",
      TOWER +
        '<span><time>23:55</time><b>Президент и куранты</b><small>Выключено: будут Аркадий и наши часы</small></span><i class="sw"></i>',
      "button",
    );
    $("#home .mem").before(eve);
    layer("Программа полуночи", eve);
    layer("Башня", "#eve-tile svg");
    layer("Переключатель", "#eve-tile .sw");
    TILES.forEach((t, k) => {
      if (t.action === "orders") return;
      const tile = make(
        "tile-" + k,
        '<svg viewBox="0 0 200 104" preserveAspectRatio="xMidYMin slice">' +
          CHANNELS[k].art +
          "</svg><b>" +
          t.name +
          "</b><small>" +
          t.about +
          "</small>",
        "button",
      );
      $(t.game ? "#plays" : "#shows").append(tile);
      layer(t.name, tile);
    });
    const mine = $("#mine");
    mine.hidden = false;
    mine.innerHTML = "<b>Вопросы от своих</b><small>Ещё один вопрос до старта</small>";
    layer("Вопросы от своих", mine);
    layer("Подсказка к сбору вопросов", "#mine small");
    for (const node of all("#home .mem")) layer(node.textContent, node);
    buttons("#home .big button");
  }

  function round() {
    doc.body.classList.add("gamer");
    $("#screen").classList.add("gaming");
    $(".dock [data-t=screen]").classList.add("airing");
    $("#play").hidden = false;
    const story = id.startsWith("R");
    const answer = ["M4", "M5", "G4", "G6+", "G8", "G10"].includes(id);
    const react = ["G5", "G11", "G2"].includes(id);
    const rules = id === "G1";
    const end = id === "G9";
    const slides = {
      R1: ["Семейные новости", "Внимание, новости! В репортажах хоть и нет слов «между тем», зато есть вы."],
      R2: ["Пирог признали успешным", "Проверка подтвердила: за столом не осталось ни крошки."],
      R3: ["Прямое включение", "Соня, наш корреспондент. Пока без изменений."],
      R4: ["Агент 1", "Миссия выполнена"],
      R5: ["Премия", "Награды нашли каждого"],
      R6: ["Телефон теперь пульт", "Наведите камеру на код. Нажмите на круг, чтобы поставить эфир на паузу."],
      R7: ["Агентов пока нет", "На телефоне откройте «Ещё» → «Гости», впишите всех и раздайте задания."],
      R8: ["Рассмешите соседа, не рассказывая анекдот", "Чья это работа?"],
      R9: ["В номинации", "«Высокопревосходительство новогоднего стола»"],
    };
    const [title, line] = slides[id] ||
      {
        G1: [
          "Вопросы от своих",
          "Гости задают вопросы. Автор молчит, остальные отвечают! Слева — «Оливье», справа — «Шуба». Первый верный ответ — очко команде!",
        ],
        G2: ["Песня языком чиновника", "Узнайте песню по пересказу в официальном стиле"],
        G3: ["Вопрос от своих", "Кто в детстве боялся пылесоса?"],
        G4: ["Вопрос от своих", "Кто в детстве боялся пылесоса?"],
        G5: ["Очко команде «Оливье»", "Слово ведущему"],
        G6: ["Картина", "Какая это басня?"],
        "G6+": ["Картина", "Какая это басня?"],
        G7: ["Ребус", "🛣️🔥😈🎸"],
        G8: ["Ребус", "🛣️🔥😈🎸"],
        G9: ["Ничья!", "Оливье 4 : 4 Шуба"],
        G11: ["Слово ведущему", filmReply],
      }[id] || ["Песня языком чиновника", "Мужчина и женщина в ходе долгого спора установили полную несовместимость."];
    const hint = story
      ? id === "R6" ? "Кадр 1 из 6" : "Кадр 2 из 7"
      : rules
        ? "Аркадий объясняет правила"
        : end
          ? "Итог игры"
          : (["G3", "G4", "G5", "G6", "G6+"].includes(id) ? `Вопрос 1 из ${ownTotal}. ` : "Вопрос 2 из 10. ") +
            (answer ? "Кто угадал? Подержите кнопку" : react ? "Слово ведущему" : "Дайте всем подумать");
    const reveal =
      { G4: "Дядя Гена", "G6+": pictureAnswer, G8: "AC/DC — Highway to Hell" }[id] ||
      "Нина Бродская — Звенит январская вьюга";
    const card = make(
      "read",
      (answer ? "<strong>" + reveal + "</strong>" : "<h2>" + title + "</h2>") + "<p>" + line + "</p>",
    );
    $("#play").prepend(card);
    put("#ptext", hint);
    $("#open").hidden = answer || end;
    $("#repeat").hidden = !rules;
    $("#who").hidden = !answer;
    if (answer) {
      const { SALAD, FUR } = dishes();
      for (const [k, name] of ["Оливье", "Шуба"].entries()) {
        const span = $('#who [data-x="' + k + '"] span');
        const box = k ? "-99 -86 198 90" : "-76 -97 152 102";
        span.innerHTML = `<svg aria-hidden="true" viewBox="${box}">${k ? FUR : SALAD}</svg>${name}`;
        layer("Значок «" + name + "»", span.firstChild);
      }
    }
    put("#open", rules ? "Мы готовы" : story || react ? "Дальше" : "Показать ответ");
    const finish = story ? "Закончить передачу" : end ? "Дальше, к песне" : "Закончить игру";
    put("#stop", id === "R6" ? "Вернуться в меню" : finish);
    if (!wide) {
      layer("Подсказка к ходу", "#ptext");
      layer("Карточка под кадром", card);
      layer(answer ? "Ответ" : "Заголовок", card.firstChild);
      layer("Пояснение", card.lastChild);
    }
    layer("Кому очко", "#who");
    buttons("#who button, #open, #repeat, #stop");
  }

  function controls() {
    if (solo) {
      $(".ring").before($("#seek"), $(".acts"));
      $(".acts").append($("#hush"));
      const speak = make("speak", "");
      speak.className = "g g2";
      speak.append($("#chat"), $("#texts"));
      $(".vol").after(speak);
      put("#chat small", "Спросить Аркадия");
      put("#texts small", "Написать в эфир");
      $(".ring + .side").hidden = true;
      put('[data-go="tv"] b', "Тишина");
      $('#screen [data-a="qr"]').lastChild.textContent = "Позвать экран";
    } else {
      const pad = {
        up: [
          "Настройки",
          "M4 8h9M17 8h3M4 16h3M11 16h9M13 8a2 2 0 1 0 4 0 2 2 0 0 0-4 0M7 16a2 2 0 1 0 4 0 2 2 0 0 0-4 0",
        ],
        left: ["Сначала", "M6 6v12M19 6l-9 6 9 6z"],
        right: ["Дальше", "M18 6v12M5 6l9 6-9 6z"],
        down: ["Вернуться", "M9 14l-5-5 5-5M4 9h11a5 5 0 0 1 0 10h-3"],
      };
      for (const [key, [name, path]] of Object.entries(pad)) {
        const b = $('.pad [data-a="' + key + '"]');
        b.querySelector("path").setAttribute("d", path);
        b.querySelector("small").textContent = name;
        b.ariaLabel = name;
      }
      $(".ok").innerHTML =
        '<svg viewBox="0 0 106 106"><path d="M36 28h12v38H36zM58 28h12v38H58z"/><path id="arc" class="arc" d="M9 53a44 44 0 0 0 88 0"/><text text-anchor="middle"><textPath href="#arc" startOffset="50%">Пауза</textPath></text></svg>';
    }
    if (game) round();
    else {
      if (!wide) {
        layer("Сейчас и дальше", "#now");
        layer("Сейчас играет", "#now b");
        layer("Следующая песня", "#now span");
      }
      if (solo) {
        layer("Перемотка", "#seek");
        layer("Шкала времени", "#bar");
        buttons("#seek button, .acts button");
      } else {
        layer("Пауза в шапке", "#hold");
        layer("Круг управления", ".pad");
        buttons(".pad button, .ring + .side button");
      }
    }
    if (!wide) {
      layer("Громкость", ".vol");
      layer("Аркадий", "#chat");
      layer("СМС-чат", "#texts");
      layer("Режимы эфира", ".four");
      buttons(".four button, .keys button");
    }
  }

  function music() {
    const route = id === "P2";
    const queue = id === "P4";
    const finding = id === "P5";
    const up = route || queue;
    const list = $("#list");
    list.className = up ? "up" : finding ? "found" : "all";
    $("#tip").hidden = true;
    if (route) {
      const way = $("#way");
      const at = way.getTotalLength() * 0.325;
      const pos = way.getPointAtLength(at);
      way.style.strokeDasharray = at + " " + way.getTotalLength();
      $("#sled").setAttribute("transform", "translate(" + pos.x + " " + pos.y + ")");
      put("#eta", "Ещё 2:42");
      put("#where", songs[0][0]);
      put("#song", songs[0][1] + ". Мчим с песней");
      $("#tune").hidden = false;
      put("#tune small", "Подбираем сами: всего понемногу");
      $("#tune .pics").innerHTML = MOOD_ICONS.join("");
      $("#words").open = true;
      put("#words summary small", "включены");
      put("#moved p", "Вовремя?");
      layer("Путь саней", "#trip");
      layer("Сани", "#sled");
      layer("Осталось времени", "#eta");
      layer("Название песни", "#where");
      layer("Исполнитель", "#song");
      layer("Перемотка", "#seek");
      layer("Водитель", ".drv .who");
      buttons("#hush, .acts button");
      layer("Настроение", "#tune");
      layer("Слова песен", "#words summary");
      layer("Караоке", '#music [data-a="kar"]');
      layer("Синхронизация слов", "#moved");
    } else {
      for (const node of all("#trip, .sheet, #words")) node.remove();
    }
    layer("Поиск и ссылка", "#finder");
    if (id === "P3") {
      const sift = $("#sift");
      sift.hidden = false;
      sift.innerHTML = ["Новогоднее", "Танцы"]
        .map((label, i) => `<button aria-pressed="false">${MOOD_ICONS[i]}<span>${label}</span></button>`)
        .join("");
      layer("Фильтр по настроению", sift);
    }
    if (finding) {
      $("#find").value = "снег";
      $("#clear").hidden = false;
      doc.body.classList.add("finding", "called");
      buttons("#out, #clear");
      $(".dock [data-t=screen]").classList.add("airing");
      doc.body.append(make("call", "<span>Началась Музыкальная битва</span><b>К кнопкам</b>", "button"));
      layer("Приглашение в игру", "#call");
    } else {
      for (const b of all("#lists button"))
        b.setAttribute("aria-selected", String(b.dataset.l === (up ? "up" : "all")));
      layer("Три списка", "#lists");
    }
    for (const [j, [title, artist]] of songs.entries()) {
      if (finding && !title.toLowerCase().includes("снег")) continue;
      const on = !j;
      // Как на пульте, кнопка появляется в заголовке после текущей песни.
      if (up && j === 1) {
        const head = doc.createElement("div");
        head.className = "head";
        head.innerHTML = '<h3>Дальше сами</h3><button id="mix">Перемешать</button>';
        list.append(head);
        layer("Перемешать", "#mix");
      }
      const row = make(
        "track-" + j,
        "<button><span><b>" +
          title +
          "</b></span><small>" +
          (on ? "Сейчас играет" : artist) +
          '</small></button><button class="heart" aria-pressed="' +
          (j === 1) +
          '">' +
          icon("M12 20.5C5 15.5 3 12 3 8.7A4.7 4.7 0 0 1 12 6.8a4.7 4.7 0 0 1 9 1.9c0 3.3-2 6.8-9 11.8z") +
          "</button>" +
          (on ? "" : '<button class="side" aria-label="Заказать">' + icon("M12 5v14M5 12h14") + "</button>"),
      );
      row.className = on ? "row on" : "row";
      list.append(row);
      layer(title, row);
      if (queue && j === 2) {
        row.classList.add("far");
        row.style.transform = "translateX(-44%)";
      }
      if (j === 1) {
        layer("Сердечко", row.querySelector(".heart"));
        layer("Заказать", row.lastChild);
      }
    }
    if (queue) {
      $("#strip").hidden = false;
      put("#strip span", "«Вьюга» теперь в конце очереди");
      put("#strip button", "Вернуть");
      layer("Отмена свайпа", "#strip");
      layer("Вернуть", "#strip button");
    }
  }

  function questions() {
    const ready = id === "G0+";
    const card = $("#guests section");
    card.id = "ownCard";
    if (collecting) {
      doc.body.classList.add("gamer");
      $("#guests").classList.add("questions");
      for (const node of all("#guests > div")) node.hidden = true;
    }
    put("#ownCard h2", "Вопросы от своих");
    $("#ownTip").before(
      make(
        "ownHelp",
        "Передавайте телефон по кругу. Каждый может добавить один или несколько вопросов с ответами.",
        "p",
      ),
    );
    $("#ownHelp").className = "tip";
    put("#ownTip", ready ? `Можно играть · ${ownTotal} вопросов` : "Собрано: 2 · для старта минимум 3");
    if (ready) {
      $("#own").after(make("ownNote", "Вопрос принят! Добавьте ещё один или передайте телефон дальше.", "p"));
      $("#ownNote").className = "tip";
      layer("Вопрос принят", "#ownNote");
    }
    $("#ownGo").hidden = false;
    $("#ownGo").className = "go";
    $("#ownGo").disabled = !ready;
    layer("Свои вопросы", card);
    layer("Название игры", "#ownCard h2");
    layer("Передача телефона", "#ownHelp");
    layer("Счётчик на пульте", "#ownTip");
    layer("Вопрос", "#own input");
    layer("Ответ", "#own input + input");
    buttons("#own button, #ownGo");
  }
  function guests() {
    questions();
    if (collecting) return;
    $("#party").innerHTML =
      '<h2 class="mem">Гости</h2><p class="tip">Впишите всех, кто за столом. Телефон нужен не каждому</p>' +
      '<form class="add"><input placeholder="Имя гостя"><button>Добавить</button></form>';
    $("#news").innerHTML =
      '<h2 class="mem">Семейные новости</h2><p class="tip">Расскажите, что случилось за год. Аркадий соберёт выпуск новостей</p>' +
      '<form><input placeholder="Что у вас нового?"><button>Прислать</button></form>';
    $("#moment").innerHTML =
      '<button class="quiet"><span><b>Особый момент</b><small>Сказать близкому самое важное</small></span>' +
      '<svg class="art" viewBox="0 0 96 84"><circle cx="48" cy="54" r="23" fill="none" stroke="#e29a00" stroke-width="9"/><path d="M37 8h22l9 10-20 20-20-20z" fill="#7fd4ff"/><path d="M37 8h22l-3 10H40z" fill="#d9f4ff"/><path d="M40 18h16l-8 20z" fill="#3fb0ee"/></svg></button>';
    layer("Гости", "#party");
    layer("Имя гостя", "#party form");
    layer("Семейные новости", "#news");
    layer("Новость", "#news form");
    layer("Особый момент", "#moment");
  }
  function learn() {
    layer("Как это работает", "#learn h1");
    layer("Обзор всех кнопок", "#tour");
    layer("Смотреть на телевизоре", "#learn [data-a=guide]");
    for (const [image, title, line] of [
      [
        "t41",
        "Телефон теперь пульт",
        "Наведите камеру на код. Круг в середине: пауза. Стрелка вправо два раза: следующая песня.",
      ],
      ["t42", "Песню выбирает каждый", "Нажмите на песню во вкладке «Музыка», чтобы поставить её в очередь."],
    ]) {
      // Статичный кадр урока внутри доски, без запуска медиаплеера.
      const card = make(
        image,
        '<div style="overflow:hidden;aspect-ratio:16/9"><img alt="" style="width:194%;display:block;transform:translate(-7.75%,-13.5%)" src="/img/' +
          image +
          '.webp"></div><h3>' +
          title +
          "</h3><p>" +
          line +
          "</p><button>Попробовать</button>",
        "article",
      );
      $("#learn").append(card);
      layer(title, card);
      layer("Кадр · " + title, card.firstChild);
      layer("Попробовать · " + title, card.lastChild);
    }
  }

  if (id !== "A8") {
    player();
    if (page === "home") home();
    if (page === "screen") controls();
    if (page === "music") music();
    if (page === "guests") guests();
    if (page === "learn") learn();
    if (page === "host") {
      put("#memo", "Можете рассказать что-нибудь о себе. Аркадий запомнит на этот вечер");
      layer("Аркадий", ".drv.top");
      layer("Вопрос", "#text");
      layer("Сказать", "#ask button");
      layer("Прошептать", "#whisper");
      layer("Готовые просьбы", "#host .g");
      buttons("#host [data-q]");
      layer("Память ведущего", "#host h2");
      layer("Пояснение", "#memo");
    }
    if (page === "texting") {
      layer("Заголовок чата", "#texting h1");
      layer("Правила чата", "#texting .tip");
      layer("Подпись", "#sms input");
      layer("Текст сообщения", "#sms textarea");
      layer("Счётчик", "#sms output");
      layer("Отправить", "#sms button");
      layer("Сообщения на экране", "#texting .sms-on");
    }
    if (!wide && id !== "P5") {
      layer("Панель вкладок", ".dock");
      for (const button of all(".dock button")) layer("Вкладка «" + button.textContent.trim() + "»", button);
    }
  }
  // Никакой отправки форм и переходов из редактора. Работа со слоями — в родительской странице.
  for (const a of all("a[href]")) a.removeAttribute("href");
  for (const b of all("button")) b.type = "button";
  for (const field of all("input, textarea")) field.readOnly = true;
  // В /frame/remote у HTML есть base для исходных картинок. SVG ссылаются на этот документ.
  for (const use of all('use[href^="#"], textPath[href^="#"]')) {
    use.setAttribute("href", new URL(use.getAttribute("href"), doc.URL).href);
  }
  return { layers, screen };
}
