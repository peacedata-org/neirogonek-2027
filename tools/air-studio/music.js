// Самые длинные название и список исполнителей в подборке — у одного трека.
const longTrack = [
  "В синем море, в белой пене (Оставайся, мальчик, с нами) (Geoffrey Day Remix)",
  "Юлия Коган, Frenetic Virtual Orchestra, Geoffplaysguitar, Atomic Heart",
];

// Один неподвижный кадр по штатной разметке телевизора, без таймеров и проигрывателя.
export function music(doc, id) {
  if (!/^K[1-6]$/.test(id) && id !== "M3") return [];
  const get = (selector) => doc.querySelector(selector);
  const tv = get("#tv");
  const layers = [];
  function layer(name, selector, text) {
    const node = get(selector);
    if (text !== undefined) node.textContent = text;
    layers.push([name, node]);
    return node;
  }
  tv.dataset.m = id === "K6" ? "studio" : "clip";
  tv.classList.toggle("covered", id !== "K6");
  get("#hello").classList.remove("on");
  if (id === "M3") return layers;

  if (["K1", "K2", "K3", "K6"].includes(id)) {
    const next = id === "K3";
    const plate = layer("Титр песни", "#now");
    plate.classList.add("show");
    // В эфире кромка маскирует выезд. В редакторе текст можно двигать за её пределы.
    plate.style.overflow = "visible";
    layer("Подводка", "#now span", next ? "Дальше в эфире" : "Сейчас играет");
    const [title, artist] = {
      K1: longTrack,
      K2: longTrack,
      K3: ["Тёплые окна", "Фонари"],
      K6: ["Снег до утра", "Декабрь"],
    }[id];
    layer("Название песни", "#now b", title);
    layer("Исполнитель", "#now i", artist);
    if (next) layer("Предпросмотр", "#hud", "Ещё раз ▶  следующая песня").classList.add("on");
  }

  if (["K1", "K4", "K5"].includes(id)) {
    tv.classList.add("sung");
    const kar = get("#kar");
    const two = id !== "K1";
    kar.innerHTML = '<div class="cur"></div>' + (two ? '<div class="next"></div>' : "");
    const current = layer("Строка караоке", "#kar .cur", "Дворник рисует метлой облака");
    if (two) {
      const next = layer("Следующая строка", "#kar .next", "А я из окна досчитаю до ста");
      // Как в karaoke.ts: нижняя строка уменьшена до 68% и занимает место под основной.
      current.style.setProperty("--y", -next.offsetHeight * 0.68 + "px");
    }
  }

  if (id === "K5" || id === "K6") {
    // Длинное сообщение из теста sms. Подпись и текст ограничены так же, как в форме пульта.
    get("#sms").classList.add("on");
    const logo = layer("Значок СМС-чата", "#sms svg");
    for (const use of logo.querySelectorAll('use[href^="#"]')) {
      use.setAttribute("href", new URL(use.getAttribute("href"), doc.URL).href);
    }
    const cloud = layer("Облако сообщения", "#sms p");
    cloud.classList.add("on");
    cloud.innerHTML = "<b></b><span></span>";
    const author = layer("Подпись автора", "#sms b", "Тётя Валя из Саратова".slice(0, 20) + ":");
    // Отдельные элементы для переноса и масштаба. Первая строка обтекает имя, как в bubble.ts.
    author.style.cssText = "float:left;margin-right:.25em";
    layer(
      "Текст сообщения",
      "#sms p span",
      "второе: верните форму для холодца до полуночи, я знаю, кто взял, и мандарины тоже верните, пожалуйста!!!".slice(
        0,
        100,
      ),
    ).style.display = "block";
  }
  return layers;
}
