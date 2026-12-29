import { readFileSync } from "node:fs";
import { expect, test } from "bun:test";
import { SEO } from "../server/seo.ts";
import { COUNTER } from "../web/consent.ts";
import { TOPICS } from "../help.ts";
import { ART } from "../server/art.ts";
import { frame } from "../server/frames.ts";
import { potter } from "../server/potter.ts";
import { MOVIES, REVIEWS } from "../server/questions.ts";
import { OWN_MAX, OWN_MIN } from "../shared.ts";

const html = readFileSync(new URL("../web/hello.html", import.meta.url), "utf8");

test("в карте сайта лендинг и справка, robots на неё ссылается", () => {
  expect([...SEO["/sitemap.xml"]!.body.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1])).toEqual([
    "https://neirogonek.dorblustudio.ru/",
    "https://neirogonek.dorblustudio.ru/help",
  ]);
  expect(SEO["/robots.txt"]!.body).toContain("Sitemap: https://neirogonek.dorblustudio.ru/sitemap.xml");
});

test("страницы с noindex роботам открыты, иначе они не увидят запрет", () => {
  for (const path of ["/pc", "/tv", "/remote", "/p"])
    expect(SEO["/robots.txt"]!.body).not.toMatch(new RegExp(`Disallow: ${path}$`, "m"));
});

test("разметка читается, шуточный отзыв в неё не попал", () => {
  const ld = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)![1]!;
  const types = (JSON.parse(ld) as { "@graph": { "@type": string }[] })["@graph"].map((x) => x["@type"]);
  expect(types).toEqual(["Organization", "WebSite", "WebApplication"]);
  expect(ld).not.toMatch(/"(review|aggregateRating)"/);
});

test("кнопки эфира не ведут обратно на лендинг", () => {
  // Одна ссылка на главную нужна: это переключалка в шапке
  expect(html.replace('<a href="/" aria-current="page">Главная</a>', "")).not.toContain('href="/"');
});

test("политика говорит о Метрике правду: появился счётчик, появился и абзац о нём", () => {
  const policy = readFileSync(new URL("../web/privacy.html", import.meta.url), "utf8");
  expect(policy.includes("Яндекс Метрик")).toBe(COUNTER > 0);
  expect(policy.includes("Чужих счётчиков")).toBe(!COUNTER);
  expect(html).toContain('href="/privacy"');
});

test("квизы на лендинге: обещанные вопросы есть, ссылки ведут на свои ответы в справке", () => {
  const cards = html.split('id="quiz"')[1]!.split("</section>")[0]!.split("<article").slice(1);
  const stock: Record<string, number> = {
    kadr: frame.length,
    potter: potter.length,
    kino: MOVIES.length,
    otzyvy: REVIEWS.length,
    neyroset: ART.length,
  };
  const ids = cards.map((c) => /\/help#([\w-]+)"/.exec(c)![1]!);
  expect([...ids].sort()).toEqual(["bitva", "kadr", "kino", "neyroset", "otzyvy", "potter", "svoi-voprosy"]);
  const known = TOPICS.map((t) => t.id);
  for (const [i, id] of ids.entries()) {
    expect(known).toContain(id);
    const more = /больше (\d+)/.exec(cards[i]!);
    if (stock[id]) expect(stock[id]).toBeGreaterThan(Number(more![1]));
  }
  expect(cards[ids.indexOf("svoi-voprosy")]).toContain(`От ${OWN_MIN} до ${OWN_MAX} вопросов`);
});
