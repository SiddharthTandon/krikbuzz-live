// Reads used by the API, the hub and the AI: matches, balls and the rebuilt match state.
import { replay, TEAMS, type MatchState } from "../../shared/cricket";
import { oversText } from "../../shared/format";
import type { Ball, LoopResult, MatchSummary } from "../../shared/types";
import type { Db, Queryable } from "../db";
import { HttpError } from "../lib/http";

export interface MatchRow {
  id: string;
  title: string;
  cycle: number;
  cycle_start_seq: number;
  last_seq: number;
  cur_innings: number;
  cur_over: number;
  status: "live" | "complete";
  last_result: string | null;
  sim_running: boolean;
  sim_interval_ms: number;
}

export const DEMO_ID = "demo";

export async function ensureDemoMatch(db: Db, intervalMs: number) {
  await db.query(
    `INSERT INTO matches (id, title, sim_interval_ms) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
    [DEMO_ID, `${TEAMS.CHN.name} vs ${TEAMS.MUM.name}`, intervalMs],
  );
}

export async function getMatchRow(q: Queryable, id: string): Promise<MatchRow> {
  const { rows } = await q.query<MatchRow>(`SELECT * FROM matches WHERE id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "match_not_found", `No match with id "${id}"`);
  return rows[0];
}

const toBall = (row: { data: Ball; commentary: string | null }): Ball => ({ ...row.data, commentary: row.commentary ?? row.data.commentary ?? null });

export async function ballsSince(q: Queryable, matchId: string, since: number, limit = 5000): Promise<Ball[]> {
  const { rows } = await q.query(`SELECT data, commentary FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`, [matchId, since, limit]);
  return rows.map(toBall);
}

export async function lastBalls(q: Queryable, matchId: string, n: number): Promise<Ball[]> {
  const { rows } = await q.query(`SELECT data, commentary FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT $2`, [matchId, n]);
  return rows.map(toBall).reverse();
}

export async function cycleBalls(q: Queryable, matchId: string, cycle: number): Promise<Ball[]> {
  const { rows } = await q.query(`SELECT data, commentary FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq`, [matchId, cycle]);
  return rows.map(toBall);
}

/** Rebuilds a match's current loop from stored balls; cached until the next ball. */
export class MatchStates {
  private cache = new Map<string, { seq: number; state: MatchState; balls: Ball[] }>();
  constructor(private db: Db) {}

  async get(matchId: string): Promise<{ row: MatchRow; state: MatchState; balls: Ball[] }> {
    const row = await getMatchRow(this.db, matchId);
    const hit = this.cache.get(matchId);
    if (hit && hit.seq === row.last_seq && hit.state.cycle === row.cycle) return { row, state: hit.state, balls: hit.balls };
    const balls = await cycleBalls(this.db, matchId, row.cycle);
    const state = replay(row.cycle, balls);
    this.cache.set(matchId, { seq: row.last_seq, state, balls });
    return { row, state, balls };
  }
}

export function summarize(row: MatchRow, viewers: number): MatchSummary {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    teams: [
      { code: "CHN", name: TEAMS.CHN.name },
      { code: "MUM", name: TEAMS.MUM.name },
    ],
    cycle: row.cycle,
    cycleStartSeq: row.cycle_start_seq,
    lastSeq: row.last_seq,
    viewers,
    lastResult: row.last_result,
    intervalMs: row.sim_interval_ms,
    running: row.sim_running,
  };
}

// ---------- finished loops ----------

function loopResult(s: MatchState, balls: Ball[]): LoopResult {
  const batters = s.innings.flatMap((i) => i.batters.map((b) => ({ ...b, team: i.batting })));
  const bowlers = s.innings.flatMap((i) => i.bowlers.map((b) => ({ ...b, team: i.bowling })));
  const top = batters.filter((b) => b.balls > 0).sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const best = bowlers.filter((b) => b.balls > 0).sort((a, b) => b.wkts - a.wkts || a.runs - b.runs)[0];
  return {
    cycle: s.cycle,
    result: s.result ?? "",
    winner: s.winner,
    startedAt: balls[0]?.ts ?? 0,
    endedAt: balls[balls.length - 1]?.ts ?? 0,
    innings: s.innings.map((i) => ({ team: i.batting, runs: i.runs, wkts: i.wkts, balls: i.balls, overs: oversText(i.balls) })),
    topBatter: top ? { name: top.name, team: top.team, runs: top.runs, balls: top.balls } : null,
    bestBowler: best ? { name: best.name, team: best.team, wkts: best.wkts, runs: best.runs, overs: oversText(best.balls) } : null,
  };
}

// A finished loop never changes, so each one is rebuilt from its balls once and kept.
// Loop numbers are never reused (an admin reset starts the next one), so the key is stable.
// null marks a loop an admin reset cut short: it has no result and is skipped.
const results = new Map<string, LoopResult | null>();

/** The most recent finished loops before `beforeCycle`, newest first. Loops are pruned after 5. */
export async function recentResults(q: Queryable, matchId: string, beforeCycle: number, limit = 5): Promise<LoopResult[]> {
  const { rows } = await q.query<{ cycle: number }>(
    `SELECT DISTINCT cycle FROM balls WHERE match_id = $1 AND cycle < $2 ORDER BY cycle DESC LIMIT $3`,
    [matchId, beforeCycle, limit],
  );
  const out: LoopResult[] = [];
  for (const { cycle } of rows) {
    const key = `${matchId}:${Number(cycle)}`;
    let r = results.get(key);
    if (r === undefined) {
      const balls = await cycleBalls(q, matchId, Number(cycle));
      const s = replay(Number(cycle), balls);
      r = s.result ? loopResult(s, balls) : null;
      results.set(key, r);
      if (results.size > 50) results.delete(results.keys().next().value!);
    }
    if (r) out.push(r);
  }
  return out;
}
