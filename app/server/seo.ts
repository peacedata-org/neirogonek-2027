/** Что видят поисковики. В поиске нужен только лендинг: эфир и пульт без гостя пустые. */
const SITE = "https://neirogonek.dorblustudio.ru";

/** Ключ IndexNow открытый: по нему Яндекс и Bing проверяют, что о новой странице сообщили мы */
const INDEXNOW = "aeac03027cecc7f2cf606a2d9f5f86d7";

// Эфир и пульт в robots.txt не закрываем: иначе робот не увидит на них noindex
const robots = `User-agent: *
Disallow: /clip/
Disallow: /words/
Disallow: /voice/
Disallow: /live

Sitemap: ${SITE}/sitemap.xml
`;

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE}/</loc></url>
</urlset>
`;

const llms = `# Нейрогонёк

> Персональный новогодний огонёк: бесплатный интерактивный эфир для дома. Сайт открывают в браузере телевизора или компьютера, телефон по QR-коду становится пультом. Устанавливать и регистрироваться не нужно.

Сделала Dorblu Studio к Новому 2027 году. Ведёт эфир нарисованный персонаж Аркадий Мандаринов, его реплики пишет нейросеть.

## Что умеет

- Больше трёхсот клипов со словами на экране. Гость заказывает песню со своего телефона или добавляет клип по ссылке с Rutube, VK Видео или YouTube, до 20 минут.
- Игры для компании: «Музыкальная битва» на две команды, угадайки, шуточные новости, тайные миссии и премия. Можно сыграть в свои вопросы.
- Режим «Мы едим»: тихая музыка, снег и спящая кошка.
- Вопросы ведущему с телефона, он отвечает голосом.
- Кнопка тишины на время курантов.

## Как включить

1. На телевизоре откройте ${SITE}/tv, на компьютере ${SITE}/pc.
2. Наведите камеру телефона на код с экрана.
3. Нажмите «Окей» на пульте.

Нужны интернет и браузер. Если на телевизоре нет браузера, подключите ноутбук кабелем. Пультом может стать телефон каждого гостя.

## Ссылки

- [Главная страница](${SITE}/): программа, цена, ответы на вопросы
- [Dorblu Studio](https://dorblustudio.ru): кто сделал

Почта: neirogonek@dorblustudio.ru
`;

const text = (body: string, type = "text/plain") => ({ body, type: `${type}; charset=utf-8` });
export const SEO: Record<string, { body: string; type: string } | undefined> = {
  "/robots.txt": text(robots),
  "/sitemap.xml": text(sitemap, "application/xml"),
  "/llms.txt": text(llms),
  [`/${INDEXNOW}.txt`]: text(INDEXNOW),
};
