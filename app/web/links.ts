/** Страница хозяина: ссылки с метками. Собираем ссылку, показываем код для камеры и числа по каждой метке. */
import qrcode from "qrcode-generator";
import type { AdminData, TagLine } from "../shared.ts";
import { keyOf, make as tagOf, parse, PLACES, type Place, REST, SOURCES, urlOf } from "../tags.ts";
import { date, none, num, put, take } from "./admin.ts";
import { make } from "./chart.ts";
import { $ } from "./dom.ts";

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
const linkOf = (tag: string) => urlOf(location.origin, parse(tag)!);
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
  const mine = { ...(old ?? { tag, sum: [0, 0, 0, 0], days: [] }), name: campaign.value.trim() };
  const rest = <T extends TagLine>(list: T[]) => list.filter((x) => x.tag !== tag);
  update({ ...data.links, own: [mine, ...rest(data.links.own)], others: rest(data.links.others) });
  show(tag);
};
function update(links: AdminData["links"]) {
  take({ links });
  data = { ...data!, links };
  drawLinks(data);
}

/** Готовая ссылка: адрес, «Скопировать» и код для камеры */
function show(tag: string) {
  open = tag;
  const box = $("ready");
  box.hidden = !tag;
  box.replaceChildren();
  if (!tag) return;
  const url = linkOf(tag);
  const q = qrcode(0, "M");
  q.addData(url);
  q.make();
  const picture = q.createSvgTag({ cellSize: 8, margin: 32, scalable: true });
  const code = make("div", "qr");
  code.innerHTML = picture; // рисунок собрали сами, чужих букв в нём нет
  const field = make("input") as HTMLInputElement;
  field.readOnly = true;
  field.value = url;
  field.setAttribute("aria-label", "Готовая ссылка");
  field.onfocus = () => field.select();
  const copy = make("button", "main", "Скопировать") as HTMLButtonElement;
  copy.type = "button";
  copy.onclick = () => void copied(copy, url);
  const file = make("a", "", "Скачать QR") as HTMLAnchorElement;
  file.href = `data:image/svg+xml,${encodeURIComponent(picture.replace("<svg ", '<svg width="1000" height="1000" '))}`;
  file.download = `${tag.split("|").filter(Boolean).join("-")}.svg`;
  box.append(
    code,
    make(
      "div",
      "",
      "",
      make("h3", "", title(tag, data?.links.own.find((x) => x.tag === tag)?.name)),
      field,
      make("div", "acts", "", copy, file),
    ),
  );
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

function title(tag: string, name = "") {
  const t = parse(tag);
  if (!t) return "Остальные метки, их было слишком много";
  const source = SOURCES[t.source]?.name ?? t.source;
  return [source, name || t.campaign].filter(Boolean).join(", ");
}
const HEADS = ["Переходы", "Открыли эфир", "Включили эфир", "Подключили телефон"];
function line(x: TagLine & { name?: string }, own: boolean) {
  const t = parse(x.tag);
  const known = !!t && x.tag !== REST;
  const numbers = make(
    "dl",
    "",
    "",
    ...HEADS.map((h, i) => make("div", "", "", make("dt", "", h), make("dd", "", num(x.sum[i]!)))),
  );
  const e = make(
    "article",
    "",
    "",
    make("h3", "", title(x.tag, x.name)),
    make("small", "", known ? [PLACES[t.page].name, ...(own ? [] : [t.medium])].filter(Boolean).join(" · ") : ""),
    numbers,
  );
  if (x.days.length) {
    const head = make(
      "tr",
      "",
      "",
      make("th", "", "Сутки"),
      ...["Переходы", "Открыли", "Включили", "Телефон"].map((h) => make("th", "", h)),
    );
    const days = x.days.map(([at, row]) =>
      make("tr", "", "", make("td", "", date(at)), ...row.map((n) => make("td", "", num(n)))),
    );
    const box = make(
      "details",
      "",
      "",
      make("summary", "", "По дням"),
      make("div", "scroll", "", make("table", "", "", head, ...days)),
    );
    box.dataset.key = x.tag;
    // Обновление не должно захлопывать раскрытое
    (box as HTMLDetailsElement).open = [...$("links").querySelectorAll("details")].some(
      (o) => o.open && o.dataset.key === x.tag,
    );
    e.append(box);
  }
  if (own) {
    const act = (name: string, a: string) => {
      const b = make("button", "", name) as HTMLButtonElement;
      b.type = "button";
      Object.assign(b.dataset, { a, tag: x.tag });
      return b;
    };
    e.append(
      make("div", "acts", "", act("Ссылка и QR", "show"), act(sure === x.tag ? "Точно убрать" : "Убрать", "drop")),
    );
  }
  return e;
}

// Список обновляется на месте, поэтому нажатия ловим на нём целиком
$("links").onclick = async (e) => {
  const b = (e.target as Element).closest<HTMLElement>("button[data-a]");
  const { a, tag } = b?.dataset ?? {};
  if (!b || !tag || !data) return;
  if (a === "show") {
    show(tag);
    return $("ready").scrollIntoView({ block: "center", behavior: "smooth" });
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
  const { own, others, hidden } = d.links;
  const list = (title: string, lines: Node[]) =>
    make("section", "", "", make("h3", "", title), make("div", "tags", "", ...lines));
  put(
    "links",
    own.length
      ? list(
          "Ваши ссылки",
          own.map((x) => line(x, true)),
        )
      : none("Ссылок пока нет. Соберите первую выше"),
    ...(others.length
      ? [
          list(
            "Метки не из списка",
            others.map((x) => line(x, false)),
          ),
        ]
      : []),
    ...(hidden ? [none(`И ещё ${num(hidden)}, совсем редкие`)] : []),
    make(
      "p",
      "none",
      "Эфир засчитан ссылке, если её открыли в том же браузере или на телефоне, который потом стал пультом, не раньше чем за неделю до эфира. Увидели ссылку на телефоне, а на телевизоре набрали адрес руками и пульт подключили другим телефоном: такой эфир посчитать нельзя, поэтому настоящих чуть больше. Эфир и телефон записаны на те сутки, когда эфир открыли. Один гость может включить несколько эфиров. Для ссылки на /m считаем только второй телефон.",
    ),
  );
}
