/** Собирает крошечную базу адресов в формате MaxMind DB: проверкам нужен настоящий формат, а не настоящие 125 МБ.
 *  Описание формата: https://maxmind.github.io/MaxMind-DB/ */
type Value = string | number | Value[] | { [key: string]: Value };

function encode(x: Value): Buffer {
  const head = (type: number, size: number) => {
    const long = size > 28 ? [29, size - 29] : [size]; // длиннее 284 здесь ничего нет
    return Buffer.from(type < 8 ? [(type << 5) | long[0]!, ...long.slice(1)] : [long[0]!, type - 7, ...long.slice(1)]);
  };
  if (typeof x === "string") return Buffer.concat([head(2, Buffer.byteLength(x)), Buffer.from(x)]);
  if (typeof x === "number") {
    const four = Buffer.alloc(4);
    four.writeUInt32BE(x);
    return Buffer.concat([head(6, 4), four]);
  }
  if (Array.isArray(x)) return Buffer.concat([head(11, x.length), ...x.map(encode)]);
  const list = Object.entries(x);
  return Buffer.concat([head(7, list.length), ...list.flatMap(([k, v]) => [encode(k), encode(v)])]);
}
/** IPv4 в таких базах лежит в самом начале адресов IPv6 */
function bitsOf(cidr: string) {
  const [ip, size] = cidr.split("/") as [string, string];
  if (!ip.includes(":")) {
    const bits = ip.split(".").map((x) => Number(x).toString(2).padStart(8, "0"));
    return "0".repeat(96) + bits.join("").slice(0, Number(size));
  }
  const [left = "", right = ""] = ip.split("::");
  const [a, b] = [left, right].map((x) => x.split(":").filter(Boolean)) as [string[], string[]];
  const all = [...a, ...Array.from({ length: 8 - a.length - b.length }, () => "0"), ...b];
  return all.map((x) => parseInt(x, 16).toString(2).padStart(16, "0")).join("").slice(0, Number(size)); // prettier-ignore
}
/** type: имя базы, у DB-IP это DBIP-City-Lite и DBIP-ASN-Lite */
export function mmdb(type: string, nets: Record<string, Value>) {
  type Node = [Node | number | null, Node | number | null];
  const root: Node = [null, null];
  const nodes = [root];
  const data: Buffer[] = [];
  let size = 0;
  for (const [cidr, value] of Object.entries(nets)) {
    const bits = [...bitsOf(cidr)].map(Number) as (0 | 1)[];
    let node = root;
    for (const bit of bits.slice(0, -1)) {
      if (!Array.isArray(node[bit])) nodes.push((node[bit] = [null, null]));
      node = node[bit] as Node;
    }
    node[bits.at(-1)!] = size;
    data.push(encode(value));
    size += data.at(-1)!.length;
  }
  const n = nodes.length;
  const index = new Map(nodes.map((x, i) => [x, i]));
  const tree = Buffer.alloc(n * 6);
  nodes.forEach((pair, i) =>
    pair.forEach((x, side) => {
      const to = x === null ? n : typeof x === "number" ? n + 16 + x : index.get(x)!;
      tree.writeUIntBE(to, i * 6 + side * 3, 3);
    }),
  );
  const about = { binary_format_major_version: 2, build_epoch: 1, database_type: type, ip_version: 6, node_count: n, record_size: 24 }; // prettier-ignore
  return Buffer.concat([
    tree,
    Buffer.alloc(16),
    ...data,
    Buffer.from("\xab\xcd\xefMaxMind.com", "latin1"),
    encode(about),
  ]);
}

const city = (code: string, area?: string) => ({
  country: { iso_code: code },
  ...(area ? { subdivisions: [{ names: { en: area } }] } : {}),
});
const net = (name: string) => ({ autonomous_system_organization: name });
/** Адреса из документации, настоящих гостей за ними нет */
export const CITY = mmdb("DBIP-City-Lite", {
  "192.0.2.0/25": city("RU", "Moscow"),
  "192.0.2.128/25": city("RU", "St.-Petersburg"),
  "198.51.100.0/24": city("RU", "Moscow Oblast"),
  "203.0.113.0/25": city("DE", "Hesse"),
  "203.0.113.128/25": city("KZ", "Almaty"),
  "2001:db8:1::/48": city("RU", "Altay Kray"),
});
export const ASN = mmdb("DBIP-ASN-Lite (compat=GeoLite2-ASN)", {
  "192.0.2.0/25": net('PJSC "Vimpelcom"'),
  "192.0.2.128/25": net("PJSC Rostelecom"),
  "198.51.100.0/24": net("JSC Selectel"),
  "203.0.113.0/25": net("Hetzner Online GmbH"),
  "2001:db8:1::/48": net('OOO "Сеть: | дома" Ltd.'),
});
