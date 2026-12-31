/** Запись к полуночи и голос Аркадия на телевизоре заранее. Каждый телевизор качает в своё случайное время, чтобы не прийти к серверу всем вместе. */
import { type Eve, type Plan, type Rec } from "../../server/parts/midnight-plan.ts";
import { address, reserve, voiceAt } from "../ahead.ts";
import { remembers } from "../tape.ts";

const MINUTE = 60_000;
/** Кончить закачку хотим за это время до начала */
const SPARE = 10 * MINUTE;
const NAME = "midnight";

/** Через сколько начать. Времени много: размазываем на 45 минут, мало: на что есть. Меньше минуты: не качаем, пойдёт из сети. */
export function pause(now: number, film: number, random = Math.random) {
  const free = film - now;
  if (free < MINUTE) return null;
  return random() * Math.min(45 * MINUTE, free > 2 * SPARE ? free - SPARE : (free - MINUTE) / 2);
}

/** Диск браузера переживает перезагрузку страницы. Дома по http его нет: держим в памяти */
const disk = () => (typeof caches === "undefined" ? Promise.resolve(null) : caches.open(NAME).catch(() => null));

export function makeStore(calm: () => boolean) {
  let film: { id: string; url: string } | null = null;
  let asked = "";
  let due = 0;
  let busy = false;
  const voices = new Map<string, string>();
  let voicesDue = 0;
  let voicesBusy = false;
  let closed = false;

  function drop() {
    if (film) URL.revokeObjectURL(film.url);
    film = null;
    reserve(0);
  }
  /** Запись не нужна: место отдаём, а опоздавшая закачка ничего не положит */
  function rest() {
    if (asked) drop();
    asked = "";
  }
  function keep(rec: Rec, blob: Blob) {
    drop();
    film = { id: rec.id, url: URL.createObjectURL(blob) };
    reserve(rec.size); // запасу песен остаётся то, что не заняла запись
  }
  async function look(rec: Rec) {
    const box = await disk();
    if (!box) return;
    for (const old of await box.keys()) if (!old.url.endsWith(`/clip/${rec.id}`)) await box.delete(old);
    const hit = await box.match(`/clip/${rec.id}`);
    const blob = hit && (await hit.blob());
    if (blob && blob.size === rec.size && asked === rec.id) keep(rec, blob);
  }
  async function load(rec: Rec) {
    const r = await fetch(address(rec.id));
    const blob = r.ok ? await r.blob() : null;
    if (!blob || blob.size !== rec.size) throw new Error("запись пришла не целиком");
    if (asked !== rec.id) return;
    keep(rec, blob);
    const box = await disk();
    // Места на диске может не быть: тогда запись остаётся в памяти
    if (box) await box.put(`/clip/${rec.id}`, new Response(blob)).catch(() => {});
  }
  async function loadVoices(list: string[]) {
    for (const x of list) {
      const r = await fetch(`/voice/${x}`);
      const blob = r.ok ? await r.blob() : null;
      if (closed) return; // пока качали, страница ушла из эфира: освободить запись было бы уже некому
      if (blob) voices.set(x, URL.createObjectURL(blob));
    }
  }

  return {
    film: (id: string) => (film && film.id === id ? film.url : null),
    voice: (x: string) => (remembers() && voices.get(x)) || voiceAt(x),
    rest,
    /** Страница уходит из эфира: запись и голос отдают память */
    close() {
      closed = true;
      asked = "";
      drop();
      voices.forEach((url) => URL.revokeObjectURL(url));
      voices.clear();
    },
    /** Раз в секунду. p: расписание с записью, now: точное время */
    tick(e: Eve, p: Plan, now: number) {
      const rec = p.film !== null && e.speech.length && now < p.party ? e.rec : null;
      if (!rec) rest();
      else if (asked !== rec.id) {
        drop();
        asked = rec.id;
        reserve(rec.size);
        const wait = e.drill ? 0 : pause(now, p.film!);
        due = wait === null ? Infinity : now + wait;
        busy = true;
        void look(rec)
          .catch(() => {})
          .then(() => (busy = false));
      } else if (!film && !busy && now >= due && now < p.film! - 5000 && (calm() || e.drill)) {
        busy = true;
        void load(rec)
          .catch(() => (due = now + 20_000 + Math.random() * 40_000))
          .then(() => (busy = false));
      }
      const need = p.lines.map((x) => x.said.voice).filter((x): x is string => !!x && !voices.has(x));
      if (!need.length || voicesBusy || !e.speech.length) return;
      if (!voicesDue) voicesDue = now + (p.from - now > SPARE ? Math.random() * 5 * MINUTE : 0);
      if (now < voicesDue) return;
      voicesBusy = true;
      void loadVoices(need)
        .catch(() => (voicesDue = now + 30_000))
        .then(() => (voicesBusy = false));
    },
  };
}
