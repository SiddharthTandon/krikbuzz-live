// The ball simulator. Runs on the leader instance only. Each tick is one
// transaction (seq + ball row), one publish, then side jobs that never delay the feed.
import { apply, currentInnings, generate, newMatch, replay, type MatchState } from "../../shared/cricket";
import { bucketOf, windowOf } from "../../shared/predict";
import type { Ball } from "../../shared/types";
import type { Ai } from "../ai/ai";
import type { Db } from "../db";
import type { Hub } from "../live/hub";
import type { Bus } from "../live/infra";
import { leaderboard, settleOver, voidLaterOvers } from "../live/predictions";
import { cycleBalls, getMatchRow } from "../live/store";

export type SimAction = "start" | "stop" | "reset" | "step" | "speed";

interface Deps {
  db: Db;
  bus: Bus;
  ai: Ai;
  hub: Hub;
  matchId: string;
  onWicket?: (ball: Ball) => void;
}

export class Simulator {
  private state: MatchState | null = null;
  private timer?: NodeJS.Timeout;
  private leader = false;
  private running = false;
  private intervalMs = 2500;
  private forceNewCycle = false;
  private lastWindow = "";
  private ticking = false;
  private aiInFlight = 0;
  private pending = new Set<Promise<unknown>>();
  private resumeTimer?: NodeJS.Timeout;
  private autoResumeMs = Number(process.env.SIM_AUTO_RESUME_MS ?? 5 * 60_000);

  constructor(private d: Deps) {}

  async init() {
    await this.d.bus.subscribe("ctl", (raw) => {
      const m = JSON.parse(raw) as { matchId: string; action: SimAction; intervalMs?: number };
      if (m.matchId === this.d.matchId) void this.applyControl(m.action, m.intervalMs);
    });
  }

  async setLeader(leader: boolean) {
    this.leader = leader;
    if (!leader) return this.clear();
    await this.load();
    this.schedule(0);
  }

  /** Rebuild state from Postgres: after a restart the match carries on from the last stored ball. */
  private async load() {
    const row = await getMatchRow(this.d.db, this.d.matchId);
    this.running = row.sim_running;
    this.intervalMs = row.sim_interval_ms;
    this.state = replay(row.cycle, await cycleBalls(this.d.db, this.d.matchId, row.cycle));
    const w = windowOf(this.state);
    this.lastWindow = w ? `${w.cycle}:${w.innings}:${w.over}` : "";
  }

  private clear() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private schedule(delay: number) {
    this.clear();
    if (!this.leader || !this.running) return;
    this.timer = setTimeout(async () => {
      const t0 = Date.now();
      try {
        await this.tick();
      } catch (e) {
        console.error("[sim] tick failed", (e as Error).message);
      }
      this.schedule(Math.max(0, this.intervalMs - (Date.now() - t0)));
    }, delay);
  }

  /** Bowl one ball: assign seq and store it in one transaction, then publish. */
  async tick(): Promise<Ball | null> {
    if (this.ticking) return null;
    this.ticking = true;
    try {
      if (!this.state) await this.load();
      let s = structuredClone(this.state!);
      let newCycle = false;
      if (s.result || this.forceNewCycle) {
        s = newMatch(s.cycle + 1);
        newCycle = true;
      }
      const core = apply(s, generate(s));
      const inn = currentInnings(s);
      const { matchId } = this.d;

      const ball = await this.d.db.tx(async (q) => {
        const r = await q.query<{ last_seq: number }>(
          `UPDATE matches SET last_seq = last_seq + 1, cycle = $2, cur_innings = $3, cur_over = $4, status = $5,
             last_result = COALESCE($6::text, last_result),
             cycle_start_seq = CASE WHEN $7::boolean THEN last_seq + 1 ELSE cycle_start_seq END
           WHERE id = $1 RETURNING last_seq`,
          [matchId, s.cycle, inn.number, inn.over, s.result ? "complete" : "live", s.result, newCycle],
        );
        const b: Ball = { ...core, seq: r.rows[0].last_seq, matchId, ts: Date.now(), commentary: null };
        await q.query(`INSERT INTO balls (match_id, seq, cycle, innings, over_no, data) VALUES ($1, $2, $3, $4, $5, $6)`, [
          matchId, b.seq, b.cycle, b.innings, b.over, JSON.stringify(b),
        ]);
        return b;
      });

      this.state = s;
      this.forceNewCycle = false;
      await this.d.bus.publish(`match:${matchId}`, JSON.stringify(ball));
      this.track(this.afterBall(ball, s, newCycle));
      return ball;
    } finally {
      this.ticking = false;
    }
  }

  private track(p: Promise<unknown>) {
    const q = p.catch((e) => console.error("[sim] side job failed", (e as Error).message)).finally(() => this.pending.delete(q));
    this.pending.add(q);
  }

  /** Wait for side jobs (commentary, scoring) to finish. Used by tests and shutdown. */
  async idle() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  private async afterBall(ball: Ball, s: MatchState, newCycle: boolean) {
    const { db, bus, matchId } = this.d;
    const publish = (msg: object) => bus.publish(`match:${matchId}`, JSON.stringify({ matchId, ballSeq: ball.seq, ...msg }));

    const w = windowOf(s);
    const key = w ? `${w.cycle}:${w.innings}:${w.over}` : "";
    if (w && key !== this.lastWindow) {
      this.lastWindow = key;
      await publish({ type: "prediction_window", ...w, state: "open" });
    }

    const commentary = this.commentary(ball);

    if (ball.overSummary) {
      const { over, runs } = ball.overSummary;
      await settleOver(db, matchId, ball.cycle, ball.innings, over, runs);
      if (ball.inningsComplete) await voidLaterOvers(db, matchId, ball.cycle, ball.innings, over);
      const { top } = await leaderboard(db, matchId, 10);
      await publish({ type: "leaderboard", top, settled: { cycle: ball.cycle, innings: ball.innings, over, runs, bucket: bucketOf(runs) } });
    }

    if (ball.wicket) this.d.onWicket?.(ball);

    if (ball.inningsComplete) {
      const sum = await this.d.ai.inningsSummary(s, ball.innings);
      const data = { cycle: ball.cycle, innings: ball.innings, team: ball.battingTeam, ...sum };
      await db.query(
        `INSERT INTO innings_summaries (match_id, cycle, innings, data) VALUES ($1, $2, $3, $4) ON CONFLICT (match_id, cycle, innings) DO UPDATE SET data = EXCLUDED.data`,
        [matchId, ball.cycle, ball.innings, JSON.stringify(data)],
      );
      await publish({ type: "innings_summary", ...data });
    }

    if (newCycle) {
      await db.query(`DELETE FROM balls WHERE match_id = $1 AND cycle < $2`, [matchId, ball.cycle - 5]);
      await db.query(`DELETE FROM innings_summaries WHERE match_id = $1 AND cycle < $2`, [matchId, ball.cycle - 5]);
      await db.query(
        `DELETE FROM chat_messages WHERE match_id = $1 AND id < (SELECT COALESCE(MAX(id), 0) - 2000 FROM chat_messages WHERE match_id = $1)`,
        [matchId],
      );
    }
    await commentary;
  }

  /** AI line for wickets and boundaries while someone is watching and the LLM isn't backed up;
   *  template line otherwise. One call per big moment keeps a free LLM tier from running dry. */
  private async commentary(ball: Ball) {
    const bigMoment = Boolean(ball.wicket) || ball.runs >= 4;
    const useAi = bigMoment && this.d.hub.isWatched(this.d.matchId) && this.aiInFlight < 3;
    this.aiInFlight += 1;
    try {
      const { text, source } = await this.d.ai.commentary(ball, useAi);
      await this.d.db.query(`UPDATE balls SET commentary = $3 WHERE match_id = $1 AND seq = $2`, [this.d.matchId, ball.seq, text]);
      await this.d.bus.publish(`match:${this.d.matchId}`, JSON.stringify({ type: "commentary", matchId: this.d.matchId, ballSeq: ball.seq, text, source }));
    } finally {
      this.aiInFlight -= 1;
    }
  }

  /** Admin control. The API stores the setting, then broadcasts it so the leader applies it. */
  private async applyControl(action: SimAction, intervalMs?: number) {
    if (!this.leader) return;
    if (action === "start") {
      clearTimeout(this.resumeTimer);
      this.running = true;
      if (!this.timer) this.schedule(0);
    } else if (action === "stop") {
      this.running = false;
      this.clear();
      // The demo must stay live without anyone watching it, so a stop is temporary.
      clearTimeout(this.resumeTimer);
      this.resumeTimer = setTimeout(() => {
        void this.d.db.query(`UPDATE matches SET sim_running = true WHERE id = $1`, [this.d.matchId]).catch(() => {});
        void this.applyControl("start");
      }, this.autoResumeMs);
    } else if (action === "reset") {
      this.forceNewCycle = true;
      if (!this.running) await this.tick();
    } else if (action === "step") {
      await this.tick();
    } else if (action === "speed" && intervalMs) {
      this.intervalMs = intervalMs;
      if (this.running) this.schedule(intervalMs);
    }
  }

  stop() {
    this.leader = false;
    this.clear();
    clearTimeout(this.resumeTimer);
  }
}
