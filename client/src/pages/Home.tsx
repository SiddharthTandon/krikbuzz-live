import { useEffect } from "react";
import { Link } from "react-router";
import { TEAMS } from "../../../shared/cricket";
import { oversText } from "../../../shared/format";
import { windowOf } from "../../../shared/predict";
import { AppBar } from "../components/AppBar";
import { BallChip } from "../components/BallChip";
import { TeamBadge } from "../components/ScoreHeader";
import { KeyMoments } from "../components/KeyMoments";
import { ScoreStrip } from "../components/ScoreStrip";
import { Standings } from "../components/Standings";
import { Card, ErrorState, LivePill, SectionTitle, Skeleton } from "../components/ui";
import { useResults } from "../hooks/useResults";
import { currentOver, scoreboard } from "../lib/derive";
import { useMatch } from "../store/match";

const QUICK = [
  { to: "/match/demo/live", label: "Ball by ball" },
  { to: "/match/demo/scorecard", label: "Scorecard" },
  { to: "/match/demo/graphs", label: "Graphs" },
  { to: "/match/demo/predict", label: "Predict & win" },
  { to: "/match/demo/chat", label: "Fan chat" },
  { to: "/match/demo/ask", label: "Ask the match" },
  { to: "/results", label: "Results & table" },
];

const FEATURES = [
  { tab: "predict", title: "Predict every over", text: "Pick the runs bucket before the first ball. 10 points for the right call." },
  { tab: "chat", title: "Fan chat", text: "Talk to every fan watching, kept friendly by AI moderation." },
  { tab: "ask", title: "Ask the match", text: "Who's top scorer? Best economy? Answers straight from the data." },
];

export function Home() {
  const open = useMatch((s) => s.open);
  const status = useMatch((s) => s.status);
  const error = useMatch((s) => s.error);
  const state = useMatch((s) => s.state);
  const balls = useMatch((s) => s.balls);
  const viewers = useMatch((s) => s.viewers);
  const match = useMatch((s) => s.match);
  const reload = useMatch((s) => s.reload);
  useEffect(() => {
    void open("demo");
  }, [open]);

  const { results } = useResults("demo", state?.cycle);
  const sb = state ? scoreboard(state) : null;
  const w = state ? windowOf(state) : null;
  const over = currentOver(balls);

  return (
    <>
      <AppBar />
      <main id="main" className="mx-auto max-w-6xl space-y-6 px-4 py-5">
        <section aria-labelledby="scores-title">
          <h1 id="scores-title" className="mb-3 font-display text-sm font-semibold tracking-[0.14em] text-muted uppercase">
            Live scores
          </h1>
          {status !== "error" && !state && <Skeleton className="h-44 rounded-2xl" />}
          {state && <ScoreStrip state={state} intervalMs={match?.intervalMs ?? 2500} results={results ?? []} />}
        </section>

        <nav aria-label="Quick access" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 max-sm:[scrollbar-width:none]">
          {QUICK.map((q) => (
            <Link key={q.to} to={q.to} className="shrink-0 rounded-full border border-line bg-surface px-3.5 py-1.5 text-sm font-medium text-muted hover:border-amber/50 hover:text-ink">
              {q.label}
            </Link>
          ))}
        </nav>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-6">
            <section aria-labelledby="live-now">
              <h2 id="live-now" className="mb-3 font-display text-sm font-semibold tracking-[0.14em] text-muted uppercase">
                Featured match
              </h2>
              {status === "error" && <ErrorState message={error ?? "Could not load the match"} onRetry={reload} />}
              {status !== "error" && !sb && <Skeleton className="h-80 rounded-3xl" />}
              {sb && state && (
                <article className="relative overflow-hidden rounded-3xl border border-line bg-surface p-5 sm:p-7">
                  <svg className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 opacity-25" viewBox="0 0 200 200" aria-hidden="true">
                    <ellipse cx="100" cy="100" rx="96" ry="80" fill="none" stroke="#FFB627" strokeWidth="1.5" />
                    <ellipse cx="100" cy="100" rx="64" ry="52" fill="none" stroke="#FFB627" strokeWidth="1" strokeDasharray="4 5" />
                    <rect x="92" y="78" width="16" height="44" rx="3" fill="#FFB627" opacity="0.5" />
                  </svg>
                  <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_70%_at_0%_100%,rgba(37,99,235,0.18),transparent_60%)]" aria-hidden="true" />
                  <div className="relative">
                    <div className="flex items-center gap-2 text-xs text-muted">
                      {state.result ? <span className="rounded-full bg-mint/15 px-2 py-0.5 font-bold text-mint">RESULT</span> : <LivePill />}
                      <span>T20 · Demo match · Loop {state.cycle}</span>
                    </div>
                    <h3 className="mt-3 font-display text-3xl font-bold sm:text-4xl">
                      {TEAMS.CHN.name} <span className="text-muted">vs</span> {TEAMS.MUM.name}
                    </h3>
                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                      {state.innings.map((inn) => (
                        <div key={inn.number} className="flex items-center gap-3 rounded-2xl bg-ground/60 p-3">
                          <TeamBadge code={inn.batting} />
                          <span className="flex-1 text-sm">{TEAMS[inn.batting].name}</span>
                          <span className={`num font-bold ${inn === sb.inn ? "text-3xl" : "text-xl text-muted"}`}>
                            {inn.runs}/{inn.wkts} <span className="text-sm font-medium text-muted">({oversText(inn.balls)})</span>
                          </span>
                        </div>
                      ))}
                    </div>
                    <p className="mt-4 font-display text-xl font-semibold text-amber">{sb.line}</p>
                    {over.length > 0 && (
                      <ol className="mt-3 flex flex-wrap gap-2" aria-label="This over">
                        {over.map((b) => (
                          <li key={b.seq}>
                            <BallChip ball={b} animate={b === over[over.length - 1]} />
                          </li>
                        ))}
                      </ol>
                    )}
                    <div className="mt-6 flex flex-wrap gap-3">
                      <Link to="/match/demo/live" className="rounded-full bg-amber px-5 py-2.5 font-semibold text-amber-ink hover:brightness-110">
                        Open match centre
                      </Link>
                      {w && (
                        <Link to="/match/demo/predict" className="rounded-full border border-line px-5 py-2.5 font-semibold hover:border-amber/60">
                          Predict over {w.over}
                        </Link>
                      )}
                    </div>
                  </div>
                </article>
              )}
            </section>

            <Card className="p-4" aria-labelledby="stories-title">
              <SectionTitle
                id="stories-title"
                right={
                  <Link to="/match/demo/graphs" className="text-xs font-semibold text-muted hover:text-amber">
                    All moments →
                  </Link>
                }
              >
                Top stories from this match
              </SectionTitle>
              <KeyMoments balls={balls} limit={6} />
            </Card>
          </div>

          <aside className="space-y-6" aria-label="Table, results and match stats">
            <Card className="p-4" aria-labelledby="side-table">
              <SectionTitle
                id="side-table"
                right={
                  <Link to="/results" className="text-xs font-semibold text-muted hover:text-amber">
                    Results →
                  </Link>
                }
              >
                Points table
              </SectionTitle>
              {results ? <Standings results={results} /> : <Skeleton className="h-20" />}
            </Card>

            <section aria-label="Match stats" className="grid grid-cols-3 gap-3">
              {[
                { label: "Fans live", value: viewers.toLocaleString("en-IN") },
                { label: "Loop", value: state ? String(state.cycle) : "-" },
                { label: "Ball every", value: match ? `${(match.intervalMs / 1000).toFixed(1)}s` : "-" },
              ].map((s) => (
                <div key={s.label} className="rounded-2xl border border-line bg-surface px-4 py-3">
                  <p className="text-xs text-muted">{s.label}</p>
                  <p className="num text-2xl font-bold">{s.value}</p>
                </div>
              ))}
            </section>
          </aside>
        </div>

        <section aria-labelledby="more">
          <h2 id="more" className="mb-3 font-display text-sm font-semibold tracking-[0.14em] text-muted uppercase">
            In the match centre
          </h2>
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:px-0">
            {FEATURES.map((f) => (
              <Link
                key={f.tab}
                to={`/match/demo/${f.tab}`}
                className="w-64 shrink-0 snap-start rounded-2xl border border-line bg-surface p-4 hover:border-amber/50 sm:w-auto"
              >
                <p className="font-semibold">{f.title}</p>
                <p className="mt-1 text-sm text-muted">{f.text}</p>
              </Link>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
