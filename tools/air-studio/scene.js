import { music } from "./music.js";
import { studio } from "./studio.js";
import { program } from "./program.js";
import { phone } from "./phone.js";
import { skin, printMark, fitTrack } from "./signal.js";

// Вложенный экран создаём в документе пульта: его размеры задаёт тот же #air, что на настоящем телефоне.
function frame(container, url) {
  return new Promise((resolve, reject) => {
    const iframe = container.ownerDocument.createElement("iframe");
    iframe.title = url === "/frame/remote" ? "Пульт" : "Эфир";
    iframe.style.cssText = "width:100%;height:100%;border:0;display:block";
    iframe.onload = () => {
      const doc = iframe.contentDocument;
      if (doc?.querySelector(url === "/frame/remote" ? "#off" : "#tv")) resolve(doc);
      else reject(new Error("Не удалось открыть макет " + url));
    };
    iframe.src = url;
    container.textContent = "";
    container.append(iframe);
  });
}

// Внутри телефона надпись крупнее телевизионной. В вертикальной игре задание уходит под кадр.
function solo(tv, layers) {
  const doc = tv.ownerDocument;
  const text = tv.querySelector("#sub span").textContent;
  if (text && tv.classList.contains("talk")) {
    const cap = doc.createElement("div");
    cap.id = "cap";
    cap.className = "on";
    const line = doc.createElement("span");
    line.textContent = text;
    cap.append(line);
    tv.append(cap);
    layers.push(["Реплика на телефоне", cap]);
  }
  if (tv.dataset.m !== "game" && tv.dataset.m !== "story") return;
  if (tv.classList.contains("film") || tv.classList.contains("art") || tv.classList.contains("vowed")) return;
  const game = tv.querySelector("#game");
  if (game.classList.contains("title")) return;
  const wall = doc.createElement("div");
  wall.id = "wall";
  wall.className = "on";
  game.before(wall);
  layers.push(["Монитор студии", wall]);
  if (tv.dataset.m === "story" || game.classList.contains("rules")) {
    const heading = tv.querySelector(tv.dataset.m === "story" ? "#story h1" : "#game header b");
    const title = doc.createElement("b");
    title.textContent = heading.textContent;
    wall.append(title);
  } else {
    wall.innerHTML =
      "<b></b><div><strong></strong><i>:</i><strong></strong><small>Оливье</small><small></small><small>Шуба</small></div>";
    wall.firstElementChild.textContent = game.querySelector("header b").textContent;
    const scores = game.querySelector("header span").textContent.match(/\d+/g) || [];
    wall.querySelectorAll("strong").forEach((el, i) => (el.textContent = scores[i] || "0"));
  }
}

function common(tv, id, layers) {
  // У полноэкранных заставок студия может быть отрисована под непрозрачным фоном.
  if (/^(D|A5$|S6$|Z[4568]$)/.test(id)) return;
  const add = (name, selector) => layers.push([name, tv.querySelector(selector)]);
  add("Логотип канала", "#logo");
  add("Часы", "#clock");
  if (id === "Z2" || id === "Z3") return;
  // В макете с отдельной ёлкой огоньки не должны остаться в воздухе после перемещения.
  for (const lights of tv.querySelectorAll(".lights")) lights.style.display = "none";
  if (id !== "Z7") {
    add("Аркадий", ".host");
    add("Стол ведущего", ".desk");
    add("Ёлка", ".gr-tree");
    add("Гости слева", ".gr-left");
    add("Гости справа", ".gr-right");
    add("Гирлянда", ".front .gr-tv");
    add("Рамка телевизора", ".scene:not(.front) .gr-tv");
  }
  if (id !== "Z1" && !tv.querySelector("#wall.on")?.offsetWidth) add("Кадр клипа", "#clip");
  if (id !== "Z7") add("Фон студии", ".gr-back");
}

async function television(doc, id, take, inPhone, modern, device) {
  const tv = doc.getElementById("tv");
  tv.classList.remove("idle");
  doc.body.classList.toggle("solo", inPhone);
  for (const node of tv.querySelectorAll("#full, #again2")) node.hidden = true;
  const video = doc.getElementById("v");
  video.poster = "/take" + take + ".webp";

  const scene = { M1: "S1", M2: "S1", M3: "M3", M4: "G10", M5: "G10", M6: "M3", M7: "U3", A8: "S1" }[id] || id;
  if (modern) await skin(doc, scene);
  let layers;
  if (scene.startsWith("D")) layers = (await import("./boards.js")).boards(doc, scene);
  else if (scene.startsWith("K") || scene === "M3") layers = music(doc, scene);
  else if (/^[GRZ]/.test(scene)) layers = program(doc, scene);
  else layers = studio(doc, scene, device);
  if (modern) {
    printMark(doc, layers);
    for (const layer of layers) {
      if (layer[0] === "Синий фон") layer[0] = "Фон заставки";
      if (layer[0] === "Световая полоса") layer[0] = "Печатная полоса";
    }
  }

  if (id === "M1" || id === "A8") {
    tv.classList.remove("talk", "open");
    tv.classList.add("idle");
    video.removeAttribute("poster");
  }
  if (id === "M2") tv.querySelector("#sub span").textContent = "Здравствуйте. Я Аркадий Мандаринов.";
  if (id === "M6") tv.classList.add("off");
  if (inPhone) solo(tv, layers);
  if (scene.startsWith("G0")) (await import("./talk.js")).collect(doc, layers, scene === "G0+");
  if (modern && scene === "G1") (await import("./talk.js")).talk(doc, layers);
  if (modern && scene.startsWith("R")) (await import("./series.js")).series(doc, scene, layers);
  common(tv, scene, layers);
  for (const a of tv.querySelectorAll("a[href]")) a.removeAttribute("href");
  return layers;
}

// Геометрию проверяем в своей рамке. Слои ниже сгиба пульта доступны при прокрутке.
function visible(layers) {
  const found = new Set();
  const result = [];
  for (const [name, node] of layers) {
    if (!node?.isConnected || found.has(node)) continue;
    const win = node.ownerDocument.defaultView;
    if (!win || node.closest("[hidden]")) continue;
    const style = win.getComputedStyle(node);
    if (style.visibility !== "visible" || style.display === "none") continue;
    if (node.namespaceURI === "http://www.w3.org/1999/xhtml" && style.display === "inline") {
      node.style.display = "inline-block";
    }
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    let transparent = false;
    for (let parent = node; parent; parent = parent.parentElement) {
      if (win.getComputedStyle(parent).opacity === "0") {
        transparent = true;
        break;
      }
    }
    if (transparent) continue;
    found.add(node);
    result.push([name, node]);
  }
  return result;
}

export async function mount(container, id, device, take, modern = true) {
  const docs = [];
  let screen = container;
  let remote = [];
  let air = [];
  const nested = !id.startsWith("D") && (device === "phone" || device === "wide" || /^(P|M[89]$|A[78]$)/.test(id));
  if (nested) {
    const doc = await frame(container, "/frame/remote");
    docs.push(doc);
    const parts = phone(doc, id);
    screen = parts.screen;
    remote = parts.layers;
  }
  if (screen) {
    // A1–A4 показывают подключение к ТВ даже внутри рамки телефона.
    // Обычный /m скрывает эту доску, клавиатуру и QR: пульт уже под рукой.
    const soloMode = nested && !/^A[1-4]$/.test(id);
    const tv = await frame(screen, soloMode ? "/frame/tv?solo" : "/frame/tv");
    docs.push(tv);
    air = await television(tv, id, take, soloMode, modern, device);
  }
  await Promise.all(docs.map((doc) => doc.fonts.ready));
  if (modern && screen) fitTrack(docs[docs.length - 1]);

  // Прозрачная рамка занимает весь экран телефона: не заслоняем ею в списке ни текст, ни кнопки.
  const background = (node) => ["air", "veil", "over", "off"].includes(node.id);
  const controls = remote.filter(([, el]) => !background(el));
  const bases = remote.filter(([, el]) => background(el)).reverse();
  const layers = visible([...air, ...controls, ...bases]);
  const videos = docs.flatMap((doc) => [...doc.querySelectorAll("video[poster]")].filter((v) => v.offsetWidth > 0));
  return { layers, docs, videos };
}
