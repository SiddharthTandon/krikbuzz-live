// All REST endpoints. Reads are public; every write needs a Bearer token.
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { BUCKETS } from "../../shared/predict";
import type { ChatMessage } from "../../shared/types";
import type { Ctx } from "../context";
import { authMiddleware, checkPassword, hashPassword, requireRole, signToken, toPublic, type AuthUser } from "../lib/auth";
import { HttpError, parse } from "../lib/http";
import { createPrediction, leaderboard, myPredictions } from "../live/predictions";
import { ballsSince, getMatchRow, recentResults, summarize } from "../live/store";
import type { SimAction } from "../sim/simulator";

const Signup = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(6).max(100),
  name: z.string().trim().min(1).max(40),
});
const Login = z.object({ email: z.string().trim().toLowerCase(), password: z.string().min(1).max(100) });
const Prediction = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1).max(20),
  bucket: z.enum(BUCKETS),
});
const Chat = z.object({ text: z.string().trim().min(1, "Message is empty").max(280) });
const Ask = z.object({ question: z.string().trim().min(2).max(300) });
const Simulate = z.object({
  action: z.enum(["start", "stop", "reset", "step", "speed"]).default("start"),
  intervalMs: z.coerce.number().int().min(500).max(3000).optional(),
});

export function apiRouter(ctx: Ctx) {
  const r = Router();
  const auth = authMiddleware(ctx.config.jwtSecret);
  const user = (res: Response) => res.locals.user as AuthUser;
  const ip = (req: Request) => req.ip ?? "unknown";
  const mid = (req: Request) => String(req.params.id);

  async function limit(key: string, max: number, windowMs: number, res: Response) {
    const r = await ctx.infra.limiter.hit(key, max, windowMs);
    if (!r.allowed) {
      res.setHeader("Retry-After", Math.ceil(r.retryAfterMs / 1000));
      throw new HttpError(429, "rate_limited", `Slow down. Try again in ${Math.ceil(r.retryAfterMs / 1000)}s`, { retryAfterMs: r.retryAfterMs });
    }
  }

  r.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // ---------- auth ----------

  r.post("/auth/signup", async (req, res) => {
    await limit(`signup:${ip(req)}`, 10, 60 * 60_000, res);
    const body = parse(Signup, req.body);
    const hash = await hashPassword(body.password);
    const ins = await ctx.db.query(
      `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'fan')
       ON CONFLICT (email) DO NOTHING RETURNING id, email, name, role`,
      [body.email, body.name, hash],
    );
    if (!ins.rows[0]) throw new HttpError(409, "email_taken", "An account with this email already exists");
    const u = toPublic(ins.rows[0]);
    res.status(201).json({ token: signToken(ctx.config.jwtSecret, u), user: u });
  });

  r.post("/auth/login", async (req, res) => {
    await limit(`login:${ip(req)}`, 20, 10 * 60_000, res);
    const body = parse(Login, req.body);
    const { rows } = await ctx.db.query(`SELECT id, email, name, role, password_hash FROM users WHERE email = $1`, [body.email]);
    if (!rows[0] || !(await checkPassword(body.password, rows[0].password_hash))) {
      throw new HttpError(401, "invalid_credentials", "Wrong email or password");
    }
    const u = toPublic(rows[0]);
    res.json({ token: signToken(ctx.config.jwtSecret, u), user: u });
  });

  r.get("/me", auth.required, async (_req, res) => {
    const { rows } = await ctx.db.query(`SELECT id, email, name, role FROM users WHERE id = $1`, [user(res).id]);
    if (!rows[0]) throw new HttpError(401, "invalid_token", "Account not found");
    res.json({ user: toPublic(rows[0]) });
  });

  // ---------- matches and balls ----------

  r.get("/matches", async (_req, res) => {
    const { rows } = await ctx.db.query(`SELECT * FROM matches ORDER BY id`);
    res.json({ matches: rows.map((m) => summarize(m, ctx.hub.viewers(m.id))) });
  });

  r.get("/matches/:id", async (req, res) => {
    const m = await getMatchRow(ctx.db, mid(req));
    res.json({ match: summarize(m, ctx.hub.viewers(m.id)) });
  });

  r.get("/matches/:id/balls", async (req, res) => {
    await getMatchRow(ctx.db, mid(req));
    const since = req.query.since === undefined ? 0 : Number(req.query.since);
    if (!Number.isInteger(since) || since < 0) throw new HttpError(400, "invalid_input", "since must be a non-negative integer");
    const lim = Math.min(Number(req.query.limit ?? 5000) || 5000, 5000);
    res.json({ balls: await ballsSince(ctx.db, mid(req), since, lim) });
  });

  r.get("/matches/:id/scorecard", async (req, res) => {
    const { state, row } = await ctx.states.get(mid(req));
    res.json({ lastSeq: row.last_seq, cycle: state.cycle, result: state.result, innings: state.innings });
  });

  r.get("/matches/:id/results", async (req, res) => {
    const m = await getMatchRow(ctx.db, mid(req));
    res.json({ results: await recentResults(ctx.db, m.id, m.cycle) });
  });

  r.get("/matches/:id/summaries", async (req, res) => {
    const { rows } = await ctx.db.query(`SELECT data FROM innings_summaries WHERE match_id = $1 ORDER BY cycle DESC, innings DESC LIMIT 4`, [mid(req)]);
    res.json({ summaries: rows.map((x) => x.data) });
  });

  // ---------- predictions ----------

  r.post("/matches/:id/predictions", auth.required, async (req, res) => {
    const body = parse(Prediction, req.body);
    const p = await createPrediction(ctx.db, mid(req), user(res).id, body);
    res.status(201).json({ prediction: p });
  });

  r.get("/matches/:id/predictions/me", auth.required, async (req, res) => {
    res.json({ predictions: await myPredictions(ctx.db, mid(req), user(res).id) });
  });

  r.get("/matches/:id/leaderboard", auth.optional, async (req, res) => {
    await getMatchRow(ctx.db, mid(req));
    const u = res.locals.user as AuthUser | null;
    const { top, me } = await leaderboard(ctx.db, mid(req), 20, u?.id);
    res.json({ leaderboard: top, me });
  });

  // ---------- chat ----------

  r.get("/matches/:id/chat", async (req, res) => {
    const before = req.query.before === undefined ? 2_147_483_647 : Number(req.query.before);
    if (!Number.isInteger(before)) throw new HttpError(400, "invalid_input", "before must be a message id");
    const { rows } = await ctx.db.query(
      `SELECT c.id, c.match_id, c.user_id, u.name, c.text, c.created_at FROM chat_messages c JOIN users u ON u.id = c.user_id
       WHERE c.match_id = $1 AND c.id < $2 ORDER BY c.id DESC LIMIT 40`,
      [mid(req), before],
    );
    const messages: ChatMessage[] = rows.reverse().map((m) => ({ id: m.id, matchId: m.match_id, userId: m.user_id, name: m.name, text: m.text, ts: new Date(m.created_at).getTime() }));
    res.json({ messages });
  });

  r.post("/matches/:id/chat", auth.required, async (req, res) => {
    const u = user(res);
    await getMatchRow(ctx.db, mid(req));
    await limit(`chat:${u.id}`, 5, 10_000, res); // 5 messages per 10 s, blocked attempts count too
    const { text } = parse(Chat, req.body);
    const verdict = await ctx.ai.moderate(text);
    if (!verdict.allowed) throw new HttpError(422, "message_blocked", "This message breaks the chat rules and was not posted", { reason: verdict.reason });
    const { rows } = await ctx.db.query(`INSERT INTO chat_messages (match_id, user_id, text) VALUES ($1, $2, $3) RETURNING id, created_at`, [mid(req), u.id, text]);
    const message: ChatMessage = { id: rows[0].id, matchId: mid(req), userId: u.id, name: u.name, text, ts: new Date(rows[0].created_at).getTime() };
    await ctx.infra.bus.publish(`match:${mid(req)}`, JSON.stringify({ type: "chat", ...message }));
    res.status(201).json({ message });
  });

  // ---------- ask the match ----------

  r.post("/matches/:id/ask", auth.optional, async (req, res) => {
    const u = res.locals.user as AuthUser | null;
    await limit(`ask:${u?.id ?? ip(req)}`, 12, 60_000, res);
    const { question } = parse(Ask, req.body);
    const { row, state, balls } = await ctx.states.get(mid(req));
    const previous = await recentResults(ctx.db, row.id, row.cycle);
    res.json(await ctx.ai.ask(question, state, balls, previous));
  });

  // ---------- admin ----------

  r.post("/matches/:id/simulate", auth.required, requireRole(ctx.db, "admin"), async (req, res) => {
    const body = parse(Simulate, req.body ?? {});
    const id = mid(req);
    await getMatchRow(ctx.db, id);
    if (body.action === "speed" && !body.intervalMs) throw new HttpError(400, "invalid_input", "intervalMs is required for speed");
    if (body.action === "start" || body.action === "stop") await ctx.db.query(`UPDATE matches SET sim_running = $2 WHERE id = $1`, [id, body.action === "start"]);
    if (body.action === "speed") await ctx.db.query(`UPDATE matches SET sim_interval_ms = $2 WHERE id = $1`, [id, body.intervalMs]);
    await ctx.infra.bus.publish("ctl", JSON.stringify({ matchId: id, action: body.action as SimAction, intervalMs: body.intervalMs }));
    const m = await getMatchRow(ctx.db, id);
    res.json({ ok: true, action: body.action, match: summarize(m, ctx.hub.viewers(id)) });
  });

  r.use((_req, _res) => {
    throw new HttpError(404, "not_found", "No such endpoint");
  });
  return r;
}
