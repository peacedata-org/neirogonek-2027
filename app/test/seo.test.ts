import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { SEO } from "../server/seo.ts";
import { COUNTER } from "../web/consent.ts";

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
