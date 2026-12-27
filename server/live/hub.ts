// WebSocket hub: one room per match, the last 500 balls in memory, and
// "replay then go live" for clients that reconnect with ?since=<seq>.
import type { IncomingMessage, Server } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import type { Ball } from "../../shared/types";
import type { Bus } from "./infra";

interface Client {
  ws: WebSocket;
  matchId: string;
  live: boolean; // false while replaying missed balls
  queue: { seq: number | null; raw: string }[]; // live messages held during replay
  lastSent: number; // highest ball seq sent to this client
  missedPings: number;
}

interface RingItem {
  seq: number;
  ball: Ball;
  raw: string;
}

export interface HubOptions {
  bus: Bus;
  instanceId: string;
  matchIds: string[];
  loadSince: (matchId: string, since: number) => Promise<Ball[]>;
  loadRecent: (matchId: string, n: number) => Promise<Ball[]>;
  ringSize?: number;
  heartbeatMs?: number;
}

export class Hub {
  private rooms = new Map<string, Set<Client>>();
  private rings = new Map<string, RingItem[]>();
  private presence = new Map<string, { count: number; at: number }>(); // `${matchId}|${instance}`
  private wss?: WebSocketServer;
  private timers: NodeJS.Timeout[] = [];
  private lastPresenceSent = 0;
  private ringSize: number;

  constructor(private o: HubOptions) {
    this.ringSize = o.ringSize ?? 500;
  }

  async init() {
    for (const id of this.o.matchIds) {
      this.rooms.set(id, new Set());
      const recent = await this.o.loadRecent(id, this.ringSize);
      this.rings.set(id, recent.map((b) => ({ seq: b.seq, ball: b, raw: JSON.stringify(b) })));
      await this.o.bus.subscribe(`match:${id}`, (raw) => this.onEvent(id, raw));
    }
    await this.o.bus.subscribe("presence", (raw) => {
      try {
        const p = JSON.parse(raw) as { matchId: string; instance: string; count: number; at: number };
        this.presence.set(`${p.matchId}|${p.instance}`, { count: p.count, at: p.at });
      } catch {}
    });
  }

  attach(server: Server) {
    this.wss = new WebSocketServer({ server, path: "/ws", maxPayload: 4096 });
    this.wss.on("connection", (ws, req) => this.onConnection(ws, req));
    const hb = this.o.heartbeatMs ?? 25_000;
    this.timers.push(setInterval(() => this.heartbeat(), hb));
    this.timers.push(setInterval(() => this.sendPresence(), 10_000));
  }

  /** Total fans connected to a match across all instances (from presence pings). */
  viewers(matchId: string): number {
    const now = Date.now();
    let total = 0;
    for (const [key, p] of this.presence) if (key.startsWith(`${matchId}|`) && p.at > now - 25_000) total += p.count;
    return Math.max(total, this.rooms.get(matchId)?.size ?? 0);
  }

  /** True if anyone, on any instance, watched this match in the last 30 s. */
  isWatched(matchId: string): boolean {
    const now = Date.now();
    if ((this.rooms.get(matchId)?.size ?? 0) > 0) return true;
    for (const [key, p] of this.presence) if (key.startsWith(`${matchId}|`) && p.count > 0 && p.at > now - 30_000) return true;
    return false;
  }

  localConnections() {
    let n = 0;
    for (const r of this.rooms.values()) n += r.size;
    return n;
  }

  private onConnection(ws: WebSocket, req: IncomingMessage) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const matchId = url.searchParams.get("matchId") ?? "";
    const room = this.rooms.get(matchId);
    if (!room) {
      ws.close(1008, "unknown matchId");
      return;
    }
    const sinceRaw = url.searchParams.get("since");
    let since: number | null = null;
    if (sinceRaw !== null && sinceRaw !== "") {
      const n = Number(sinceRaw);
      if (!Number.isInteger(n) || n < 0) {
        ws.close(1008, "since must be a non-negative integer");
        return;
      }
      since = n;
    }

    const c: Client = { ws, matchId, live: since === null, queue: [], lastSent: since ?? 0, missedPings: 0 };
    room.add(c);
    ws.on("pong", () => (c.missedPings = 0));
    ws.on("close", () => {
      room.delete(c);
    });
    ws.on("error", () => {});
    ws.on("message", () => {}); // the socket is read-only; writes go through REST

    const ring = this.rings.get(matchId)!;
    const lastSeq = ring.length ? ring[ring.length - 1].seq : 0;
    if (since === null) c.lastSent = lastSeq; // live only: start from the next ball
    ws.send(JSON.stringify({ type: "hello", matchId, lastSeq, viewers: this.viewers(matchId) }));
    if (since !== null) void this.replay(c, since);
    this.sendPresence(true);
  }

  /** Send every ball after `since`, in order, then whatever arrived meanwhile, then go live. */
  private async replay(c: Client, since: number) {
    try {
      const ring = this.rings.get(c.matchId)!;
      let missed: string[];
      if (ring.length > 0 && ring[0].seq <= since + 1) {
        missed = ring.filter((r) => r.seq > since).map((r) => r.raw); // in memory, no await: nothing can interleave
      } else {
        missed = (await this.o.loadSince(c.matchId, since)).map((b) => JSON.stringify(b));
      }
      for (const raw of missed) this.send(c, raw, JSON.parse(raw).seq);
      for (const q of c.queue) this.send(c, q.raw, q.seq);
      c.queue = [];
      c.live = true;
    } catch (e) {
      console.error("[hub] replay failed", (e as Error).message);
      c.ws.close(1011, "replay failed, reconnect");
    }
  }

  private send(c: Client, raw: string, seq: number | null) {
    if (c.ws.readyState !== WebSocket.OPEN) return;
    if (seq !== null) {
      if (seq <= c.lastSent) return; // already sent: drop the duplicate
      c.lastSent = seq;
    }
    if (c.ws.bufferedAmount > 1_000_000) {
      c.ws.terminate(); // slow consumer: it will reconnect and replay
      return;
    }
    c.ws.send(raw);
  }

  private onEvent(matchId: string, raw: string) {
    let msg: { type?: string; seq?: number; ballSeq?: number; text?: string };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const ring = this.rings.get(matchId);
    if (!ring) return;
    let seq: number | null = null;
    if (msg.type === "ball" && typeof msg.seq === "number") {
      seq = msg.seq;
      ring.push({ seq, ball: msg as Ball, raw });
      if (ring.length > this.ringSize) ring.splice(0, ring.length - this.ringSize);
    } else if (msg.type === "commentary") {
      for (let i = ring.length - 1; i >= 0 && i >= ring.length - 50; i--) {
        if (ring[i].seq === msg.ballSeq) {
          ring[i].ball = { ...ring[i].ball, commentary: msg.text ?? null };
          ring[i].raw = JSON.stringify(ring[i].ball);
          break;
        }
      }
    }
    for (const c of this.rooms.get(matchId)!) {
      if (c.live) this.send(c, raw, seq);
      else c.queue.push({ seq, raw });
    }
  }

  private heartbeat() {
    for (const room of this.rooms.values()) {
      for (const c of room) {
        if (c.missedPings >= 2) {
          c.ws.terminate();
          room.delete(c);
          continue;
        }
        c.missedPings += 1;
        try {
          c.ws.ping();
        } catch {}
      }
    }
  }

  private sendPresence(urgent = false) {
    const now = Date.now();
    if (urgent && now - this.lastPresenceSent < 2000) return;
    this.lastPresenceSent = now;
    for (const [matchId, room] of this.rooms) {
      void this.o.bus
        .publish("presence", JSON.stringify({ matchId, instance: this.o.instanceId, count: room.size, at: now }))
        .catch(() => {});
    }
  }

  async close() {
    this.timers.forEach(clearInterval);
    for (const room of this.rooms.values()) for (const c of room) c.ws.terminate();
    await new Promise<void>((resolve) => (this.wss ? this.wss.close(() => resolve()) : resolve()));
  }
}
