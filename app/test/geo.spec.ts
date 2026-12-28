/** Откуда смотрят: имена областей и провайдеров, адреса и скачивание баз. Нужен Bun: он читает базы прямо с диска */
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";
import { DAY } from "../day.ts";
import { areaOf, HOSTS, isRented, netOf, refresh, use, where } from "../server/geo.ts";
import { journal } from "../server/journal.ts";
import { ASN, CITY } from "./mmdb.ts";

/** Все имена областей России, которые есть в базе за декабрь 2026 */
const NAMES =
  "Moscow; St. Petersburg; Novosibirsk Oblast; Sverdlovsk Oblast; St.-Petersburg; Moscow Oblast; Krasnodar Krai; Rostov; Chelyabinsk; Samara Oblast; Nizhny Novgorod Oblast; Bashkortostan Republic; Krasnoyarsk Krai; Tatarstan Republic; Irkutsk Oblast; Primorye; Tomsk Oblast; Omsk Oblast; Perm Krai; Altay Kray; Volgograd Oblast; Sverdlovsk; Voronezh Oblast; Kuzbass; Yaroslavl Oblast; Stavropol Kray; Kemerovo Oblast; Ryazan Oblast; Leningradskaya Oblast'; Udmurtiya Republic; Saratov Oblast; Khabarovsk; Khanty-Mansia; Novgorod Oblast; Tver Oblast; Kaliningrad Oblast; Orenburg Oblast; Tyumen Oblast; Belgorod Oblast; Tula Oblast; Ivanovo Oblast; Vladimir Oblast; Lipetsk Oblast; Buryatiya Republic; Penza Oblast; Murmansk; Vologda Oblast; Kursk Oblast; Ulyanovsk; Bryansk Oblast; Amur Oblast; Kirov Oblast; Komi; Chuvash Republic; Vladimir; Sakhalin Oblast; Arkhangelskaya; Tambov Oblast; Kaluga Oblast; Dagestan; Sakha; Voronezj; Kabardino-Balkariya Republic; Smolensk Oblast; Pskov Oblast; Khakasiya Republic; Crimea; Yamalo-Nenets; Oryol oblast; Kurgan Oblast; North Ossetia–Alania; Adygeya Republic; Mordoviya Republic; Sebastopol City; Stavropol’ Kray; Kostroma Oblast; Mariy-El Republic; Krasnoyarskiy; Krasnodarskiy; Saratovskaya Oblast; North Ossetia; Kamchatka; Karelia; Astrakhan Oblast; Perm; Zabaykalskiy (Transbaikal) Kray; Kursk; Altai; Ivanovo; Karachayevo-Cherkesiya Republic; Primorskiy (Maritime) Kray; Tula; Kaliningrad; Orel Oblast; Tyumen’ Oblast; Magadan Oblast; Omsk; Tver’ Oblast; Smolenskaya Oblast’; Penza; Kaluga; Astrakhan; Chechnya; Kalmykiya Republic; Jaroslavl; Chuvashia; Chukotka; Ingushetiya Republic; Kirov; Vologda; Tyva Republic; Jewish Autonomous Oblast; Smolensk; Nenets; Tambov; Transbaikal Territory; Arkhangelsk Oblast; Luhansk; Kharkivs’ka Oblast’; Kharkiv";

test("у каждой области из базы есть русское имя", () => {
  const all = NAMES.split("; ");
  expect(all.length).toBe(120);
  expect(all.filter((x) => areaOf(x) === "Россия")).toEqual([]);
  expect(new Set(all.map(areaOf)).size).toBe(87);
  expect(["Moscow", "Moscow Oblast", "Altai", "Altay Kray", "St. Petersburg", "St.-Petersburg"].map(areaOf)).toEqual([
    "Москва",
    "Московская область",
    "Алтай",
    "Алтайский край",
    "Санкт-Петербург",
    "Санкт-Петербург",
  ]);
  expect(["Perm", "Perm Krai", "Tver Oblast", "Tver’ Oblast", "Voronezj"].map(areaOf)).toEqual([
    "Пермский край",
    "Пермский край",
    "Тверская область",
    "Тверская область",
    "Воронежская область",
  ]);
  expect([undefined, "", "Atlantis", "constructor", "__proto__"].map((x) => areaOf(x))).toEqual(
    Array.from({ length: 5 }, () => "Россия"),
  );
});

test("провайдер назван так, как его знают люди, остальные без формы собственности", () => {
  const names: Record<string, string> = {
    "PJSC Rostelecom": "Ростелеком",
    'PJSC "Vimpelcom"': "Билайн",
    'JSC "ER-Telecom Holding"': "Дом.ру",
    "MTS PJSC": "МТС",
    "PJSC MegaFon": "МегаФон",
    "T2 Mobile LLC": "T2",
    "Joint Stock Company TransTeleCom": "ТрансТелеКом",
    'Limited Liability Company "TTK-Svyaz"': "ТрансТелеКом",
    "PJSC Moscow city telephone network": "МГТС",
    "OJSC Comcor": "Акадо",
    "SkyNet Ltd.": "SkyNet",
    "OOO WestCall Ltd.": "WestCall",
    'JOINT-STOCK COMPANY "TELEPORT TELECOM"': "TELEPORT TELECOM",
    "INTERRA telecommunications group, Ltd.": "INTERRA telecommunications group",
    "Vostoktelecom Telephone Company Limited Liability Company": "Vostoktelecom Telephone Company",
    "Telia Company AB": "Telia Company AB",
    "Inter-Telecom LLC": "Inter-Telecom",
    "MTS Systems Corporation": "MTS Systems Corporation",
  };
  for (const [name, plain] of Object.entries(names)) expect(netOf(name), name).toBe(plain);
  for (const x of [undefined, "", "LLC", '"" Ltd.']) expect(netOf(x)).toBe("Неизвестный");
  expect(netOf("SCIENTIFIC RESEARCH INSTITUTE FOR SYSTEM ANALYSIS OF THE NATIONAL").length).toBeLessThanOrEqual(40);
});

test("датацентры узнаём по имени, обычные провайдеры к ним не попадают", () => {
  const rented =
    'JSC Selectel; JSC "TIMEWEB"; Beget LLC; "Domain names registrar REG.RU", Ltd; JSC "RU-CENTER"; Yandex.Cloud LLC; YANDEX LLC; LLC VK; Aeza Group LLC; IT HOSTLINE LTD; "Cloud Technologies" LLC trading as Cloud.ru; HOSTKEY B.V.; SPRINTHOST.RU LLC; AdminVPS OOO; Perviy TSOD LLC; AI DATACENTER LIMITED; Data Center LLC; IP SERVER LLC; Hetzner Online GmbH; OVH SAS; Amazon.com, Inc.; Google LLC; Microsoft Corporation; DigitalOcean, LLC; Akamai Connected Cloud; Cloudflare, Inc.; The Constant Company, LLC; Contabo GmbH; LEASEWEB UK LIMITED; M247 Europe SRL; Datacamp Limited; Serverius Holding B.V.; Bullet Proof VPN Ltd';
  const plain =
    'PJSC Rostelecom; PJSC "Vimpelcom"; JSC "ER-Telecom Holding"; MTS PJSC; PJSC MegaFon; T2 Mobile LLC; Joint Stock Company TransTeleCom; Novotelecom Ltd; PJSC Moscow city telephone network; E-Light-Telecom Ltd.; PJSC "TATTELECOM"; PJSC "Bashinformsvyaz"; Intersvyaz-2 JSC; SkyNet Ltd.; JSC "Ufanet"; LLC Orange Business Services; "Central Telegraph" Public Joint-stock Company; LLC "KomTehCentr"; Iskratelecom JSC; JSC Comcor; LLC Digital Network; JSC "Severen-Telecom"; Flex Ltd.; "OBIT" Ltd.; Omskie kabelnye seti Ltd.; OOO WestCall Ltd.; Limited liability company Kursktelecom; Miranda-Media Ltd; TIS Dialog LLC; Sibirskie Seti Ltd.; Orion Telecom LLC; Kostroma Municipal Telephone Network; Igra-Service LLC; Home Internet Ltd; Vega-Service, LLC; Izhevsk Network Technologies Ltd; VDS-Telecom LLC.; Corporate Internet Service Provider LLC; Joint Stock Company Gazprom Space Systems; Deutsche Telekom AG; Google Fiber Inc.; Hostomel Net; AMAZONIA TELECOMUNICACOES LTDA; Observer Networks; Ghost Telecom';
  expect(rented.split("; ").filter((x) => !isRented(x))).toEqual([]);
  expect(plain.split("; ").filter(isRented)).toEqual([]);
});

/** Подставные базы: отвечают на любой адрес и помнят, о чём их спросили */
function fake(place: object | null, org?: string) {
  const asked: string[] = [];
  use({
    city: { get: (ip) => (asked.push(ip), place) },
    asn: { get: () => (org === undefined ? null : { autonomous_system_organization: org }) },
  });
  return asked;
}
afterEach(() => use({}));

test("местные адреса и не адреса: ничего, базу о них не спрашиваем", () => {
  const asked = fake({ country: { iso_code: "RU" } }, "PJSC Rostelecom");
  for (const x of [
    ..."0.0.0.0 10.1.2.3 100.64.0.1 100.127.255.255 127.0.0.1 169.254.1.1 172.16.0.1 172.31.9.9 192.168.1.5".split(" "),
    ..."224.0.0.1 255.255.255.255 ::1 :: fd00::1 fc00:1:2 fe80::1 ff02::1 0:0:0 ::ffff:10.0.0.1 ::ffff:c0a8:0105".split(
      " ",
    ),
    ...["", " ", "мимо", "1", "300.1.1.1", "192.0.2", "::ffff:", "2001:db8", "192.0.2.1:80", "__proto__"],
  ])
    expect(where(x), x).toBe(null);
  expect(asked).toEqual([]);
});

test("IPv4 внутри IPv6 и начало адреса IPv6 читаем как обычные", () => {
  const asked = fake({ country: { iso_code: "RU" }, subdivisions: [{ names: { en: "Komi" } }] }, "PJSC Rostelecom");
  for (const x of [
    "192.0.2.1",
    "::ffff:192.0.2.1",
    "::FFFF:c000:0201",
    "172.15.0.1",
    "100.128.0.1",
    "2001:db8:1",
    "2001:db8::5",
  ])
    expect(where(x), x).toEqual({ area: "Коми", net: "Ростелеком", host: false });
  expect(asked).toEqual([
    "192.0.2.1",
    "192.0.2.1",
    "192.0.2.1",
    "172.15.0.1",
    "100.128.0.1",
    "2001:db8:1::",
    "2001:db8::5",
  ]);
});

test("область только у России, за датацентром одна страна, беда с базой никого не роняет", () => {
  const ip = "192.0.2.1";
  fake({ country: { iso_code: "KZ" }, subdivisions: [{ names: { en: "Almaty" } }] }, "Kcell JSC");
  expect(where(ip)).toEqual({ area: "Казахстан", net: "Kcell", host: false });
  fake({ country: { iso_code: "RU" }, subdivisions: [{ names: { en: "Moscow" } }] }, "Beget LLC");
  expect(where(ip)).toEqual({ area: "Россия", net: HOSTS, host: true });
  fake({ country: { iso_code: "RU" } });
  expect(where(ip)).toEqual({ area: "Россия", net: "Неизвестный", host: false });
  for (const bad of [null, {}, { country: {} }, { country: { iso_code: "не код" } }]) {
    fake(bad, "Beget LLC");
    expect(where(ip)).toBe(null);
  }
  const broken = { get: () => { throw new Error("Unknown type") } }; // prettier-ignore
  use({ city: broken, asn: broken });
  expect(where(ip)).toBe(null);
  use({ city: { get: () => ({ country: { iso_code: "RU" } }) } as never });
  expect(where(ip)).toBe(null); // без базы провайдеров датацентр не узнать: лучше промолчать
  use({});
  expect(where(ip)).toBe(null);
});

/** DB-IP понарошку: какие месяцы вышли */
function shop(months: string[], say: (kind: string) => BodyInit = (kind) => gzipSync(kind === "city" ? CITY : ASN)) {
  const asked: string[] = [];
  const get = async (url: string) => {
    const [, kind = "", month = ""] = /free\/dbip-(\w+)-lite-([\d-]+)\.mmdb\.gz$/.exec(url) ?? [];
    asked.push(`${kind} ${month}`);
    return months.includes(month) ? new Response(say(kind)) : new Response("нет такой", { status: 404 });
  };
  return { asked, get };
}
const folder = () => `${mkdtempSync(`${tmpdir()}/geo-`)}/geo`;
const NOW = Date.UTC(2027, 0, 1, 1);
const told = () => journal.list({ q: "Откуда смотрят" }).reduce((n, x) => n + x.n, 0);
const HOME = "192.0.2.9";

test("этой базы ещё нет: берём прошлую, второй раз не качаем, через сорок дней качаем", async () => {
  const dir = folder();
  const { asked, get } = shop(["2026-12"]);
  expect(await refresh(dir, get, NOW)).toBe(true);
  expect(asked).toEqual(["city 2027-01", "city 2026-12", "asn 2027-01", "asn 2026-12"]);
  expect(readdirSync(dir).sort()).toEqual(["asn.mmdb", "city.mmdb"]);
  expect([HOME, "192.0.2.200", "198.51.100.1", "203.0.113.1", "203.0.113.200", "8.8.8.8"].map((x) => where(x))).toEqual(
    [
      { area: "Москва", net: "Билайн", host: false },
      { area: "Санкт-Петербург", net: "Ростелеком", host: false },
      { area: "Россия", net: HOSTS, host: true },
      { area: "Германия", net: HOSTS, host: true },
      { area: "Казахстан", net: "Неизвестный", host: false },
      null,
    ],
  );
  // Сервер перезапустили: базы открываются сами
  asked.length = 0;
  use({});
  expect(await refresh(dir, get)).toBe(true);
  expect([asked.length, where(HOME)?.net]).toEqual([0, "Билайн"]);
  // Устарела одна из двух
  const old = new Date(Date.now() - 41 * DAY);
  utimesSync(`${dir}/asn.mmdb`, old, old);
  const next = shop([new Date().toISOString().slice(0, 7)]);
  expect(await refresh(dir, next.get)).toBe(true);
  expect(next.asked.length).toBe(1);
  expect(next.asked[0]).toStartWith("asn ");
});

test("битый файл на диске заменяем целым", async () => {
  const dir = folder();
  mkdirSync(dir);
  writeFileSync(`${dir}/city.mmdb`, CITY.subarray(0, CITY.length - 60)); // оборвалась посередине
  writeFileSync(`${dir}/asn.mmdb`, "");
  const { asked, get } = shop([new Date().toISOString().slice(0, 7)]);
  expect(await refresh(dir, get)).toBe(true);
  expect(asked.length).toBe(2);
  expect(where(HOME)?.area).toBe("Москва");
  expect(readFileSync(`${dir}/city.mmdb`).equals(CITY)).toBe(true);
});

test("скачать не вышло: одна запись в журнал, мусора нет, прежняя база работает", async () => {
  const dir = folder();
  const month = new Date().toISOString().slice(0, 7);
  const cases: (() => { get: (url: string) => Promise<Response> })[] = [
    () => shop([]),
    () => ({ get: () => Promise.reject(new Error("нет сети")) }),
    () => shop([month], () => "это не gzip"),
    () => shop([month], () => gzipSync("это не база")),
    () => shop([month], () => gzipSync(Buffer.concat([CITY, Buffer.alloc(200_000)]))), // метка есть, но не в хвосте
    () => shop([month], () => gzipSync(CITY).subarray(0, 200)), // связь оборвалась
    () => shop([month], () => gzipSync(ASN)), // вместо городов прислали провайдеров
  ];
  for (const [i, make] of cases.entries()) {
    const was = told();
    expect(await refresh(dir, make().get), String(i)).toBe(false);
    expect([told() - was, where(HOME), existsSync(dir) ? readdirSync(dir) : []]).toEqual([1, null, []]);
  }
  expect(await refresh(dir, shop([month]).get)).toBe(true);
  const old = new Date(Date.now() - 41 * DAY);
  utimesSync(`${dir}/city.mmdb`, old, old);
  expect(await refresh(dir, cases[2]!().get)).toBe(false);
  expect([where(HOME)?.net, readdirSync(dir).length]).toEqual(["Билайн", 2]);
  expect(await refresh(dir, shop([month]).get)).toBe(true); // через сутки получилось
});
