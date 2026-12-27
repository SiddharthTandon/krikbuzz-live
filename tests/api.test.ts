// Contract tests: the exact endpoints and shapes the evaluators use.
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pointsFor } from "../shared/predict";
import { ADMIN, boot, bowl, FAN, tokenFor, type App } from "./helpers";

let app: App;
let fan: string;
let admin: string;
beforeAll(async () => {
  app = await boot();
  fan = await tokenFor(app, FAN.email, FAN.password);
  admin = await tokenFor(app, ADMIN.email, ADMIN.password);
});
afterAll(() => app.stop());

describe("health and auth (M1)", () => {
  it("GET /api/health", async () => {
    const r = await request(app.server).get("/api/health");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ status: "ok" });
  });

  it("signs up a fan and logs in with a Bearer token", async () => {
    const s = await request(app.server).post("/api/auth/signup").send({ email: "Riya@Example.com", password: "secret12", name: "Riya" });
    expect(s.status).toBe(201);
    expect(s.body.token).toEqual(expect.any(String));
    expect(s.body.user).toMatchObject({ email: "riya@example.com", name: "Riya", role: "fan" });
    expect(s.body.user.password_hash).toBeUndefined();

    const l = await request(app.server).post("/api/auth/login").send({ email: "riya@example.com", password: "secret12" });
    expect(l.status).toBe(200);
    const me = await request(app.server).get("/api/me").set("Authorization", `Bearer ${l.body.token}`);
    expect(me.body.user.role).toBe("fan");
  });

  it("rejects duplicates, bad input and wrong passwords", async () => {
    expect((await request(app.server).post("/api/auth/signup").send({ email: "riya@example.com", password: "secret12", name: "R" })).status).toBe(409);
    expect((await request(app.server).post("/api/auth/signup").send({ email: "not-an-email", password: "x", name: "" })).status).toBe(400);
    expect((await request(app.server).post("/api/auth/login").send({ email: "riya@example.com", password: "nope" })).status).toBe(401);
  });

  it("cannot sign up as admin", async () => {
    const r = await request(app.server).post("/api/auth/signup").send({ email: "sneaky@example.com", password: "secret12", name: "S", role: "admin" });
    expect(r.body.user.role).toBe("fan");
  });

  it("enforces the admin role on /simulate", async () => {
    expect((await request(app.server).post("/api/matches/demo/simulate")).status).toBe(401);
    expect((await request(app.server).post("/api/matches/demo/simulate").set("Authorization", `Bearer ${fan}`)).status).toBe(403);
    const before = (await request(app.server).get("/api/matches")).body.matches[0].lastSeq;
    const r = await request(app.server).post("/api/matches/demo/simulate").set("Authorization", `Bearer ${admin}`).send({ action: "step" });
    expect(r.status).toBe(200);
    await new Promise((res) => setTimeout(res, 200));
    await app.ctx.sim.idle();
    const after = (await request(app.server).get("/api/matches")).body.matches[0].lastSeq;
    expect(after).toBe(before + 1);
  });
});

describe("matches and balls (M2)", () => {
  it("lists the demo match", async () => {
    const r = await request(app.server).get("/api/matches");
    expect(r.status).toBe(200);
    expect(r.body.matches.map((m: { id: string }) => m.id)).toContain("demo");
  });

  it("returns every ball after since, in seq order, with type ball", async () => {
    await bowl(app, 15);
    const all = (await request(app.server).get("/api/matches/demo/balls?since=0")).body.balls;
    expect(all.length).toBeGreaterThanOrEqual(15);
    all.forEach((b: { seq: number; type: string }, i: number) => {
      expect(b.type).toBe("ball");
      expect(b.seq).toBe(i + 1);
    });
    const since = (await request(app.server).get("/api/matches/demo/balls?since=10")).body.balls;
    expect(since[0].seq).toBe(11);
    expect(since.length).toBe(all.length - 10);
    expect((await request(app.server).get("/api/matches/demo/balls?since=-1")).status).toBe(400);
    expect((await request(app.server).get("/api/matches/nope/balls")).status).toBe(404);
  });

  it("stores a score snapshot on every ball that matches the scorecard", async () => {
    const balls = (await request(app.server).get("/api/matches/demo/balls?since=0")).body.balls;
    const last = balls[balls.length - 1];
    const card = (await request(app.server).get("/api/matches/demo/scorecard")).body;
    const inn = card.innings[last.innings - 1];
    expect(inn.runs).toBe(last.score.runs);
    expect(inn.wkts).toBe(last.score.wkts);
    expect(inn.balls).toBe(last.score.balls);
    expect(inn.balls).toBe(balls.filter((b: { legal: boolean; innings: number }) => b.legal && b.innings === last.innings).length);
  });
});

describe("predictions (M4)", () => {
  it("accepts one pick for the open over, locks it when the over starts, and scores it", async () => {
    const card = (await request(app.server).get("/api/matches/demo/scorecard")).body;
    const inn = card.innings[card.innings.length - 1];
    // finish the current over so the next one is cleanly open
    while ((await app.ctx.states.get("demo")).state.innings.at(-1)!.bowler !== null) await bowl(app, 1);
    const st = (await app.ctx.states.get("demo")).state;
    const cur = st.innings.at(-1)!;
    const open = { innings: cur.number, over: cur.over + 1 };
    expect(inn).toBeTruthy();

    const auth = { Authorization: `Bearer ${fan}` };
    const ok = await request(app.server).post("/api/matches/demo/predictions").set(auth).send({ ...open, bucket: "6-10" });
    expect(ok.status).toBe(201);
    const dup = await request(app.server).post("/api/matches/demo/predictions").set(auth).send({ ...open, bucket: "0-5" });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe("already_predicted");
    expect((await request(app.server).post("/api/matches/demo/predictions").send({ ...open, bucket: "0-5" })).status).toBe(401);
    expect((await request(app.server).post("/api/matches/demo/predictions").set(auth).send({ ...open, bucket: "7-9" })).status).toBe(400);

    // first ball of that over: it locks
    await bowl(app, 1);
    const late = await request(app.server).post("/api/matches/demo/predictions").set({ Authorization: `Bearer ${admin}` }).send({ ...open, bucket: "0-5" });
    expect(late.status).toBe(409);
    expect(late.body.error).toBe("prediction_locked");
    const ahead = await request(app.server).post("/api/matches/demo/predictions").set(auth).send({ innings: open.innings, over: open.over + 2, bucket: "0-5" });
    expect(ahead.status).toBe(409);

    // bowl until that over is scored
    let settled: number | null = null;
    for (let i = 0; i < 12 && settled === null; i++) {
      const [b] = await bowl(app, 1);
      if (b.overSummary && b.overSummary.over === open.over) settled = b.overSummary.runs;
    }
    expect(settled).not.toBeNull();
    const mine = (await request(app.server).get("/api/matches/demo/predictions/me").set(auth)).body.predictions;
    const p = mine.find((x: { over: number; innings: number }) => x.over === open.over && x.innings === open.innings);
    expect(p.actualRuns).toBe(settled);
    expect(p.points).toBe(pointsFor("6-10", settled!));

    const lb = await request(app.server).get("/api/matches/demo/leaderboard").set(auth);
    expect(lb.status).toBe(200);
    expect(lb.body.leaderboard[0]).toMatchObject({ name: "Demo Fan", points: p.points, rank: 1 });
    expect(lb.body.me.points).toBe(p.points);
  });
});

describe("chat (M5)", () => {
  it("allows 5 messages per 10 seconds, then 429", async () => {
    const t = await tokenFor(app, "riya@example.com", "secret12");
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await request(app.server).post("/api/matches/demo/chat").set("Authorization", `Bearer ${t}`).send({ text: `msg ${i}` })).status);
    expect(codes).toEqual([201, 201, 201, 201, 201, 429]);
  });

  it("blocks abuse with 422 and never stores it", async () => {
    const r = await request(app.server).post("/api/matches/demo/chat").set("Authorization", `Bearer ${admin}`).send({ text: "you are an IDIOT" });
    expect(r.status).toBe(422);
    const r2 = await request(app.server).post("/api/matches/demo/chat").set("Authorization", `Bearer ${admin}`).send({ text: "f*ck off, l0ser" });
    expect(r2.status).toBe(422);
    const hist = (await request(app.server).get("/api/matches/demo/chat")).body.messages;
    expect(hist.some((m: { text: string }) => /idiot|l0ser/i.test(m.text))).toBe(false);
  });

  it("needs a login and rejects empty messages", async () => {
    expect((await request(app.server).post("/api/matches/demo/chat").send({ text: "hi" })).status).toBe(401);
    expect((await request(app.server).post("/api/matches/demo/chat").set("Authorization", `Bearer ${admin}`).send({ text: "   " })).status).toBe(400);
  });
});

describe("ask the match (M6b)", () => {
  it("answers from the stored data", async () => {
    const r = await request(app.server).post("/api/matches/demo/ask").send({ question: "Who is the top scorer?" });
    expect(r.status).toBe(200);
    const card = (await request(app.server).get("/api/matches/demo/scorecard")).body;
    const top = card.innings.flatMap((i: { batters: { name: string; runs: number; balls: number }[] }) => i.batters).sort((a: any, b: any) => b.runs - a.runs || a.balls - b.balls)[0];
    expect(r.body.answer).toContain(top.name);
    expect(r.body.answer).toContain(String(top.runs));
  });

  it("refuses what the data cannot answer", async () => {
    const r = await request(app.server).post("/api/matches/demo/ask").send({ question: "Who will win the next World Cup?" });
    expect(r.status).toBe(200);
    expect(r.body.answerable).toBe(false);
    expect(r.body.answer).toMatch(/only answer from this match/);
  });
});

describe("stale tokens", () => {
  it("returns 401, not 500, for a valid token whose user no longer exists", async () => {
    const { signToken } = await import("../server/lib/auth");
    const ghost = signToken("test-secret", { id: "00000000-0000-4000-8000-000000000000", email: "x@y.z", name: "Ghost", role: "fan" });
    const r = await request(app.server).post("/api/matches/demo/chat").set("Authorization", `Bearer ${ghost}`).send({ text: "hello" });
    expect(r.status).toBe(401);
  });
});
