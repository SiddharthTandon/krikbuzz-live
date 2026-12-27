// View helpers: turn the engine state and balls into what the screens show.
import { currentInnings, MAX_BALLS, surname, TEAMS, type MatchState } from "../../../shared/cricket";
import { oversText, rate, requiredRate, runRate } from "../../../shared/format";
import type { Ball, LoopResult } from "../../../shared/types";

export function scoreboard(s: MatchState) {
  const inn = currentInnings(s);
  const first = inn.number === 2 ? s.innings[0] : null;
  const need = inn.target !== null ? Math.max(0, inn.target - inn.runs) : null;
  const ballsLeft = MAX_BALLS - inn.balls;
  let line: string;
  if (s.result) line = s.result;
  else if (inn.target !== null) line = `${TEAMS[inn.batting].name} need ${need} from ${ballsLeft} ball${ballsLeft === 1 ? "" : "s"}`;
  else if (inn.balls < 6) line = `${TEAMS[inn.batting].name} ${inn.balls === 0 ? "will bat" : "batting"} first`;
  else line = `${TEAMS[inn.batting].name} batting first · projected ${Math.round(runRate(inn.runs, inn.balls) * 20)}`;
  return {
    inn,
    first,
    batting: TEAMS[inn.batting],
    bowling: TEAMS[inn.bowling],
    overs: oversText(inn.balls),
    crr: rate(runRate(inn.runs, inn.balls)),
    rrr: inn.target !== null && !s.result ? rate(requiredRate(inn.target, inn.runs, inn.balls)) : null,
    target: inn.target,
    line,
  };
}

export type ChipKind = "wicket" | "six" | "four" | "extra" | "dot" | "run";

export function chip(b: Ball): { text: string; kind: ChipKind; label: string } {
  if (b.wicket) return { text: "W", kind: "wicket", label: "wicket" };
  if (b.extra?.kind === "wd") return { text: b.extra.runs > 1 ? `${b.extra.runs}wd` : "wd", kind: "extra", label: "wide" };
  if (b.extra?.kind === "nb") return { text: b.runs ? `${b.runs}nb` : "nb", kind: "extra", label: `no ball${b.runs ? `, ${b.runs} off the bat` : ""}` };
  if (b.extra) return { text: `${b.extra.runs}${b.extra.kind}`, kind: "extra", label: `${b.extra.runs} ${b.extra.kind === "lb" ? "leg byes" : "byes"}` };
  if (b.runs === 6) return { text: "6", kind: "six", label: "six" };
  if (b.runs === 4) return { text: "4", kind: "four", label: "four" };
  if (b.runs === 0) return { text: "•", kind: "dot", label: "dot ball" };
  return { text: String(b.runs), kind: "run", label: `${b.runs} run${b.runs > 1 ? "s" : ""}` };
}

export const chipClass: Record<ChipKind, string> = {
  wicket: "bg-live text-white",
  six: "bg-six text-white",
  four: "bg-four text-white",
  extra: "bg-surface-2 text-amber ring-1 ring-amber/50",
  dot: "bg-dot text-muted",
  run: "bg-surface-2 text-ink ring-1 ring-line",
};

/** Deliveries of the over in progress (or the one that just finished). */
export function currentOver(balls: Ball[]): Ball[] {
  const last = balls[balls.length - 1];
  if (!last) return [];
  return balls.filter((b) => b.innings === last.innings && b.over === last.over && b.cycle === last.cycle);
}

export type FeedItem = { kind: "ball"; ball: Ball } | { kind: "over"; ball: Ball } | { kind: "innings"; ball: Ball };

export type FeedFilter = "all" | "wickets" | "boundaries" | "overs";

const isBoundary = (b: Ball) => (b.runs === 4 || b.runs === 6) && (!b.extra || b.extra.kind === "nb");

/**
 * Newest first, with an end-of-over row after each completed over. "all" shows the last n balls;
 * a filter searches the whole loop for wickets, boundaries or over summaries only.
 */
export function feed(balls: Ball[], n = 48, filter: FeedFilter = "all"): FeedItem[] {
  const out: FeedItem[] = [];
  const src = filter === "all" ? balls.slice(-n) : balls;
  for (const b of src) {
    const showBall = filter === "all" || (filter === "wickets" && !!b.wicket) || (filter === "boundaries" && isBoundary(b));
    if (showBall) out.push({ kind: "ball", ball: b });
    if (b.overSummary && (filter === "all" || filter === "overs")) out.push({ kind: "over", ball: b });
    if (b.inningsComplete) out.push({ kind: "innings", ball: b });
  }
  return out.reverse();
}

export const shortName = (code: keyof typeof TEAMS) => TEAMS[code].name.split(" ")[0];

// ---------- key moments, partnerships, charts ----------

export type MomentKind = "wicket" | "milestone" | "partnership" | "big-over" | "maiden" | "innings" | "result";

export interface Moment {
  seq: number;
  ts: number;
  kind: MomentKind;
  title: string;
  detail: string;
}

/** Runs the striker scored off the bat on this delivery (wides, byes and leg byes give none). */
const batRuns = (b: Ball) => (b.extra && b.extra.kind !== "nb" ? 0 : b.runs);

/**
 * The moments worth a headline, newest first: wickets, fifties and hundreds, 50 partnerships,
 * expensive overs and maidens, innings breaks and the result. Built only from the stored balls.
 */
export function keyMoments(balls: Ball[]): Moment[] {
  const out: Moment[] = [];
  const scores = new Map<string, { runs: number; balls: number }>();
  let stand = 0;
  let innings = 0;
  for (const b of balls) {
    if (b.innings !== innings) {
      innings = b.innings;
      stand = 0;
      scores.clear();
    }
    const before = stand;
    stand += b.total;
    const prevRuns = b.batterScore.runs - batRuns(b);
    scores.set(b.batter, b.batterScore);
    const team = TEAMS[b.battingTeam];
    const score = `${team.code} ${b.score.runs}/${b.score.wkts} (${oversText(b.score.balls)})`;
    for (const mark of [50, 100]) {
      if (prevRuns < mark && b.batterScore.runs >= mark) {
        out.push({ seq: b.seq, ts: b.ts, kind: "milestone", title: `${mark === 50 ? "Fifty" : "Hundred"} for ${b.batter}`, detail: `${b.batterScore.runs} off ${b.batterScore.balls} balls · ${score}` });
      }
    }
    if (before < 50 && stand >= 50 && !b.wicket) {
      out.push({ seq: b.seq, ts: b.ts, kind: "partnership", title: `50 partnership: ${surname(b.batter)} and ${surname(b.nonStriker)}`, detail: score });
    }
    if (b.wicket) {
      const out_ = scores.get(b.wicket.player);
      out.push({
        seq: b.seq,
        ts: b.ts,
        kind: "wicket",
        title: `Wicket: ${b.wicket.player}${out_ ? ` ${out_.runs} (${out_.balls})` : ""}`,
        detail: `${b.wicket.desc} · ${score}`,
      });
      stand = 0;
    }
    if (b.overSummary && b.overSummary.runs >= 15) {
      out.push({ seq: b.seq, ts: b.ts, kind: "big-over", title: `${b.overSummary.runs} off over ${b.overSummary.over}`, detail: `${b.overSummary.bowler} · ${score}` });
    } else if (b.overSummary && b.overSummary.runs === 0) {
      out.push({ seq: b.seq, ts: b.ts, kind: "maiden", title: `Maiden from ${b.overSummary.bowler}`, detail: `Over ${b.overSummary.over} · ${score}` });
    }
    if (b.matchComplete && b.result) {
      out.push({ seq: b.seq, ts: b.ts, kind: "result", title: b.result, detail: score });
    } else if (b.inningsComplete) {
      out.push({ seq: b.seq, ts: b.ts, kind: "innings", title: `Innings break: ${team.name} ${b.score.runs}/${b.score.wkts}`, detail: `${TEAMS[b.bowlingTeam].name} need ${b.score.runs + 1} to win` });
    }
  }
  return out.reverse();
}

export interface Partnership {
  wicket: number;
  batters: [string, string];
  runs: number;
  balls: number;
  unbroken: boolean;
}

/** Every partnership of one innings, from its balls: who, how many and off how many legal balls. */
export function partnerships(balls: Ball[], innings: number, inningsDone: boolean): Partnership[] {
  const out: Partnership[] = [];
  let cur: Partnership | null = null;
  for (const b of balls) {
    if (b.innings !== innings) continue;
    if (!cur) cur = { wicket: out.length + 1, batters: [b.batter, b.nonStriker], runs: 0, balls: 0, unbroken: true };
    cur.runs += b.total;
    if (b.legal) cur.balls += 1;
    if (b.wicket) {
      cur.unbroken = false;
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push({ ...cur, unbroken: !inningsDone || cur.unbroken });
  return out;
}

/** "3m ago", "1h ago". */
export function ago(ts: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
}

export interface StandingRow {
  team: keyof typeof TEAMS;
  played: number;
  won: number;
  lost: number;
  tied: number;
  points: number;
  nrr: number;
}

/**
 * A points table over the finished loops we keep: 2 for a win, 1 for a tie, ranked by points
 * then net run rate. NRR counts a side bowled out as having faced its full 20 overs.
 */
export function standings(results: LoopResult[]): StandingRow[] {
  const acc = new Map<keyof typeof TEAMS, StandingRow & { rf: number; of: number; ra: number; ob: number }>();
  const row = (t: keyof typeof TEAMS) => {
    if (!acc.has(t)) acc.set(t, { team: t, played: 0, won: 0, lost: 0, tied: 0, points: 0, nrr: 0, rf: 0, of: 0, ra: 0, ob: 0 });
    return acc.get(t)!;
  };
  for (const r of results) {
    if (r.innings.length < 2) continue;
    const [a, b] = r.innings;
    const overs = (i: typeof a) => (i.wkts >= 10 ? MAX_BALLS : i.balls) / 6;
    for (const [me, them] of [[a, b], [b, a]] as const) {
      const x = row(me.team);
      x.played += 1;
      x.rf += me.runs;
      x.of += overs(me);
      x.ra += them.runs;
      x.ob += overs(them);
      if (r.winner === null) {
        x.tied += 1;
        x.points += 1;
      } else if (r.winner === me.team) {
        x.won += 1;
        x.points += 2;
      } else x.lost += 1;
    }
  }
  return [...acc.values()]
    .map(({ rf, of, ra, ob, ...x }) => ({ ...x, nrr: (of ? rf / of : 0) - (ob ? ra / ob : 0) }))
    .sort((p, q) => q.points - p.points || q.nrr - p.nrr);
}

/** How long until the next loop starts, at most: every ball this loop could still need. */
export function maxBallsLeft(s: MatchState): number {
  if (s.result) return 0;
  const inn = currentInnings(s);
  const rest = MAX_BALLS - inn.balls;
  return inn.number === 1 ? rest + MAX_BALLS : rest;
}
