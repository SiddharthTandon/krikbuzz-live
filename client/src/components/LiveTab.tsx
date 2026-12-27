import { useState } from "react";
import { Link, useParams } from "react-router";
import { currentInnings, surname, TEAMS } from "../../../shared/cricket";
import { economy, oversText, strikeRate } from "../../../shared/format";
import { windowOf } from "../../../shared/predict";
import { currentOver, feed, type FeedFilter, type FeedItem } from "../lib/derive";
import { useMatch } from "../store/match";
import { BallChip } from "./BallChip";
import { Card, EmptyState, SectionTitle, Skeleton } from "./ui";

function Crease() {
  const state = useMatch((s) => s.state)!;
  const inn = currentInnings(state);
  const bowlerName = inn.bowler ?? inn.lastOverBowler;
  const bowler = inn.bowlers.find((b) => b.name === bowlerName);
  const batters = inn.done ? [] : [inn.batters[inn.striker], inn.batters[inn.nonStriker]];
  return (
    <Card className="p-4" aria-labelledby="crease-title">
      <SectionTitle id="crease-title" right={!inn.done && <span className="text-xs text-muted">Partnership {inn.partnership.runs} ({inn.partnership.balls})</span>}>
        At the crease
      </SectionTitle>
      <table className="w-full text-sm">
        <caption className="sr-only">Batters at the crease and the current bowler</caption>
        <thead className="text-xs text-muted">
          <tr>
            <th scope="col" className="pb-1 text-left font-medium">Batter</th>
            <th scope="col" className="pb-1 text-right font-medium">R (B)</th>
            <th scope="col" className="pb-1 text-right font-medium">4s</th>
            <th scope="col" className="pb-1 text-right font-medium">6s</th>
            <th scope="col" className="pb-1 text-right font-medium">SR</th>
          </tr>
        </thead>
        <tbody>
          {batters.map((b, i) => (
            <tr key={b.name} className="border-t border-line/60">
              <th scope="row" className="py-2 text-left font-medium">
                {b.name}
                {i === 0 && <span className="text-amber" aria-label="on strike"> *</span>}
              </th>
              <td className="num py-2 text-right text-base font-semibold">
                {b.runs} <span className="text-muted">({b.balls})</span>
              </td>
              <td className="num py-2 text-right">{b.fours}</td>
              <td className="num py-2 text-right">{b.sixes}</td>
              <td className="num py-2 text-right text-muted">{strikeRate(b.runs, b.balls)}</td>
            </tr>
          ))}
          {inn.done && (
            <tr>
              <td colSpan={5} className="py-2 text-muted">Innings complete</td>
            </tr>
          )}
        </tbody>
      </table>
      {bowler && (
        <div className="mt-2 flex items-center justify-between border-t border-line/60 pt-3 text-sm">
          <span>
            <span className="text-muted">Bowling </span>
            <span className="font-medium">{bowler.name}</span>
          </span>
          <span className="num text-base">
            {oversText(bowler.balls)}-{bowler.maidens}-{bowler.runs}-<span className="text-amber">{bowler.wkts}</span>
            <span className="ml-2 text-sm text-muted">Econ {economy(bowler.runs, bowler.balls)}</span>
          </span>
        </div>
      )}
    </Card>
  );
}

function ThisOver() {
  const balls = useMatch((s) => s.balls);
  const over = currentOver(balls);
  const last = over[over.length - 1];
  const legal = over.filter((b) => b.legal).length;
  const runs = over.reduce((n, b) => n + b.total, 0);
  return (
    <Card className="p-4" aria-labelledby="over-title">
      <SectionTitle id="over-title" right={last && <span className="num text-sm text-muted">{runs} run{runs === 1 ? "" : "s"}</span>}>
        {last ? `Over ${last.over} · ${surname(last.bowler)}` : "This over"}
      </SectionTitle>
      <ol className="flex flex-wrap items-center gap-2" aria-label="Deliveries this over">
        {over.map((b) => (
          <li key={b.seq}>
            <BallChip ball={b} size="lg" animate={b === last} />
          </li>
        ))}
        {Array.from({ length: Math.max(0, 6 - legal) }).map((_, i) => (
          <li key={`e${i}`} className="h-10 w-10 rounded-full border border-dashed border-line" aria-hidden="true" />
        ))}
      </ol>
    </Card>
  );
}

function PredictBanner() {
  const { id } = useParams();
  const state = useMatch((s) => s.state)!;
  const w = windowOf(state);
  if (!w) return null;
  return (
    <Link
      to={`/match/${id}/predict`}
      className="flex items-center gap-3 rounded-2xl border border-amber/40 bg-amber/10 p-4 hover:bg-amber/15 lg:hidden"
    >
      <span className="num grid h-10 w-10 place-items-center rounded-full bg-amber text-lg font-bold text-amber-ink" aria-hidden="true">
        {w.over}
      </span>
      <span className="flex-1">
        <span className="block font-semibold">Predict over {w.over}</span>
        <span className="text-sm text-muted">Pick the runs bucket before the first ball. 10 points if you nail it.</span>
      </span>
      <span aria-hidden="true" className="text-amber">→</span>
    </Link>
  );
}

function SummaryCard() {
  const s = useMatch((x) => x.summaries[0]);
  const cycle = useMatch((x) => x.state?.cycle);
  if (!s || s.cycle !== cycle) return null;
  return (
    <Card className="p-4" aria-labelledby="sum-title">
      <SectionTitle id="sum-title" right={<span className="rounded bg-mint/15 px-1.5 py-0.5 text-[10px] font-bold text-mint">{s.source === "ai" ? "AI SUMMARY" : "SUMMARY"}</span>}>
        Innings {s.innings} · {TEAMS[s.team as keyof typeof TEAMS]?.name ?? s.team}
      </SectionTitle>
      <p className="text-sm leading-relaxed">{s.summary}</p>
      <ul className="mt-3 space-y-1.5 text-sm text-muted">
        {s.highlights.map((h) => (
          <li key={h} className="flex gap-2">
            <span className="text-amber" aria-hidden="true">●</span>
            {h}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function FeedRow({ item }: { item: FeedItem }) {
  const c = useMatch((s) => s.commentary[item.ball.seq]);
  const b = item.ball;
  if (item.kind === "over") {
    const o = b.overSummary!;
    return (
      <li className="flex items-center justify-between rounded-xl bg-surface-2 px-3 py-2 text-sm">
        <span className="font-semibold">End of over {o.over}</span>
        <span className="num text-muted">
          {o.runs} run{o.runs === 1 ? "" : "s"}
          {o.wkts ? `, ${o.wkts} wkt` : ""} · {TEAMS[b.battingTeam].code} {b.score.runs}/{b.score.wkts}
        </span>
      </li>
    );
  }
  if (item.kind === "innings") {
    return (
      <li className="rounded-xl border border-mint/30 bg-mint/10 px-3 py-2 text-sm font-semibold text-mint">
        {b.result ?? `Innings break: ${TEAMS[b.battingTeam].name} ${b.score.runs}/${b.score.wkts}. Target ${b.score.runs + 1}.`}
      </li>
    );
  }
  const fresh = Date.now() - b.ts < 10_000;
  return (
    <li className="flex gap-3 py-3">
      <div className="flex w-11 shrink-0 flex-col items-center gap-1">
        <span className="num text-sm text-muted">{b.label}</span>
        <BallChip ball={b} size="sm" />
      </div>
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-semibold ${b.wicket ? "text-live" : ""}`}>{b.text}</p>
        {c ? (
          <p className="mt-0.5 text-sm text-muted">
            {c.source === "ai" && <span className="mr-1.5 rounded bg-six/20 px-1 py-px text-[10px] font-bold text-violet-300">AI</span>}
            {c.text}
          </p>
        ) : fresh ? (
          <p className="mt-0.5 text-sm text-muted italic">Writing commentary…</p>
        ) : null}
      </div>
    </li>
  );
}

export function LiveTab() {
  const status = useMatch((s) => s.status);
  const balls = useMatch((s) => s.balls);
  const state = useMatch((s) => s.state);
  const [filter, setFilter] = useState<FeedFilter>("all");
  if (status === "loading" || !state) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40" />
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  const items = feed(balls, 48, filter);
  const FILTERS: { id: FeedFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "wickets", label: "Wickets" },
    { id: "boundaries", label: "4s & 6s" },
    { id: "overs", label: "Overs" },
  ];
  return (
    <div className="space-y-4">
      <Crease />
      <ThisOver />
      <PredictBanner />
      <SummaryCard />
      <Card className="p-4" aria-labelledby="feed-title">
        <SectionTitle id="feed-title">Ball by ball</SectionTitle>
        <div className="-mx-1 mb-2 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Filter the commentary">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              aria-pressed={filter === f.id}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${filter === f.id ? "bg-ink text-ground" : "bg-surface-2 text-muted hover:text-ink"}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        {items.length === 0 ? (
          filter === "all" ? (
            <EmptyState title="The first ball is on its way">Deliveries appear here the moment they are bowled.</EmptyState>
          ) : (
            <EmptyState title={`No ${filter === "boundaries" ? "boundaries" : filter} in this loop yet`}>Switch back to All to see every ball.</EmptyState>
          )
        ) : (
          <ol className="divide-y divide-line/60">
            {items.map((it) => (
              <FeedRow key={`${it.kind}-${it.ball.seq}`} item={it} />
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
