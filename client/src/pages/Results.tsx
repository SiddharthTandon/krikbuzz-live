import { useEffect } from "react";
import { Link } from "react-router";
import { TEAMS } from "../../../shared/cricket";
import { AppBar } from "../components/AppBar";
import { LiveCard } from "../components/ScoreStrip";
import { Standings } from "../components/Standings";
import { Card, EmptyState, ErrorState, SectionTitle, Skeleton } from "../components/ui";
import { useResults } from "../hooks/useResults";
import { ago } from "../lib/derive";
import { useMatch } from "../store/match";

export function ResultsPage() {
  const open = useMatch((s) => s.open);
  const state = useMatch((s) => s.state);
  const status = useMatch((s) => s.status);
  const error = useMatch((s) => s.error);
  const reload = useMatch((s) => s.reload);
  useEffect(() => {
    void open("demo");
  }, [open]);
  const { results, error: resultsError } = useResults("demo", state?.cycle);
  const now = Date.now();

  useEffect(() => {
    // Jump to #loop-N once the cards exist.
    if (!results || !location.hash) return;
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [results]);

  return (
    <>
      <AppBar back="/" />
      <main id="main" className="mx-auto max-w-6xl space-y-6 px-4 py-5">
        <div>
          <h1 className="font-display text-3xl font-bold">Results</h1>
          <p className="mt-1 text-sm text-muted">The demo match loops forever. Here are the last five finished loops, rebuilt from their stored balls.</p>
        </div>
        {status === "error" && <ErrorState message={error ?? "Could not load the match"} onRetry={reload} />}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
          <section aria-labelledby="archive" className="min-w-0 space-y-4">
            <h2 id="archive" className="font-display text-sm font-semibold tracking-[0.14em] text-muted uppercase">
              Recent results
            </h2>
            {resultsError && <ErrorState message="Could not load the results" />}
            {!results && !resultsError && <Skeleton className="h-48" />}
            {results && results.length === 0 && (
              <EmptyState title="No finished loops yet">The first result appears here when loop {state?.cycle ?? 1} ends.</EmptyState>
            )}
            {results?.map((r) => (
              <Card key={r.cycle} as="article" className="p-4" aria-labelledby={`loop-${r.cycle}-title`}>
                <div id={`loop-${r.cycle}`} className="flex scroll-mt-24 items-baseline justify-between gap-3">
                  <h3 id={`loop-${r.cycle}-title`} className="font-semibold">
                    Loop {r.cycle} · {TEAMS.CHN.name} vs {TEAMS.MUM.name}
                  </h3>
                  <span className="shrink-0 text-xs text-muted">Ended {ago(r.endedAt, now)}</span>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {r.innings.map((i) => (
                    <div key={i.team} className="flex items-center justify-between rounded-xl bg-ground/60 px-3 py-2">
                      <span className={`text-sm ${r.winner === i.team ? "font-semibold" : "text-muted"}`}>{TEAMS[i.team].name}</span>
                      <span className="num font-bold">
                        {i.runs}/{i.wkts} <span className="text-sm font-medium text-muted">({i.overs})</span>
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-3 font-semibold text-mint">{r.result}</p>
                <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                  {r.topBatter && (
                    <div>
                      <dt className="text-xs text-muted">Top scorer</dt>
                      <dd>
                        {r.topBatter.name} ({r.topBatter.team}) <span className="num font-semibold">{r.topBatter.runs}</span>
                        <span className="num text-muted"> off {r.topBatter.balls}</span>
                      </dd>
                    </div>
                  )}
                  {r.bestBowler && (
                    <div>
                      <dt className="text-xs text-muted">Best bowling</dt>
                      <dd>
                        {r.bestBowler.name} ({r.bestBowler.team}){" "}
                        <span className="num font-semibold">
                          {r.bestBowler.wkts}/{r.bestBowler.runs}
                        </span>
                        <span className="num text-muted"> in {r.bestBowler.overs} ov</span>
                      </dd>
                    </div>
                  )}
                </dl>
              </Card>
            ))}
          </section>

          <aside className="space-y-4" aria-label="Table and live match">
            <Card className="p-4" aria-labelledby="table-title">
              <SectionTitle id="table-title">Points table</SectionTitle>
              {results ? <Standings results={results} /> : <Skeleton className="h-24" />}
              <p className="mt-3 text-xs text-muted">2 points for a win, 1 for a tie. Covers the loops listed here.</p>
            </Card>
            <section aria-labelledby="now-title">
              <h2 id="now-title" className="mb-3 font-display text-sm font-semibold tracking-[0.14em] text-muted uppercase">
                Now playing
              </h2>
              {state ? <LiveCard state={state} /> : <Skeleton className="h-40" />}
            </section>
            <Link to="/match/demo/live" className="inline-block rounded-full bg-amber px-5 py-2.5 font-semibold text-amber-ink hover:brightness-110">
              Open match centre
            </Link>
          </aside>
        </div>
      </main>
    </>
  );
}
