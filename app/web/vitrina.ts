/** Страница-эфир для стрима: берёт у программы номер за номером и показывает. Кадр 9:16, снимает OBS.
 *  Работает сутками, поэтому на экране всегда не больше двух кадров, а запись и картины номера живут, пока он идёт */
import { BADGE, type Frame, MUSIC, type Scene, SITE } from "../vitrina.ts";
import { $ } from "./dom.ts";
import { pieces, reading } from "./pieces.ts";
import { makeFlakes } from "./snow.ts";

const v = $("v");
const screen = $("screen");
const now = () => performance.now() / 1000;
const sleep = (s: number) => new Promise<void>((done) => setTimeout(done, Math.max(0, s) * 1000));
const make = (tag: string, text = "", name = "") => {
  const e = document.createElement(tag);
  // Предлоги и союзы держим вместе со следующим словом
  e.textContent = text.replace(/(^|[\s«(])([а-яё]{1,2}) /gi, "$1$2\u00a0");
  e.className = name;
  return e;
};
/** Пишем только новое: одинаковый текст браузер тоже перерисовал бы */
const write = (e: Element, text: string) => {
  if (e.textContent !== text) e.textContent = text;
};

// ---------- Номера: следующий всегда уже здесь, вместе с картинами и голосом

type Part = { f: Frame; img: HTMLImageElement | null; voice: string | null };
type Ready = { id: string; parts: Part[]; drop(): void };
const LOOKS = ["title", "card", "ask", "count", "answer", "promo"];

async function grab(url: string) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 15_000);
  try {
    const r = await fetch(url, { signal: stop.signal });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return await r.blob();
  } finally {
    clearTimeout(timer);
  }
}
async function load(): Promise<Ready> {
  const links: string[] = [];
  const drop = () => links.forEach((x) => URL.revokeObjectURL(x));
  const local = async (url: string) => {
    const link = URL.createObjectURL(await grab(url));
    links.push(link);
    return link;
  };
  try {
    const scene = JSON.parse(await (await grab("/next")).text()) as Scene;
    if (!scene.frames.length || !scene.frames.every((f) => LOOKS.includes(f.look))) throw new Error("Не номер");
    const parts: Part[] = [];
    for (const f of scene.frames) {
      let img: HTMLImageElement | null = null;
      if (f.picture) {
        // Без картины вопрос о ней не имеет смысла: не загрузилась, значит берём другой номер
        const twin = parts.find((p) => p.f.picture === f.picture);
        img = new Image();
        img.alt = "";
        img.src = twin ? twin.img!.src : await local(`/art/${encodeURIComponent(f.picture)}`);
        await img.decode();
      }
      // А без записи обойдёмся: реплика останется субтитрами
      const voice = f.voice ? await local(`/voice/${encodeURIComponent(f.voice)}`).catch(() => null) : null;
      parts.push({ f, img, voice });
    }
    return { id: scene.id, parts, drop };
  } catch (e) {
    drop();
    throw e;
  }
}
/** Программа молчит или прислала негодное: просим снова, пока не ответит */
async function next(): Promise<Ready> {
  for (let wait = 1; ; wait = Math.min(wait * 1.6, 10)) {
    const ready = await load().catch(() => null);
    if (ready) return ready;
    await sleep(wait);
  }
}

// ---------- Экран студии

/** Лучи за праздничными надписями */
function rays(color: string) {
  let d = "";
  for (let i = 0; i < 16; i++) {
    const at = (a: number) => `${(500 + 700 * Math.cos(a)).toFixed(0)} ${(500 + 700 * Math.sin(a)).toFixed(0)}`;
    d += `M500 500L${at((i * Math.PI) / 8)}L${at((i * Math.PI) / 8 + 0.2)}z`;
  }
  return `<svg class="rays" viewBox="0 0 1000 1000" aria-hidden="true"><path d="${d}" fill="${color}"/></svg>`;
}
const ZERO = `<svg class="zero" viewBox="0 0 120 120" aria-hidden="true"><use href="#zero"/></svg>`;
const STAMP = `<svg class="stamp" viewBox="0 0 130 134" aria-hidden="true"><path d="M14 12h104v112H14z" fill="#fffdf6" stroke="#c9b48a" stroke-width="5" stroke-dasharray="7 5"/><path d="M24 22h84v92H24z" fill="#1d4a9a"/><circle cx="66" cy="74" r="28" fill="#f58a2c"/><circle cx="56" cy="64" r="7" fill="#ffc48a"/><path d="M66 48q12-20 32-14-8 18-32 14z" fill="#2f8a60"/><g fill="none" stroke="#5a3a4a" stroke-width="3"><circle cx="24" cy="100" r="22"/><circle cx="24" cy="100" r="15"/><path d="M46 92q12-8 24 0t24 0M47 101q12-8 24 0t24 0M46 110q12-8 24 0t24 0"/></g></svg>`;

const withSite = new URLSearchParams(location.search).get("site") === "1";

function slide(f: Frame, img: HTMLImageElement | null) {
  const box = make("section", "", `slide ${f.look === "count" ? "ask" : f.look}`);
  const inner = box.appendChild(make("div", "", "in"));
  const add = (tag: string, text?: string, name?: string) => text && inner.appendChild(make(tag, text, name));
  const news = f.look === "card" && !img;
  const letter = news && /письм|редакци/i.test(f.rubric);
  if (img) box.classList.add("pic");
  if (letter) box.classList.add("letter");
  else if (news) box.classList.add("news");
  if (f.look === "title" || f.look === "promo") box.insertAdjacentHTML("afterbegin", rays("#2a5cb4"));
  if (f.look === "answer") box.insertAdjacentHTML("afterbegin", rays("#a3283f"));

  if (img) inner.append(img);
  else if (letter) inner.insertAdjacentHTML("afterbegin", STAMP);
  else if (f.look === "title" || f.look === "promo") inner.insertAdjacentHTML("afterbegin", ZERO);
  if (img) img.style.setProperty("--r", `${img.naturalWidth / img.naturalHeight}`);

  if (f.look === "title") add("h1", f.rubric);
  if (f.look === "answer") add("p", "Правильный ответ", "label");
  // «Исполнитель — Песня» пишем в две строки. С картиной ответ бывает пословицей, там тире своё
  const song = !img && /^(.+?) — (.+)$/.exec(f.title ?? "");
  if (f.title && !(f.look === "title" && same(f.title, f.rubric)))
    add(f.look === "title" ? "p" : "h1", song ? song[2] : f.title);
  if (song) add("p", song[1], "artist");
  if (f.big) {
    box.classList.add("big");
    add("p", f.text, /[a-zа-яё]/i.test(f.text ?? "") ? "words" : "emo");
  } else (f.text ?? "").split("\n").forEach((x, i) => add("p", x, i ? "after" : "")); // вторая строка новости это подпись
  if (f.look === "promo" && withSite) add("p", SITE, "site");
  return box;
}
/** Кегль: от крупного вниз (короткому тексту разрешаем вырасти), пока всё не поместится. Мельче 3.2rem буквы не станут, это держит CSS */
function fit(box: HTMLElement) {
  const inner = box.querySelector<HTMLElement>(".in") ?? box;
  const texts = [...inner.querySelectorAll<HTMLElement>("h1, p")];
  const style = getComputedStyle(box);
  const room = box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const tight = () => inner.offsetHeight > room + 1 || texts.some((e) => e.scrollWidth > e.clientWidth + 1);
  box.classList.remove("broken");
  const grow = box.querySelector("img") ? 1 : (inner.textContent ?? "").length < 80 ? 1.5 : 1.1;
  for (let i = 0; i <= 30; i++) {
    box.style.setProperty("--k", `${grow - i * 0.035}`);
    box.style.setProperty("--p", `${Math.min(1, 1 - (grow > 1 ? i - 5 : i) * 0.025)}`);
    if (!tight()) return;
  }
  box.classList.add("broken");
}
function put(box: HTMLElement) {
  screen.append(box);
  fit(box);
  setTimeout(() => {
    while (screen.children.length > 1 && screen.lastElementChild !== screen.firstElementChild)
      screen.firstElementChild!.remove();
  }, 600);
}

// ---------- Голос, рот и субтитры

const voice = new Audio();
const bubble = $("bubble");
const line = bubble.querySelector("p")!;
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, "е")
    .split(/[^a-zа-я0-9]+/)
    .filter(Boolean);
const same = (a: string, b: string) => words(a).join() === words(b).join();

type Cue = { text: string; to: number };
/** Делит реплику на субтитры. Фразы, которые уже написаны на кадре, не повторяет: у них пустой текст.
 *  to: на какой доле реплики кусок кончается */
function cues(say: string, shown: string, max: number): Cue[] {
  const seen = new Set(words(shown));
  const groups: { text: string; on: boolean }[] = [];
  for (const s of say.match(/[^.!?…]+(?:[.!?…]+["»”)]*|$)\s*/g) ?? [say]) {
    const all = words(s);
    const on = all.filter((w) => seen.has(w)).length >= all.length * 0.8;
    const last = groups[groups.length - 1];
    if (last && last.on === on) last.text += s;
    else groups.push({ text: s, on });
  }
  const out: Cue[] = [];
  const total = groups.reduce((sum, g) => sum + g.text.length, 0);
  let at = 0;
  for (const g of groups) {
    const list = g.on ? [g.text] : pieces(g.text.trim(), max);
    const size = list.reduce((sum, x) => sum + x.length, 0);
    for (const x of list) out.push({ text: g.on ? "" : x, to: (at += (g.text.length * x.length) / size) / total });
  }
  return out;
}

/** Что звучит сейчас. live: слышно запись, иначе субтитры идут по времени чтения */
type Speech = { list: Cue[]; from: number; lasts: number; live: boolean; mouth: boolean; end: number };
let speech: Speech | null = null;
let counting: { till: number } | null = null;

function speak(p: Part, shown: string) {
  const { say = "" } = p.f;
  if (!p.voice && !say) return;
  const list = say ? cues(say, shown, p.f.look === "count" ? 40 : 76) : [];
  const mine: Speech = (speech = {
    list,
    from: now(),
    lasts: reading(say),
    live: !!p.voice,
    mouth: !!p.f.voice,
    end: 0,
  });
  if (!p.voice) return;
  voice.src = p.voice;
  play(mine);
}
function play(mine: Speech) {
  voice.play().catch((e: Error) => {
    if (speech !== mine) return;
    mine.live = false;
    mine.from = now();
    if (e.name === "NotAllowedError") askSound();
  });
}
function hush() {
  speech = null;
  voice.pause();
  v.classList.remove("talk", "open", "says");
}
/** Доля сказанного. Больше 1: договорил */
function said(s: Speech) {
  if (!s.live) return (now() - s.from) / s.lasts;
  if (voice.ended || voice.error) return 1.01;
  return voice.duration > 0 ? voice.currentTime / voice.duration : 0;
}
function subtitle(text: string) {
  const inCount = !!counting;
  v.classList.toggle("says", !!text && !inCount);
  $("count").classList.toggle("note", !!text && inCount);
  if (inCount) return write($("count").querySelector("small")!, text);
  if (!text || line.textContent === text) return;
  line.textContent = text;
  for (let k = 1.3; k > 0.7; k -= 0.04) {
    line.style.setProperty("--k", `${k}`);
    if (line.offsetHeight <= bubble.clientHeight * 0.88 && line.scrollWidth <= line.clientWidth + 1) break;
  }
}

/** Рот, субтитры, секунды и громкость музыки. Десять раз в секунду, без requestAnimationFrame */
function step() {
  let talking = false;
  if (speech) {
    const done = said(speech);
    if (done > 1) speech.end ||= now();
    talking = done <= 1 && speech.mouth && (!speech.live || voice.currentTime > 0);
    // Последняя реплика ещё секунду висит: на стриме её дочитывают
    const cue = speech.end && now() - speech.end > 1 ? null : speech.list.find((c) => done <= c.to);
    subtitle((cue ?? (speech.end && now() - speech.end <= 1 ? speech.list[speech.list.length - 1] : null))?.text ?? "");
  } else subtitle("");
  v.classList.toggle("talk", talking);
  v.classList.toggle("open", talking && Math.random() < 0.55);
  if (counting) {
    const left = Math.max(0, Math.ceil(counting.till - now()));
    write($("count").querySelector("b")!, `${left}`);
    $("count").classList.toggle("hot", left <= 5);
  }
  const aim = talking ? 0.1 : 0.4; // голос около -14 LUFS, музыка записана на -20
  music.volume = Math.max(0, Math.min(1, music.volume + Math.max(-0.05, Math.min(0.02, aim - music.volume))));
}

// ---------- Музыка: по кругу, без неё эфир тоже идёт

const music = new Audio();
let track = Math.floor(Math.random() * MUSIC.length);
let misses = 0;
function tune() {
  music.src = `/music/${MUSIC[track]}`;
  music.play().catch((e: Error) => e.name === "NotAllowedError" && askSound());
}
music.volume = 0.01;
music.onplaying = () => (misses = 0);
music.onended = () => {
  track = (track + 1) % MUSIC.length;
  tune();
};
music.onerror = () => {
  track = (track + 1) % MUSIC.length;
  misses++;
  setTimeout(tune, misses < MUSIC.length ? 300 : 60_000); // файлов нет: изредка проверяем, не появились ли
};

const askSound = () => v.classList.add("mute");
$("sound").onclick = () => {
  v.classList.remove("mute");
  tune();
  // Запись этого кадра догоняет свои субтитры
  if (!speech || !speech.mouth || !voice.src || speech.live || speech.end) return;
  if (voice.duration > 0) voice.currentTime = Math.min(said(speech), 1) * voice.duration;
  speech.live = true;
  play(speech);
};

// ---------- Эфир

/** Голос длиннее кадра: ждём, но не дольше этого */
const PATIENCE = 15;
let last: { key: string; f: Frame; img: HTMLImageElement | null } | null = null;

async function show(p: Part, name: string) {
  const start = now();
  let { f, img } = p;
  // Пока думают, на экране остаётся сам вопрос, даже если программа прислала только отсчёт
  if (f.look === "count" && last?.f.look === "ask")
    ({ f, img } = { f: { ...last.f, ...f, rubric: f.rubric || last.f.rubric }, img: img ?? last.img });
  const key = [f.look === "count" ? "ask" : f.look, f.rubric, f.title, f.text, f.picture].join("|");
  hush();
  counting = null;
  v.classList.remove("party");
  v.dataset.look = f.look;
  write($("rubric").firstElementChild!, f.rubric);
  if (last?.key !== key) put(slide(f, img));
  last = { key, f, img };

  const hold = Math.max(1, Math.min(180, Number(f.hold) || 6));
  v.classList.toggle("counts", f.look === "count");
  if (f.look === "count") count(hold);
  if (f.look === "answer") party();
  v.dataset.frame = name;
  speak(p, `${f.rubric} ${f.title ?? ""} ${f.text ?? ""}`);

  await sleep(hold - (now() - start));
  const limit = now() + PATIENCE;
  while (speech && now() < limit) {
    if (speech.end && now() - speech.end > 0.6) break;
    await sleep(0.1);
  }
}
function count(hold: number) {
  counting = { till: now() + hold };
  const bar = $("count").querySelector("u")!;
  bar.style.transition = "none";
  bar.style.transform = "none";
  bar.getBoundingClientRect(); // иначе полоса поедет с прошлого места
  bar.style.transition = `transform ${hold}s linear`;
  bar.style.transform = "scaleX(0)";
}
function party() {
  v.getBoundingClientRect(); // иначе праздник не начнётся заново
  v.classList.add("party");
}
/** Следующего номера ещё нет: студия живёт, на экране нейтральная строка */
function standby() {
  hush();
  counting = null;
  last = null;
  v.classList.remove("counts", "party");
  v.dataset.look = "wait";
  v.dataset.frame = "wait";
  const box = make("section", "", "slide wait");
  box.innerHTML = `<div class="in">${ZERO}</div>`;
  box.firstElementChild!.append(
    make("h1", "Не переключайтесь"),
    make("p", "Аркадий поправляет бабочку, сейчас продолжим"),
  );
  put(box);
}
async function run() {
  let coming = next();
  for (let first = true; ; first = false) {
    let scene = await Promise.race([coming, sleep(0.7)]);
    if (!scene) {
      if (!first) standby();
      [scene] = await Promise.all([coming, sleep(1.5)]);
    }
    coming = next();
    const { id, parts } = scene;
    for (const [i, p] of parts.entries()) await show(p, `${id}:${i}`).catch(() => sleep(1));
    setTimeout(() => scene.drop(), 3000);
  }
}

/** Конфетти рисуем один раз, дальше три листа двигает CSS. Без белых кружков: поверх текста они сошли бы за точки */
function confetti() {
  const colors = ["#f3c465", "#e23b4e", "#4aa3ff", "#2fae78", "#f58a2c"];
  for (let n = 0; n < 3; n++) {
    let bits = "";
    for (let i = 0; i < 34; i++) {
      const at = `${(Math.random() * 1080).toFixed(0)} ${(Math.random() * 1200).toFixed(0)}`;
      const turn = (Math.random() * 180).toFixed(0);
      bits += `<path transform="translate(${at}) rotate(${turn})" fill="${colors[i % colors.length]}" d="${i % 3 ? "M-9-5h18v10h-18z" : "M-8 0a8 8 0 1 0 16 0 8 8 0 1 0-16 0"}"/>`;
    }
    $("party").insertAdjacentHTML("beforeend", `<svg viewBox="0 0 1080 1296">${bits}</svg>`);
  }
}
let seconds = 0;
function second() {
  seconds++;
  v.classList.toggle("tw", seconds % 2 === 0);
  if (seconds % 11 === 6) v.classList.add("look");
  if (seconds % 11 === 8) v.classList.remove("look");
  if (seconds % 5) return;
  v.classList.add("blink");
  setTimeout(() => v.classList.remove("blink"), 140);
}

write($("brand").querySelector("p")!, BADGE);
if (withSite) {
  $("site").textContent = SITE;
  v.classList.add("with-site");
}
makeFlakes();
confetti();
setInterval(step, 100);
setInterval(second, 1000);
addEventListener("resize", () => {
  const box = screen.lastElementChild as HTMLElement | null;
  if (box) fit(box);
});
tune();
// Кегль подбираем уже по своим шрифтам
const fonts = ["400 40px Dela", "700 40px 'PT Sans'"].flatMap((f) => [
  document.fonts.load(f, "Ая"),
  document.fonts.load(f, "Aя1"),
]);
void Promise.race([Promise.allSettled(fonts), sleep(5)]).then(run);
