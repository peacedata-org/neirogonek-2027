import { sofa, pie } from "./family.js";
import { agent, briefing, vacancy } from "./crew.js";
import { ride, cup } from "./garage.js";

const shows = {
  R1: ["sitcom", "Семейный диван", sofa],
  R2: ["sitcom", "Пирог с вишней", pie],
  R4: ["staff", "Агент в очках", agent],
  R7: ["staff", "Пропуск стажёра", vacancy],
  R8: ["staff", "Секретное задание", briefing],
  R5: ["customs", "Золотой мандарин", cup],
  R9: ["customs", "Тачка с подарками", ride],
};

// Знак каждой передачи — один сдвигаемый слой. Текст сюжета и кнопки не запекаем в рисунок.
const logos = {
  sitcom: `<svg viewBox="0 0 310 160" aria-hidden="true">
   <path fill="#fff9e9" d="M37 134Q-4 118 17 74C18 27 79 13 171 20C284 6 312 63 282 106Q239 168 37 134"/>
   <path fill="#ef4445" d="M218 47C194 22 230-6 249 19C260-13 299 1 285 33L251 72Z" stroke="#fff9e9" stroke-width="6"/>
   <path d="M44 120q90 34 212-2q-86 49-212 2" fill="#6a1725"/>
   <path d="M9 29l21 18m0-31 13 24M295 91l-4 19 14-8m-31 20 5 15" fill="none" stroke="#831c38" stroke-width="6"/>
  </svg><b>Счастливы</b><i>за столом</i>`,
  staff: `<svg viewBox="0 0 340 66" aria-hidden="true">
   <path fill="none" stroke="#55ffda" stroke-width="4" stroke-linejoin="round" d="M0 37h21l7-11 9 23 10-44 10 54 11-27 4 5h14m166 0h17l8-21 7 28 10-39 6 54 9-27 4 5h27"/>
  </svg><b>АГЕНТЫ</b>`,
  customs: `<svg viewBox="0 0 300 160" aria-hidden="true">
   <path fill="#12101f" stroke="#fff9e9" stroke-width="5" d="M3 42 100 19 73 37 289 4 248 47 298 42 265 113 55 154 66 137 6 144 47 74Z"/>
   <path fill="#ff4b22" d="m25 85 242-30-28 15 38 3-14 40-220 24 11-19-33 9z"/>
   <path d="M28 52 4 15l53 20m206 90 21-3-14 17m-250-26 15 13-27 12" fill="#ffcc06"/>
  </svg><b>ГОСТЬ</b><i>на прокачку!</i>`,
};

const camera = `<svg viewBox="0 0 170 130" aria-hidden="true">
<g transform="rotate(-9 80 66)" stroke="#121022" stroke-width="5" stroke-linejoin="round">
 <path fill="#fff9e9" stroke="#fff9e9" stroke-width="14" d="M24 96 10 54 21 18 42 17 42 30 55 31 66 13 109 13 109 40 122 46 154 27 154 92 131 80 111 97 91 97 83 117 50 116 38 98Z"/>
 <path fill="#a589fc" d="M31 57 29 33H16V19H42V36H56L65 14H108V40L99 50 68 45V29L62 46M45 94 51 115H83L92 91"/>
 <path fill="#4e2eb8" d="M17 37H111L124 55 104 99H26Z"/>
 <path fill="#42ddff" d="M106 52L155 32 155 94 106 76Z"/>
 <path fill="#7f54fe" d="M101 43H131V86H101Z"/>
 <rect fill="#101015" x="30" y="46" width="69" height="44" rx="8"/>
 <path fill="none" stroke="#fff9e9" d="M46 66H79"/>
 <circle cx="48" cy="68" r="13" fill="#ff3960"/><circle cx="80" cy="68" r="13" fill="#ffde3d"/>
 <path fill="#fff9e9" stroke="none" d="m47 59 3 6 6 1-5 5 1 5-6-4-6 4 2-7-4-4 6-1zM76 59l12 9-12 8z"/>
 <path stroke="#fff9e9" d="M109 51v24m10-26v17m-82 24h52"/>
</g></svg>`;
function artwork(parent, style, name, html, layers) {
  const el = parent.ownerDocument.createElement("div");
  el.className = style;
  el.innerHTML = html;
  parent.append(el);
  layers.push([name, el]);
  return el;
}

function tape(doc, id, layers, preview) {
  const live = id === "R3";
  const parent = doc.getElementById(live ? "tv" : "set");
  artwork(
    parent,
    "show-name tape-title",
    "Видеокамера и заставка",
    camera + "<b>" + (live ? "Сама" : "Сам") + " себе</b><i>" + (live ? "репортёр" : "пульт") + "</i>",
    layers,
  );
  if (!live) {
    layers.push(["Студийный телевизор", parent]);
    return;
  }
  if (preview) artwork(doc.getElementById("rest"), "finder", "Рамка камеры", "<b>REC</b><i>31.12.26</i>", layers);
}

export function sizeName(story, id) {
  const title = story.querySelector("h1");
  const length = title.textContent.length;
  title.classList.toggle("short", id === "R4" && length <= 4);
  title.classList.toggle("long", (id === "R4" || id === "R5") && length > 7);
}

export function series(doc, id, layers, preview = true) {
  if (id === "R3" || id === "R6") return tape(doc, id, layers, preview);
  const [theme, name, svg] = shows[id];
  const story = doc.getElementById("story");
  if (preview) sizeName(story, id);
  const wall = preview ? doc.getElementById("wall") : null;
  const board = wall?.offsetWidth ? wall : story;
  // На узком экране подробности уже под видео, оформляем только монитор студии.
  board.dataset.series = theme;
  if (preview && (id === "R5" || id === "R9")) {
    const nomination = story.querySelector(id === "R5" ? "header b" : "h1");
    nomination.textContent = "«Высокопревосходительство новогоднего стола»";
    if (id === "R9" && board === wall) wall.querySelector("b").textContent = nomination.textContent;
  }
  if (board === wall) layers.push(["Заголовок на мониторе", wall.querySelector("b")]);
  artwork(board, "show-name", "Заставка передачи", logos[theme], layers);
  artwork(board, "show-art", name, svg, layers);
}
