/** Клип в запас не ложится: целиком его просят один раз, дальше только один и тот же кусок. В браузере (stall.e2e.ts)
 *  видно лишь первые попытки, а здесь и те, до которых пауза уже долгая */
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import type { View } from "../shared.ts";
import { blank, haul } from "../web/haul.ts";
import type { Ask } from "../web/stock.ts";

let page: typeof import("../web/ahead.ts");
/** Какую часть клипа просили. Пусто: целиком */
let ranges: string[] = [];
/** Клип приезжает, а сложить его негде */
const crammed = (init: ResponseInit) =>
  Object.assign(new Response(null, init), { blob: () => Promise.reject(new TypeError("Failed to fetch")) });

/** Воркер одного клипа. Настоящий живёт в браузере, здесь он просит то же самое тем же haul() */
class Hand {
  onmessage: ((e: { data: object }) => void) | null = null;
  onerror: ((e: object) => void) | null = null;
  private stop = new AbortController();
  private part = blank();
  private clip: ReturnType<typeof haul> | undefined;
  postMessage(ask: Ask) {
    void this.answer(ask)
      .catch((e: unknown) => ({ why: String(e) }))
      .then((data) => this.stop.signal.aborted || (this.onmessage && this.onmessage({ data })));
  }
  private async answer(ask: Ask): Promise<object> {
    if (!ask) return {};
    if (ask !== true) {
      this.clip = haul(ask.url, ask.room, this.stop.signal, ask.pieces ? this.part : undefined);
      return { size: (await this.clip).size };
    }
    return { size: (await (await this.clip!).take()).size, url: "blob:hand" };
  }
  terminate() {
    this.stop.abort();
  }
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("location", { origin: "https://show.example.org", pathname: "/tv" });
  ranges = [];
  vi.stubGlobal("fetch", async (_: string, init: RequestInit = {}) => {
    const range = new Headers(init.headers).get("range") ?? "";
    // Два байта страница просит, чтобы узнать, на связи ли сервер
    if (range === "bytes=0-1") return new Response("ок", { status: 206 });
    ranges.push(range);
    return crammed(
      range ? { status: 206, headers: { "Content-Range": "bytes 0-999999/5000000", ETag: "v1" } } : { status: 200 },
    );
  });
  vi.resetModules();
  page = await import("../web/ahead.ts");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test.each([
  ["страница качает сама", false],
  ["качает воркер", true],
])("в запас не ложится ни куска, %s: целиком один раз, дальше всё тот же первый кусок", async (_, worker) => {
  if (worker) page.carry({ Worker: Hand, Map } as unknown as Window & typeof globalThis, "/stock.js");
  // Страница, как в эфире, раз в секунду просит запас
  for (let i = 0; i < 70; i++) {
    page.stock(["x"], [{ clip: "a", words: false } as View["song"]], true);
    await vi.advanceTimersByTimeAsync(1000);
  }
  expect(ranges).toEqual(["", ...Array<string>(4).fill("bytes=0-999999")]);
});
