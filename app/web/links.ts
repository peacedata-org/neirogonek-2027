/** Страница хозяина: ссылки с метками. Собираем ссылку, показываем код для камеры и числа по каждой метке. */
import type { AdminData, TagLine } from "../shared.ts";
import { keyOf, make as tagOf, parse, PLACES, type Place, SITE, SOURCES, urlOf } from "../tags.ts";
import { date, none, num, put, take } from "./admin.ts";
import { make, rows, spark } from "./chart.ts";
import { $ } from "./dom.ts";
import { CARD, type Look, LOOKS, poster } from "./qr.ts";

const place = $<HTMLSelectElement>("place");
const from = $<HTMLInputElement>("from");
const campaign = $<HTMLInputElement>("campaign");
for (const [id, x] of Object.entries(PLACES)) place.append(new Option(x.name, id));
for (const x of Object.values(SOURCES)) {
  const b = make("button", "", x.name) as HTMLButtonElement;
  b.type = "button";
  b.onclick = () => {
    from.value = x.name;
    pressed();
  };
  $("sources").append(b);
}
const pressed = () => {
  for (const b of $("sources").children) b.setAttribute("aria-pressed", String(b.textContent === from.value));
};
from.oninput = pressed;
pressed();

let data: AdminData | null = null;
let open = "";
/** Просят убрать эту ссылку, ждём второе нажатие */
let sure = "";
const linkOf = (tag: string) => urlOf(SITE, parse(tag)!);
const post = (path: string, body: unknown) =>
  fetch(path, { method: "POST", body: JSON.stringify(body) }).then(
    (r) => r.status,
    () => 0,
  );
const WHY: Record<number, string> = {
  0: "Нет связи",
  400: "Напишите, где разместите ссылку: буквами или цифрами",
  401: "Вход устарел, обновите страницу",
  409: "В списке уже 200 ссылок. Уберите лишние",
  503: "База не пишется, ссылка не сохранилась",
};
const oops = (status: number) =>
  ($("oops").textContent = status === 204 ? "" : (WHY[status] ?? "Не получилось, попробуйте ещё раз"));

$("maker").onsubmit = async (e) => {
  e.preventDefault();
  const tag = keyOf(tagOf(place.value as Place, from.value, campaign.value));
  const status = await post("/admin/links", { page: place.value, from: from.value, campaign: campaign.value });
  oops(status);
  if (status !== 204 || !data) return;
  // Сервер пришлёт то же самое через секунду
  const old = data.links.own.find((x) => x.tag === tag) ?? data.links.others.find((x) => x.tag === tag);
  const mine = {
    ...(old ?? { tag, sum: [0, 0, 0, 0], days: data.links.starts.map(() => [0, 0, 0, 0]) }),
    name: campaign.value.trim(),
    at: Date.now(),
  };
  const rest = <T extends TagLine>(list: T[]) => list.filter((x) => x.tag !== tag);
  open = tag;
  update({ ...data.links, own: [mine, ...rest(data.links.own)], others: rest(data.links.others) });
  show(tag);
};
function update(links: AdminData["links"]) {
  take({ links });
  data = { ...data!, links };
  drawLinks(data);
}

/** Готовая ссылка: карточка с кодом, адрес, вид карточки и файлы */
let look: Look = "party";
function show(tag: string) {
  open = tag;
  const box = $("ready");
  box.hidden = !tag;
  box.replaceChildren();
  if (!tag) return;
  const url = linkOf(tag);
  const { source } = parse(tag)!;
  // На бумаге площадки нет: подпись «QR на бумаге» гостю ни о чём не скажет
  const place = source === "paper" ? "" : (SOURCES[source]?.name ?? source);
  const looks = Object.keys(LOOKS) as Look[];
  const art = new Map(looks.map((x) => [x, poster(url, place, x)]));
  const src = (x: Look) => `data:image/svg+xml,${encodeURIComponent(art.get(x)!)}`;

  const card = make("img", "poster") as HTMLImageElement;
  const field = make("input") as HTMLInputElement;
  field.readOnly = true;
  field.value = url;
  field.setAttribute("aria-label", "Готовая ссылка");
  field.onfocus = () => field.select();
  const copy = button("Скопировать", () => void copied(copy, url), "main");
  const close = button("Закрыть", () => show(""), "quiet");
  const file = tag.split("|").filter(Boolean).join("-");
  const png = button("PNG", async () => {
    png.disabled = true;
    const blob = await raster(src(look)).catch(() => null);
    png.disabled = false;
    if (!blob) return void ($("oops").textContent = "Картинка не получилась, скачайте SVG");
    const at = URL.createObjectURL(blob);
    save(at, `${file}.png`);
    setTimeout(() => URL.revokeObjectURL(at), 10_000);
  });
  const vector = button("SVG", () => save(src(look), `${file}.svg`));
  const thumbs = looks.map((x) => {
    const b = button("", () => pick(x), "look");
    const small = make("img") as HTMLImageElement;
    small.src = src(x);
    small.alt = "";
    b.append(small, LOOKS[x].name);
    return b;
  });
  const pick = (to: Look) => {
    look = to;
    card.src = src(to);
    card.alt = `Карточка с QR-кодом, вид «${LOOKS[to].name}»`;
    thumbs.forEach((b, i) => b.setAttribute("aria-pressed", String(looks[i] === to)));
  };
  pick(look);
  box.append(
    card,
    make(
      "div",
      "",
      "",
      make("div", "head", "", make("h3", "", title(tag, nameOf(tag))), close),
      make("div", "copy", "", field, copy),
      make("div", "looks", "", ...thumbs),
      make("div", "acts", "", make("span", "", "Скачать карточку"), png, vector),
      make("small", "", "PNG 2000 × 2540 точек для постов и мессенджеров, SVG без потери качества для типографии"),
    ),
  );
}
const nameOf = (tag: string) => data?.links.own.find((x) => x.tag === tag)?.name;
function button(text: string, act: () => void, name = "") {
  const b = make("button", name, text) as HTMLButtonElement;
  b.type = "button";
  b.onclick = act;
  return b;
}
function save(href: string, name: string) {
  const a = make("a") as HTMLAnchorElement;
  a.href = href;
  a.download = name;
  a.click();
}
/** Рисуем вдвое крупнее: 2000 точек хватает и на лист A4 */
async function raster(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = CARD.wide * 2;
  canvas.height = CARD.tall * 2;
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
}
async function copied(b: HTMLButtonElement, url: string) {
  let ok = true;
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    const field = $("ready").querySelector("input");
    field?.select();
    ok = !!field && document.execCommand("copy");
  }
  b.textContent = ok ? "Скопировано" : "Не вышло, скопируйте сами";
  setTimeout(() => (b.textContent = "Скопировать"), 2000);
}

const sourceOf = (tag: string) => {
  const t = parse(tag);
  return t ? (SOURCES[t.source]?.name ?? t.source) : "Прочие";
};
const title = (tag: string, name = "") => [sourceOf(tag), name || parse(tag)?.campaign].filter(Boolean).join(", ");
const HEADS = ["Перешли", "Открыли эфир", "Включили эфир", "Подключили телефон"];
const share = (x: number, of: number) => (of ? `${Math.round((x / of) * 100)}%` : "");
/** Раскрытые строки: числа по дням и «Убрать» */
const wide = new Set<string>();

function act(name: string, a: string, tag: string, text = name) {
  const b = make("button", a, text) as HTMLButtonElement;
  b.type = "button";
  b.setAttribute("aria-label", `${name}: ${title(tag, nameOf(tag))}`);
  Object.assign(b.dataset, { a, tag });
  return b;
}
/** Строка списка: кто, путь с долями, линия по дням. most: больше всего переходов у одной ссылки, под него полоски */
function line(x: TagLine & { name?: string }, own: boolean, most: number, starts: number[]) {
  const t = parse(x.tag);
  const come = x.sum[0]!;
  const where = t
    ? [x.name || t.campaign, PLACES[t.page].name].filter(Boolean).join(" · ")
    : "лишние за сутки, одной строкой";
  const cells = HEADS.map((h, i) => {
    const v = x.sum[i]!;
    const bar = make("i");
    bar.style.width = `${Math.min(1, i ? v / Math.max(1, come) : v / Math.max(1, most)) * 100}%`;
    return make(
      "div",
      i ? "cell" : "cell first",
      "",
      make("span", "", ["Перешли", "Открыли", "Включили", "Телефон"][i]!),
      make("p", "", "", make("b", "", num(v)), i && come ? make("small", "", share(v, come)) : ""),
      make("div", "bar", "", bar),
    );
  });
  const line = make(
    "div",
    "days",
    "",
    spark(
      x.days.map((d) => d[0]!),
      "var(--s1)",
    ),
  );
  line.dataset.tag = x.tag;
  const more = act("Подробнее", "more", x.tag, "");
  more.setAttribute("aria-expanded", String(wide.has(x.tag)));
  const e = make(
    "li",
    `link${own && x.tag === open ? " chosen" : ""}`,
    "",
    make("div", "who", "", make("b", "", sourceOf(x.tag)), make("small", "", where)),
    make("div", "path", "", ...cells),
    line,
    make("div", "acts", "", own ? act("Ссылка и QR", "show", x.tag, "QR") : "", more),
  );
  if (!wide.has(x.tag)) return e;
  const days = x.days.map((row, i) => [starts[i]!, row] as const).filter(([, row]) => row.some(Boolean));
  const table = make(
    "table",
    "",
    "",
    make(
      "tr",
      "",
      "",
      make("th", "", "Сутки"),
      ...HEADS.map((h) => make("th", "", h.startsWith("Подкл") ? "Телефон" : h.split(" ")[0]!)),
    ),
    ...days
      .reverse()
      .map(([at, row]) => make("tr", "", "", make("td", "", date(at)), ...row.map((n) => make("td", "", num(n))))),
  );
  e.append(
    make(
      "div",
      "more",
      "",
      days.length
        ? make("div", "scroll", "", table)
        : none(data!.view.past ? "В эти дни по ссылке никто не приходил" : "По этой ссылке ещё никто не пришёл"),
      own ? act("Убрать из списка", "drop", x.tag, sure === x.tag ? "Точно убрать" : "Убрать из списка") : "",
    ),
  );
  return e;
}

function bySource(lines: TagLine[]) {
  const sums = new Map<string, [number, number]>();
  for (const x of lines) {
    const name = sourceOf(x.tag);
    const old = sums.get(name) ?? [0, 0];
    sums.set(name, [old[0] + x.sum[0]!, old[1] + x.sum[2]!]);
  }
  return [...sums].sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1]).filter(([, v]) => v[0] || v[1]);
}
/** Площадки рядом: сколько перешли и сколько включили эфир, одна шкала на всех */
function places(lines: TagLine[]) {
  const list = bySource(lines);
  const TOP = 7;
  const tail = list.splice(list.length > TOP + 1 ? TOP : list.length);
  if (tail.length)
    list.push([`Остальные, ${tail.length}`, tail.reduce((s, [, v]) => [s[0] + v[0], s[1] + v[1]], [0, 0])]);
  const most = Math.max(1, ...list.map(([, v]) => Math.max(...v)));
  const bar = (v: number, color: string) => {
    const i = make("i");
    i.style.width = `${(v / most) * 100}%`;
    i.style.background = color;
    return make("div", "one", "", ...(v ? [i] : []), make("b", "", num(v)));
  };
  const key = (name: string, color: string) => {
    const i = make("i", "swatch");
    i.style.background = color;
    return make("span", "", "", i, name);
  };
  return make(
    "section",
    "",
    "",
    make("h3", "", "Площадки"),
    ...(list.length
      ? [
          make("div", "legend", "", key("Перешли по ссылке", "var(--s1)"), key("Включили эфир", "var(--s2)")),
          make(
            "ul",
            "places",
            "",
            ...list.map(([name, v]) =>
              make(
                "li",
                "",
                "",
                make("span", "", name),
                make("div", "", "", bar(v[0], "var(--s1)"), bar(v[1], "var(--s2)")),
              ),
            ),
          ),
        ]
      : [
          none(
            data!.view.past
              ? "В эти сутки по ссылкам никто не приходил"
              : "За этот срок по ссылкам никто не приходил. Первый переход появится здесь сразу",
          ),
        ]),
  );
}
/** Меньше стольких переходов доля ничего не значит: один человек меняет её на десятки процентов */
const FEW = 20;
function whole(lines: TagLine[]) {
  const keen = bySource(lines)
    .filter(([, v]) => v[0] >= FEW)
    .map(([name, v]) => ({ name, part: v[1] / v[0], value: share(v[1], v[0]) }))
    .sort((a, b) => b.part - a.part)
    .slice(0, 8);
  const sum = HEADS.map((_, i) => lines.reduce((s, x) => s + x.sum[i]!, 0));
  return make(
    "section",
    "way",
    "",
    make("h3", "", "Путь по всем ссылкам"),
    rows(
      HEADS.map((name, i) => ({
        name,
        part: sum[i]! / Math.max(1, ...sum),
        value: num(sum[i]!),
        note: i ? share(sum[i]!, sum[0]!) : "",
      })),
    ),
    ...(keen.length > 1 ? [make("h3", "keen", "Где охотнее включают эфир"), rows(keen, "shares")] : []),
  );
}

// Подсказка над маленькой линией
$("links").onpointermove = (e) => {
  const box = (e.target as Element).closest<HTMLElement>(".days");
  const tip = $("spark");
  const x = box && data && [...data.links.own, ...data.links.others].find((o) => o.tag === box.dataset.tag);
  tip.hidden = !x;
  if (!x) return;
  const at = box.getBoundingClientRect();
  const i = Math.max(
    0,
    Math.min(x.days.length - 1, Math.round(((e.clientX - at.left) / at.width) * (x.days.length - 1))),
  );
  const [come, , on] = x.days[i]!;
  tip.replaceChildren(
    make("p", "", date(data!.links.starts[i]!)),
    make("span", "", "", make("b", "", num(come!)), "перешли"),
    make("span", "", "", make("b", "", num(on!)), "включили эфир"),
  );
  const card = tip.offsetParent!.getBoundingClientRect();
  tip.style.left = `${Math.max(0, Math.min(card.width - tip.offsetWidth, e.clientX - card.left - tip.offsetWidth / 2))}px`;
  tip.style.top = `${at.top - card.top - tip.offsetHeight - 6}px`;
};
$("links").onpointerleave = () => ($("spark").hidden = true);

// Список обновляется на месте, поэтому нажатия ловим на нём целиком
$("links").onclick = async (e) => {
  const b = (e.target as Element).closest<HTMLElement>("button[data-a]");
  const { a, tag } = b?.dataset ?? {};
  if (!b || !tag || !data) return;
  if (a === "show") {
    show(tag);
    return $("ready").scrollIntoView({ block: "center", behavior: "smooth" });
  }
  if (a === "more") {
    if (!wide.delete(tag)) wide.add(tag);
    return drawLinks(data);
  }
  // Числа останутся, поэтому хватает второго нажатия
  if (sure !== tag) {
    sure = tag;
    drawLinks(data);
    return void setTimeout(() => {
      if (sure !== tag) return;
      sure = "";
      drawLinks(data!);
    }, 3000);
  }
  sure = "";
  const status = await post("/admin/links/drop", { tag });
  oops(status);
  if (status !== 204) return;
  if (open === tag) show("");
  const gone = data.links.own.find((x) => x.tag === tag);
  const others = gone?.sum.some(Boolean) ? [gone, ...data.links.others] : data.links.others;
  update({ ...data.links, own: data.links.own.filter((x) => x.tag !== tag), others });
};

export function drawLinks(d: AdminData) {
  data = d;
  const { own, others, hidden, starts } = d.links;
  const every = [...own, ...others];
  const most = Math.max(1, ...every.map((x) => x.sum[0]!));
  // Самые живые сверху, новая без чисел стоит среди таких же, но подсвечена
  const best = [...own].sort((a, b) => b.sum[0]! - a.sum[0]! || b.sum[2]! - a.sum[2]!);
  // Ссылки из списка, которых в те сутки ещё не было: их нули ни о чём не говорят.
  // Ссылку можно завести заново, поэтому смотрим и на прежние переходы
  const fresh = best.filter((x) => d.view.past && x.at >= d.view.to && !x.days.some((n) => n.some(Boolean)));
  const there = best.filter((x) => !fresh.includes(x));
  const head = make(
    "li",
    "link heads",
    "",
    make("span", "", "Ссылка"),
    make("div", "path", "", ...["Перешли", "Открыли эфир", "Включили", "Телефон"].map((h) => make("span", "", h))),
    make("span", "", d.view.past ? `14 дней по ${date(d.view.from)}` : `${starts.length} дней`),
    "",
  );
  const list = (lines: typeof every, mine: boolean) =>
    make("ul", "table", "", head.cloneNode(true), ...lines.map((x) => line(x, mine, most, starts)));
  put("compare", ...(every.length ? [places(every), whole(every)] : []));
  put(
    "links",
    ...(own.length
      ? [
          ...(there.length ? [make("h3", "", "Ваши ссылки"), list(there, true)] : []),
          ...(fresh.length ? [make("h3", "", "Ваши ссылки, в эти сутки их ещё не было"), list(fresh, true)] : []),
        ]
      : [
          make(
            "p",
            "blank",
            "Ссылок пока нет. Выберите площадку выше, нажмите «Сделать ссылку», и здесь появятся её переходы и эфиры",
          ),
        ]),
    ...(others.length ? [make("h3", "", "Чужие метки"), list(others, false)] : []),
    ...(hidden ? [none(`И ещё ${num(hidden)}, совсем редкие`)] : []),
  );
}
