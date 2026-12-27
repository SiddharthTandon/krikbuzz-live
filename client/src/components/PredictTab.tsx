import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { BUCKETS, windowOf, type Bucket } from "../../../shared/predict";
import type { LeaderRow } from "../../../shared/types";
import { api, ApiError } from "../api/http";
import { useAuth } from "../store/auth";
import { useMatch } from "../store/match";
import { Card, EmptyState, SectionTitle, Skeleton } from "./ui";

interface MyPick {
  id: number;
  cycle: number;
  innings: number;
  over: number;
  bucket: Bucket;
  actualRuns: number | null;
  points: number | null;
}

function Leaderboard() {
  const { id } = useParams();
  const top = useMatch((s) => s.leaderboard);
  const version = useMatch((s) => s.leaderboardVersion);
  const user = useAuth((s) => s.user);
  const [me, setMe] = useState<LeaderRow | null>(null);
  useEffect(() => {
    if (!user) {
      setMe(null);
      return;
    }
    api<{ me: LeaderRow | null }>(`/matches/${id}/leaderboard`)
      .then((r) => setMe(r.me))
      .catch(() => {});
  }, [id, user, version]);

  return (
    <Card className="p-4" aria-labelledby="lb-title">
      <SectionTitle id="lb-title">Leaderboard</SectionTitle>
      {top.length === 0 ? (
        <EmptyState title="No points yet">Scores appear after the first predicted over ends.</EmptyState>
      ) : (
        <ol className="space-y-1">
          {top.slice(0, 10).map((r) => (
            <li key={r.userId} className={`flex items-center gap-3 rounded-lg px-2 py-1.5 ${r.userId === user?.id ? "bg-amber/10" : ""}`}>
              <span className={`num w-6 text-center font-bold ${r.rank <= 3 ? "text-amber" : "text-muted"}`}>{r.rank}</span>
              <span className="flex-1 truncate text-sm">{r.name}</span>
              <span className="text-xs text-muted">{r.exact} exact</span>
              <span className="num w-10 text-right text-lg font-semibold">{r.points}</span>
            </li>
          ))}
        </ol>
      )}
      {me && !top.slice(0, 10).some((r) => r.userId === me.userId) && (
        <p className="mt-2 flex items-center gap-3 rounded-lg bg-amber/10 px-2 py-1.5 text-sm">
          <span className="num w-6 text-center font-bold text-amber">{me.rank}</span>
          <span className="flex-1">You</span>
          <span className="num text-lg font-semibold">{me.points}</span>
        </p>
      )}
    </Card>
  );
}

export function PredictTab() {
  const { id } = useParams();
  const state = useMatch((s) => s.state);
  const settled = useMatch((s) => s.settled);
  const version = useMatch((s) => s.leaderboardVersion);
  const user = useAuth((s) => s.user);
  const [mine, setMine] = useState<MyPick[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const req = useRef(0); // only the latest request may update the list
  const w = state ? windowOf(state) : null;

  function refresh() {
    const mineReq = ++req.current;
    api<{ predictions: MyPick[] }>(`/matches/${id}/predictions/me`)
      .then((r) => mineReq === req.current && setMine(r.predictions))
      .catch(() => {});
  }

  useEffect(() => {
    if (!user) {
      setMine([]);
      return;
    }
    refresh();
  }, [id, user, version, w?.over, w?.innings]);

  useEffect(() => {
    setMsg(null);
  }, [w?.over, w?.innings]);

  if (!state) return <Skeleton className="h-80" />;
  const current = w ? mine.find((p) => p.cycle === w.cycle && p.innings === w.innings && p.over === w.over) : undefined;

  async function submit(bucket: Bucket) {
    if (!w) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ prediction: MyPick }>(`/matches/${id}/predictions`, { body: { innings: w.innings, over: w.over, bucket } });
      req.current += 1;
      setMine((m) => [{ ...r.prediction, actualRuns: null }, ...m]);
      refresh();
      setMsg({ tone: "ok", text: `Locked in: ${bucket} runs in over ${w.over}.` });
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof ApiError ? e.message : "Could not save your prediction" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-4" aria-labelledby="pred-title">
        {w ? (
          <>
            <p className="text-xs font-semibold tracking-[0.12em] text-amber uppercase">
              Innings {w.innings} · Over {w.over} · Open now
            </p>
            <h2 id="pred-title" className="mt-1 font-display text-2xl font-bold">
              How many runs in over {w.over}?
            </h2>
            <p className="mt-1 text-sm text-muted">Locks the moment the first ball of over {w.over} is bowled. One pick per over.</p>
            <div className="mt-4 grid grid-cols-3 gap-2" role="group" aria-label="Runs bucket">
              {BUCKETS.map((b) => {
                const chosen = current?.bucket === b;
                return (
                  <button
                    key={b}
                    onClick={() => submit(b)}
                    disabled={!user || busy || Boolean(current)}
                    aria-pressed={chosen}
                    className={`rounded-xl border px-2 py-4 text-center transition ${
                      chosen ? "border-amber bg-amber text-amber-ink" : "border-line bg-surface-2 hover:border-amber/60 disabled:hover:border-line"
                    } disabled:cursor-not-allowed ${current && !chosen ? "opacity-40" : ""}`}
                  >
                    <span className="num block text-3xl font-bold">{b}</span>
                    <span className="text-xs">runs</span>
                  </button>
                );
              })}
            </div>
            {!user && (
              <p className="mt-3 text-sm">
                <Link to="/login" className="font-semibold text-amber underline-offset-2 hover:underline">
                  Log in
                </Link>{" "}
                <span className="text-muted">to make a prediction.</span>
              </p>
            )}
            {current && !msg && <p className="mt-3 text-sm text-mint">Your pick for over {w.over}: {current.bucket} runs. Locked in.</p>}
            {msg && (
              <p role={msg.tone === "err" ? "alert" : "status"} className={`mt-3 text-sm ${msg.tone === "err" ? "text-live" : "text-mint"}`}>
                {msg.text}
              </p>
            )}
          </>
        ) : (
          <EmptyState title="Predictions are closed">The innings is in its last over.</EmptyState>
        )}
        <div className="mt-4 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-mint/15 px-2.5 py-1 text-mint">10 pts · right bucket</span>
          <span className="rounded-full bg-amber/15 px-2.5 py-1 text-amber">3 pts · the bucket next to it</span>
        </div>
        {settled && (
          <p className="mt-3 text-sm text-muted">
            Last scored: over {settled.over} went for <span className="num font-semibold text-ink">{settled.runs}</span> ({settled.bucket}).
          </p>
        )}
      </Card>

      {user && (
        <Card className="p-4" aria-labelledby="mine-title">
          <SectionTitle id="mine-title">Your picks</SectionTitle>
          {mine.length === 0 ? (
            <p className="text-sm text-muted">No picks yet. Predict the next over above.</p>
          ) : (
            <ul className="divide-y divide-line/60 text-sm">
              {mine.slice(0, 6).map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2">
                  <span>
                    Inn {p.innings} · Over {p.over} · <span className="font-semibold">{p.bucket}</span>
                  </span>
                  {p.points === null ? (
                    <span className="text-muted">waiting</span>
                  ) : (
                    <span className={`num font-semibold ${p.points === 10 ? "text-mint" : p.points === 3 ? "text-amber" : "text-muted"}`}>
                      +{p.points} {p.actualRuns !== null && <span className="font-normal text-muted">({p.actualRuns} runs)</span>}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <Leaderboard />
    </div>
  );
}
