import type { FromServer, ToServer } from "../shared.ts";
import { sync } from "./time.ts";

/** Связь с сервером: сама переподключается и замечает, что Wi-Fi пропал молча. */
export function live(
  url: () => string,
  onMessage: (m: Exclude<FromServer, { type: "ping" }>) => void,
  onLost?: () => void,
) {
  let ws: WebSocket | null = null;
  let heard = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  function drop() {
    if (!ws) return;
    const old = ws;
    ws = null;
    old.onclose = old.onmessage = null;
    old.close();
    onLost?.();
    clearTimeout(retry);
    retry = setTimeout(connect, 1500);
  }
  function connect() {
    ws = new WebSocket(url());
    heard = Date.now();
    ws.onmessage = (e) => {
      heard = Date.now();
      const m = JSON.parse(String(e.data)) as FromServer;
      if (m.type !== "ping") onMessage(m);
      else if (m.now) sync(m.now);
    };
    ws.onclose = drop;
  }
  setInterval(() => ws && Date.now() - heard > 11_000 && drop(), 2000);
  connect();
  return (m: ToServer) => {
    if (ws?.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(m));
    return true;
  };
}
