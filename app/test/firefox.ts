/** Настоящий Firefox по WebDriver BiDi. Playwright умеет только свою сборку, а звук до касания запрещает обычная */
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const BINARY = process.env.FIREFOX ?? "/usr/bin/firefox";
export const found = existsSync(BINARY);

type Answer = { id?: number; result?: unknown; message?: string };
export async function firefox(port: number) {
  const profile = `${tmpdir()}/firefox-${port}`;
  mkdirSync(profile, { recursive: true });
  // Запрет на звук остаётся обычный. Громкость ноль: проверка идёт на чужом рабочем столе
  await Bun.write(`${profile}/user.js`, 'user_pref("media.volume_scale", "0.0");\n');
  const args = ["--headless", "--no-remote", "--profile", profile, "--remote-debugging-port", String(port)];
  const run = Bun.spawn([BINARY, ...args], { stdout: "ignore", stderr: "ignore" });
  let ws!: WebSocket;
  for (let i = 0; ; i++) {
    ws = new WebSocket(`ws://127.0.0.1:${port}/session`);
    const ok = await new Promise<boolean>((done) => {
      ws.onopen = () => done(true);
      ws.onerror = () => done(false);
    });
    if (ok) break;
    if (i > 100) throw new Error("Firefox не отвечает");
    await Bun.sleep(200);
  }
  let last = 0;
  const waiting = new Map<number, (x: Answer) => void>();
  ws.onmessage = (e) => {
    const x = JSON.parse(String(e.data)) as Answer;
    waiting.get(x.id ?? 0)?.(x);
  };
  async function call<T>(method: string, params: object): Promise<T> {
    const id = ++last;
    const x = await new Promise<Answer>((ok) => {
      waiting.set(id, ok);
      ws.send(JSON.stringify({ id, method, params }));
    });
    waiting.delete(id);
    if (!x.result) throw new Error(`${method}: ${x.message}`);
    return x.result as T;
  }
  await call("session.new", { capabilities: {} });
  const page = async (width: number, height: number) => {
    const { context } = await call<{ context: string }>("browsingContext.create", { type: "tab" });
    await call("browsingContext.setViewport", { context, viewport: { width, height } });
    const run = async <T>(code: string) => {
      type Said = { result?: { value?: string }; exceptionDetails?: { text: string } };
      const params = { expression: `(async()=>JSON.stringify(await(${code})))()`, awaitPromise: true };
      const x = await call<Said>("script.evaluate", { ...params, target: { context } });
      if (x.exceptionDetails) throw new Error(x.exceptionDetails.text);
      return JSON.parse(x.result?.value ?? "null") as T;
    };
    return {
      run,
      go: (url: string) => call("browsingContext.navigate", { context, url, wait: "complete" }),
      reload: () => call("browsingContext.reload", { context, wait: "complete" }),
      /** Шаг по истории, как кнопка браузера */
      step: (delta: number) => call("browsingContext.traverseHistory", { context, delta }),
      /** Настоящее касание: Firefox после него разрешает звук */
      async tap(at: string) {
        const box = `(e=>{const b=e.getBoundingClientRect();return[b.x+b.width/2,b.y+b.height/2]})(document.querySelector(${JSON.stringify(at)}))`;
        const [x, y] = (await run<number[]>(box)).map(Math.round);
        const actions = [
          { type: "pointerMove", x, y },
          { type: "pointerDown", button: 0 },
          { type: "pointerUp", button: 0 },
        ];
        const finger = { type: "pointer", id: "finger", parameters: { pointerType: "touch" }, actions };
        await call("input.performActions", { context, actions: [finger] });
      },
      /** Нажимает, держит wait, ведёт в точку to и отпускает, если не сказано иначе. Без from ведёт дальше то, что держит */
      async drag(by: "mouse" | "touch", from: number[] | null, to: number[], { wait = 0, up = true } = {}) {
        const at = ([x = 0, y = 0]: number[], duration = 0) => ({
          type: "pointerMove",
          x: Math.round(x),
          y: Math.round(y),
          duration,
        });
        const actions = [
          ...(from ? [at(from), { type: "pointerDown", button: 0 }, { type: "pause", duration: wait }] : []),
          at(to, 250),
          ...(up ? [{ type: "pointerUp", button: 0 }] : []),
        ];
        const hand = { type: "pointer", id: by, parameters: { pointerType: by }, actions };
        await call("input.performActions", { context, actions: [hand] });
      },
      /** Клавиша: буква или номер из списка WebDriver, Enter это \uE007 */
      key: (value: string) => {
        const actions = [
          { type: "keyDown", value },
          { type: "keyUp", value },
        ];
        return call("input.performActions", { context, actions: [{ type: "key", id: "keys", actions }] });
      },
      wheel: (x: number, y: number, deltaY: number) =>
        call("input.performActions", {
          context,
          actions: [{ type: "wheel", id: "wheel", actions: [{ type: "scroll", x, y, deltaX: 0, deltaY }] }],
        }),
      /** Ждёт, пока выражение станет правдой. false: не дождались */
      async until(code: string, ms = 20_000) {
        for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(150))
          if (await run<boolean>(`!!(${code})`).catch(() => false)) return true;
        return false;
      },
      async shot(path: string) {
        const { data } = await call<{ data: string }>("browsingContext.captureScreenshot", { context });
        await Bun.write(path, Buffer.from(data, "base64"));
      },
    };
  };
  return {
    page,
    async close() {
      ws.close();
      run.kill();
      await run.exited;
      rmSync(profile, { recursive: true, force: true });
    },
  };
}
