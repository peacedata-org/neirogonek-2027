/** Ролик-заглушка вместо обращения: `bun tools/midnight/stub.ts ФАЙЛ.mp4 [--short] [--sound]`. Счётчик, перезвон и двенадцать ударов, полночь видна и слышна. */
const [out, ...flags] = process.argv.slice(2);
const sound = flags.includes("--sound");
if (!out) throw new Error("Куда положить файл?");
/** Сколько секунд до перезвона */
const speech = flags.includes("--short") ? 20 : 200;
/** Как на настоящих часах: четыре фразы, первый удар через 20,92 с, между ударами 3,5 с */
const PEAL = [0, 4.6, 9.2, 13.8].flatMap((x) => [x, x + 0.9, x + 1.8, x + 2.7]);
const FIRST = 20.92;
const STEP = 3.5;
const total = speech + FIRST + 11 * STEP + 25;
// Через 12 / long секунд удара уже не слышно: дальше не считаем, так вдвое быстрее
const bell = (at: number, f: number, long: number, gain: number) =>
  `if(gte(t,${at})*lt(t,${at + 12 / long}),${gain}*exp(-(t-${at})*${long})*(sin(2*PI*${f}*(t-${at}))+0.6*sin(2*PI*${f * 2.76}*(t-${at}))),0)`;
const strikes = [
  ...PEAL.map((x, i) => bell(speech + x, [523, 440, 392, 294][i % 4]!, 2, 0.16)),
  ...Array.from({ length: 12 }, (_, i) => bell(speech + FIRST + i * STEP, 131, 0.9, 0.35)),
];
// Вместо речи негромкий гудок с неровными паузами, чтобы поиску было где ошибиться
const talk = `if(lt(t,${speech - 4}),0.08*sin(2*PI*180*t)*gt(sin(t*7.3)+sin(t*3.1)+sin(t*1.7),0.2),0)`;
const label = (text: string, y: number, size: number, when = "1") =>
  `drawtext=text='${text}':fontcolor=white:fontsize=${size}:x=(w-tw)/2:y=${y}:enable='${when}'`;
const video = [
  label("ТЕСТОВАЯ ЗАПИСЬ", 60, 44),
  label(`%{eif\\:floor(abs(t-${speech}))\\:d}`, 170, 150),
  label("секунд до полуночи", 350, 36, `lt(t,${speech})`),
  label("ПОЛНОЧЬ НАСТУПИЛА", 350, 36, `gte(t,${speech})`),
  `drawbox=color=white:t=fill:enable='between(t,${speech},${speech + 0.2})'`,
].join(",");
const args = sound ? [] : ["-f", "lavfi", "-i", `color=0x123a6b:s=1280x720:r=25:d=${total},${video}`];
args.push("-f", "lavfi", "-i", `aevalsrc='${[talk, ...strikes].join("+")}':s=${sound ? 8000 : 44100}:d=${total}`);
if (!sound) args.push("-c:v", "libx264", "-preset", "veryfast", "-shortest");
args.push("-c:a", "aac", out);
const code = await Bun.spawn(["ffmpeg", "-v", "error", "-y", ...args], { stderr: "inherit" }).exited;
if (code) process.exit(code);
console.log(`Готово: ${out}, полночь на ${speech}-й секунде, первый удар через ${FIRST} с, последний через ${FIRST + 11 * STEP} с`);
export {};
