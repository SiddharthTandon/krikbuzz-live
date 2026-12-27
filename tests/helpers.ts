import pg from "pg";
import { WebSocket } from "ws";
import request from "supertest";
import { start, type StartOptions } from "../server/start";

export type App = Awaited<ReturnType<typeof start>>;

// Set TEST_DATABASE_URL to run the suite against a real Postgres (npm run test:pg). It is wiped on every boot.
const TEST_DB = process.env.TEST_DATABASE_URL || undefined;

/** A full server on a random port with a paused simulator, on an in-memory Postgres (PGlite) or TEST_DATABASE_URL. */
export async function boot(opts: StartOptions = {}) {
  if (TEST_DB) {
    const c = new pg.Client({ connectionString: TEST_DB });
    await c.connect();
    await c.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await c.end();
  }
  return start({ port: 0, databaseUrl: TEST_DB, redisUrl: undefined, simAutostart: false, jwtSecret: "test-secret", clientDir: "nowhere", ...opts });
}

export async function tokenFor(app: App, email: string, password: string) {
  const r = await request(app.server).post("/api/auth/login").send({ email, password });
  if (r.status !== 200) throw new Error(`login failed: ${r.status}`);
  return r.body.token as string;
}

export const FAN = { email: "fan@krikbuzz.test", password: "fan12345" };
export const ADMIN = { email: "admin@krikbuzz.test", password: "admin12345" };

/** Bowl n balls through the real simulator path (transaction + publish). */
export async function bowl(app: App, n: number) {
  const out = [];
  for (let i = 0; i < n; i++) out.push((await app.ctx.sim.tick())!);
  await app.ctx.sim.idle();
  return out;
}

export interface WsClient {
  ws: WebSocket;
  messages: any[];
  balls(): any[];
  waitFor(pred: (msgs: any[]) => boolean, ms?: number): Promise<void>;
  close(): void;
}

export function connect(app: App, query: string): Promise<WsClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws?${query}`);
    const messages: any[] = [];
    const waiters: (() => void)[] = [];
    ws.on("message", (d) => {
      messages.push({ ...JSON.parse(String(d)), _at: Date.now() });
      waiters.forEach((w) => w());
    });
    const c: WsClient = {
      ws,
      messages,
      balls: () => messages.filter((m) => m.type === "ball"),
      waitFor(pred, ms = 5000) {
        return new Promise((res, rej) => {
          if (pred(messages)) return res();
          const t = setTimeout(() => rej(new Error(`timed out; got ${messages.map((m) => m.type + (m.seq ?? "")).join(",")}`)), ms);
          waiters.push(() => {
            if (pred(messages)) {
              clearTimeout(t);
              res();
            }
          });
        });
      },
      close: () => ws.close(),
    };
    ws.once("open", () => resolve(c));
    ws.once("error", reject);
  });
}
