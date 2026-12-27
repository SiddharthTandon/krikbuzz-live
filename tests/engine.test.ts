import { describe, expect, it } from "vitest";
import { apply, currentInnings, generate, newMatch, replay, type BallCore, type MatchState } from "../shared/cricket";
import { oversText, runRate } from "../shared/format";
import { bucketOf, pointsFor, windowOf } from "../shared/predict";

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function playMatch(seed: number, cycle = 1): { s: MatchState; balls: BallCore[] } {
  const r = rng(seed);
  const s = newMatch(cycle);
  const balls: BallCore[] = [];
  while (!s.result && balls.length < 400) balls.push(apply(s, generate(s, r)));
  return { s, balls };
}

describe("cricket engine", () => {
  it("plays complete matches that respect the laws we model", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const { s, balls } = playMatch(seed);
      expect(s.result).toBeTruthy();
      for (const inn of s.innings) {
        expect(inn.balls).toBeLessThanOrEqual(120);
        expect(inn.wkts).toBeLessThanOrEqual(10);
        const sumBat = inn.batters.reduce((n, b) => n + b.runs, 0);
        const extras = inn.extras.wd + inn.extras.nb + inn.extras.lb + inn.extras.b;
        expect(sumBat + extras).toBe(inn.runs);
        for (const b of inn.bowlers) expect(b.balls).toBeLessThanOrEqual(24); // max 4 overs
        for (let i = 1; i < inn.overs.length; i++) expect(inn.overs[i].bowler).not.toBe(inn.overs[i - 1].bowler);
        expect(inn.bowlers.reduce((n, b) => n + b.wkts, 0)).toBeLessThanOrEqual(inn.wkts);
      }
      // Every completed over has exactly six legal balls.
      const byOver = new Map<string, BallCore[]>();
      for (const b of balls) byOver.set(`${b.innings}-${b.over}`, [...(byOver.get(`${b.innings}-${b.over}`) ?? []), b]);
      for (const list of byOver.values()) {
        const legal = list.filter((b) => b.legal).length;
        if (list.some((b) => b.overComplete)) expect(legal).toBe(6);
        else expect(legal).toBeLessThanOrEqual(6);
      }
    }
  });

  it("counts overs from legal balls only (wides and no-balls don't count)", () => {
    const s = newMatch(1);
    apply(s, { bowler: "R. Shetty", runs: 0, extra: { kind: "wd", runs: 1 }, wicket: null });
    apply(s, { bowler: "R. Shetty", runs: 4, extra: { kind: "nb", runs: 1 }, wicket: null });
    const b = apply(s, { bowler: "R. Shetty", runs: 1, extra: null, wicket: null });
    const inn = currentInnings(s);
    expect(inn.runs).toBe(1 + 5 + 1);
    expect(inn.balls).toBe(1);
    expect(oversText(inn.balls)).toBe("0.1");
    expect(b.label).toBe("0.1");
    expect(runRate(inn.runs, inn.balls)).toBe(42);
  });

  it("replaying stored balls rebuilds exactly the same state", () => {
    for (const seed of [7, 42, 99]) {
      const { s, balls } = playMatch(seed, 3);
      expect(replay(3, balls)).toEqual(s);
    }
  });

  it("starts the chase with target = first innings + 1 and decides the result", () => {
    const { s } = playMatch(5);
    const [first, second] = s.innings;
    expect(second.target).toBe(first.runs + 1);
    if (second.runs >= second.target!) expect(s.result).toMatch(/won by \d+ wickets?/);
    else expect(s.result).toMatch(/won by \d+ runs?|tied/);
  });
});

describe("prediction rules", () => {
  it("buckets runs and scores 10 / 3 / 0", () => {
    expect(bucketOf(0)).toBe("0-5");
    expect(bucketOf(5)).toBe("0-5");
    expect(bucketOf(6)).toBe("6-10");
    expect(bucketOf(10)).toBe("6-10");
    expect(bucketOf(11)).toBe("11+");
    expect(pointsFor("6-10", 8)).toBe(10);
    expect(pointsFor("0-5", 8)).toBe(3);
    expect(pointsFor("11+", 8)).toBe(3);
    expect(pointsFor("0-5", 14)).toBe(0);
    expect(pointsFor("11+", 2)).toBe(0);
  });

  it("opens only the over after the latest delivery", () => {
    const s = newMatch(1);
    expect(windowOf(s)).toEqual({ cycle: 1, innings: 1, over: 1 });
    apply(s, { bowler: "R. Shetty", runs: 1, extra: null, wicket: null });
    expect(windowOf(s)).toEqual({ cycle: 1, innings: 1, over: 2 }); // over 1 is now locked
  });
});
