// Только локальная примерка. Разметку, видео, опенинг и управление оставляет приложению.
import { printMark, fitTrack } from "./signal.js";
import { fillClock } from "./snow-clock.js";
import { series } from "./series.js";
import { local } from "../../app/web/zone.ts";
import "./live-cut.js";

const root = document.documentElement;
const tv = document.getElementById("tv");
const $ = (id) => document.getElementById(id);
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

let previous;
function title() {
  const visible = plate.classList.contains("show") && tv.dataset.m === "clip";
  const next = label.firstElementChild.textContent === "Дальше в эфире";
  const key = visible ? label.textContent : "";
  if (previous === key) return;
  previous = key;
  if (!visible) {
    if (/^K[23]$/.test(root.dataset.shot)) delete root.dataset.shot;
    return;
  }
  root.dataset.shot = next ? "K3" : "K2";
  for (const old of label.querySelectorAll(".scratch,.powder")) old.remove();
  printMark(document, []);
  fitTrack(document);
  document.fonts.ready.then(() => fitTrack(document));
}
const titles = new MutationObserver(title);
titles.observe(plate, { attributes: true, attributeFilter: ["class"] });
titles.observe(tv, { attributes: true, attributeFilter: ["data-m"] });
for (const part of label.querySelectorAll("span,b,i"))
  titles.observe(part, { childList: true, characterData: true, subtree: true });
title();

const face = document.createElement("div");
face.className = "dial";
document.getElementById("cl").before(face);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let timer, minute;
function snow() {
  clearTimeout(timer);
  if (document.hidden) {
    minute = undefined;
    return;
  }
  const time = local();
  const current = Math.floor(time.getTime() / 60000);
  const fraction = (time.getTime() % 60000) / 60000;
  const left = Math.ceil(60000 * (1 - fraction));
  const step = reduced.matches || !face.animate;
  fillClock(face, time, fraction, step ? 0 : left, minute + 1 === current && fraction < 0.05);
  minute = current;
  timer = setTimeout(snow, step ? Math.min(left, 1000) : left);
}
document.addEventListener("visibilitychange", snow);
reduced.addListener(snow);
snow();

const game = document.getElementById("game");
const story = document.getElementById("story");
const tag = story.querySelector("header b");
const eve = { host: "Z1", clock: "Z2", party: "Z3", film: "Z7" };
const moment = { host: "Z4", words: "Z4", ask: "Z5", yes: "Z6", name: "Z8" };
function gameShot() {
  const c = game.classList;
  if (c.contains("rules")) return "G1";
  if (c.contains("title")) return "G2";
  if (c.contains("end")) return "G9";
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

// В макете премии длинная тестовая номинация. Рисуем в отдельном
// документе и переносим только декорации, оставляя живые поля на месте.
let current = "";
let art = [];
function sync() {
  const id = shot();
  if (id) root.dataset.shot = id;
  else if (/^[GRZ]/.test(root.dataset.shot)) delete root.dataset.shot;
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
