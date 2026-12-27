// Prediction rules shared by server and client.
import { currentInnings, MAX_OVERS, type MatchState } from "./cricket";

export const BUCKETS = ["0-5", "6-10", "11+"] as const;
export type Bucket = (typeof BUCKETS)[number];

export const bucketOf = (runs: number): Bucket => (runs <= 5 ? "0-5" : runs <= 10 ? "6-10" : "11+");

/** 10 for the right bucket, 3 for the bucket next to it, 0 otherwise. */
export function pointsFor(pick: Bucket, actualRuns: number): number {
  const gap = Math.abs(BUCKETS.indexOf(pick) - BUCKETS.indexOf(bucketOf(actualRuns)));
  return gap === 0 ? 10 : gap === 1 ? 3 : 0;
}

export const neighbours = (b: Bucket): Bucket[] => BUCKETS.filter((x) => Math.abs(BUCKETS.indexOf(x) - BUCKETS.indexOf(b)) === 1);

export interface PredictionWindow {
  cycle: number;
  innings: number;
  over: number; // 1-based
}

/**
 * The one over fans can predict right now: the over after the latest delivery.
 * An over locks the moment its first ball is bowled.
 */
export function windowFrom(m: { cycle: number; curInnings: number; curOver: number; complete: boolean }): PredictionWindow | null {
  if (m.complete) return { cycle: m.cycle + 1, innings: 1, over: 1 };
  const over = m.curOver + 1;
  return over > MAX_OVERS ? null : { cycle: m.cycle, innings: m.curInnings, over };
}

export function windowOf(s: MatchState): PredictionWindow | null {
  const inn = currentInnings(s);
  return windowFrom({ cycle: s.cycle, curInnings: inn.number, curOver: inn.over, complete: s.result !== null });
}
