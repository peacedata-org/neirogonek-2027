/** Обложки песен для карточки плеера на экране блокировки: data/covers/КЛИП.jpg, 512×512.
 *  Сначала обложка альбома (Deezer, потом iTunes), если её нет, кадр с YouTube.
 *  Запуск из app/: SHOW_DATA=../data bun ../tools/covers/get.ts [клип…]. Готовые не трогает, названные делает заново.
 *  Не понравилась обложка: --frame клип… возьмёт кадр с YouTube, --at 75 клип… кадр своего клипа на 75-й секунде */
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { loadSongs } from "../../app/server/songs.ts";

const DATA = process.env.SHOW_DATA!;
const dir = `${DATA}/covers`;
mkdirSync(dir, { recursive: true });
const args = process.argv.slice(2);
const frameOnly = args.includes("--frame");
const second = args.includes("--at") ? args.splice(args.indexOf("--at"), 2)[1]! : "";
const only = args.filter((x) => !x.startsWith("--"));

type Found = { artist: string; title: string; album: string; cover: string; rank: number; mixed: () => Promise<boolean> };
const plain = (x: string) =>
  x
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\b(feat|ft)\b.*$/, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const same = (a: string, b: string) => {
  const [x, y] = [plain(a), plain(b)];
  return !!x && !!y && (x === y || ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `));
};
/** Сборники «100 хитов» красивых обложек не делают */
const MIX = /сборник|хит|дискотек(?!а авария)|лучш|вечерин|радио|hits|best of|greatest|collection|top \d|\b\d{2,}\b.*(песен|songs)|party|playlist|vol\.|karaoke|караоке|tribute|remix|ремикс/i;

async function json<T>(url: string): Promise<T | null> {
  for (let k = 0; k < 4; k++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    const body = r?.ok ? ((await r.json().catch(() => null)) as (T & { error?: unknown }) | null) : null;
    if (body && !body.error) return body;
    await Bun.sleep(4000 * (k + 1));
  }
  return null;
}
/** На обложке сборника не певец, а «100 хитов»: такую не берём, лучше кадр из клипа */
const MANY = /various|разные|сборник/i;
/** Такие сборники и саундтреки в российском эфире показывать нельзя */
const NEVER = /pride|lgbt|queer|\bgay\b|battements/i;
async function pick(list: Found[], artist: string, title: string) {
  const who = artist.split(/,|&|\bfeat\b|\bft\b| и | x /i)[0]!;
  const fit = list.filter((x) => x.cover && !NEVER.test(x.album) && same(x.title, title) && (same(x.artist, artist) || same(x.artist, who)));
  const worth = (x: Found) =>
    x.rank + (plain(x.title) === plain(title) ? 5e5 : 0) - (MIX.test(x.album) && !same(x.album, title) ? 2e6 : 0);
  for (const x of fit.sort((a, b) => worth(b) - worth(a)).slice(0, 8)) if (!(await x.mixed())) return x;
  return undefined;
}
type Deezer = { data?: { title: string; rank: number; artist: { name: string }; album: { id: number; title: string; cover_xl?: string } }[] };
async function deezer(artist: string, title: string) {
  const r = await json<Deezer>(`https://api.deezer.com/search?limit=25&q=${encodeURIComponent(`${artist} ${plain(title)}`)}`);
  const list = (r?.data ?? []).map((x) => ({
    artist: x.artist.name,
    title: x.title,
    album: x.album.title,
    // Без обложки номер картинки пустой
    cover: /\/cover\/[0-9a-f]{8}/.test(x.album.cover_xl ?? "") ? x.album.cover_xl! : "",
    rank: x.rank,
    mixed: async () => {
      const a = await json<{ artist?: { name: string }; record_type?: string }>(`https://api.deezer.com/album/${x.album.id}`);
      return !a || a.record_type === "compile" || MANY.test(a.artist?.name ?? "");
    },
  }));
  return pick(list, artist, title);
}
type Apple = { results?: { artistName: string; trackName: string; collectionName?: string; collectionArtistName?: string; artworkUrl100?: string }[] };
let turn = Promise.resolve();
async function apple(artist: string, title: string) {
  const mine = turn;
  let done = () => {};
  turn = new Promise((ok) => (done = ok));
  await mine;
  setTimeout(done, 3200); // магазин отвечает раз двадцать в минуту
  const q = encodeURIComponent(`${artist} ${plain(title)}`);
  const r = await json<Apple>(`https://itunes.apple.com/search?country=RU&media=music&entity=song&limit=25&term=${q}`);
  const list = (r?.results ?? []).map((x, i) => ({
    artist: x.artistName,
    title: x.trackName,
    album: x.collectionName ?? "",
    cover: (x.artworkUrl100 ?? "").replace("100x100", "1000x1000"),
    rank: 1e6 - i * 3e4,
    mixed: async () => MANY.test(x.collectionArtistName ?? "") || (MIX.test(x.collectionName ?? "") && !same(x.artistName, artist)),
  }));
  return pick(list, artist, title);
}
async function save(from: string, to: string, crop: string) {
  const r = await fetch(from, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!r?.ok) return false;
  const tmp = `${to}.tmp`;
  await Bun.write(tmp, r);
  const vf = `${crop}scale=512:512:flags=lanczos`;
  const p = Bun.spawn(["ffmpeg", "-v", "error", "-y", "-i", tmp, "-vf", vf, "-q:v", "4", "-f", "mjpeg", to], { stderr: "inherit" });
  const ok = (await p.exited) === 0;
  rmSync(tmp);
  return ok;
}

/** Клип не с YouTube: самый непохожий на соседей кадр из первой минуты своего файла */
async function still(file: string, to: string) {
  const vf = "thumbnail=300,crop=ih:ih,scale=512:512:flags=lanczos";
  const p = Bun.spawn(["ffmpeg", "-v", "error", "-y", "-ss", "30", "-t", "30", "-i", file, "-vf", vf, "-frames:v", "1", "-q:v", "4", "-f", "mjpeg", to]);
  return (await p.exited) === 0;
}

/** Кадр своего клипа на нужной секунде, без чёрных полос по краям */
async function moment(file: string, to: string) {
  const look = Bun.spawn(["ffmpeg", "-ss", second, "-t", "4", "-i", file, "-an", "-vf", "cropdetect=44:2:0", "-f", "null", "-"], { stderr: "pipe" });
  const bars = (await new Response(look.stderr).text()).match(/crop=[\d:]+/g)?.pop();
  const vf = `${bars ? `${bars},` : ""}crop='min(iw,ih)':'min(iw,ih)',scale=512:512:flags=lanczos`;
  const p = Bun.spawn(["ffmpeg", "-v", "error", "-y", "-ss", second, "-i", file, "-vf", vf, "-frames:v", "1", "-q:v", "4", "-f", "mjpeg", to]);
  return (await p.exited) === 0;
}

const songs = (await loadSongs(DATA)).filter((s) => (only.length ? only.includes(s.clip) : !existsSync(`${dir}/${s.clip}.jpg`)));
const queue = [...songs];
const count: Record<string, number> = {};
async function work() {
  for (let s = queue.shift(); s; s = queue.shift()) {
    const to = `${dir}/${s.clip}.jpg`;
    let from = "";
    if (second && (await moment(`${DATA}/clips/${s.clip}.mp4`, to))) from = `кадр: ${second} с`;
    if (!frameOnly && !from)
      for (const [name, ask] of [["deezer", deezer], ["apple", apple]] as const) {
        const got = await ask(s.artist, s.title);
        if (!got || !(await save(got.cover, to, ""))) continue;
        from = `${name}: ${got.artist} / ${got.title} / ${got.album}`;
        break;
      }
    // У большого кадра полос нет, у маленького сверху и снизу по 45 точек черноты
    if (!from && (await save(`https://i.ytimg.com/vi/${s.clip}/maxresdefault.jpg`, to, "crop=ih:ih,"))) from = "кадр";
    if (!from && (await save(`https://i.ytimg.com/vi/${s.clip}/hqdefault.jpg`, to, "crop=270:270,"))) from = "кадр";
    if (!from && (await still(`${DATA}/clips/${s.clip}.mp4`, to))) from = "кадр";
    count[from.split(":")[0] || "нет"] = (count[from.split(":")[0] || "нет"] ?? 0) + 1;
    console.log(`${s.clip}\t${s.artist} / ${s.title}\t${from || "НЕТ"}`);
    await Bun.sleep(300);
  }
}
await Promise.all([work(), work(), work(), work()]);
console.log(count);
