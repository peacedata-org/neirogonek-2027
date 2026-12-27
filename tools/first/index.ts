import { closeSync, linkSync, mkdirSync, openSync, readSync, renameSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { FIRST } from "../../app/server/first";
import { OPENINGS } from "../../app/server/openings";
import { isIdr } from "../../app/server/keyframes";

const root = dirname(
  execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    cwd: import.meta.dir,
    encoding: "utf8",
  }).trim(),
);
const out = root + "/cache/komik/clips";
const old = root + "/data/clips-old";
const replace = Bun.argv.includes("--replace");
mkdirSync(out, { recursive: true });

function run(command: string, ...args: string[]) {
  return execFileSync(command, ["-v", "error", ...args], { encoding: "utf8", maxBuffer: 8 << 20 });
}
type Stream = Record<string, string>;
function info(file: string) {
  const { streams }: { streams: Stream[] } = JSON.parse(run("ffprobe", "-show_streams", "-of", "json", file));
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.find((s) => s.codec_type === "audio");
  if (
    !audio ||
    !video ||
    video.codec_name !== "h264" ||
    video.nal_length_size !== "4" ||
    !["Main", "High"].includes(video.profile)
  )
    throw Error(file);
  return { video, audio };
}
function gap(file: string, video: Stream, seconds: number) {
  const start = Number(video.start_time);
  // Берём с запасом на перестановку B-кадров, отбираем по времени показа.
  const packets = run(
    "ffprobe",
    "-select_streams",
    "v:0",
    "-read_intervals",
    "%+" + (seconds + 1),
    "-show_entries",
    "packet=pts_time,size,pos",
    "-of",
    "csv=p=0",
    file,
  );
  const fd = openSync(file, "r");
  const times: number[] = [];
  try {
    for (const row of packets.trim().split("\n")) {
      const [pts, size, pos] = row.split(",").map(Number);
      const buf = Buffer.alloc(size);
      if (readSync(fd, buf, 0, size, pos) !== size) throw Error(file);
      if (pts - start < seconds && isIdr(buf)) times.push(pts - start);
    }
  } finally {
    closeSync(fd);
  }
  times.sort((a, b) => a - b);
  times.push(Math.min(seconds, Number(video.duration)));
  return Math.max(...times.map((t, i) => t - (times[i - 1] ?? 0)));
}
const md5 = (file: string) =>
  run("ffmpeg", "-threads", "1", "-i", file, "-map", "0:a:0", "-c", "copy", "-f", "md5", "-");

function prepare(id: string, clip: string) {
  if (!/^[\w-]+$/.test(clip)) throw Error(clip);
  const file = root + "/data/clips/" + clip + ".mp4";
  const dest = out + "/" + clip + ".mp4";
  const tmp = dest + "." + process.pid + ".mp4";
  const { video: v, audio: a } = info(file);
  const [num, den] = v.avg_frame_rate.split("/").map(Number);
  // Для 30000/1001 один интервал может занять 30 кадров (1,001 с).
  const limit = (Math.ceil(num / den) * den) / num + 0.000002;
  const before = gap(file, v, 40);
  console.log(id, clip, "IDR до", before.toFixed(3), "с");
  if (before <= limit) return;
  // Оставляем запас под начальное заполнение буфера VBV.
  const rate = Math.floor(Number(v.bit_rate) * 1.27);
  try {
    // prettier-ignore
    run("ffmpeg", "-nostdin", "-threads", "1", "-filter_threads", "1", "-copyts", "-i", file,
      "-map", "0:v:0", "-map", "0:a:0", "-c:a", "copy", "-c:v", "libx264", "-threads:v", "4",
      "-fps_mode", "passthrough", "-profile:v", v.profile.toLowerCase(), "-pix_fmt", "yuv420p",
      "-crf", "18", "-maxrate", String(rate), "-bufsize", String(rate * 2),
      "-force_key_frames", "expr:gte(t,n_forced)", "-forced-idr", "1", "-sc_threshold", "0",
      "-bf", "2", "-refs", "3", "-x264-params", "open-gop=0:b-pyramid=none", "-movflags", "+faststart", tmp);
    const { video: w, audio: b } = info(tmp);
    const after = gap(tmp, w, Number(w.duration));
    console.log("IDR до", after.toFixed(3), "с, байт:", Bun.file(file).size, "→", Bun.file(tmp).size);
    for (const key of ["start_time", "duration", "nb_frames", "avg_frame_rate", "width", "height", "profile"]) {
      if (v[key] !== w[key] || a[key] !== b[key]) throw Error([key, v[key], w[key], a[key], b[key]].join(" "));
    }
    if (after > limit) throw Error("Редкие IDR");
    if (Number(w.bit_rate) > Number(v.bit_rate) * 1.3) throw Error("Превышен битрейт");
    if (md5(file) !== md5(tmp)) throw Error("Изменился звук");
    if (replace) {
      mkdirSync(old, { recursive: true });
      linkSync(file, old + "/" + clip + ".mp4");
      renameSync(tmp, file);
    } else renameSync(tmp, dest);
  } finally {
    rmSync(tmp, { force: true });
  }
}

// loadSongs при чтении может менять живые файлы. Повторяем только отбор и выбор версии.
const list = import.meta.dir + "/../playlist";
const { state } = await Bun.file(list + "/playlist.json").json();
const page = await Bun.file(list + "/index.html").text();
const songs = JSON.parse(page.split("const SONGS=")[1].split(";\n")[0]);
const ids = new Set([...FIRST, ...Object.keys(OPENINGS)]);
for (const { id, videos } of [...songs, ...(state.own ?? [])]) {
  if (!ids.has(id) || !["must", "yes"].includes(state.votes[id]) || !videos?.length) continue;
  try {
    prepare(id, videos[(state.alt[id] ?? 0) % videos.length].id);
  } catch (e) {
    console.error(id, String(e));
    process.exitCode = 1;
  }
}
