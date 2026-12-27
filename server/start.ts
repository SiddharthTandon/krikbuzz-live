import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { z } from "zod";
import { Ai } from "./ai/ai";
import { createLlm, type Llm } from "./ai/llm";
import { createApp } from "./app";
import { loadConfig, type Config } from "./config";
import type { Ctx } from "./context";
import { createDb, migrate } from "./db";
import { authMiddleware, seedUsers } from "./lib/auth";
import { parse } from "./lib/http";
import { Hub } from "./live/hub";
import { createInfra } from "./live/infra";
import { createPush } from "./live/push";
import { ballsSince, DEMO_ID, ensureDemoMatch, lastBalls, MatchStates } from "./live/store";
import { Simulator } from "./sim/simulator";

export interface StartOptions extends Partial<Config> {
  llm?: Llm;
  heartbeatMs?: number;
  ringSize?: number;
}

export async function start(opts: StartOptions = {}) {
  const { llm: llmOverride, heartbeatMs, ringSize, ...overrides } = opts;
  const config = loadConfig(overrides);
  if (config.isProd && !config.databaseUrl) console.warn("[krikbuzz] WARNING: DATABASE_URL is not set. Data lives in memory and is lost on restart.");
  const db = await createDb(config.databaseUrl);
  await migrate(db);
  await ensureDemoMatch(db, config.ballIntervalMs);
  await db.query(`UPDATE matches SET sim_interval_ms = $2, sim_running = $3 WHERE id = $1`, [DEMO_ID, config.ballIntervalMs, config.simAutostart]);
  await seedUsers(db, config.admin, config.fan);

  const infra = await createInfra(config.redisUrl, config.instanceId);
  const ai = new Ai(llmOverride ?? createLlm(config));
  const hub = new Hub({
    bus: infra.bus,
    instanceId: config.instanceId,
    matchIds: [DEMO_ID],
    loadSince: (m, since) => ballsSince(db, m, since),
    loadRecent: (m, n) => lastBalls(db, m, n),
    heartbeatMs,
    ringSize,
  });
  await hub.init();
  const push = await createPush(db);
  const sim = new Simulator({ db, bus: infra.bus, ai, hub, matchId: DEMO_ID, onWicket: (b) => void push.wicket(b).catch(() => {}) });
  await sim.init();

  const ctx: Ctx = { config, db, infra, hub, ai, sim, states: new MatchStates(db) };
  const auth = authMiddleware(config.jwtSecret);
  const Sub = z.object({ endpoint: z.url(), keys: z.record(z.string(), z.string()) });
  const app = createApp(ctx, (a) => {
    a.get("/api/push/key", (_req, res) => {
      res.json({ publicKey: push.publicKey });
    });
    a.post("/api/push/subscribe", express.json({ limit: "8kb" }), auth.optional, async (req, res) => {
      await push.subscribe(parse(Sub, req.body), res.locals.user?.id ?? null);
      res.status(201).json({ ok: true });
    });
  });

  const server = http.createServer(app);
  hub.attach(server);
  await new Promise<void>((resolve) => server.listen(config.port, resolve));
  const port = (server.address() as AddressInfo).port;

  infra.lock.start((leader) => {
    console.log(`[sim] instance ${config.instanceId} ${leader ? "is now the simulator leader" : "is a follower"}`);
    sim.setLeader(leader).catch((e) => console.error("[sim] failed to start", e));
  });

  // Free Render services sleep after 15 minutes without inbound traffic, which would
  // freeze the match. Ping our own public URL (it goes through Render's proxy) every 10 minutes.
  const publicUrl = process.env.KEEPALIVE_URL ?? process.env.RENDER_EXTERNAL_URL;
  const keepAlive = publicUrl
    ? setInterval(() => void fetch(`${publicUrl}/api/health`).catch(() => {}), 10 * 60_000).unref()
    : undefined;

  console.log(`[krikbuzz] listening on :${port} (db: ${db.kind}, bus: ${infra.bus.kind}, llm: ${ai.enabled ? "on" : "templates only"})`);

  return {
    ctx,
    server,
    port,
    url: `http://127.0.0.1:${port}`,
    async stop() {
      clearInterval(keepAlive);
      sim.stop();
      await sim.idle();
      await hub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await infra.close();
      await db.close();
    },
  };
}
