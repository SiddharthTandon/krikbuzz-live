// The row of compact match cards along the top of the home page: the live loop, the next
// loop and the most recent results. Every number comes from the match state or /results.
import type { ReactNode } from "react";
import { Link } from "react-router";
import { currentInnings, TEAMS, type MatchState, type TeamCode } from "../../../shared/cricket";
import { oversText } from "../../../shared/format";
import type { LoopResult } from "../../../shared/types";
import { ago, maxBallsLeft, scoreboard } from "../lib/derive";
import { LivePill } from "./ui";

function CardShell({ children, label }: { children: ReactNode; label: string }) {
  return (
    <article aria-label={label} className="flex w-72 shrink-0 snap-start flex-col rounded-2xl border border-line bg-surface p-4 sm:w-80">
      {children}
    </article>
  );
}

function TeamRow({ code, score, bold }: { code: TeamCode; score?: string; bold?: boolean }) {
  return (
    <div className="flex items-center gap-2 py-0.5">
      <span className={`num w-10 text-xs font-bold ${code === "CHN" ? "text-amber" : "text-sky-300"}`}>{code}</span>
      <span className={`flex-1 truncate text-sm ${bold ? "font-semibold" : "text-muted"}`}>{TEAMS[code].name}</span>
      <span className={`num text-sm ${bold ? "font-bold" : "text-muted"}`}>{score ?? "Yet to bat"}</span>
    </div>
  );
}

function CardLinks({ links }: { links: { to: string; label: string }[] }) {
  return (
    <div className="mt-auto flex gap-4 border-t border-line/60 pt-2.5 text-xs font-semibold">
      {links.map((l) => (
        <Link key={l.to} to={l.to} className="text-muted hover:text-amber">
          {l.label}
        </Link>
      ))}
    </div>
  );
}

export function LiveCard({ state }: { state: MatchState }) {
  const sb = scoreboard(state);
  const cur = currentInnings(state);
  const order: TeamCode[] = [state.innings[0].batting, state.innings[0].bowling];
  return (
    <CardShell label={`Live: loop ${state.cycle}`}>
      <div className="mb-2 flex items-center gap-2 text-xs text-muted">
        {state.result ? <span className="rounded-full bg-mint/15 px-2 py-0.5 font-bold text-mint">RESULT</span> : <LivePill />}
        <span>T20 · Loop {state.cycle}</span>
      </div>
      {order.map((t) => {
        const inn = state.innings.find((i) => i.batting === t);
        return <TeamRow key={t} code={t} bold={inn === cur || !!state.result} score={inn ? `${inn.runs}/${inn.wkts} (${oversText(inn.balls)})` : undefined} />;
      })}
      <p className={`mt-2 mb-3 text-sm font-semibold ${state.result ? "text-mint" : "text-amber"}`}>{sb.line}</p>
      <CardLinks
        links={[
          { to: "/match/demo/live", label: "Live" },
          { to: "/match/demo/scorecard", label: "Scorecard" },
          { to: "/match/demo/graphs", label: "Graphs" },
        ]}
      />
    </CardShell>
  );
}

export function UpNextCard({ state, intervalMs }: { state: MatchState; intervalMs: number }) {
  const next = state.cycle + 1;
  const first: TeamCode = next % 2 === 1 ? "CHN" : "MUM";
  const second: TeamCode = first === "CHN" ? "MUM" : "CHN";
  const mins = Math.ceil(((maxBallsLeft(state) + 1) * intervalMs) / 60_000);
  return (
    <CardShell label={`Up next: loop ${next}`}>
      <div className="mb-2 flex items-center gap-2 text-xs text-muted">
        <span className="rounded-full bg-four/20 px-2 py-0.5 font-bold text-sky-300">UP NEXT</span>
        <span>T20 · Loop {next}</span>
      </div>
      <TeamRow code={first} score="Bats first" bold />
      <TeamRow code={second} score="Chasing" />
      <p className="mt-2 mb-3 text-sm text-muted">
        {state.result ? "Starts with the next ball." : `Starts when this loop ends, within about ${mins} min.`}
      </p>
      <CardLinks links={[{ to: "/match/demo/predict", label: "Predict" }, { to: "/results", label: "Results" }]} />
    </CardShell>
  );
}

export function ResultCard({ r, now }: { r: LoopResult; now: number }) {
  return (
    <CardShell label={`Result: loop ${r.cycle}`}>
      <div className="mb-2 flex items-center gap-2 text-xs text-muted">
        <span className="rounded-full bg-mint/15 px-2 py-0.5 font-bold text-mint">RESULT</span>
        <span>
          T20 · Loop {r.cycle} · {ago(r.endedAt, now)}
        </span>
      </div>
      {r.innings.map((i) => (
        <TeamRow key={i.team} code={i.team} bold={r.winner === i.team} score={`${i.runs}/${i.wkts} (${i.overs})`} />
      ))}
      <p className="mt-2 mb-3 text-sm font-semibold text-mint">{r.result}</p>
      <CardLinks links={[{ to: `/results#loop-${r.cycle}`, label: "Match report" }, { to: "/results", label: "All results" }]} />
    </CardShell>
  );
}

export function ScoreStrip({ state, intervalMs, results }: { state: MatchState; intervalMs: number; results: LoopResult[] }) {
  const now = Date.now();
  return (
    <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 max-sm:[scrollbar-width:none]" role="list" aria-label="Matches">
      <div role="listitem">
        <LiveCard state={state} />
      </div>
      <div role="listitem">
        <UpNextCard state={state} intervalMs={intervalMs} />
      </div>
      {results.slice(0, 3).map((r) => (
        <div role="listitem" key={r.cycle}>
          <ResultCard r={r} now={now} />
        </div>
      ))}
    </div>
  );
}
