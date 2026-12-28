/** Живые показы: слева настоящий экран эфира на снимке, рядом настоящий пульт. Нажимает сам гость или кнопка «Показать».
 *  Пульт не нарисован: это страница /remote без её скрипта, поэтому он меняется вместе с настоящим. */
import { TILES } from "../../tiles.ts";
import { CHANNELS } from "../channels.ts";
import { HEART, icon, playFace } from "../dom.ts";
import { moodArt, MOODS } from "../moods.ts";
import { mount as mountMidnight } from "../parts/midnight.ts";

const TV: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob<string>("./tv-*.webp", { eager: true, query: "?url", import: "default" })).map(
    ([path, url]) => [/tv-(\w+)/.exec(path)![1]!, url],
  ),
);

type Step = {
  text: string;
  /** Что на экране телевизора: снимок web/help/tv-ИМЯ.webp */
  tv: string;
  /** Куда нажать на пульте, чтобы перейти дальше. Пусто: здесь нажимать нечего */
  at?: string;
  /** Что поменялось на пульте к этому шагу */
  make?: (p: Pult) => void;
};

const SONGS: [string, string][] = [
  ["Тает салат", "Группа «Майонез»"],
  ["Мандарины", "ВИА «Долька»"],
  ["Ёлки-моталки", "Гирлянда"],
  ["Оливье, вернись", "Ложка и вилка"],
  ["Снег по колено", "Валенки"],
];
const CROSS = icon("M6 6l12 12M18 6L6 18");
const PADS: Record<string, [string, string]> = {
  up: ["M4 8h9M17 8h3M4 16h3M11 16h9M13 8a2 2 0 1 0 4 0 2 2 0 0 0-4 0M7 16a2 2 0 1 0 4 0 2 2 0 0 0-4 0", "Настройки"],
  left: ["M6 6v12M19 6l-9 6 9 6z", "Сначала"],
  right: ["M18 6v12M5 6l9 6-9 6z", "Дальше"],
  down: ["M9 14l-5-5 5-5M4 9h11a5 5 0 0 1 0 10h-3", "Вернуться"],
};

/** Пульт внутри показа: те же вкладки и кнопки, но без связи с эфиром */
class Pult {
  constructor(private root: ShadowRoot) {
    this.fill();
  }
  $ = (selector: string) => this.root.querySelector<HTMLElement>(selector)!;
  all = (selector: string) => this.root.querySelectorAll<HTMLElement>(selector);
  text(selector: string, text: string) {
    this.$(selector).textContent = text;
  }
  html(selector: string, html: string) {
    this.$(selector).innerHTML = html;
  }
  press(selector: string, on = true) {
    this.$(selector).setAttribute("aria-pressed", String(on));
  }
  open(page: string) {
    for (const p of ["home", "music", "screen", "guests", "more", "host", "learn"]) this.$(`#${p}`).hidden = p !== page;
    for (const b of this.all(".dock [data-t]"))
      b.setAttribute("aria-selected", String(b.dataset.t === (page === "guests" ? "more" : page)));
    this.$(".scroll").scrollTop = 0;
  }
  /** Режим эфира: «Клип», «Мы едим», «На ТВ» */
  mode(x: string, status: string) {
    for (const b of this.all("#screen [data-go]")) b.setAttribute("aria-pressed", String(b.dataset.go === x));
    this.text("#now small", status);
  }
  song(k: number, status = "Сейчас играет") {
    this.text("#now small", status);
    this.text("#now b", SONGS[k]![0]);
    this.text("#now span", `Дальше: ${SONGS[k + 1]![0]}`);
  }
  /** Строки списка. note: что стоит вместо артиста. Очередь или найденное: значки справа разные */
  list(rows: [k: number, note?: string][], found = false) {
    const row = ([k, note]: [k: number, note?: string]) => {
      const [title, who] = SONGS[k]!;
      const on = note === "Сейчас играет";
      const path = !note ? "M12 5v14M5 12h14" : found ? "M5 12.5l5 5L19 7.5" : "M6 6l12 12M18 6L6 18";
      const grip = note && !on && !found;
      return `<div class="row${on ? " on" : note ? " q mine" : ""}"><button><span><b>${title}</b></span><small>${note ?? who}</small></button><button class="${grip ? "grip" : "heart"}">${icon(grip ? "M5 8h14M5 12h14M5 16h14" : HEART)}</button>${on ? "" : `<button class="side">${icon(path)}</button>`}</div>`;
    };
    const head = (name: string, more = "") => `<div class="head"><h3>${name}</h3>${more}</div>`;
    const mine = rows.filter(([, note]) => note && note !== "Сейчас играет");
    const rest = rows.filter(([, note]) => !note);
    const now = rows.filter((x) => !mine.includes(x) && !rest.includes(x));
    this.$("#list").className = found ? "found" : "up";
    this.html(
      "#list",
      found
        ? rows.map(row).join("")
        : [
            ...now.map(row),
            mine.length ? head("Заказали") : "",
            ...mine.map(row),
            head("Дальше сами", '<button id="mix">Перемешать</button>'),
            ...rest.map(row),
          ].join(""),
    );
    this.text("#lists button", !found && mine.length ? `Очередь · ${mine.length}` : "Очередь");
  }
  /** Поле сверху, под ним только то, что нашлось. Пусто: обычная «Музыка» */
  find(text: string) {
    this.$(".body").classList.toggle("finding", !!text);
    (this.$("#find") as HTMLInputElement).value = text;
    this.$("#clear").hidden = !text;
  }
  /** На этом шаге нажимать нечего, а показать надо то, что ниже */
  scroll(selector: string) {
    this.$(".scroll").scrollTop = this.$(selector).offsetTop - 8;
  }
  strip(text: string, label = "Сейчас") {
    this.$("#strip").hidden = false;
    this.text("#strip span", text);
    this.text("#strip button", label);
  }
  /** Страница пульта приходит пустой: списки и подписи на ней ставит скрипт. Здесь вместо него мы */
  private fill() {
    const tile = (k: number) =>
      `<button><svg viewBox="0 0 200 104" preserveAspectRatio="xMidYMin slice" aria-hidden="true">${CHANNELS[k]!.art}</svg><b>${TILES[k]!.name}</b><small>${TILES[k]!.about}</small></button>`;
    const ids = TILES.map((_, k) => k).filter((k) => TILES[k]!.action !== "orders");
    this.html(
      "#plays",
      ids
        .filter((k) => TILES[k]!.game)
        .map(tile)
        .join(""),
    );
    this.html(
      "#shows",
      ids
        .filter((k) => !TILES[k]!.game)
        .map(tile)
        .join(""),
    );
    for (const [a, [path, name]] of Object.entries(PADS)) {
      this.$(`.pad [data-a=${a}] path`).setAttribute("d", path);
      this.text(`.pad [data-a=${a}] small`, name);
    }
    this.$(".pad .ok").innerHTML = playFace(false);
    this.html(
      "#party",
      `<h2 class="mem">Гости</h2><p class="tip">Впишите всех, кто за столом. Телефон нужен не каждому</p><form class="add"><input placeholder="Имя гостя"><button>Добавить</button></form><div class="list"></div><section class="spy" hidden><h2 class="mem">Тайные миссии</h2><div class="mine"></div><p class="tip">Нажмите на своё имя и получите задание на вечер</p><div class="g g2 free"></div></section>`,
    );
    this.html(
      "#news",
      `<h2 class="mem">Семейные новости</h2><p class="tip">Расскажите, что случилось у вас, и Аркадий объявит это в эфире</p><form><input placeholder="Что у вас нового?"><button>Прислать</button></form><div class="list"></div>`,
    );
    const eve = make("section");
    this.$("#teach").after(eve);
    mountMidnight(eve, () => {});
    this.press("#eve-remote .picks button");
    this.text("#eve-remote .tip", "Часы на экране показывают 21:40");
    this.text("#ownTip", "Придумайте вопросы о своей компании, Аркадий проведёт по ним игру");
    this.text("#code", "204 815");
    this.text("#pin", "3172");
    this.text("#where", SONGS[0]![0]);
    this.text("#song", `${SONGS[0]![1]}. Мчим с песней`);
    this.text("#eta", "Ещё 2:14");
    this.text("#reply", "Ответит с экрана");
    this.text("#memo", "Только в этой комнате, до трёх дней. Лишнее можно стереть.");
    this.$("#tune").hidden = false;
    this.text("#tune small", "Подбираем сами: всего понемногу");
    this.html("#tune .pics", moodArt("настр:новогоднее") + moodArt("настр:танцы"));
    this.text("#words summary small", "включены");
    this.text("#moved p", "Вовремя?");
    this.$("#off").hidden = true;
    this.volume(60);
    this.song(0);
    this.mode("clip", "Сейчас играет");
    this.list([[0, "Сейчас играет"], [1], [2], [3], [4]]);
    for (const e of this.all("a,button,input,textarea,summary")) e.tabIndex = -1;
  }
  volume(v: number) {
    const bar = this.$("#vol") as HTMLInputElement;
    bar.value = String(v);
    bar.style.setProperty("--p", `${v}%`);
    this.text(".vol output", v ? String(v) : "Без звука");
  }
  fact(...list: string[]) {
    return list.map((x) => `<div class="fact"><span>${x}</span><button>${CROSS}</button></div>`).join("");
  }
  /** Кнопки игры вместо стрелок */
  play(text: string, open: string, who = false) {
    this.open("screen");
    this.$("#screen").classList.add("gaming");
    this.$("#play").hidden = false;
    this.text("#ptext", text);
    this.text("#open", open);
    this.$("#open").classList.toggle("hold", open === "Показать ответ");
    this.$("#open").hidden = !open;
    this.$("#who").hidden = !who;
    this.html('#who [data-x="0"] span', "<small>Команда</small>Оливье");
    this.html('#who [data-x="1"] span', "<small>Команда</small>Шуба");
    this.mode("", "Идёт игра, музыка фоном");
  }
}

const tab = (name: string) => `.dock [data-t=${name}]`;
const SCENES: Record<string, Step[]> = {
  start: [
    {
      text: "На телевизоре открыт сайт. Наведите на код камеру телефона",
      tv: "hello",
      at: "#q-ok",
      make: (p) => (p.html("#off", CAMERA), off(p, true)),
    },
    {
      text: "Телефон стал пультом. Нажмите «Поехали»",
      tv: "ready",
      at: "#start",
      make: (p) => (off(p, false), started(p, false)),
    },
    { text: "Готово: пошли клипы", tv: "clip", make: (p) => (started(p, true), p.open("screen")) },
  ],
  phone: [
    {
      text: "Откройте сайт на телевизоре: код появится сам. Наведите на него камеру",
      tv: "hello",
      at: "#q-ok",
      make: (p) => (p.html("#off", CAMERA), off(p, true)),
    },
    {
      text: "Телефон стал пультом. Нажмите «Поехали»",
      tv: "ready",
      at: "#start",
      make: (p) => (off(p, false), started(p, false)),
    },
    {
      text: "Нужен второй телефон, а кода уже нет? Откройте «Пульт»",
      tv: "clip",
      at: tab("screen"),
      make: (p) => started(p, true),
    },
    { text: "Нажмите «Код пульта»", tv: "clip", at: "#screen [data-a=qr]", make: (p) => p.open("screen") },
    {
      text: "Код на экране. Наведите на него камеру второго телефона",
      tv: "code",
      at: "#screen [data-a=qr]",
      make: (p) => p.press("#screen [data-a=qr]"),
    },
    {
      text: "Второй пульт готов. Нажмите ещё раз, и код спрячется",
      tv: "clip",
      make: (p) => p.press("#screen [data-a=qr]", false),
    },
  ],
  digits: [
    {
      text: "Откройте на телефоне адрес пульта и введите код с экрана",
      tv: "hello",
      at: "#off form input",
      make: (p) => off(p, true),
    },
    {
      text: "Потом пароль и «Войти»",
      tv: "hello",
      at: "#off form button",
      make: (p) => type(p, "#off form", "204 815", "3172"),
    },
    { text: "Готово, это тот же вечер", tv: "ready", make: (p) => (off(p, false), started(p, false)) },
  ],
  second: [
    { text: "На телефоне откройте «Ещё»", tv: "hello", at: tab("more") },
    {
      text: "Откройте «Продолжить на другом экране»",
      tv: "hello",
      at: "#evening summary",
      make: (p) => p.open("more"),
    },
    {
      text: "Вот код и пароль. На втором телевизоре нажмите ▼ и наберите их",
      tv: "pad",
      at: "#evening .pass",
      make: (p) => ((p.$("#evening") as HTMLDetailsElement).open = true),
    },
    { text: "Экраны идут вместе", tv: "clip" },
  ],
  tabs: [
    { text: "«Игры»: игры, передачи и Аркадий. Внизу четыре вкладки, нажмите «Музыка»", tv: "clip", at: tab("music") },
    {
      text: "Здесь все песни, очередь и слова. Теперь «Пульт»",
      tv: "clip",
      at: tab("screen"),
      make: (p) => p.open("music"),
    },
    { text: "Пауза, громкость и режимы. И наконец «Ещё»", tv: "clip", at: tab("more"), make: (p) => p.open("screen") },
    {
      text: "Эта справка, ролики, код вечера и наша почта. Загляните в «Гости»",
      tv: "clip",
      at: "#toGuests",
      make: (p) => p.open("more"),
    },
    { text: "Имена, новости и свои вопросы", tv: "clip", make: (p) => p.open("guests") },
  ],
  volume: [
    { text: "Откройте «Пульт»", tv: "clip", at: tab("screen") },
    {
      text: "Ведите пальцем по полоске: влево тише, вправо громче",
      tv: "clip",
      at: "#vol",
      make: (p) => p.open("screen"),
    },
    {
      text: "Стало тише. Позвонили? Нажмите «Без звука»",
      tv: "clip",
      at: "#screen [data-a=mute]",
      make: (p) => p.volume(30),
    },
    {
      text: "Тишина. Нажмите ещё раз, и звук вернётся",
      tv: "clip",
      at: "#screen [data-a=mute]",
      make: (p) => (p.press("#screen [data-a=mute]"), p.volume(0)),
    },
    { text: "Снова слышно", tv: "clip", make: (p) => (p.press("#screen [data-a=mute]", false), p.volume(30)) },
  ],
  pause: [
    { text: "Нажмите большую кнопку в середине", tv: "clip", at: ".pad .ok", make: (p) => p.open("screen") },
    {
      text: "Всё замерло, остальные кнопки ждут. Нажмите «Продолжить»",
      tv: "pause",
      at: ".pad .ok",
      make: (p) => paused(p, true),
    },
    { text: "Едем дальше с того же места", tv: "clip", make: (p) => paused(p, false) },
  ],
  next: [
    {
      text: "На вкладке «Пульт» нажмите правую стрелку",
      tv: "clip",
      at: ".pad [data-a=right]",
      make: (p) => p.open("screen"),
    },
    {
      text: "На экране видно, что дальше. Нажмите ещё раз",
      tv: "again",
      at: ".pad [data-a=right]",
      make: (p) => (
        p.$(".pad [data-a=right]").classList.add("again"),
        p.text("#now small", "Ещё раз: следующая песня")
      ),
    },
    {
      text: "Играет следующая песня",
      tv: "next",
      make: (p) => (p.$(".pad [data-a=right]").classList.remove("again"), p.song(1)),
    },
  ],
  order: [
    { text: "Откройте «Музыка»", tv: "clip", at: tab("music") },
    {
      text: "Нажмите на поле. Можно и листать «Все песни»",
      tv: "clip",
      at: "#finder",
      make: (p) => p.open("music"),
    },
    {
      text: "Пара букв, и песня нашлась. Нажмите на неё",
      tv: "clip",
      at: "#list .row button",
      make: (p) => (p.find("олив"), p.list([[3]], true)),
    },
    {
      text: "Встала в очередь. «Сейчас» включит её сразу, ещё одно нажатие на песню отменит заказ",
      tv: "clip",
      make: (p) => (p.list([[3, "Вы заказали, следующая"]], true), p.strip("«Оливье, вернись» следующая")),
    },
  ],
  link: [
    {
      text: "На вкладке «Музыка» вставьте ссылку туда же, где ищут песни",
      tv: "clip",
      at: "#finder",
      make: (p) => p.open("music"),
    },
    {
      text: "Нажмите «Добавить в очередь»",
      tv: "clip",
      at: "#link button",
      make: (p) => {
        p.find("https://rutube.ru/video/…");
        p.$("#link").hidden = false;
        p.text("#link b", "Клип с Rutube");
        p.text("#link p", "Скачаем и поставим в очередь, обычно это минута");
        p.html("#list", "");
      },
    },
    {
      text: "Клип скачивается, обычно до минуты",
      tv: "clip",
      at: ".clip > span",
      make: (p) => {
        p.find("");
        p.$("#link").hidden = true;
        p.list([[0, "Сейчас играет"], [1], [3], [4]]);
        p.$("#list .head").insertAdjacentHTML(
          "beforebegin",
          `<div class="head"><h3>Заказали</h3></div><div class="row clip"><span><b>Клип с Rutube</b><small>Скачиваю, обычно до минуты</small></span><i>${icon("M12 4v11M7 10.5l5 5 5-5M5 20h14")}</i><button class="side">${CROSS}</button></div>`,
        );
      },
    },
    {
      text: "Готово: он уже в очереди",
      tv: "clip",
      make: (p) => (
        p.list([[0, "Сейчас играет"], [2, "Ваш заказ. Гирлянда"], [1], [3], [4]]),
        p.strip("«Ёлки-моталки» готов, следующий"),
        p.scroll("#rack")
      ),
    },
  ],
  mood: [
    { text: "На вкладке «Музыка» нажмите «Какое настроение?»", tv: "clip", at: "#tune", make: (p) => p.open("music") },
    { text: "Нажмите на карточку. Можно на несколько", tv: "clip", at: "#moods button:nth-child(3)", make: moodOpen },
    {
      text: "Поём хором! Рэп не любите? Включите «Без рэпа»",
      tv: "clip",
      at: "#taste [data-no='настр:рэп']",
      make: (p) => p.press("#moods button:nth-child(3)"),
    },
    { text: "Нажмите «Поехали»", tv: "clip", at: "#tuned", make: (p) => p.press("#taste [data-no='настр:рэп']") },
    { text: "Дальше играет то, что вы выбрали", tv: "next", make: moodShut },
  ],
  midnight: [
    { text: "На телефоне откройте «Ещё»", tv: "clip", at: tab("more") },
    {
      text: "Выберите, как встретить полночь. Аркадий и куранты стоят сами",
      tv: "clip",
      at: "#eve-remote .picks button:nth-child(2)",
      make: (p) => p.open("more"),
    },
    {
      text: "Хотите проверить? «Только куранты» покажет их прямо сейчас",
      tv: "clip",
      at: "#eve-remote [data-k=try] button:last-child",
      make: (p) => {
        p.press("#eve-remote .picks button:nth-child(1)", false);
        p.press("#eve-remote .picks button:nth-child(2)");
      },
    },
    { text: "В полночь всё начнётся само", tv: "bells" },
  ],
  words: [
    {
      text: "На вкладке «Музыка» нажмите «Слова песен»",
      tv: "clip",
      at: "#words summary",
      make: (p) => (
        p.open("music"),
        p.press("#music [data-a=kar]", false),
        p.text("#words summary small", "выключены")
      ),
    },
    {
      text: "Переключите «Слова на экране»",
      tv: "clip",
      at: "#music [data-a=kar]",
      make: (p) => ((p.$("#words") as HTMLDetailsElement).open = true),
    },
    {
      text: "Слова появились. Поют раньше, чем на экране? Нажмите «Слова отстают»",
      tv: "words",
      at: "#moved button:last-child",
      make: (p) => (p.press("#music [data-a=kar]"), p.text("#words summary small", "включены")),
    },
    {
      text: "Каждое нажатие сдвигает слова на чуть-чуть",
      tv: "words",
      make: (p) => (
        p.text("#moved p", "0,2 с раньше"),
        p.text("#words summary small", "сдвиг 0,2\u00a0с"),
        p.scroll("#finder")
      ),
    },
  ],
  game: [
    { text: "На вкладке «Игры» нажмите любую плитку", tv: "clip", at: "#plays button" },
    {
      text: "Аркадий читает правила. Нажмите «Мы готовы»",
      tv: "rules",
      at: "#open",
      make: (p) => p.play("Вопросы от своих. Аркадий объясняет правила", "Мы готовы"),
    },
    {
      text: "Подумали вслух? Подержите «Показать ответ» полсекунды",
      tv: "ask",
      at: "#open",
      make: (p) => p.play("Вопрос 1 из 5. Дайте всем подумать", "Показать ответ"),
    },
    {
      text: "Подержите команду, которая угадала",
      tv: "answer",
      at: '#who [data-x="0"]',
      make: (p) => p.play("Вопрос 1 из 5. Кто угадал? Подержите кнопку", "", true),
    },
    {
      text: "Очко команде «Оливье». Счёт ведётся сам",
      tv: "score",
      make: (p) => p.play("Вопрос 1 из 5. Слово ведущему", "Дальше"),
    },
  ],
  news: [
    { text: "Откройте «Ещё»", tv: "clip", at: tab("more") },
    { text: "Нажмите «Гости»", tv: "clip", at: "#toGuests", make: (p) => p.open("more") },
    {
      text: "Напишите новость и нажмите «Прислать»",
      tv: "clip",
      at: "#news form button",
      make: (p) => (p.open("guests"), type(p, "#news form", "Кот научился открывать холодильник")),
    },
    {
      text: "Она ждёт своей очереди",
      tv: "clip",
      at: "#news .fact",
      make: (p) => (type(p, "#news form", ""), p.html("#news .list", p.fact("Кот научился открывать холодильник"))),
    },
    { text: "И вот она в эфире", tv: "news", make: (p) => p.html("#news .list", "") },
  ],
  mission: [
    { text: "Откройте «Ещё»", tv: "clip", at: tab("more") },
    { text: "Нажмите «Гости»", tv: "clip", at: "#toGuests", make: (p) => p.open("more") },
    {
      text: "Впишите всех за столом",
      tv: "clip",
      at: "#party .add button",
      make: (p) => (p.open("guests"), type(p, "#party .add", "Вера")),
    },
    {
      text: "Теперь каждый нажимает своё имя",
      tv: "clip",
      at: "#party .free button",
      make: (p) => (
        type(p, "#party .add", ""),
        p.html("#party .list", p.fact("Вера", "Гена")),
        (p.$("#party .spy").hidden = false),
        p.html("#party .free", "<button>Вера</button><button>Гена</button>")
      ),
    },
    {
      text: "Задание видно только на этом телефоне. Прочитали: «Помню, спрятать»",
      tv: "clip",
      at: "#party .card .main",
      make: (p) => (
        p.html(
          "#party .mine",
          '<div class="card"><b>Вера, ваше задание</b><p>Здесь будет ваша тайная миссия</p><div class="g g2"><button class="main">Помню, спрятать</button><button>Отметить «Выполнено»</button></div></div>',
        ),
        p.html("#party .free", "<button>Гена</button>")
      ),
    },
    {
      text: "Никто ничего не видел. Раскроет всех плитка «Тайные миссии»",
      tv: "menu",
      make: (p) =>
        p.html(
          "#party .mine",
          '<div class="card"><b>Вера: задание спрятано</b><div class="g g2"><button>Напомнить</button><button>Отметить «Выполнено»</button></div></div>',
        ),
    },
  ],
  ask: [
    { text: "На вкладке «Игры» внизу нажмите «Аркадий»", tv: "clip", at: "#home .big [data-open=host]" },
    {
      text: "Напишите что угодно и нажмите «Сказать»",
      tv: "clip",
      at: "#ask button",
      make: (p) => (p.open("host"), type(p, "#ask", "Скажи тост за бабушку!")),
    },
    {
      text: "Аркадий думает пару секунд",
      tv: "clip",
      at: "#reply",
      make: (p) => (type(p, "#ask", ""), p.text("#reply", "Аркадий думает…")),
    },
    {
      text: "И отвечает вслух, с экрана",
      tv: "said",
      make: (p) => p.text("#reply", "За вас! Пусть салат не кончается, а «я на минутку» всегда значит «до утра»!"),
    },
  ],
  hush: [
    { text: "Аркадий разговорился. Откройте «Музыка»", tv: "said", at: tab("music") },
    { text: "Нажмите «Аркадий, тихо!»", tv: "said", at: "#hush", make: (p) => p.open("music") },
    {
      text: "Замолчал, и между песнями тихо. Соскучились? Нажмите ещё раз",
      tv: "clip",
      at: "#hush",
      make: (p) => p.press("#hush"),
    },
    { text: "Снова болтает", tv: "clip", make: (p) => p.press("#hush", false) },
  ],
  memory: [
    {
      text: "На странице Аркадия пролистайте до «Аркадий помнит» и нажмите крестик",
      tv: "clip",
      at: "#facts button",
      make: (p) => (
        p.open("host"),
        p.html("#facts", p.fact("Вера печёт пирог", "Гена боится пылесоса")),
        (p.$("#forget").hidden = false)
      ),
    },
    {
      text: "Одну запись стёрли. «Забыть всё» стирает остальные",
      tv: "clip",
      at: "#forget",
      make: (p) => p.html("#facts", p.fact("Гена боится пылесоса")),
    },
    {
      text: "Аркадий ничего не помнит. Кроме себя, конечно",
      tv: "clip",
      make: (p) => (p.html("#facts", ""), (p.$("#forget").hidden = true)),
    },
  ],
  dinner: [
    {
      text: "Принесли горячее: на вкладке «Пульт» нажмите «Мы едим»",
      tv: "clip",
      at: "#screen [data-go=rest]",
      make: (p) => p.open("screen"),
    },
    {
      text: "Музыка тише, в эфире кошка Соня. Поели? Нажмите «Клип»",
      tv: "rest",
      at: "#screen [data-go=clip]",
      make: (p) => p.mode("rest", "Сейчас играет"),
    },
    { text: "Громкость вернулась", tv: "clip", make: (p) => p.mode("clip", "Сейчас играет") },
  ],
  quiet: [
    {
      text: "Без пяти двенадцать нажмите «На ТВ»",
      tv: "clip",
      at: "#screen [data-go=tv]",
      make: (p) => p.open("screen"),
    },
    {
      text: "Эфир молчит. Встретили Новый год? Нажмите «Клип»",
      tv: "quiet",
      at: "#screen [data-go=clip]",
      make: (p) => p.mode("tv", "Эфир ждёт"),
    },
    { text: "Мы снова в эфире", tv: "clip", make: (p) => p.mode("clip", "Сейчас играет") },
  ],
};

const CAMERA = `<b>Камера телефона</b><span>Наведите на код с экрана, и появится ссылка</span><button id="q-ok" class="go" tabindex="-1">Открыть ссылку</button>`;
function off(p: Pult, on: boolean) {
  p.$("#off").hidden = !on;
  const form = p.$("#off form");
  if (!on || !form) return;
  form.hidden = false;
  p.text("#off > b", "Наведите камеру на телевизор");
  p.text("#off > span", "Или введите код вечера, его видно на любом пульте");
}
function started(p: Pult, on: boolean) {
  p.$("#start").hidden = on;
  p.$("#start").classList.toggle("first", !on);
}
function type(p: Pult, form: string, ...values: string[]) {
  p.all(`${form} input`).forEach((e, k) => ((e as HTMLInputElement).value = values[k] ?? ""));
}
function paused(p: Pult, on: boolean) {
  p.$(".pad .ok").innerHTML = playFace(on);
  p.text("#now small", on ? "Пауза. Нажмите ▶, чтобы продолжить" : "Сейчас играет");
  p.$("#hold path").setAttribute("d", on ? "M7 4v16l13-8z" : "M6 4h4v16H6zM14 4h4v16h-4z");
  for (const b of p.all(
    ".pad button:not(.ok), #screen .side [data-a=back], #screen .side [data-a=menu], #screen [data-go]",
  ))
    (b as HTMLButtonElement).disabled = on;
}
function moodOpen(p: Pult) {
  p.$("#taste").hidden = false;
  for (const e of p.$("#music").children) e.classList.toggle("away", e.id !== "taste");
  p.html(
    "#moods",
    Object.entries(MOODS)
      .map(([key, [title, note]]) => `<button>${moodArt(key)}<b>${title}</b><small>${note}</small></button>`)
      .join(""),
  );
}
function moodShut(p: Pult) {
  p.$("#taste").hidden = true;
  for (const e of p.$("#music").children) e.classList.remove("away");
  p.text("#tune small", "Подбираем сами: поём хором");
  p.html("#tune .pics", moodArt("настр:хором"));
}

/** Страница пульта и её стили, одна загрузка на все показы */
let source: Promise<string> | undefined;
async function load() {
  const page = new DOMParser().parseFromString(await (await fetch("/remote")).text(), "text/html");
  const sheets = [...page.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet]")].map((x) =>
    x.getAttribute("href")!,
  );
  const css = (await Promise.all(sheets.map(async (x) => (await fetch(new URL(x, location.origin))).text()))).join(
    "\n",
  );
  for (const e of page.querySelectorAll("script, #moment")) e.remove();
  // Внутри показа нет ни html, ни body: их правила достаются обёртке
  const own = css.replace(/:root/g, ":host").replace(/(^|[},\s])body(?=[\s{.,])/g, "$1.body");
  return `<style>${own}${FRAME}</style><div class="body"><div class="scroll">${page.querySelector("body > svg")!.outerHTML}${page.querySelector("main")!.outerHTML}</div>${page.querySelector(".dock")!.outerHTML}${page.querySelector("#off")!.outerHTML}<div id="hand" hidden><svg viewBox="0 0 48 60" aria-hidden="true"><path d="M17 5a5 5 0 0 1 10 0v20l12 3q6 2 5 8l-3 14q-2 8-10 8H20q-5 0-8-5L3 38q-2-4 2-6t7 1l5 5z" fill="#fff" stroke="#21201f" stroke-width="3" stroke-linejoin="round"/></svg></div></div>`;
}
const FRAME = `:host{display:block}.body{position:relative;width:100%;height:100%;overflow:hidden;font-size:16px;line-height:1.3;text-align:left}
.scroll{height:100%;overflow:auto;scrollbar-width:none}.scroll::-webkit-scrollbar{display:none}main{min-height:0;padding-bottom:92px}
.dock,#off,#hand,#strip{position:absolute}#list{min-height:0}.body.finding #hand:not([hidden]){display:block!important}#hand{z-index:20;left:-6px}.aim{outline:4px solid #ff6a00!important;outline-offset:2px}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}`;

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", html = "") => {
  const e = document.createElement(tag);
  e.className = cls;
  e.innerHTML = html;
  return e;
};
const PLAY = "M7 4v16l13-8z";
const STOP = "M6 4h4v16H6zM14 4h4v16h-4z";

export async function mount(box: HTMLElement) {
  const steps = SCENES[box.dataset.scene!];
  if (!steps) return;
  const stage = make(
    "div",
    "stage",
    `<div class="tele"><img alt="" width="960" height="540"></div><div class="hand"><div class="pult"></div></div>`,
  );
  const cap = make("p", "cap", "<b></b><span></span>");
  cap.setAttribute("aria-live", "polite");
  const sign = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const bar = make(
    "div",
    "bar",
    `<button type="button" aria-label="Предыдущий шаг">${sign("M15 5l-7 7 7 7")}</button><button type="button" class="run">${sign(PLAY)}<span></span></button><button type="button" aria-label="Следующий шаг">${sign("M9 5l7 7-7 7")}</button>`,
  );
  const [prev, run, next] = bar.children as unknown as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
  const img = stage.querySelector("img")!;
  const host = stage.querySelector<HTMLElement>(".pult")!;
  // Пульт на картинке незрячим не нужен: всё то же самое сказано подписью
  host.setAttribute("aria-hidden", "true");
  const root = host.attachShadow({ mode: "open" });
  box.replaceChildren(stage, cap, bar);

  let html = "";
  let i = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let p: Pult | null = null;

  function aim() {
    const at = steps![i]!.at;
    const target = p && at ? root.querySelector<HTMLElement>(at) : null;
    const hand = root.querySelector<HTMLElement>("#hand");
    if (!hand) return;
    hand.hidden = !target;
    if (!target) return;
    target.classList.add("aim");
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    const body = root.querySelector(".body")!.getBoundingClientRect();
    const k = body.width / host.clientWidth || 1;
    if (scroll.contains(target)) {
      const top = (target.getBoundingClientRect().top - body.top) / k + scroll.scrollTop;
      scroll.scrollTop = Math.max(0, top - host.clientHeight * 0.36);
    }
    const r = target.getBoundingClientRect();
    const x = (r.left - body.left) / k + Math.min(r.width / k / 2, 150);
    const y = (r.top - body.top) / k + Math.min(r.height / k / 2, 60);
    hand.style.transform = `translate(${x}px,${y}px)`;
  }
  function draw() {
    const step = steps![i]!;
    img.src = TV[step.tv]!;
    // Каждый шаг строим с начала: назад можно вернуться так же просто, как вперёд
    if (html) {
      root.innerHTML = html;
      p = new Pult(root);
      for (const s of steps!.slice(0, i + 1)) s.make?.(p);
      aim();
    }
    cap.children[0]!.textContent = `${i + 1} из ${steps!.length}`;
    cap.children[1]!.textContent = step.text;
    prev.disabled = !i;
    next.disabled = i === steps!.length - 1;
    const last = i === steps!.length - 1;
    run.children[0]!.firstElementChild!.setAttribute("d", timer ? STOP : PLAY);
    run.children[1]!.textContent = timer ? "Пауза" : last ? "Ещё раз" : "Показать";
  }
  function go(to: number) {
    i = Math.max(0, Math.min(steps!.length - 1, to));
    draw();
  }
  function halt() {
    clearTimeout(timer);
    timer = undefined;
  }
  /** Сколько держать шаг: успеть прочитать и посмотреть, куда нажали */
  function wait() {
    clearTimeout(timer);
    timer = setTimeout(
      () => {
        if (i + 2 >= steps!.length) halt();
        else wait();
        go(i + 1);
      },
      1800 + steps![i]!.text.length * 45,
    );
  }
  const by = (d: number) => () => {
    halt();
    go(i + d);
  };
  prev.onclick = by(-1);
  next.onclick = by(1);
  run.onclick = () => {
    if (timer) {
      halt();
      return draw();
    }
    if (i === steps.length - 1) i = 0;
    wait();
    draw();
  };
  // Нажали на пульт сами. Мимо кнопки: ничего страшного, рука покажет ещё раз
  root.addEventListener("click", (e) => {
    e.preventDefault();
    const aimed = root.querySelector(".aim");
    if (!aimed || !e.composedPath().includes(aimed)) return;
    by(1)();
  });
  draw();
  try {
    html = await (source ??= load());
    draw();
    box.classList.add("ready");
    // Поменялась ширина окна: рука возвращается на кнопку
    addEventListener("resize", aim);
  } catch {
    source = undefined; // без пульта остаются экран и подписи, этого хватает
    stage.classList.add("alone");
  }
}
