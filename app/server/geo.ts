/** Откуда смотрят: сервер сам превращает сетевой адрес в область и провайдера, наружу адрес не уходит.
 *  Здесь его не печатаем и не запоминаем даже ненадолго: поиск занимает микросекунды, беречь нечего.
 *  Базы DB-IP Lite, лицензия CC BY 4.0: ссылка на db-ip.com стоит на странице хозяина */
import { once } from "node:events";
import { createWriteStream, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { BlockList, isIP } from "node:net";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { type AsnResponse, type CityResponse, Reader } from "mmdb-lib";
import { DAY, MINUTE } from "../day.ts";
import { journal } from "./journal.ts";

/** host: датацентр или VPN, область зрителя за ним не видна */
export type Place = { area: string; net: string; host: boolean };
export const HOSTS = "Датацентр или VPN";

/** Области по-русски. У одной бывает несколько имён, слова Oblast, Krai и Republic в конце необязательны */
const AREAS = new Map(
  Object.entries({
    Адыгея: "adygeya",
    Алтай: "altai|altay",
    "Алтайский край": "altay krai|altai krai",
    "Амурская область": "amur",
    "Архангельская область": "arkhangelsk|arkhangelskaya",
    "Астраханская область": "astrakhan",
    Башкортостан: "bashkortostan",
    "Белгородская область": "belgorod",
    "Брянская область": "bryansk",
    Бурятия: "buryatiya|buryatia",
    "Владимирская область": "vladimir",
    "Волгоградская область": "volgograd",
    "Вологодская область": "vologda",
    "Воронежская область": "voronezh|voronezj",
    Дагестан: "dagestan",
    "Еврейская АО": "jewish autonomous",
    "Забайкальский край": "transbaikal territory|zabaykalskiy transbaikal",
    "Ивановская область": "ivanovo",
    Ингушетия: "ingushetiya|ingushetia",
    "Иркутская область": "irkutsk",
    "Кабардино-Балкария": "kabardino balkariya|kabardino balkaria",
    "Калининградская область": "kaliningrad",
    Калмыкия: "kalmykiya|kalmykia",
    "Калужская область": "kaluga",
    "Камчатский край": "kamchatka",
    "Карачаево-Черкесия": "karachayevo cherkesiya|karachay cherkessia",
    Карелия: "karelia",
    "Кемеровская область": "kemerovo|kuzbass",
    "Кировская область": "kirov",
    Коми: "komi",
    "Костромская область": "kostroma",
    "Краснодарский край": "krasnodar|krasnodarskiy",
    "Красноярский край": "krasnoyarsk|krasnoyarskiy",
    Крым: "crimea",
    "Курганская область": "kurgan",
    "Курская область": "kursk",
    "Ленинградская область": "leningrad|leningradskaya",
    "Липецкая область": "lipetsk",
    "Луганская область": "luhansk",
    "Магаданская область": "magadan",
    "Марий Эл": "mariy el|mari el",
    Мордовия: "mordoviya|mordovia",
    Москва: "moscow",
    "Московская область": "moscow oblast",
    "Мурманская область": "murmansk",
    "Ненецкий АО": "nenets",
    "Нижегородская область": "nizhny novgorod",
    "Новгородская область": "novgorod",
    "Новосибирская область": "novosibirsk",
    "Омская область": "omsk",
    "Оренбургская область": "orenburg",
    "Орловская область": "oryol|orel",
    "Пензенская область": "penza",
    "Пермский край": "perm",
    "Приморский край": "primorye|primorskiy maritime",
    "Псковская область": "pskov",
    "Ростовская область": "rostov",
    "Рязанская область": "ryazan",
    "Самарская область": "samara",
    "Санкт-Петербург": "st petersburg",
    "Саратовская область": "saratov|saratovskaya",
    "Сахалинская область": "sakhalin",
    "Свердловская область": "sverdlovsk",
    Севастополь: "sebastopol city|sevastopol",
    "Северная Осетия": "north ossetia alania|north ossetia",
    "Смоленская область": "smolensk|smolenskaya",
    "Ставропольский край": "stavropol",
    "Тамбовская область": "tambov",
    Татарстан: "tatarstan",
    "Тверская область": "tver",
    "Томская область": "tomsk",
    "Тульская область": "tula",
    Тыва: "tyva|tuva",
    "Тюменская область": "tyumen",
    Удмуртия: "udmurtiya|udmurtia",
    "Ульяновская область": "ulyanovsk",
    "Хабаровский край": "khabarovsk",
    Хакасия: "khakasiya|khakassia",
    "Ханты-Мансийский АО": "khanty mansia",
    "Харьковская область": "kharkiv|kharkivska",
    "Челябинская область": "chelyabinsk",
    Чечня: "chechnya",
    Чувашия: "chuvash|chuvashia",
    "Чукотский АО": "chukotka",
    Якутия: "sakha",
    "Ямало-Ненецкий АО": "yamalo nenets",
    "Ярославская область": "yaroslavl|jaroslavl",
  }).flatMap(([area, names]) => names.split("|").map((name) => [name, area] as const)),
);
/** Незнакомое имя: просто «Россия» */
export function areaOf(name = "") {
  const plain = name
    .toLowerCase()
    .replace(/['’.]/g, "")
    .replace(/[^a-z]+/g, " ")
    .replace(/\bkray\b/, "krai")
    .trim();
  return AREAS.get(plain) ?? AREAS.get(plain.replace(/ (oblast|krai|republic)$/, "")) ?? "Россия";
}

/** Датацентры и VPN узнаём только по имени: бесплатная база их не отмечает. Сначала общие слова, потом крупные по именам */
const RENTED =
  /(?<!g)host(?!el|al|ov|yn|om)|cloud|oblako|(?<!ob|con|re|was)server|data.?cent|\btsod\b|\bcdn|ddos|\b(vps|vpn)|(vps|vpn)\b|hetzner|\bovh\b|\bamazon(\.com| data| tech)|google(?! fiber)|microsoft|digital ?ocean|linode|akamai|fastly|vultr|choopa|constant company|contabo|leaseweb|\bm247\b|datacamp|scaleway|\bionos\b|netcup|zenlayer|edgenext|stormwall|alibaba|tencent|huawei|\boracle\b|kamatera|quadranet|colocrossing|firstcolo|psychz|peg tech|packethub|tefincom|surfshark|mullvad|\bproton ag|stark industries|worldstream|nforce|g-?core labs|selectel|timeweb|\bbeget\b|\breg\.ru|ru-center|yandex|^llc vk$|\baeza\b|serverius|\bmt finance|\bbaxet|smart ape|eurobyte|mnogobyte|\badman\b|spaceweb|biterika|edgecenter|\bitglobal|\bitsoft|datafort|dataline|data storage center|\b3data|atomdata|safedata|dataspace partners|servicepipe|\bstack(net| group)|^miran |petersburg internet network|garant-park|ixcellerate|virtual infrastructures|global (internet|connectivity) solutions/i;

/** Крупные провайдеры так, как их знают люди */
const KNOWN: [RegExp, string][] = [
  [/rostelecom/i, "Ростелеком"],
  [/^pjsc "?vimpelcom/i, "Билайн"],
  [/er-telecom holding/i, "Дом.ру"],
  [/^mts pjsc$|^mobile telesystems/i, "МТС"],
  [/^pjsc megafon|scartel/i, "МегаФон"],
  [/^t2 mobile/i, "T2"],
  [/company transtelecom|ttk-svyaz/i, "ТрансТелеКом"],
  [/moscow city telephone/i, "МГТС"],
  [/^(jsc|ojsc) comcor/i, "Акадо"],
  [/^ekaterinburg-2000/i, "Мотив"],
  [/tattelecom/i, "Таттелеком"],
  [/bashinformsvyaz/i, "Башинформсвязь"],
  [/ufanet/i, "Уфанет"],
  [/^intersvyaz/i, "Интерсвязь"],
  [/^novotelecom/i, "Новотелеком"],
  [/^e-light-telecom/i, "Е-Лайт-Телеком"],
  [/^iskratelecom/i, "Искрателеком"],
  [/severen-telecom/i, "Северен-Телеком"],
  [/^sibirskie seti/i, "Сибирские сети"],
  [/^omskie kabelnye seti/i, "Омские кабельные сети"],
  [/^miranda-media/i, "Миранда-Медиа"],
  [/^tis dialog/i, "ТИС-Диалог"],
  [/^orion telecom/i, "Орион Телеком"],
  [/kursktelecom/i, "Курсктелеком"],
  [/central telegraph/i, "Центральный телеграф"],
];
const FORMS =
  /(?<![\w-])((public |open |closed )?joint?[ -]stock company|(limited|ltd) liability company|limited company|company limited(?! liability)|limited|ltd|llc|jsc|pjsc|ojsc|cjsc|ooo|oao|zao|pao|ao|inc|gmbh)(?![\w-])\.?/gi;
export function netOf(name = "") {
  const known = KNOWN.find(([like]) => like.test(name));
  if (known) return known[1];
  const own = name
    .replace(/["'«»“”„]+/g, " ")
    .replace(FORMS, " ")
    .replace(/\s+/g, " ")
    .replace(/ (?=[,.])/g, "")
    .replace(/^[\s,.]+|[\s,]+$/g, "");
  return own.slice(0, 40).trim() || "Неизвестный";
}
export const isRented = (name: string) => RENTED.test(name);

/** Домашние, служебные и местные адреса: о них базе сказать нечего. Не ::/96: туда по счёту BlockList входят все IPv4 */
const LOCAL = new BlockList();
for (const x of [
  "0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 224.0.0.0/3",
  "::/127 fc00::/7 fe80::/10 ff00::/8",
].flatMap((x) => x.split(" "))) {
  const [net, bits] = x.split("/") as [string, string];
  LOCAL.addSubnet(net, Number(bits), net.includes(":") ? "ipv6" : "ipv4");
}
/** Настоящий адрес из интернета или пусто. От IPv6 сервер держит только первые три части (limits.ts), остальное нули */
function outer(said: string) {
  const short = /^[\da-f]{1,4}(:[\da-f]{1,4}){2}$/i.test(said) ? `${said}::` : said;
  const [, inside, high, low] = /^::ffff:(?:([\d.]+)|([\da-f]{1,4}):([\da-f]{1,4}))$/i.exec(short) ?? [];
  const bytes = [high, low].flatMap((x) => (x ? [parseInt(x, 16) >> 8, parseInt(x, 16) & 255] : []));
  const ip = inside ?? (bytes.length ? bytes.join(".") : short);
  const kind = isIP(ip);
  return kind && !LOCAL.check(ip, kind === 6 ? "ipv6" : "ipv4") ? ip : "";
}

type City = Pick<Partial<CityResponse>, "country" | "subdivisions">;
type Net = Partial<AsnResponse>;
type Base<T> = { get(ip: string): T | null };
export type Bases = { city?: Base<City>; asn?: Base<Net> };
let bases: Bases = {};
/** Проверки подставляют сюда свои базы */
export const use = (x: Bases) => void (bases = x);

const LANDS = new Intl.DisplayNames("ru", { type: "region" });
/** Область и провайдер. null: адрес местный, базы нет или страна не нашлась */
export function where(said: string): Place | null {
  try {
    const { city, asn } = bases;
    const ip = city && asn ? outer(said) : "";
    const found = ip ? city!.get(ip) : null;
    const code = found?.country?.iso_code;
    if (!code) return null;
    const land = LANDS.of(code) ?? code;
    const name = asn!.get(ip)?.autonomous_system_organization ?? "";
    if (isRented(name)) return { area: land, net: HOSTS, host: true };
    const area = code === "RU" ? areaOf(found.subdivisions?.[0]?.names?.en) : land;
    return { area, net: netOf(name), host: false };
  } catch {
    return null; // битая база не важнее эфира
  }
}

// Файлы баз. Держим в памяти целиком, 135 МБ: испорти кто-нибудь файл, читаемый прямо с диска (mmap), упал бы весь сервер

const OLD = 40 * DAY;
const KINDS = { city: "City", asn: "ASN" } as const;
/** По этой метке в хвосте файла узнают базу. Без неё читатель перебрал бы все 125 МБ, а эфир бы ждал */
const MARK = Buffer.from("\xab\xcd\xefMaxMind.com", "latin1");
const TAIL = 128 * 1024;
/** Настоящая распакована в 125 МБ */
const MOST = 400e6;
const HUGE = "база подозрительно большая";
async function open(path: string, kind: string) {
  if (Bun.file(path).size > MOST) throw new Error(HUGE);
  const file = Buffer.from(await Bun.file(path).arrayBuffer());
  if (!file.subarray(-TAIL).includes(MARK)) throw new Error("это не база адресов");
  const base = new Reader<CityResponse & AsnResponse>(file);
  if (!base.metadata.databaseType.includes(kind)) throw new Error(`в базе не то: ${base.metadata.databaseType}`);
  return base;
}
type Load = (url: string) => Promise<Response>;
const load: Load = (url) => fetch(url, { signal: AbortSignal.timeout(15 * MINUTE) });
/** Прислали бесконечное: бросаем раньше, чем кончится диск */
async function* capped(from: AsyncIterable<Buffer>) {
  let size = 0;
  for await (const x of from) {
    if ((size += x.length) > MOST) throw new Error(HUGE);
    yield x;
  }
}
/** База выходит в первых числах месяца: этой ещё нет, берём прошлую */
async function download(kind: keyof typeof KINDS, part: string, now: Date, get: Load) {
  const from = (back: number) => {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back)).toISOString().slice(0, 7);
    return get(`https://download.db-ip.com/free/dbip-${kind}-lite-${month}.mmdb.gz`);
  };
  let r = await from(0);
  if (r.status === 404) r = await from(1);
  if (!r.ok || !r.body) throw new Error(`DB-IP ответил ${r.status}`);
  const file = createWriteStream(part);
  await once(file, "open"); // скачивание сорвётся раньше, и файл появится уже после уборки
  await pipeline(r.body, createGunzip(), capped, file);
}
/** Открывает то, что лежит на диске, и докачивает, чего нет или что устарело. false: не вышло, прежние базы работают */
export async function refresh(dir: string, get = load, now = Date.now()) {
  const kinds = Object.keys(KINDS) as (keyof typeof KINDS)[];
  const age = (path: string) => now - (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0);
  // Сначала открываем всё, что есть: после перезапуска счёт не должен ждать скачивания
  for (const kind of kinds)
    try {
      bases[kind] ??= await open(`${dir}/${kind}.mmdb`, KINDS[kind]);
    } catch {
      // нет или испорчена: скачаем ниже
    }
  for (const kind of kinds) {
    const path = `${dir}/${kind}.mmdb`;
    const part = `${path}.part`;
    try {
      if (bases[kind] && age(path) < OLD) continue;
      mkdirSync(dir, { recursive: true });
      await download(kind, part, new Date(now), get);
      const fresh = await open(part, KINDS[kind]);
      renameSync(part, path);
      bases[kind] = fresh;
    } catch (e) {
      rmSync(part, { force: true });
      journal.note("warn", "Откуда смотрят", e, "база адресов не скачалась, повторим через сутки");
      return false;
    }
  }
  return true;
}
/** Только на публичном сервере: дома и в проверках незачем качать 65 МБ */
export function watchPlaces(data: string) {
  if (process.env.GEO !== "1") return;
  const go = () => void refresh(`${data}/geo`);
  go();
  setInterval(go, DAY).unref();
}
