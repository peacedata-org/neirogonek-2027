/** Защита от умников: сколько можно с одного адреса. Большой поток отбивает уже сеть перед сервером. */

/** Ведро с каплями: `burst` сразу, потом `perSecond` в секунду. */
export class Limit {
  private seen = new Map<string, { left: number; at: number }>();

  constructor(
    private burst: number,
    private perSecond: number,
    private now: () => number = Date.now,
  ) {}

  ok(who: string): boolean {
    const now = this.now();
    const was = this.seen.get(who) ?? { left: this.burst, at: now };
    const left = Math.min(this.burst, was.left + ((now - was.at) / 1000) * this.perSecond);
    const pass = left >= 1;
    this.seen.set(who, { left: pass ? left - 1 : left, at: now });
    return pass;
  }

  forget(who: string) {
    this.seen.delete(who);
  }

  /** Забываем тех, у кого ведро снова полное. */
  sweep() {
    const now = this.now();
    for (const [who, { left, at }] of this.seen)
      if (left + ((now - at) / 1000) * this.perSecond >= this.burst) this.seen.delete(who);
  }
}

// За одним адресом мобильного оператора сидит много людей, поэтому пределы с запасом
export const LIMITS = {
  /** Любые запросы страниц, клипов и слов. Одна страница это до 45 запросов, а за адресом бывает целый район */
  http: new Limit(1200, 80),
  /** Новые вечера */
  rooms: new Limit(60, 60 / 3600),
  /** Пробы: лендинг заводит комнату каждому гостю сразу, а по рекламе с одного оператора приходят сотнями */
  demos: new Limit(300, 300 / 3600),
  /** Вопросы Аркадию: они стоят денег */
  asks: new Limit(20, 20 / 600),
  /** Перебивки и передачи по просьбе комнат с одного адреса. На вечер уходит около сотни, а дневной запас ответов общий на всех */
  lines: new Limit(300, 300 / 86_400),
  /** Клипы по ссылкам: качаем на домашний компьютер */
  links: new Limit(12, 12 / 1800),
  /** Команды одного подключения */
  messages: new Limit(60, 15),
  /** Команды всех подключений одного адреса и одного вечера: лишние пропускаем, никого не отключая */
  crowd: new Limit(600, 150),
  evening: new Limit(240, 60),
};
/** Сколько комнат живёт разом: дальше канал не успевает отдавать клипы, и тормозит уже у всех.
 *  Пробы на лендинге уступают место настоящим вечерам. Начатый вечер пускаем обратно всегда */
export const STUDIO = {
  evenings: Number(process.env.SHOW_ROOMS ?? 300),
  /** Выше не поднимаемся и с зеркалами: дальше кончается память главного сервера */
  top: Number(process.env.SHOW_TOP ?? 700),
  /** Какую долю мест могут занять пробы */
  demos: 0.6,
  retry: 10_000,
  /** Все ушли: столько ещё держим вечер в памяти, вдруг вернутся */
  linger: 60_000,
  /** Начали новый вечер: столько ещё можно вернуть прошлый */
  regret: 600_000,
  /** Открыли и не включают: через столько место отдаём другим. Нажмут позже, эфир всё равно пойдёт */
  idle: Number(process.env.SHOW_IDLE ?? 600_000),
  /** Столько ещё не начатых вечеров разом держит один адрес. Начатые не считаем: за адресом бывает целый район */
  unlit: 20,
};
/** Сколько мест сейчас. share: какая доля клипов осталась главному серверу (mirrors.ts), без зеркал это 1.
 *  Вечеров столько, чтобы отдавал он не больше, чем при STUDIO.evenings без зеркал */
export const places = (share: number) =>
  Math.max(STUDIO.evenings, Math.min(STUDIO.top, Math.floor(STUDIO.evenings / share)));
/** Вечер у дверей: чей, когда открыт и включили ли эфир */
export type Door = { who: string; at: number; on: boolean };
/** Держит ли вечер место: начатый всегда, не начатый первые десять минут */
export const holds = (d: Door, now = Date.now()) => d.on || now - d.at < STUDIO.idle;
export function seats(doors: Iterable<Door>, who: string, now = Date.now()) {
  let [taken, unlit] = [0, 0];
  for (const d of doors) {
    if (!holds(d, now)) continue;
    taken++;
    if (!d.on && d.who === who) unlit++;
  }
  return { taken, unlit };
}
export const SOCKETS = { perAddress: 100, perRoom: 60, total: 5000 };
setInterval(() => Object.values(LIMITS).forEach((l) => l.sweep()), 60_000).unref();

/** Свои: этот компьютер, домашняя сеть и Tailscale. Реверс-прокси приходит оттуда, из интернета напрямую так не попасть. */
const OURS = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|fd)/;

/** Настоящий адрес гостя. Заголовку верим, только если его поставил наш прокси. */
export function address(peer: string, forwarded: string | null) {
  const last = OURS.test(peer.replace("::ffff:", "")) && forwarded ? forwarded.split(",").pop()!.trim() : "";
  const ip = last || peer;
  return ip.includes(":") && !ip.startsWith("::ffff:") ? network(ip) : ip;
}
/** IPv6 выдают домам целыми подсетями до /48, поэтому всю подсеть считаем одним гостем. «::» это пропущенные нули */
function network(ip: string) {
  const [head = "", tail] = ip.toLowerCase().split("::");
  const left = head.split(":").filter(Boolean);
  const right = tail?.split(":").filter(Boolean) ?? [];
  const zeros = Array.from({ length: Math.max(0, 8 - left.length - right.length) }, () => "0");
  return [...left, ...(tail === undefined ? [] : zeros), ...right]
    .slice(0, 3)
    .map((x) => x.replace(/^0+(?=.)/, ""))
    .join(":");
}
