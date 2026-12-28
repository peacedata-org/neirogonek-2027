import * as menu from "/menu.js";
import { tubeDial } from "./tube-dial.js";

// Статичные состояния index.html. Все размеры, рамки и слои берём из штатного tv.css.
export function studio(doc, id, device) {
  if (!/^(A[1-6]|S[1-7]|U[1-5])$/.test(id)) return [];
  const get = (selector) => doc.querySelector(selector);
  const tv = get("#tv");
  const layers = [];
  function layer(name, target, text) {
    const node = typeof target === "string" ? get(target) : target;
    if (text !== undefined) node.textContent = text;
    layers.push([name, node]);
    return node;
  }
  function show(name, selector, text) {
    const node = layer(name, selector, text);
    node.classList.add("on");
    return node;
  }
  function announce() {
    show("Отсчёт до Нового года", "#till");
    get("#till span").textContent = "До Нового года";
    get("#till b").textContent = "5 дн. 16 ч 37 мин";
  }
  function subtitle(text) {
    tv.classList.add("talk", "open");
    layer("Реплика Аркадия", "#sub").firstElementChild.textContent = text;
  }
  function track() {
    const now = layer("Сейчас играет", "#now");
    now.classList.add("show");
    now.firstElementChild.innerHTML = "<span>Сейчас играет</span><b>Тает салат</b><i>Группа «Майонез»</i>";
  }
  function board() {
    get("#clip").style.display = "none";
    get("#board").classList.add("on");
  }
  function clip() {
    tv.dataset.m = "clip";
    tv.classList.add("covered");
  }
  // Никаких ссылок на живой вечер: у макета своя неподключаемая метка и маска вместо реквизитов.
  function qr(selector) {
    const pattern = Array.from({ length: 29 * 29 }, (_, i) => {
      const x = i % 29;
      const y = Math.floor(i / 29);
      return (i * 13 + x * y + x * x) % 17 < 8 ? `M${x} ${y}h1v1h-1z` : "";
    }).join("");
    const corners = ["0 0", "22 0", "0 22"]
      .map(
        (xy) =>
          `<g transform="translate(${xy})"><rect x="-1" y="-1" width="9" height="9" fill="white"/>
       <path fill-rule="evenodd" d="M0 0h7v7H0zM1 1h5v5H1zM2 2h3v3H2z"/></g>`,
      )
      .join("");
    layer("Учебный QR", selector + " .qr").innerHTML =
      `<svg viewBox="-1 -1 31 31" fill="#050a16" shape-rendering="crispEdges">
        <path d="${pattern}"/>${corners}
        <rect x="7" y="11" width="15" height="7" fill="white"/>
        <text x="14.5" y="16" font-size="4" font-weight="700" text-anchor="middle">ДЕМО</text>
      </svg>`;
    layer("Код и пароль", selector + " .codes", "Код ••• •••, пароль ••••");
  }

  for (const button of doc.querySelectorAll("#again2, #full")) button.hidden = true;
  tv.dataset.m = "studio";
  get("#hello").classList.remove("on");
  if (["A1", "A2", "A3"].includes(id)) {
    tv.classList.add("idle");
    board();
    get("#hello").classList.add("on");
    const modern = !!doc.documentElement.dataset.shot;
    get(device === "pc" ? '#ways a[href="/pc"]' : '#ways a[href="/tv"]').classList.add("on");
    if (modern) {
      const row = doc.createElement("div");
      row.className = "entry-row";
      get("#enter").textContent = "Ввести код вечера";
      row.append(get("#enter"), get("#ways"));
      tv.append(row);
    }
    layer("Продолжить другой вечер", "#enter");
    layer("Выбор экрана", "#ways");
    if (id === "A3") {
      show("Ввод кода вечера", "#pad");
      layer("Заголовок", "#pad > b");
      layer("Где взять код", "#pad > p");
      get("#slots").innerHTML = "<span>••• •••</span><span>пароль ····</span>";
      layer("Код и пароль", "#slots");
      const keys = layer("Клавиатура", "#keys");
      for (const key of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "⌫", modern ? "Назад" : "Закрыть"]) {
        const button = doc.createElement("button");
        button.textContent = key;
        if (key === "5") {
          button.className = "on";
          layer("Выбранная клавиша", button);
        }
        keys.append(button);
      }
    } else {
      const ready = id === "A2";
      layer("Доска приветствия", "#board");
      get("#hello").classList.toggle("ready", ready);
      if (!ready) qr("#hello");
      layer("Приветствие", "#hello b", ready ? "Пульт на связи" : "Это пульт");
      layer(
        "Подсказка",
        "#hello small",
        ready
          ? "Нажмите «Окей», и начнём"
          : "Наведите камеру или откройте на телефоне neirogonek.\u200bdorblustudio.ru\u200b/remote",
      );
      layer("Начать вечер", "#big");
      if (ready) layer("Показать QR-код", "#again", "Показать QR-код");
      else layer("Как это работает", "#first");
    }
  } else if (id === "A4") {
    clip();
    tv.classList.add("sung");
    track();
    show("Карточка подключения", "#code");
    qr("#code");
    layer("Заголовок", "#code b");
    get("#code")
      .querySelectorAll("p:not(.codes)")
      .forEach((p, i) => layer(`Шаг ${i + 1}`, p));
    layer("Другой вечер", "#code small");
    layer("Возврат к просмотру", "#code small:last-child");
  } else if (id === "A5") {
    tv.classList.add("covered");
    get("#clip").style.display = "none";
    const modern = doc.documentElement.dataset.shot === "A5";
    if (modern) {
      const ident = get("#ident");
      const suit = doc.documentElement.dataset.skin === "chrome" ? "orbit" : "orbitsignal";
      ident.classList.add("on", "orbit");
      ident.insertAdjacentHTML(
        "beforeend",
        `
        <div class="orbit-art" aria-hidden="true">
          <svg viewBox="0 0 1000 562" fill="none">
            <path fill="var(--violet)" d="M288 600 551 413 356 461 601 329 530 256 692 271 604 47 751 177 828-111 848 135 1004 0 936 200 1120 155 1084 598Z"/>
            <path fill="var(--pink)" d="M445 570 637 406 503 441 748 301 865 100 863 260 1070 42 1006 552Z"/>
          </svg>
          <svg class="orbit-ring" viewBox="0 0 1000 562" fill="none" stroke="var(--aqua)">
            <path d="M1092 157C898 233 605 307 422 380 97 498 23 581 340 495 590 455 921 279 1025 190" stroke-width="16"/>
            <path d="M1034 178C764 265 122 441 95 515 72 586 793 361 1037 182" stroke-width="5"/>
          </svg>
        </div>
        <div class="cosmonaut"><img src="/img/${suit}.webp" alt=""></div>
        <div class="orbit-stars" aria-hidden="true">
          <svg viewBox="0 0 1000 562">
            <path fill="var(--lime)" d="M602 162Q607 209 641 213Q605 216 600 263Q597 216 560 213Q596 210 602 162ZM665 129Q667 146 681 149Q667 151 665 171Q663 151 649 149Q663 146 665 129Z"/>
            <path fill="var(--paper)" d="M952 306Q954 333 980 337Q955 340 952 367Q949 340 924 337Q949 333 952 306ZM417 405l14 23 25-2-17 20 7 28-24-13-24 13 3-27-19-19 27-1Z"/>
          </svg>
        </div>`,
      );
    } else {
      const ident = show("Синий фон", "#ident");
      // У исходной заставки начальный и последний кадры пусты. Показываем фазу с бликом.
      const style = doc.createElement("style");
      style.textContent = "#ident.on,#ident.on>*{animation:none} #ident.on:after{display:none}";
      doc.head.append(style);
      const shine = doc.createElement("i");
      shine.style.cssText =
        "position:absolute;inset:-20% auto -20% 20%;width:16%;transform:rotate(14deg);background:linear-gradient(90deg,transparent,#fff5,transparent)";
      ident.prepend(shine);
      layer("Световая полоса", shine);
    }
    layer("Знак канала", "#ident > svg");
    layer("Название канала", "#ident b");
    layer("Подпись", "#ident span", modern ? "Нейрогонёк" : "Нейрогонёк: эфир");
    if (modern) layer("Космонавт", ".cosmonaut");
  } else if (id === "A6") {
    // Финальная композиция ролика уже совпадает со студией. Так ведущий и экран остаются отдельными.
    tv.classList.add("wait");
    get("#clip").style.display = "none";
    const still = layer("Экран после опенинга", "#still");
    const title = doc.createElement("span");
    title.textContent = still.childNodes[1].textContent;
    still.childNodes[1].replaceWith(title);
    layer("Знак на экране", "#still svg");
    layer("Название канала", title);
    layer("Подпись", "#still small");
  } else if (id === "S1") {
    subtitle("За вас! Пусть салат не кончается, а я не устану быть великолепным.");
  } else if (id === "S2") {
    subtitle("Пока вы выбирали следующую песню, я проверил микрофон. Слышно даже на кухне.");
    announce();
  } else if (id === "S3") {
    board();
    const card = show("Анонс на доске", "#card");
    card.innerHTML = "<small>Дальше в эфире</small><span>Танцы до утра</span><small>Группа «Гирлянда»</small>";
    layer("Заголовок анонса", "#card small");
    layer("Следующая песня", "#card span");
    layer("Исполнитель", "#card small:last-child");
    track();
  } else if (id === "S4") {
    tv.classList.add("bg");
    layer("Рамка монитора", "#set");
    get("#board").classList.add("on");
    const orders = menu.TILES.find((t) => t.action === "orders");
    const card = show("Карточка заказов", "#card");
    card.innerHTML = `<svg class="ic" viewBox="0 0 24 24"><path d="${orders.icon}"/></svg>
      <span></span><small>Откройте на пульте «Музыка» и выберите песню</small>`;
    layer("Конверт", "#card .ic");
    layer("Название рубрики", "#card span", orders.name);
    layer("Инструкция", "#card small");
    subtitle("Принимаю заявки. Ищите песню на пульте, во вкладке «Музыка».");
    announce();
  } else if (id === "S5") {
    tv.dataset.m = "rest";
    layer("Комната Сони", "#rest > svg");
    layer("Пламя камина", "#fire");
    layer("Соня", "#cat");
    const live = layer("Репортаж", "#live");
    const caption = doc.createElement("span");
    caption.textContent = live.lastChild.textContent;
    live.lastChild.replaceWith(caption);
    layer("Прямое включение", "#live b").style.display = "inline-block";
    layer("Строка репортажа", caption).style.display = "inline-block";
    get("#cat b").style.cssText = "opacity:.9;transform:translate(1rem,-.8rem)";
    get("#glow").style.opacity = ".75";
    const snow = layer("Снег за окном", "#snow");
    snow.firstElementChild.style.transform = "translateY(25rem)";
  } else if (id === "S6") {
    tv.dataset.m = "tv";
    get("#clip").style.display = "none";
    standby(doc, layer);
  } else if (id === "S7") {
    tv.dataset.m = "menu";
    tv.classList.add("bg");
    tv.style.setProperty("--px", "-6px");
    tv.style.setProperty("--py", "-4px");
    layer("Рамка монитора", "#set");
    // В стоп-кадре нужен конец появления, иначе меню прозрачно, а плитка закрыта помехами.
    layer("Меню", "#menu").style.animationDelay = "-0.25s";
    const pick = 1;
    layer("Описание выбора", "#about", menu.TILES[pick].about).style.display = "inline-block";
    const tiles = layer("Сетка каналов", "#tiles");
    menu.TILES.forEach(({ name }, i) => {
      const tile = doc.createElement("div");
      tile.className = i === pick ? "tile on" : "tile";
      tile.dataset.about = menu.TILES[i].about;
      tile.innerHTML = `<svg viewBox="0 0 200 140" preserveAspectRatio="xMidYMin slice">${menu.CHANNELS[i].art}</svg>
        <i>${i + 1}</i><b></b><u></u>`;
      tile.querySelector("b").textContent = name;
      if (name.length > 18) tile.querySelector("b").classList.add("long");
      tile.querySelector("u").style.animationDelay = "-0.32s";
      tiles.append(tile);
      layer(`${i + 1}. ${name}`, tile);
    });
    const own = doc.createElement("div");
    own.className = "own-line";
    own.dataset.about = "Пульт → Игры → Вопросы от своих";
    own.innerHTML = "<b>Вопросы от своих</b><span>Добавьте ещё один вопрос на пульте</span>";
    tiles.append(own);
    layer("Вопросы от своих", own);
    layer("Подсказка к сбору вопросов", own.lastChild);
    layer("Справка", "#learn");
    layer("Подключить пульт", "#pair");
    layer("Полный экран", "#wide", "Выйти из полноэкранного режима");
    announce();
  } else if (id === "U1") {
    clip();
    tv.classList.add("off");
    const pause = layer("Затемнение", "#pause");
    const label = doc.createElement("span");
    label.textContent = pause.textContent;
    pause.textContent = "";
    pause.append(label);
    layer("Пауза", label);
  } else if (id === "U2") {
    show("Подтверждение полного экрана", "#hud", "На весь экран: нажмите любую клавишу");
    subtitle("Добрый вечер. Салат на столе, я на экране.");
    announce();
  } else if (id === "U3") {
    get("#v").removeAttribute("poster");
    const warn = show("Нет связи", "#warn", "Клипы не загружаются. Проверьте интернет");
    const retry = doc.createElement("button");
    warn.append(retry);
    layer("Повторить попытку", retry, "ОК: включить снова");
    subtitle("Здравствуйте. Я Аркадий Мандаринов.");
    announce();
  } else if (id === "U4") {
    clip();
    track();
    const panel = show("Настройки плеера", "#panel");
    layer("Заголовок настроек", "#panel h2");
    const values = { kar: "Да", talks: "Да", vol: "◀ 60 ▶", eve: "◀ Аркадий и куранты ▶" };
    for (const { key, name } of menu.PANEL) {
      const row = doc.createElement("div");
      if (key === "vol") row.className = "on";
      const text = doc.createElement("span");
      text.textContent = name;
      const value = doc.createElement("b");
      value.textContent = values[key];
      row.append(text, value);
      panel.append(row);
      layer(name, row);
    }
  } else if (id === "U5") {
    clip();
    track();
    show("Громкость", "#vol").style.setProperty("--v", "60%");
    get("#vol span").textContent = "Громкость 60";
    layer("Шкала громкости", "#vol i");
    show("Позиция после перемотки", "#hud", "0:07 из 3:46");
  }
  // В iframe задан base для файлов проекта, поэтому локальный SVG-знак вставляем прямо в слой.
  if (id === "A5" || id === "A6") {
    const sign = get("#zero").cloneNode(true);
    sign.removeAttribute("id");
    get(id === "A5" ? "#ident use" : "#still use").replaceWith(sign);
  }
  return layers;
}

// Та же таблица и положение циферблатов, что в standby.svg и dial.ts. Отделяем портрет и две ленты.
function standby(doc, layer) {
  const box = doc.createElement("div");
  box.innerHTML = menu.STANDBY;
  const svg = box.querySelector("svg");
  svg.id = "standby";
  doc.getElementById("standby").replaceWith(svg);
  const group = (...nodes) => {
    const g = doc.createElementNS(svg.namespaceURI, "g");
    nodes[0].before(g);
    g.append(...nodes);
    return g;
  };
  const host = svg.querySelector("g[clip-path]");
  const labels = [...svg.children].slice(-5);
  layer("Настроечная таблица", svg);
  layer("Аркадий в круге", host);
  layer("Оставайтесь с нами", group(...labels.slice(0, 3)));
  layer("Подпись под лентой", group(...labels.slice(3)));
  const dial = doc.getElementById("dial");
  const ring = '<circle r="152" fill="#eadfb8"/><circle r="146" stroke="#17241f" stroke-width="8" fill="none"/>';
  const marks = Array.from(
    { length: 60 },
    (_, i) => `<path d="M0-134v${i % 5 ? 8 : 20}" stroke-width="${i % 5 ? 3 : 8}" transform="rotate(${i * 6})"/>`,
  ).join("");
  dial.innerHTML = `
    <g><g transform="translate(190 190)" fill="#17241f" text-anchor="middle" font-weight="700">
      ${ring}
      <text y="-50" font-size="26">До Нового года</text>
      <text y="16" font-size="62">7 дн.</text>
      <text y="66" font-size="38">4 ч 34 мин</text>
    </g></g>
    <g><g transform="translate(1410 190)">
      ${ring}<g stroke="#17241f">${marks}</g>
      <g stroke="#17241f" stroke-linecap="round">
        <path d="M0 16V-68" stroke-width="15" transform="rotate(223)"/>
        <path d="M0 20V-106" stroke-width="9" transform="rotate(156)"/>
        <path d="M0 28V-116" stroke="#c3222f" stroke-width="4" transform="rotate(240)"/>
      </g>
      <circle r="11" fill="#17241f"/><circle r="4" fill="#eadfb8"/>
    </g></g>`;
  if (doc.documentElement.dataset.skin === "chrome") {
    tubeDial(dial.firstElementChild.firstElementChild)(["До Нового года", "3 дн.", "12 ч 40 мин"]);
  }
  layer("Время до праздника", dial.firstElementChild);
  layer("Стрелочные часы", dial.lastElementChild);
}
