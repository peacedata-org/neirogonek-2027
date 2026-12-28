import type { FromServer, ToServer } from "../shared.ts";
import { news } from "./fresh.ts";
import { trace } from "./tag.ts";
import { sync } from "./time.ts";

/** Связь с сервером: сама переподключается и замечает, что Wi-Fi пропал молча. */
export function live(
  url: () => string,
  onMessage: (m: Exclude<FromServer, { type: "ping" }>) => void,
  onLost?: () => void,
  /** Столько мс после обрыва последнее нажатие ждёт связи и уходит само, а не теряется */
  patience = 0,
  /** Подключаемся сразу. false: когда позовут connect() */
  now = true,
) {
  let ws: WebSocket | null = null;
  let heard = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  let since = 0;
  let late: { m: ToServer; at: number } | null = null;

  function drop() {
    if (!ws) return;
    const old = ws;
    ws = null;
    since ||= Date.now();
    old.onclose = old.onmessage = null;
    old.close();
    onLost?.();
    clearTimeout(retry);
    // Сервер перезапустился: все возвращаются вразнобой, а не одной волной
    retry = setTimeout(connect, Math.min(8000, 1500 * 1.5 ** tries++) * (0.6 + Math.random() * 0.8));
  }
  function connect() {
    ws = new WebSocket(url() + trace());
    heard = Date.now();
    ws.onmessage = (e) => {
      heard = Date.now();
      tries = since = 0;
      if (late && Date.now() - late.at < patience) ws?.send(JSON.stringify(late.m));
      late = null;
      const m = JSON.parse(String(e.data)) as FromServer;
      if (m.type !== "ping") return onMessage(m);
      if (m.now) sync(m.now);
      if (m.pages) news(m.pages);
    };
    ws.onclose = drop;
  }
  const beat = setInterval(() => ws && Date.now() - heard > 11_000 && drop(), 2000);
  if (now) connect();
  const post = (m: ToServer) => {
    if (ws?.readyState !== WebSocket.OPEN) {
      if (!since || Date.now() - since > patience) return false;
      late = { m, at: Date.now() };
      return true;
    }
    ws.send(JSON.stringify(m));
    return true;
  };
  /** Уходим насовсем: сервер видит, что страницу закрыли сами, а не обрыв */
  function end() {
    clearInterval(beat);
    clearTimeout(retry);
    if (!ws) return;
    ws.onclose = ws.onmessage = null;
    ws.close();
    ws = null;
  }
  /** heard: когда сервер последний раз подавал голос */
  return Object.assign(post, {
    heard: () => heard,
    connect,
    end,
    open: () => !!ws && ws.readyState === WebSocket.OPEN,
  });
}
