/** Собирает страницу справки из help.ts при сборке: текст лежит в самой странице, поисковикам и старым браузерам скрипт не нужен. */
import { bare, HELP, type Topic, TOPICS } from "../../help.ts";

const SITE = "https://neirogonek.dorblustudio.ru";
const safe = (t: string) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** «*Кнопка*» и [ссылка](#куда). Адрес нашего сайта сразу становится ссылкой */
export const rich = (text: string) =>
  safe(text)
    .replace(
      /\*neirogonek\.dorblustudio\.ru(\/[^*]*)\*/g,
      '<a class="url" href="$1">neirogonek.<wbr>dorblustudio.ru<wbr>$1</a>',
    )
    .replace(/\*([^*]+)\*/g, "<b>$1</b>")
    .replace(/\[([^\]]+)\]\((https:[^)]*)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/\[([^\]]+)\]\(([^)]*)\)/g, '<a href="$2">$1</a>');

const PLAY =
  '<svg class="has" viewBox="0 0 20 20" role="img" aria-label="есть показ"><circle cx="10" cy="10" r="9"/><path d="M8 6.200v7.600l6-3.800z"/></svg>';
const LINK =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/></svg>';
const two = (n: number) => String(n).padStart(2, "0");

function body(t: Topic) {
  const steps = t.steps ? `<ol>${t.steps.map((x) => `<li>${rich(x)}</li>`).join("")}</ol>` : "";
  const keys = t.keys
    ? `<dl>${t.keys.map(([k, v]) => `<div><dt>${safe(k)}</dt><dd>${rich(v)}</dd></div>`).join("")}</dl>`
    : "";
  const more = (t.more ?? []).map((x) => `<p>${rich(x)}</p>`);
  // Строка с двоеточием в конце вводит таблицу
  const intro = t.keys && t.more?.[0]?.endsWith(":") ? more.shift()! : "";
  const show = t.scene
    ? `<div class="show" data-scene="${t.scene}"></div>`
    : t.film
      ? `<figure class="film"><video src="/clip/toon.${t.film}" poster="%film-${t.film}%" muted loop playsinline controls preload="none" width="960" height="540" aria-label="${safe(t.q)} Ролик без звука"></video></figure>`
      : "";
  return `${show}${steps}${intro}${keys}${more.join("")}`;
}

export const toc = () => {
  let n = 0;
  return HELP.map((c, i) => {
    const list = c.topics.map((t) => {
      n++;
      return `<li><a href="#${t.id}"><i>${two(n)}</i><span>${safe(t.q)}</span>${t.scene || t.film ? PLAY : ""}</a></li>`;
    });
    return `<details name="toc"${i ? "" : " open"}><summary>${safe(c.title)}</summary><ul>${list.join("")}</ul></details>`;
  }).join("");
};
export const chapters = () =>
  HELP.map(
    (c) =>
      `<section class="chapter"><h2>${safe(c.title)}</h2>${c.topics
        .map(
          (t) =>
            `<article id="${t.id}" data-words="${safe(t.words.join("|"))}"><h3>${safe(t.q)}<button type="button" class="copy" aria-label="Скопировать ссылку: ${safe(t.q)}">${LINK}<span>Ссылка</span></button></h3><p class="short">${safe(t.a)}</p>${body(t)}</article>`,
        )
        .join("")}</section>`,
  ).join("");

/** Разметка повторяет то, что видно на странице, и ничего сверх того */
export const ld = () =>
  JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "FAQPage",
        "@id": `${SITE}/help#faq`,
        url: `${SITE}/help`,
        name: "Справка Нейрогонька",
        inLanguage: "ru",
        isPartOf: { "@id": `${SITE}/#website` },
        mainEntity: TOPICS.map((t) => ({
          "@type": "Question",
          name: t.q,
          url: `${SITE}/help#${t.id}`,
          acceptedAnswer: { "@type": "Answer", text: [t.a, ...(t.steps ?? []).map(bare)].join(" ") },
        })),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Нейрогонёк", item: `${SITE}/` },
          { "@type": "ListItem", position: 2, name: "Справка", item: `${SITE}/help` },
        ],
      },
    ],
  }).replace(/</g, "\\u003c");

/** Меняет метки в help.html на содержание */
export const renderHelp = (html: string) =>
  html
    .replace("<!--ld-->", () => `<script type="application/ld+json">${ld()}</script>`)
    .replace("<!--toc-->", toc)
    .replace("<!--chapters-->", () => chapters().replace(/%film-(\w+)%/g, "./help/film-$1.webp"));
