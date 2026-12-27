import { useEffect } from "react";
import { Navigate, NavLink, useParams } from "react-router";
import { AppBar } from "../components/AppBar";
import { AskTab } from "../components/AskTab";
import { ChatTab } from "../components/ChatTab";
import { GraphsTab } from "../components/GraphsTab";
import { LiveTab } from "../components/LiveTab";
import { PredictTab } from "../components/PredictTab";
import { ConnBanner, ScoreHeader } from "../components/ScoreHeader";
import { ScorecardTab } from "../components/ScorecardTab";
import { ErrorState } from "../components/ui";
import { useMatch } from "../store/match";

const TABS = [
  { id: "live", label: "Live" },
  { id: "scorecard", label: "Scorecard" },
  { id: "graphs", label: "Graphs" },
  { id: "predict", label: "Predict", wide: false },
  { id: "chat", label: "Chat", wide: false },
  { id: "ask", label: "Ask" },
] as const;

export function MatchPage() {
  const { id = "demo", tab = "live" } = useParams();
  const open = useMatch((s) => s.open);
  const status = useMatch((s) => s.status);
  const error = useMatch((s) => s.error);
  const reload = useMatch((s) => s.reload);
  useEffect(() => {
    void open(id);
  }, [id, open]);
  if (!TABS.some((t) => t.id === tab)) return <Navigate to={`/match/${id}/live`} replace />;

  const side = tab === "predict" || tab === "chat";
  return (
    <>
      <AppBar back="/" />
      <ConnBanner />
      <div className="mx-auto max-w-6xl px-4 pt-4 pb-10 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-6">
        <div className="min-w-0 space-y-4">
          {status === "error" ? <ErrorState message={error ?? "Could not load the match"} onRetry={reload} /> : <ScoreHeader />}
          <nav aria-label="Match sections" className="sticky top-14 z-20 -mx-4 border-b border-line bg-ground/95 px-4 backdrop-blur">
            <ul className="flex gap-1 overflow-x-auto">
              {TABS.map((t) => (
                <li key={t.id} className={"wide" in t ? "lg:hidden" : ""}>
                  <NavLink
                    to={`/match/${id}/${t.id}`}
                    replace
                    className={({ isActive }) =>
                      `block border-b-2 px-3 py-3 text-sm font-semibold whitespace-nowrap ${isActive ? "border-amber text-ink" : "border-transparent text-muted hover:text-ink"}`
                    }
                  >
                    {t.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <main id="main" className="min-w-0">
            {tab === "live" && <LiveTab />}
            {tab === "scorecard" && <ScorecardTab />}
            {tab === "graphs" && <GraphsTab />}
            {tab === "ask" && <AskTab />}
            {side && (
              <>
                <div className="lg:hidden">{tab === "predict" ? <PredictTab /> : <ChatTab />}</div>
                <div className="hidden lg:block">
                  <LiveTab />
                </div>
              </>
            )}
          </main>
        </div>
        <aside className="hidden space-y-4 lg:block" aria-label="Predictions and chat">
          <div className="sticky top-18 space-y-4">
            <PredictTab />
            <ChatTab compact />
          </div>
        </aside>
      </div>
    </>
  );
}
