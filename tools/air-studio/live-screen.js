// Только локальная примерка. Разметку, видео, опенинг и управление оставляет приложению.
import { cornerKeys, printMark, fitTrack } from "./signal.js";
import { fillClock } from "./snow-clock.js";
import { tubeDial } from "./tube-dial.js";
import { series } from "./series.js";
import { questionSet } from "./talk.js";
import { local } from "../../app/web/zone.ts";
import "./live-cut.js";
import "./live-rules.js";

const root = document.documentElement;
const tv = document.getElementById("tv");
const $ = (id) => document.getElementById(id);
cornerKeys(document, location.pathname === "/pc");
for (const caption of document.querySelectorAll("#tiles .tile b")) {
  if (caption.textContent.length > 18) caption.classList.add("long");
}
if ($("enter") && $("ways") && !location.hash.startsWith("#solo-")) {
  const row = document.createElement("div");
  row.className = "entry-row";
  $("enter").textContent = "Ввести код вечера";
  row.append($("enter"), $("ways"));
  tv.append(row);
}

const plate = document.getElementById("now");
const label = plate.firstElementChild;
const [tagline, track, artist] = label.children;
const count = $("count");

// karaoke.ts уже посчитал высоту обеих строк с учётом переносов и масштаба нижней.
// Меняем подъём только на смене строки, без замеров кадра и отдельного таймера.
function lyricsSpace() {
  const space = count.style.getPropertyValue("--over");
  // Вниз — только после ухода верхней строки. Вверх — сразу, пока новая строка въезжает.
  const lower = parseFloat(space) < parseFloat(plate.style.getPropertyValue("--lyrics")) && $("kar").querySelector(".past");
  plate.style.setProperty("--settle", lower ? "0.35s" : "0s");
  plate.style.setProperty("--lyrics", space);
}
new MutationObserver(lyricsSpace).observe(count, { attributes: true, attributeFilter: ["style"] });
lyricsSpace();

let previous = "";
let lastTrack = "";
let hiddenAt = -Infinity;
let showing = false;
plate.addEventListener("animationend", (event) => {
  if (event.animationName === "label-out") delete plate.dataset.departing;
});
function title() {
  const visible = plate.classList.contains("show") && tv.dataset.m === "clip";
  const song = track.textContent + "\n" + artist.textContent;
  const key = tagline.textContent + "\n" + song;
  if (!visible) {
    // Уходит только тот титр, который зритель видел. Новую подпись до включения клипа не показываем.
    if (showing) hiddenAt = performance.now();
    if (tv.dataset.m !== "clip" || key !== previous) delete plate.dataset.departing;
    else if (showing && !reduced.matches) plate.dataset.departing = "";
    showing = false;
    if (/^K[23]$/.test(root.dataset.shot)) delete root.dataset.shot;
    return;
  }
  if (showing && previous === key) return;
  const fit = !showing || song !== lastTrack;
  if (!showing) plate.toggleAttribute("data-resume", song === lastTrack && performance.now() - hiddenAt < 3500);
  delete plate.dataset.departing;
  showing = true;
  previous = key;
  lastTrack = song;
  root.dataset.shot = tagline.textContent === "Дальше в эфире" ? "K3" : "K2";
  printMark(document, []);
  if (!fit) return;
  fitTrack(document);
  if (document.fonts.status === "loading") document.fonts.ready.then(() => fitTrack(document));
}
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const titles = new MutationObserver(title);
titles.observe(plate, { attributes: true, attributeFilter: ["class"] });
titles.observe(tv, { attributes: true, attributeFilter: ["data-m"] });
for (const part of [tagline, track, artist])
  titles.observe(part, { childList: true, characterData: true, subtree: true });
title();

const face = document.createElement("div");
face.className = "dial";
document.getElementById("cl").before(face);
let timer;
function snow() {
  clearTimeout(timer);
  if (document.hidden) return;
  const time = local();
  // На Xiaomi непрерывный сдвиг внутри SVG-маски стоит почти целого ядра.
  fillClock(face, time, time.getSeconds() / 60, 0, false);
  timer = setTimeout(snow, 1000 - time.getMilliseconds());
}
document.addEventListener("visibilitychange", snow);
snow();

const game = document.getElementById("game");
// G0. Берём из макета только декорации. Текст, счётчик и голос ведёт сам эфир.
const card = $("card");
let fan;
function questions() {
  const score = $("collected");
  if (!score || !tv.classList.contains("collecting")) return;
  if (!fan) {
    fan = document.createElement("section");
    fan.className = "inbox";
    fan.innerHTML = questionSet();
  }
  if (fan.parentNode !== card) card.prepend(fan);
  // Три цветных карточки означают, что минимум набран. Общее число остаётся на плашке.
  const filled = Math.min(3, Number(score.textContent.match(/\d+/)?.[0] || 0));
  if (fan.dataset.filled !== String(filled)) fan.dataset.filled = filled;
}
new MutationObserver(questions).observe(card, { childList: true, subtree: true });
questions();
// S6: источник времени — штатный dial.ts. Наблюдаем только три подписи, не стрелки часов.
function mountCountdown() {
  const dial = $("dial");
  const labels = Array.from(dial.querySelectorAll("text"));
  if (labels.length !== 3) return;
  for (const el of [dial.children[0], dial.children[1], ...labels]) el.style.display = "none";
  const group = document.createElementNS(dial.namespaceURI, "g");
  group.setAttribute("transform", "translate(190 190)");
  dial.append(group);
  const draw = tubeDial(group);
  const refresh = () => draw(labels.map((label) => label.textContent));
  const changes = new MutationObserver(refresh);
  for (const label of labels) changes.observe(label, { childList: true });
  refresh();
}
const story = document.getElementById("story");
const tag = story.querySelector("header b");
const eve = { host: "Z1", clock: "Z2", party: "Z3", film: "Z7" };
const moment = { host: "Z4", words: "Z4", ask: "Z5", yes: "Z6", name: "Z8" };
function gameShot() {
  const c = game.classList;
  if (c.contains("rules")) return "G1";
  if (c.contains("title")) return "G2";
  if (c.contains("end")) return "G9";
  if (tv.classList.contains("cinema")) return "G-frame";
  if (tv.classList.contains("art")) return c.contains("answer") ? "G6+" : "G6";
  if (tv.classList.contains("film")) {
    if (c.contains("react")) return "G11";
    if (c.contains("answer")) return c.contains("icons") ? "G8" : "G10";
    return "G-media";
  }
  if (c.contains("icons") && c.contains("ask")) return "G7";
  if (c.contains("long") || c.contains("wordy") || c.contains("dense")) return "G-long";
  return c.contains("answer") ? "G4" : c.contains("react") ? "G5" : "G3";
}
function shot() {
  const special = tv.querySelector("#moment-tv.on");
  if (special) return moment[special.dataset.k] || "Z4";
  if (eve[tv.dataset.eve]) return eve[tv.dataset.eve];
  if (tv.dataset.m === "game") return gameShot();
  if (tv.dataset.m === "rest" && story.classList.contains("live")) return "R3";
  if (tv.dataset.m !== "story") return "";
  const t = tag.textContent;
  if (story.classList.contains("toon")) return "R6";
  if (/^Агент \d+\./.test(t)) return "R8";
  if (/^(Агент \d+|Итог операции)/.test(t)) return "R4";
  if (t === "Тайные миссии") return "R7";
  if (/^(В номинации|Специальная награда|Премия)$/.test(t)) return "R9";
  if (t.startsWith("«")) return "R5";
  return story.classList.contains("big") ? "R1" : "R2";
}

// Номер показывают на пальцах. Сохраняем исходную строку для сверки в frameQuestion.
function markChoices() {
  for (const row of $("ask").querySelectorAll("span")) {
    if (row.firstElementChild) continue;
    const number = document.createElement("i");
    const text = row.textContent;
    number.textContent = text.slice(0, 2);
    row.textContent = text.slice(2);
    row.prepend(number);
  }
}

// В макете премии длинная тестовая номинация. Рисуем в отдельном
// документе и переносим только декорации, оставляя живые поля на месте.
let current = "";
let art = [];
function sync() {
  if (tv.dataset.m === "tv" && !$("dial").querySelector("#tube-globe")) mountCountdown();
  const id = shot();
  if (id === "G-frame" && game.classList.contains("ask")) markChoices();
  if (id) {
    if (root.dataset.shot !== id) root.dataset.shot = id;
  } else if (/^[GRZ]/.test(root.dataset.shot)) delete root.dataset.shot;
  const key = id.startsWith("R") && !document.body.classList.contains("solo") ? id : "";
  if (key === current) return;
  current = key;
  for (const node of art) node.remove();
  art = [];
  delete story.dataset.series;
  if (!key) return;
  const parent = id === "R3" ? tv : id === "R6" ? document.getElementById("set") : story;
  if (!parent) return;
  const scratch = document.implementation.createHTMLDocument("");
  scratch.body.innerHTML =
    '<div id="tv"><div id="story"><header><b></b></header><h1></h1></div><div id="set"></div><div id="rest"></div></div>';
  series(scratch, id, []);
  const theme = scratch.getElementById("story").dataset.series;
  if (theme) story.dataset.series = theme;
  art = Array.from(scratch.querySelectorAll(".show-name,.show-art"));
  for (const node of art) {
    node.style.pointerEvents = "none";
    node.setAttribute("aria-hidden", "true");
    parent.append(node);
  }
}
const observer = new MutationObserver(sync);
observer.observe(tv, {
  attributes: true,
  attributeFilter: ["class", "data-m", "data-eve"],
  childList: true,
});
for (const el of [story, game])
  observer.observe(el, { attributes: true, attributeFilter: ["class"] });
observer.observe(tag, { childList: true, subtree: true, characterData: true });
const specials = new MutationObserver(sync);
specials.observe(tv, { attributes: true, attributeFilter: ["data-k"], subtree: true });
sync();
