// Messages and API shapes shared by server and client.
import type { BallCore, TeamCode } from "./cricket";
import type { Bucket } from "./predict";

export type Role = "fan" | "admin";

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

/** A stored delivery, exactly as sent over the WebSocket and by GET /balls. */
export interface Ball extends BallCore {
  seq: number;
  matchId: string;
  ts: number;
  commentary: string | null;
}

export interface LeaderRow {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exact: number;
  played: number;
}

export interface ChatMessage {
  id: number;
  matchId: string;
  userId: string;
  name: string;
  text: string;
  ts: number;
}

// Only "ball" messages carry `seq`. Everything else points at a ball with `ballSeq`.
export type ServerMessage =
  | Ball
  | { type: "hello"; matchId: string; lastSeq: number; viewers: number }
  | { type: "commentary"; matchId: string; ballSeq: number; text: string; source: "ai" | "template" }
  | { type: "prediction_window"; matchId: string; ballSeq: number; cycle: number; innings: number; over: number; state: "open" }
  | {
      type: "leaderboard";
      matchId: string;
      ballSeq: number;
      top: LeaderRow[];
      settled: { cycle: number; innings: number; over: number; runs: number; bucket: Bucket } | null;
    }
  | ({ type: "chat" } & ChatMessage)
  | {
      type: "innings_summary";
      matchId: string;
      ballSeq: number;
      cycle: number;
      innings: number;
      team: TeamCode;
      summary: string;
      highlights: string[];
      source: "ai" | "template";
    };

export interface MatchSummary {
  id: string;
  title: string;
  status: "live" | "complete";
  teams: { code: TeamCode; name: string }[];
  cycle: number;
  cycleStartSeq: number;
  lastSeq: number;
  viewers: number;
  lastResult: string | null;
  intervalMs: number;
  running: boolean;
}

/** A finished loop of the demo match, rebuilt from its stored balls (GET /matches/:id/results). */
export interface LoopResult {
  cycle: number;
  result: string;
  winner: TeamCode | null;
  startedAt: number;
  endedAt: number;
  innings: { team: TeamCode; runs: number; wkts: number; balls: number; overs: string }[];
  topBatter: { name: string; team: TeamCode; runs: number; balls: number } | null;
  bestBowler: { name: string; team: TeamCode; wkts: number; runs: number; overs: string } | null;
}
