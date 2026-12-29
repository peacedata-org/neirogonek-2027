/** Песня вступает ещё в кино, а клип её подхватывает: расчёт громкости и погони. Плееры поддельные, время двигаем сами.
 *  Настоящий Chrome и звук смотрит opener.e2e.ts */
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

vi.stubGlobal("location", { origin: "https://show.example.org", pathname: "/tv" });
const { makePrelude } = await import("../web/prelude.ts");

/** Обычная громкость песни */
const FULL = 0.6;
let clock = 0;

/** Плеер, у которого время идёт само, а поиск кадра после перемотки занимает lag миллисекунд */
class Player {
  paused = true;
  ended = false;
  muted = false;
  readyState = 4;
  volume = 1;
  playbackRate = 1;
  src = "";
  onerror: (() => void) | null = null;
  lag = 0;
  seeks = 0;
  private place = 0;
  private busy = 0;
  get currentTime() {
    return this.place;
  }
  set currentTime(to) {
    this.place = to;
    this.busy = clock + this.lag;
    this.seeks++;
  }
  get seeking() {
    return clock < this.busy;
  }
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  load() {
    this.place = 0;
  }
  removeAttribute() {
    this.src = "";
  }
  tick(ms: number) {
    if (!this.paused && !this.seeking && this.readyState > 2) this.place += (ms / 1000) * this.playbackRate;
  }
}

let video: Player;
let sound: Player;
let prelude: ReturnType<typeof makePrelude>;
/** Столько же между шагами на странице */
const STEP = 80;
function pass() {
  for (let i = 0; i < 2; i++) {
    clock += STEP / 2;
    video.tick(STEP / 2);
    sound.tick(STEP / 2);
  }
}
/** Кино идёт до этой секунды. Возвращает его последнюю громкость */
function film(to: number) {
  let loud = 1;
  while (video.currentTime < to) {
    pass();
    loud = prelude.under("song", 1, FULL);
  }
  return loud;
}

beforeEach(() => {
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  video = new Player();
  sound = new Player();
  prelude = makePrelude(
    video as unknown as HTMLVideoElement,
    sound as unknown as HTMLAudioElement,
    () => void video.play(),
  );
  prelude.start();
  void video.play();
});
afterEach(() => void vi.restoreAllMocks());

test("песня вступает с лампой, тихо растёт, и кино ей уступает", () => {
  expect(film(8)).toBe(1);
  expect([sound.src, sound.paused]).toEqual(["/tune/song", true]);
  film(8.4);
  expect(sound.paused).toBe(false);
  expect(sound.volume).toBeLessThan(0.1 * FULL);
  expect(film(10.8)).toBe(1);
  expect(sound.volume / FULL).toBeCloseTo(0.3, 1);
  expect(film(11.6)).toBeCloseTo(0.01);
  film(14.9);
  expect(sound.volume / FULL).toBeCloseTo(0.5, 1);
});

test("кино встало: песня ждёт его и продолжает с того же места", () => {
  film(10);
  video.pause();
  prelude.under("song", 1, FULL);
  const at = sound.currentTime;
  for (let i = 0; i < 10; i++) {
    pass();
    prelude.under("song", 1, FULL);
  }
  expect(sound.currentTime).toBe(at);
  void video.play();
  film(10.5);
  expect(sound.currentTime).toBeGreaterThan(at);
});

test("звук опоздал к лампе на секунду: кино звучит целиком", () => {
  film(2);
  sound.readyState = 0;
  film(9.3);
  sound.readyState = 4;
  expect(film(12)).toBe(1);
  expect([prelude.on(), sound.paused, sound.src]).toEqual([false, true, ""]);
});

test("звук не загрузился: кино звучит целиком, второй раз не просим", () => {
  film(2);
  sound.onerror!();
  expect(film(12)).toBe(1);
  expect([prelude.on(), sound.src]).toEqual([false, ""]);
});

test("iPad громкость не меняет: песню в кино не пускаем", () => {
  Object.defineProperty(sound, "volume", { get: () => 1, set() {} });
  expect(film(12)).toBe(1);
  expect([prelude.on(), sound.src]).toEqual([false, ""]);
});

test("песню остановили: она стихает и отпускает клип", () => {
  film(14);
  prelude.open(video as unknown as HTMLVideoElement, false, true);
  const loud: number[] = [];
  for (let i = 0; i < 40 && prelude.on(); i++) {
    pass();
    prelude.hand(video as unknown as HTMLVideoElement, FULL, false);
    if (prelude.on()) loud.push(sound.volume);
  }
  expect(prelude.on()).toBe(false);
  expect(loud.length).toBeGreaterThan(5);
  expect(loud).toEqual([...loud].sort((a, b) => b - a));
});

test.each([0, 200, 1000, 2000, 4000])("поиск кадра %i мс: клип подхватывает песню в лад и без щели", (lag) => {
  film(14);
  video.lag = lag;
  const before = video.seeks;
  prelude.open(video as unknown as HTMLVideoElement, false, true);
  /** Когда клип в последний раз стоял */
  let stood = clock;
  let first = 0;
  const rates = new Set<number>();
  for (let i = 0; i < 200 && prelude.on(); i++) {
    pass();
    if (video.paused || video.seeking) stood = clock;
    const apart = Math.abs(sound.currentTime - video.currentTime);
    const [volume] = prelude.hand(video as unknown as HTMLVideoElement, FULL, true);
    video.volume = volume;
    rates.add(video.playbackRate);
    expect(volume + (sound.paused ? 0 : sound.volume)).toBeGreaterThan(0.5 * FULL);
    if (volume <= 0.001) continue;
    first ||= clock - stood;
    expect(apart).toBeLessThan(0.1);
  }
  expect(prelude.on()).toBe(false);
  // Часам верим не сразу, а потом нужны ещё три совпадения подряд
  expect(first).toBeGreaterThanOrEqual(500 + 2 * STEP);
  expect([video.volume, video.playbackRate, video.paused]).toEqual([FULL, 1, false]);
  expect(video.seeks - before).toBe(lag < 2000 ? 1 : 2);
  // Отстал немного: догоняет скоростью, а не второй перемоткой
  if (lag === 1000) expect(Math.max(...rates)).toBeGreaterThan(1);
});
