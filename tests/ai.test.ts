// M6 guardrails: commentary from ball facts only, grounded answers, number checks, moderation.
import { describe, expect, it, vi } from "vitest";
import { apply, generate, newMatch, type BallCore, type MatchState } from "../shared/cricket";
import type { Ball } from "../shared/types";
import { Ai, blocklisted, REFUSAL } from "../server/ai/ai";
import { directAnswer } from "../server/ai/facts";
import type { Llm } from "../server/ai/llm";
import { createLlm, unknownNumbers, numbersIn } from "../server/ai/llm";

function fakeLlm(replies: (string | null)[]): Llm & { calls: number } {
  const llm = {
    calls: 0,
    enabled: () => true,
    async complete() {
      llm.calls += 1;
      return replies.shift() ?? null;
    },
  };
  return llm;
}

function played(n: number): { s: MatchState; last: Ball } {
  let seed = 11;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const s = newMatch(1);
  let last!: Ball;
  for (let i = 0; i < n; i++) last = { ...apply(s, generate(s, r)), seq: i + 1, matchId: "demo", ts: Date.now(), commentary: null };
  return { s, last };
}

describe("ask the match", () => {
  it("answers common questions straight from the data", () => {
    const { s } = played(60);
    const top = s.innings[0].batters.slice().sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
    expect(directAnswer("who is the top scorer?", s)).toContain(`${top.name} (CHN) is the top scorer with ${top.runs}`);
    expect(directAnswer("how many extras?", s)).toMatch(/^Extras:/);
    expect(directAnswer("what's the score", s)).toContain(`${s.innings[0].runs}/${s.innings[0].wkts}`);
    expect(directAnswer("tell me a joke", s)).toBeNull();
  });

  it("answers everyday questions without the AI (teams, players, overs, squads)", () => {
    const { s } = played(40); // first innings, CHN batting
    const inn = s.innings[0];
    expect(directAnswer("what are the teams playing ?", s)).toMatch(/^It's Chennai Cyclones \(CHN\) vs Mumbai Monsoons \(MUM\), a 20-over demo match\. Chennai Cyclones are batting first\. Right now: Chennai Cyclones \d+\/\d+/);
    expect(directAnswer("Which teams are playing?", s)).toContain("vs Mumbai Monsoons");

    const raman = inn.batters.find((b) => b.name === "K. Raman")!;
    expect(directAnswer("how is Raman doing?", s)).toContain(`K. Raman (CHN) ${raman.out ? "made" : "has"} ${raman.runs} off`);
    expect(directAnswer("What's Naik's economy?", s)).toMatch(/^M\. Naik \(MUM\) (took|hasn't)/);
    expect(directAnswer("how many runs has Ali scored", s)).toBe("F. Ali (CHN) hasn't batted or bowled yet in this loop of the match.");
    expect(directAnswer("who is the wicketkeeper for mumbai", s)).toBe("Mumbai Monsoons' wicketkeeper is K. Joshi.");
    expect(directAnswer("show me the squads", s)).toContain("V. Srinivasan (wk)");

    expect(directAnswer("who batted first?", s)).toBe("Chennai Cyclones are batting first and Mumbai Monsoons will chase.");
    expect(directAnswer("who won the toss?", s)).toMatch(/^The data doesn't record the toss\./);
    expect(directAnswer("who is winning?", s)).toContain("no target yet");
    expect(directAnswer("what format is this match?", s)).toMatch(/^It's a T20/);
    expect(directAnswer("how many overs are left?", s)).toContain(`left in Chennai Cyclones' innings`);
    expect(directAnswer("how many wickets have fallen", s)).toContain(`${inn.runs}/${inn.wkts}`);

    const o3 = inn.overs.find((o) => o.over === 3)!;
    expect(directAnswer("how many runs came in over 3?", s)).toBe(`Over 3 of Chennai Cyclones' innings went for ${o3.runs} run${o3.runs === 1 ? "" : "s"} and ${o3.wkts} wicket${o3.wkts === 1 ? "" : "s"}, bowled by ${o3.bowler}.`);
    expect(directAnswer("what happened in the 3rd over", s)).toContain("Over 3 of");
    expect(directAnswer("how many runs in over 19", s)).toBe("Over 19 hasn't been bowled yet in Chennai Cyclones' innings.");
    expect(directAnswer("how did the last over go?", s)).toMatch(/^The last completed over \(over \d+ of Chennai Cyclones' innings\)/);
  });

  it("still refuses what the data doesn't hold", () => {
    const { s } = played(40);
    for (const q of ["who is the captain?", "Who will win the next World Cup?", "tell me a joke", "how is the pitch?", "who won yesterday's match?", "Raman career stats", "who won the next match?", "What was the score in the 2011 World Cup final?", "IPL 2024 top scorer"]) {
      expect(directAnswer(q, s)).toBeNull();
    }
  });

  it("answers the questions it used to get wrong, checked against the raw data", () => {
    let seed = 11;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const s = newMatch(1);
    const balls: BallCore[] = [];
    while (s.innings[0].balls < 46) balls.push(apply(s, generate(s, r)));
    const inn = s.innings[0];
    const ask = (q: string) => directAnswer(q, s, balls);

    // highest partnership comes from the fall of wickets, not the current stand
    const stands = inn.fow.map((f, k) => f.runs - (k ? inn.fow[k - 1].runs : 0)).concat(inn.runs - (inn.fow.at(-1)?.runs ?? 0));
    expect(ask("highest partnership")).toContain(`The highest partnership is ${Math.max(...stands)} for the`);
    // powerplay is overs 1-6 only
    const pp = inn.overs.filter((o) => o.over <= 6);
    expect(ask("powerplay score")).toBe(`Chennai Cyclones scored ${pp.reduce((n, o) => n + o.runs, 0)} runs for ${pp.reduce((n, o) => n + o.wkts, 0)} wickets in the powerplay (overs 1-6).`);
    // most expensive over is an over, not a bowler
    const big = inn.overs.reduce((a, b) => (b.runs > a.runs ? b : a));
    expect(ask("most expensive over")).toContain(`over ${big.over} of Chennai Cyclones' innings, bowled by ${big.bowler}: ${big.runs} runs`);
    // ties are named in full
    const maxSix = Math.max(...inn.batters.map((b) => b.sixes));
    for (const b of inn.batters.filter((x) => x.sixes === maxSix)) expect(ask("who hit the most sixes")).toContain(b.name);
    // a team that hasn't batted is said to have not batted
    expect(ask("leading run scorer for mumbai")).toBe("Mumbai Monsoons haven't batted yet in this loop of the match.");
    expect(ask("how much has mumbai scored")).toBe("Mumbai Monsoons haven't batted yet in this loop of the match.");
    // ball-level questions use the stored balls
    const last = balls.at(-1)!;
    expect(ask("what happened on the last ball?")).toBe(`Last ball (${last.label}): ${last.text}. Chennai Cyclones ${last.score.runs}/${last.score.wkts}.`);
    expect(ask("how many dot balls")).toBe(`Dot balls faced: Chennai Cyclones ${balls.filter((b) => b.legal && b.total === 0).length}.`);
    expect(ask("who is next to bat")).toMatch(/^Next in for Chennai Cyclones: /);
    expect(ask("has anyone scored a fifty?")).toMatch(/^(Nobody has reached 50 yet|One player has|\d+ players have)/);
    // a dismissed batter "made" runs; one still in "has" them
    const out = inn.batters.find((b) => b.out)!;
    expect(ask(`how is ${out.name.split(" ").pop()} doing`)).toContain(`made ${out.runs} off`);

    // once the match is over, nobody is bowling or batting
    while (!s.result) balls.push(apply(s, generate(s, r)));
    expect(ask("who is bowling")).toBe(`Nobody is bowling: the match is over. ${s.result}.`);
    expect(ask("who is batting")).toBe(`Nobody is batting: the match is over. ${s.result}.`);
    expect(ask("is the match over?")).toBe(`Yes. ${s.result}.`);
  });

  it("describes the chase in the second innings", () => {
    let seed = 3;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const s = newMatch(1);
    while (!(s.innings.length === 2 && s.innings[1].balls >= 12)) apply(s, generate(s, r));
    const chase = s.innings[1];
    if (s.result) return; // all out inside two overs: nothing to check
    expect(directAnswer("who's ahead?", s)).toContain(`Mumbai Monsoons need ${chase.target! - chase.runs} from ${120 - chase.balls} balls`);
    expect(directAnswer("which teams are playing", s)).toContain(`chasing ${chase.target}`);
    expect(directAnswer("who batted first", s)).toBe("Chennai Cyclones batted first and Mumbai Monsoons are chasing.");
    const o18 = s.innings[0].overs.find((o) => o.over === 18);
    if (o18) expect(directAnswer("runs in over 18 for chennai", s)).toContain(`Over 18 of Chennai Cyclones' innings went for ${o18.runs}`);
  });

  it("accepts an AI answer whose numbers are all in the facts", async () => {
    const { s } = played(30);
    const runs = s.innings[0].runs;
    const ai = new Ai(fakeLlm([JSON.stringify({ answerable: true, answer: `Chennai have ${runs} runs.` })]));
    const r = await ai.ask("How is Chennai's innings going overall?", s);
    expect(r).toEqual({ answer: `Chennai have ${runs} runs.`, answerable: true, source: "ai" });
  });

  it("retries once, then refuses, when the AI invents a number", async () => {
    const { s } = played(30);
    const llm = fakeLlm([JSON.stringify({ answerable: true, answer: "They scored 987654 runs." }), JSON.stringify({ answerable: true, answer: "Still 987654." })]);
    const r = await new Ai(llm).ask("How is Chennai's innings going overall?", s);
    expect(llm.calls).toBe(2);
    expect(r.answer).toBe(REFUSAL);
    expect(r.source).toBe("refused");
  });

  it("refuses when the model says the data can't answer, or the LLM is down", async () => {
    const { s } = played(30);
    expect((await new Ai(fakeLlm([JSON.stringify({ answerable: false, answer: "" })])).ask("Who will win the World Cup?", s)).source).toBe("refused");
    expect((await new Ai(fakeLlm([null, null])).ask("Who will win the World Cup?", s)).source).toBe("refused");
  });

  it("finds numbers that are not in the facts", () => {
    const allowed = numbersIn('{"runs":141,"overs":"15.2"}');
    expect(unknownNumbers("141 in 15.2 overs", allowed)).toEqual([]);
    expect(unknownNumbers("141 at 9.25", allowed)).toEqual(["9.25"]);
  });
});

describe("commentary", () => {
  it("uses the AI line when it only uses facts from the ball", async () => {
    const { last } = played(20);
    const line = `${last.batter.split(" ").pop()} faces ${last.bowler.split(" ").pop()}, what a contest.`;
    const r = await new Ai(fakeLlm([line])).commentary(last, true);
    expect(r).toEqual({ text: line, source: "ai" });
  });

  it("falls back to a template if the AI invents a number, times out, or nobody is watching", async () => {
    const { last } = played(20);
    expect((await new Ai(fakeLlm(["That's his 99999th boundary!"])).commentary(last, true)).source).toBe("template");
    expect((await new Ai(fakeLlm([null])).commentary(last, true)).source).toBe("template");
    const llm = fakeLlm(["never used"]);
    expect((await new Ai(llm).commentary(last, false)).source).toBe("template");
    expect(llm.calls).toBe(0);
  });
});

describe("moderation", () => {
  it("blocks abuse instantly, including disguised spellings", () => {
    for (const t of ["you idiot", "IDIOOOT", "l0ser", "what a f*ck", "fuuuck this", "chutiya", "go kill yourself"]) expect(blocklisted(t)).toBe(true);
    for (const t of ["What a shot!", "Rao is batting like a dream", "Bowling was poor today", "that's a classic cover drive"]) expect(blocklisted(t)).toBe(false);
  });

  it("uses the AI verdict, and lets messages through if the AI times out", async () => {
    expect((await new Ai(fakeLlm(['{"allow": false, "reason": "harassment"}'])).moderate("I know where you live")).allowed).toBe(false);
    expect((await new Ai(fakeLlm(['{"allow": true}'])).moderate("great over")).allowed).toBe(true);
    expect((await new Ai(fakeLlm([null])).moderate("great over")).allowed).toBe(true);
  });
});

describe("LLM rate limits (free tiers)", () => {
  const cfg = { groq: { model: "x" }, gemini: { key: "test-key", model: "gemini-test" }, llmDailyBudget: 100, llmRpm: 4 };
  const reply = (status: number) =>
    new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }), { status });
  const req = { system: "s", user: "u", timeoutMs: 2000 };

  it("pauses commentary after a 429 but still serves Ask", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async () => (++calls === 1 ? reply(429) : reply(200)));
    try {
      const llm = createLlm(cfg);
      expect(await llm.complete({ ...req, priority: "low" })).toBeNull(); // the 429
      expect(await llm.complete({ ...req, priority: "low" })).toBeNull(); // paused: no request sent
      expect(calls).toBe(1);
      expect(await llm.complete(req)).toBe("ok"); // high priority still goes out
      expect(calls).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("gives commentary half the per-minute cap and stops everything at the cap", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async () => (calls++, reply(200)));
    try {
      const llm = createLlm(cfg);
      expect(await llm.complete({ ...req, priority: "low" })).toBe("ok");
      expect(await llm.complete({ ...req, priority: "low" })).toBe("ok");
      expect(await llm.complete({ ...req, priority: "low" })).toBeNull(); // 2 of 4 used: commentary waits
      expect(await llm.complete(req)).toBe("ok");
      expect(await llm.complete(req)).toBe("ok");
      expect(await llm.complete(req)).toBeNull(); // 4 of 4 used
      expect(calls).toBe(4);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
