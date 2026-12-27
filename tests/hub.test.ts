// The Cricbuzz-style additions: results archive, points table, key moments, partnerships,
// the highlights filter and Ask about earlier loops. Each is checked against the raw balls.
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apply, generate, newMatch, type MatchState } from "../shared/cricket";
import type { Ball, LoopResult } from "../shared/types";
import { directAnswer } from "../server/ai/facts";
import { feed, keyMoments, maxBallsLeft, partnerships, standings } from "../client/src/lib/derive";
import { boot, bowl, FAN, tokenFor, type App } from "./helpers";

function fullMatch(seed0: number): { s: MatchState; balls: Ball[] } {
  let seed = seed0;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const s = newMatch(1);
  const balls: Ball[] = [];
  while (!s.result) balls.push({ ...apply(s, generate(s, r)), seq: balls.length + 1, matchId: "demo", ts: 1_000 * (balls.length + 1), commentary: null });
  return { s, balls };
}

describe("key moments", () => {
  it("has every wicket, every fifty and one result, newest first", () => {
    for (const seed of [3, 11, 29, 47]) {
      const { s, balls } = fullMatch(seed);
      const m = keyMoments(balls);
      expect(m.filter((x) => x.kind === "wicket").length).toBe(balls.filter((b) => b.wicket).length);
      expect(m.filter((x) => x.kind === "result")).toHaveLength(1);
      expect(m[0].kind).toBe("result");
      expect(m[0].title).toBe(s.result);
      const fifties = s.innings.flatMap((i) => i.batters).filter((b) => b.runs >= 50);
      for (const b of fifties) expect(m.some((x) => x.title === `Fifty for ${b.name}`)).toBe(true);
      expect(m.filter((x) => x.kind === "milestone" && x.title.startsWith("Fifty")).length).toBe(fifties.length);
      const bigOvers = s.innings.flatMap((i) => i.overs).filter((o) => o.runs >= 15).length;
      expect(m.filter((x) => x.kind === "big-over").length).toBe(bigOvers);
      for (let i = 1; i < m.length; i++) expect(m[i - 1].seq).toBeGreaterThanOrEqual(m[i].seq);
    }
  });
});

describe("partnerships", () => {
  it("add up to the innings total, balls and wickets", () => {
    for (const seed of [3, 11, 29, 47]) {
      const { s, balls } = fullMatch(seed);
      for (const inn of s.innings) {
        const p = partnerships(balls, inn.number, inn.done);
        expect(p.reduce((n, x) => n + x.runs, 0)).toBe(inn.runs);
        expect(p.reduce((n, x) => n + x.balls, 0)).toBe(inn.balls);
        expect(p.filter((x) => !x.unbroken)).toHaveLength(inn.wkts);
        inn.fow.forEach((f, k) => expect(p[k].batters).toContain(f.player));
        if (inn.wkts > 0) expect(p[inn.wkts - 1].runs).toBe(inn.fow[inn.wkts - 1].runs - (inn.fow[inn.wkts - 2]?.runs ?? 0));
      }
    }
  });
});

describe("highlights filter", () => {
  it("keeps only the kind asked for, from the whole loop", () => {
    const { balls } = fullMatch(11);
    const wk = feed(balls, 48, "wickets").filter((i) => i.kind === "ball");
    expect(wk.length).toBe(balls.filter((b) => b.wicket).length);
    const fours = feed(balls, 48, "boundaries").filter((i) => i.kind === "ball");
    expect(fours.every((i) => i.ball.runs === 4 || i.ball.runs === 6)).toBe(true);
    expect(feed(balls, 48, "overs").filter((i) => i.kind === "over").length).toBe(balls.filter((b) => b.overSummary).length);
    expect(feed(balls, 48, "all").filter((i) => i.kind === "ball")).toHaveLength(48);
  });
});

describe("points table", () => {
  const r = (cycle: number, winner: LoopResult["winner"], a: [number, number, number], b: [number, number, number]): LoopResult => ({
    cycle,
    result: "",
    winner,
    startedAt: 0,
    endedAt: 0,
    innings: [
      { team: "CHN", runs: a[0], wkts: a[1], balls: a[2], overs: "" },
      { team: "MUM", runs: b[0], wkts: b[1], balls: b[2], overs: "" },
    ],
    topBatter: null,
    bestBowler: null,
  });

  it("gives 2 for a win, 1 for a tie, and NRR with all-out as 20 overs", () => {
    const rows = standings([r(1, "CHN", [180, 5, 120], [150, 10, 100]), r(2, null, [160, 8, 120], [160, 9, 120])]);
    const chn = rows.find((x) => x.team === "CHN")!;
    const mum = rows.find((x) => x.team === "MUM")!;
    expect(rows[0].team).toBe("CHN");
    expect([chn.played, chn.won, chn.lost, chn.tied, chn.points]).toEqual([2, 1, 0, 1, 3]);
    expect([mum.played, mum.won, mum.lost, mum.tied, mum.points]).toEqual([2, 0, 1, 1, 1]);
    // CHN: 340 off 40 overs, conceded 310 off 40 (MUM bowled out in 16.4 counts as 20).
    expect(chn.nrr).toBeCloseTo(340 / 40 - 310 / 40, 6);
    expect(mum.nrr).toBeCloseTo(-chn.nrr, 6);
    expect(standings([])).toEqual([]);
  });
});

describe("ask about earlier loops", () => {
  it("answers from the stored results and says so when there are none", () => {
    const { s } = fullMatch(3);
    const prev: LoopResult = {
      cycle: 4,
      result: "Mumbai Monsoons won by 12 runs",
      winner: "MUM",
      startedAt: 0,
      endedAt: 0,
      innings: [
        { team: "MUM", runs: 171, wkts: 6, balls: 120, overs: "20" },
        { team: "CHN", runs: 159, wkts: 9, balls: 120, overs: "20" },
      ],
      topBatter: { name: "K. Joshi", team: "MUM", runs: 64, balls: 41 },
      bestBowler: { name: "I. Khan", team: "CHN", wkts: 3, runs: 28, overs: "4" },
    };
    const a = directAnswer("who won the last match?", s, [], [prev])!;
    expect(a).toContain("Mumbai Monsoons won by 12 runs");
    expect(a).toContain("K. Joshi (MUM) 64 off 41");
    expect(a).toContain("I. Khan (CHN) 3 for 28");
    expect(directAnswer("show me recent results", s, [], [prev])).toContain("loop 4");
    expect(directAnswer("who won the previous game?", s, [], [])).toMatch(/first loop/);
    expect(directAnswer("who won yesterday's match?", s, [], [prev])).toBeNull();
  });
});

describe("GET /matches/:id/results", () => {
  let app: App;
  beforeAll(async () => {
    app = await boot();
  });
  afterAll(async () => {
    await app.stop();
  });

  it("lists each finished loop, rebuilt from its balls, and Ask uses it", async () => {
    expect((await request(app.server).get("/api/matches/demo/results")).body).toEqual({ results: [] });
    let guard = 0;
    while (!(await app.ctx.states.get("demo")).state.result && guard++ < 400) await bowl(app, 1);
    const finished = (await app.ctx.states.get("demo")).state;
    expect(finished.result).toBeTruthy();
    expect(maxBallsLeft(finished)).toBe(0);
    await bowl(app, 1); // first ball of loop 2

    const r = await request(app.server).get("/api/matches/demo/results");
    expect(r.status).toBe(200);
    expect(r.body.results).toHaveLength(1);
    const [res] = r.body.results as LoopResult[];
    expect(res.cycle).toBe(1);
    expect(res.result).toBe(finished.result);
    expect(res.winner).toBe(finished.winner);
    expect(res.innings.map((i) => [i.team, i.runs, i.wkts, i.balls])).toEqual(finished.innings.map((i) => [i.batting, i.runs, i.wkts, i.balls]));
    const top = finished.innings.flatMap((i) => i.batters).sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
    expect(res.topBatter?.runs).toBe(top.runs);

    const ask = await request(app.server)
      .post("/api/matches/demo/ask")
      .set("Authorization", `Bearer ${await tokenFor(app, FAN.email, FAN.password)}`)
      .send({ question: "Who won the last match?" });
    expect(ask.status).toBe(200);
    expect(ask.body.answer).toContain(finished.result!);
    expect((await request(app.server).get("/api/matches/nope/results")).status).toBe(404);
  }, 120_000);
});
