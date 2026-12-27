// One WebSocket per match. Reconnects with exponential backoff plus jitter and
// always sends ?since=<last seq>, so the server replays anything missed.
import type { ServerMessage } from "../../../shared/types";

export type ConnStatus = "connecting" | "live" | "reconnecting" | "offline";

export function connectLive(
  matchId: string,
  h: { lastSeq(): number; onMessage(m: ServerMessage): void; onStatus(s: ConnStatus): void },
) {
  let ws: WebSocket | null = null;
  let attempt = 0;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const open = () => {
    clearTimeout(timer);
    const proto = location.protocol === "https:" ? "wss" : "ws";
    ws = new WebSocket(`${proto}://${location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${h.lastSeq()}`);
    h.onStatus(attempt === 0 ? "connecting" : "reconnecting");
    ws.onopen = () => {
      attempt = 0;
      h.onStatus("live");
    };
    ws.onmessage = (e) => {
      try {
        h.onMessage(JSON.parse(e.data));
      } catch {}
    };
    ws.onclose = () => {
      if (closed) return;
      h.onStatus(navigator.onLine ? "reconnecting" : "offline");
      const delay = Math.min(10_000, 500 * 2 ** attempt) * (0.5 + Math.random());
      attempt += 1;
      timer = setTimeout(open, delay);
    };
    ws.onerror = () => ws?.close();
  };

  const online = () => {
    if (!ws || ws.readyState === WebSocket.CLOSED) {
      attempt = 0;
      open();
    }
  };
  window.addEventListener("online", online);
  open();

  return () => {
    closed = true;
    clearTimeout(timer);
    window.removeEventListener("online", online);
    ws?.close();
  };
}
