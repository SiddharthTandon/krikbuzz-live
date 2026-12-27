// Predictions: lock rules, one per fan per over, scoring and the leaderboard.
import { bucketOf, neighbours, windowFrom, type Bucket } from "../../shared/predict";
import type { LeaderRow } from "../../shared/types";
import type { Db, Queryable } from "../db";
import { HttpError } from "../lib/http";

export async function createPrediction(db: Db, matchId: string, userId: string, p: { innings: number; over: number; bucket: Bucket }) {
  return db.tx(async (q) => {
    // FOR SHARE waits for an in-flight ball write on this row, so a pick can never
    // slip in after the over's first ball has been committed.
    const { rows } = await q.query(`SELECT cycle, cur_innings, cur_over, status FROM matches WHERE id = $1 FOR SHARE`, [matchId]);
    const m = rows[0];
    if (!m) throw new HttpError(404, "match_not_found", `No match with id "${matchId}"`);
    const open = windowFrom({ cycle: m.cycle, curInnings: m.cur_innings, curOver: m.cur_over, complete: m.status === "complete" });
    if (!open) throw new HttpError(409, "prediction_locked", "No over is open for predictions right now");
    const before = p.innings < open.innings || (p.innings === open.innings && p.over < open.over);
    if (before && open.cycle === m.cycle) {
      throw new HttpError(409, "prediction_locked", `Over ${p.over} of innings ${p.innings} has already started`, { open });
    }
    if (p.innings !== open.innings || p.over !== open.over) {
      throw new HttpError(409, "prediction_not_open", `Only innings ${open.innings}, over ${open.over} is open`, { open });
    }
    const ins = await q.query(
      `INSERT INTO predictions (match_id, cycle, innings, over_no, user_id, bucket)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (match_id, cycle, innings, over_no, user_id) DO NOTHING
       RETURNING id, cycle, innings, over_no, bucket, created_at`,
      [matchId, open.cycle, p.innings, p.over, userId, p.bucket],
    );
    if (!ins.rows[0]) throw new HttpError(409, "already_predicted", `You already predicted over ${p.over}`);
    const r = ins.rows[0];
    return { id: r.id, matchId, cycle: r.cycle, innings: r.innings, over: r.over_no, bucket: r.bucket, points: null, createdAt: r.created_at };
  });
}

/** Score every pick for one finished over in a single UPDATE: 10 exact, 3 next bucket, else 0. */
export async function settleOver(q: Queryable, matchId: string, cycle: number, innings: number, over: number, runs: number) {
  const exact = bucketOf(runs);
  const near = neighbours(exact);
  await q.query(
    `UPDATE predictions SET actual_runs = $5,
       points = CASE WHEN bucket = $6 THEN 10 WHEN bucket IN ($7, $8) THEN 3 ELSE 0 END
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_no = $4 AND points IS NULL`,
    [matchId, cycle, innings, over, runs, exact, near[0], near[1] ?? near[0]],
  );
}

/** When an innings ends early, picks for overs that were never bowled score 0. */
export async function voidLaterOvers(q: Queryable, matchId: string, cycle: number, innings: number, lastOver: number) {
  await q.query(
    `UPDATE predictions SET points = 0 WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_no > $4 AND points IS NULL`,
    [matchId, cycle, innings, lastOver],
  );
}

const RANKED = `
  WITH totals AS (
    SELECT user_id, SUM(points)::int AS points, COUNT(*) FILTER (WHERE points = 10)::int AS exact, COUNT(*)::int AS played
    FROM predictions WHERE match_id = $1 AND points IS NOT NULL GROUP BY user_id
  )
  SELECT t.user_id, u.name, t.points, t.exact, t.played,
         (RANK() OVER (ORDER BY t.points DESC, t.exact DESC))::int AS rank
  FROM totals t JOIN users u ON u.id = t.user_id`;

const toRow = (r: any): LeaderRow => ({ rank: r.rank, userId: r.user_id, name: r.name, points: r.points, exact: r.exact, played: r.played });

export async function leaderboard(q: Queryable, matchId: string, limit = 10, userId?: string) {
  const top = (await q.query(`${RANKED} ORDER BY rank, u.name LIMIT $2`, [matchId, limit])).rows.map(toRow);
  let me: LeaderRow | null = null;
  if (userId) {
    const r = await q.query(`SELECT * FROM (${RANKED}) x WHERE x.user_id = $2`, [matchId, userId]);
    me = r.rows[0] ? toRow(r.rows[0]) : null;
  }
  return { top, me };
}

export async function myPredictions(q: Queryable, matchId: string, userId: string, limit = 12) {
  const { rows } = await q.query(
    `SELECT id, cycle, innings, over_no, bucket, actual_runs, points, created_at FROM predictions
     WHERE match_id = $1 AND user_id = $2 ORDER BY id DESC LIMIT $3`,
    [matchId, userId, limit],
  );
  return rows.map((r) => ({ id: r.id, cycle: r.cycle, innings: r.innings, over: r.over_no, bucket: r.bucket, actualRuns: r.actual_runs, points: r.points, createdAt: r.created_at }));
}
