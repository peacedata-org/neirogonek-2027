/** Страница справки: поиск, содержание, ссылки на вопросы и живые показы. Текст уже в странице, его собирает help/render.ts. */
import "./old.ts";
import { near, score, tokens } from "../find.ts";
import { arrows, telly } from "./arrows.ts";
import { $, all } from "./dom.ts";
import { lazy } from "./lazy.ts";
import { visit } from "./visit.ts";

visit();
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const articles = [...all("article")];
const title = (a: HTMLElement) => a.querySelector("h3")!.firstChild!.textContent!;

// Поиск: те же правила, по которым тему находит Аркадий, и ещё слова самой страницы

const index = articles.map((a) => ({
  a,
  words: a.dataset.words!.split("|"),
  head: tokens(title(a)),
  body: [...new Set(tokens(a.textContent!))],
}));
/** «и», «на», «как» ничего не ищут */
const EMPTY = new Set(
  tokens("и в во на с со у к по а но не что как где или то это мне мой я вы мы ли же бы для от до из"),
);
function search(text: string) {
  const said = tokens(text);
  const keys = said.filter((w) => !EMPTY.has(w));
  const found = index.map(({ a, words, head, body }) => {
    let n = score(words, said, true) * 3;
    let all = keys.length > 0;
    for (const w of keys) {
      const stem = w.length > 5 ? w.slice(0, -2) : w;
      const inHead = Math.max(0, ...head.map((x) => near(stem, x)));
      const inBody = inHead || Math.max(0, ...body.map((x) => near(stem, x)));
      n += inHead * 3 + inBody;
      if (!inBody) all = false;
    }
    return { a, n: all || score(words, said, true) ? n : 0 };
  });
  return found
    .filter((x) => x.n > 0)
    .sort((x, y) => y.n - x.n)
    .slice(0, 6);
}
const field = $<HTMLInputElement>("q");
const box = $("found");
function draw() {
  const text = field.value.trim();
  box.hidden = text.length < 2;
  if (box.hidden) return;
  const list = search(text);
  if (!list.length) {
    box.innerHTML = `<p>Такого пока нет. Попробуйте другое слово или <a href="#napisat-nam">напишите нам</a>.</p>`;
    return;
  }
  box.replaceChildren(
    ...list.map(({ a }) => {
      const link = document.createElement("a");
      link.href = `#${a.id}`;
      const b = document.createElement("b");
      const small = document.createElement("small");
      b.textContent = title(a);
      small.textContent = a.querySelector(".short")!.textContent;
      link.append(b, small);
      return link;
    }),
  );
}
field.oninput = draw;
field.onfocus = draw;
$<HTMLFormElement>("search").onsubmit = (e) => {
  e.preventDefault();
  box.querySelector("a")?.click();
};
box.onclick = (e) => {
  if (!(e.target as Element).closest("a")) return;
  box.hidden = true;
  field.blur();
};
addEventListener("click", (e) => {
  if (!(e.target as Element).closest("#search")) box.hidden = true;
});
addEventListener("keydown", (e: KeyboardEvent) => {
  if (e.key === "Escape") box.hidden = true;
  // В русской раскладке на этой клавише точка
  if (
    (e.key !== "/" && (e.code !== "Slash" || e.shiftKey)) ||
    /INPUT|TEXTAREA/.test((e.target as Element).tagName ?? "")
  )
    return;
  e.preventDefault();
  field.focus();
});

// Ссылка на вопрос

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Дома эфир открыт без HTTPS, там буфер обмена работает по-старому
    const area = document.createElement("textarea");
    area.value = text;
    area.style.cssText = "position:fixed;opacity:0";
    document.body.append(area);
    area.select();
    // oxlint-disable-next-line typescript/no-deprecated
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}
for (const b of all(".copy")) {
  const note = b.querySelector("span")!;
  let back: ReturnType<typeof setTimeout> | undefined;
  b.onclick = async () => {
    const { id } = b.closest("article")!;
    history.replaceState(null, "", `#${id}`);
    const ok = await copy(`${location.origin}/help#${id}`);
    note.textContent = ok ? "Скопировано" : "Адрес вверху";
    b.classList.add("done");
    clearTimeout(back);
    back = setTimeout(() => {
      note.textContent = "Ссылка";
      b.classList.remove("done");
    }, 2000);
  };
}

// Содержание: на узком экране свёрнуто, на широком едет сбоку и показывает, где вы

const toc = $<HTMLDetailsElement>("toc");
const narrow = matchMedia("(max-width: 899px)");
const fold = () => (toc.open = !narrow.matches);
narrow.onchange = fold;
fold();
toc.querySelector("nav")!.onclick = (e) => {
  if (narrow.matches && (e.target as Element).closest("a")) toc.open = false;
};
let now = "";
function place() {
  const line = innerHeight * 0.3;
  let at = articles[0]!;
  for (const a of articles) if (a.getBoundingClientRect().top <= line) at = a;
  if (at.id === now) return;
  now = at.id;
  for (const a of toc.querySelectorAll("a")) {
    const on = a.hash === `#${now}`;
    if (!on) {
      a.removeAttribute("aria-current");
      continue;
    }
    a.setAttribute("aria-current", "true");
    const group = a.closest<HTMLDetailsElement>("details")!;
    for (const d of toc.querySelectorAll("details")) d.open = d === group;
    // Двигаем только само содержание, страницу не трогаем
    const side = toc.parentElement!;
    if (!narrow.matches)
      side.scrollTop += a.getBoundingClientRect().top - side.getBoundingClientRect().top - side.clientHeight / 2;
  }
  $("where").textContent = title(at);
}
let due = false;
addEventListener(
  "scroll",
  () => {
    if (due) return;
    due = true;
    setTimeout(() => {
      due = false;
      place();
    }, 120);
  },
  { passive: true },
);
place();

// Показы грузим, только когда до них долистали: телевизору лишнее ни к чему

const shows = [...all(".show")];
if ("IntersectionObserver" in window) {
  const seen = new IntersectionObserver(
    (list) => {
      for (const { target, isIntersecting } of list) {
        if (!isIntersecting) continue;
        seen.unobserve(target);
        void lazy(() => import("./help/scenes.ts")).then((x) => x.mount(target as HTMLElement));
      }
    },
    { rootMargin: "500px" },
  );
  for (const e of shows) seen.observe(e);
  const films = new IntersectionObserver(
    (list) => {
      for (const { target, isIntersecting } of list) {
        const v = target as HTMLVideoElement;
        if (isIntersecting && !calm.matches) v.play().catch(() => {});
        else v.pause();
      }
    },
    { threshold: 0.6 },
  );
  for (const v of document.querySelectorAll("video")) films.observe(v);
}

if (telly) {
  document.body.classList.add("telly");
  arrows(() => null);
}
