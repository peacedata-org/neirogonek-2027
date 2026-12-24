/** Самочувствие машины: раз в десять секунд читаем то, что Linux и так знает о себе. */
import { existsSync, readdirSync, readFileSync, statfsSync } from "node:fs";
import { MINUTE, pulse } from "./pulse.ts";

const read = (file: string) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};
/** Сеть всей машины видна, если в контейнер отдали /sys. Клипы раздаёт Caddy, в сети приложения их нет */
const HOST = "/host/sys/class/net";
const cards = (dir: string, all: boolean) =>
  existsSync(dir) ? readdirSync(dir).filter((x) => x !== "lo" && (all || existsSync(`${dir}/${x}/device`))) : [];
export const wholeNet = () => cards(HOST, false).length > 0;

function traffic() {
  const dir = wholeNet() ? HOST : "/sys/class/net";
  const real = cards(dir, false);
  let [sent, got] = [0, 0];
  for (const x of real.length ? real : cards(dir, true)) {
    sent += Number(read(`${dir}/${x}/statistics/tx_bytes`)) || 0;
    got += Number(read(`${dir}/${x}/statistics/rx_bytes`)) || 0;
  }
  return { sent, got };
}
function cpu() {
  const [idle, all] = (/^cpu +(.+)$/m.exec(read("/proc/stat"))?.[1] ?? "")
    .split(" ")
    .map(Number)
    .slice(0, 8)
    .reduce(([free, sum], x, i) => [free! + (i === 3 || i === 4 ? x : 0), sum! + x], [0, 0]);
  return { idle: idle!, all: all! };
}

/** Доли, а не байты: предел у каждой машины свой */
export function watchMachine(data: string) {
  let was = { cpu: cpu(), net: traffic(), at: Date.now() };
  const look = () => {
    const now = { cpu: cpu(), net: traffic(), at: Date.now() };
    const all = now.cpu.all - was.cpu.all;
    // Первый замер сразу после запуска: за доли секунды выходит то 0, то 100%
    if (all > 0 && now.at - was.at > 1000) pulse.gauge("cpu", 1 - (now.cpu.idle - was.cpu.idle) / all);
    const info = read("/proc/meminfo");
    const kb = (key: string) => Number(new RegExp(`^${key}: +(\\d+)`, "m").exec(info)?.[1] ?? 0);
    if (kb("MemTotal")) pulse.gauge("memory", 1 - kb("MemAvailable") / kb("MemTotal"));
    const mine = process.memoryUsage.rss();
    const cap = Number(read("/sys/fs/cgroup/memory.max")) || kb("MemTotal") * 1024;
    pulse.gauge("own", mine);
    if (cap) pulse.gauge("own:share", mine / cap);
    const { bavail, bsize, blocks } = statfsSync(data);
    pulse.gauge("disk:free", bavail * bsize);
    if (blocks) pulse.gauge("disk", 1 - bavail / blocks);
    // Счётчик сети обнуляется с перезагрузкой
    const [sent, got] = [now.net.sent - was.net.sent, now.net.got - was.net.got];
    if (sent >= 0 && got >= 0) {
      pulse.count("sent", sent);
      pulse.count("got", got);
      pulse.gauge("sent:rate", (sent * 1000) / Math.max(1, now.at - was.at));
    }
    was = now;
  };
  const safe = () => {
    try {
      look();
    } catch {
      // одной цифрой меньше
    }
  };
  safe();
  let turn = 0;
  setInterval(() => (pace.live || ++turn % 5 === 0) && safe(), 2000).unref();

  // Насколько сервер опаздывает к собственному будильнику: столько же ждут и гости
  let due = Date.now() + 1000;
  let worst = 0;
  setInterval(() => {
    worst = Math.max(worst, Date.now() - due);
    due = Date.now() + 1000;
  }, 1000).unref();
  setInterval(() => {
    pulse.gauge("lag", Math.max(0, worst));
    worst = 0;
  }, 10_000).unref();
}

/** Хозяин смотрит на страницу: показания снимаем раз в две секунды, а не в десять */
export const pace = { live: false };

/** Время ответа. Хранить каждое дорого, поэтому раскладываем по полкам и раз в минуту берём 95-е из ста */
export class Stopwatch {
  private shelves = new Uint32Array(64);
  private n = 0;
  constructor(name: string) {
    setInterval(() => this.close(name), MINUTE).unref();
  }
  add(ms: number) {
    this.n++;
    this.shelves[Math.min(63, Math.max(0, Math.round(Math.log2(ms * 10 + 1) * 4)))]!++;
  }
  /** Сколько миллисекунд уложились 95 ответов из ста */
  p95() {
    let left = this.n * 0.95;
    const k = this.shelves.findIndex((x) => (left -= x) <= 0);
    return this.n ? (2 ** (k / 4) - 1) / 10 : 0;
  }
  private close(name: string) {
    if (this.n) pulse.gauge(name, this.p95());
    this.shelves.fill(0);
    this.n = 0;
  }
}
