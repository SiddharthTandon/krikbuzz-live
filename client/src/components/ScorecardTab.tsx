import { useState } from "react";
import { surname, TEAMS, type Innings } from "../../../shared/cricket";
import { economy, oversText, rate, runRate, strikeRate } from "../../../shared/format";
import { partnerships } from "../lib/derive";
import { useMatch } from "../store/match";
import { Card, EmptyState, SectionTitle, Skeleton } from "./ui";

const ORD = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th"];

function Partnerships({ inn }: { inn: Innings }) {
  const balls = useMatch((s) => s.balls);
  const rows = partnerships(balls, inn.number, inn.done);
  const max = Math.max(1, ...rows.map((r) => r.runs));
  return (
    <Card className="p-4" aria-labelledby={`pship-${inn.number}`}>
      <SectionTitle id={`pship-${inn.number}`}>Partnerships</SectionTitle>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">No partnerships yet.</p>
      ) : (
        <ol className="space-y-3">
          {rows.map((p) => (
            <li key={p.wicket} className="text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span>
                  <span className="text-muted">{ORD[p.wicket - 1]} wkt · </span>
                  {surname(p.batters[0])} & {surname(p.batters[1])}
                  {p.unbroken && <span className="ml-1.5 text-xs text-mint">unbroken</span>}
                </span>
                <span className="num shrink-0 font-semibold">
                  {p.runs} <span className="font-normal text-muted">({p.balls})</span>
                </span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-surface-2" aria-hidden="true">
                <div className="h-1.5 rounded-full" style={{ width: `${(p.runs / max) * 100}%`, background: inn.batting === "CHN" ? "#d28e05" : "#338ced" }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

function Squads() {
  return (
    <Card className="p-4" aria-labelledby="squads-title">
      <SectionTitle id="squads-title">Squads</SectionTitle>
      <div className="grid gap-4 sm:grid-cols-2">
        {Object.values(TEAMS).map((t) => (
          <div key={t.code}>
            <h3 className="mb-1.5 text-sm font-semibold">{t.name}</h3>
            <ul className="text-sm text-muted">
              {t.players.map((p) => (
                <li key={p} className="py-0.5">
                  {p}
                  {p === t.keeper && <span className="ml-1 text-xs font-semibold text-ink">(wk)</span>}
                  {t.bowlers.includes(p) && <span className="ml-1 text-xs">· bowls</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">T20 · 20 overs a side · demo match that loops forever.</p>
    </Card>
  );
}

function InningsCard({ inn }: { inn: Innings }) {
  const team = TEAMS[inn.batting];
  const batted = new Set(inn.batters.map((b) => b.name));
  const yet = team.players.filter((p) => !batted.has(p));
  const ex = inn.extras;
  return (
    <div className="space-y-4">
      <Card className="overflow-hidden" aria-labelledby={`bat-${inn.number}`}>
        <div className="flex items-baseline justify-between border-b border-line px-4 py-3">
          <h2 id={`bat-${inn.number}`} className="font-semibold">
            {team.name} <span className="text-sm font-normal text-muted">innings</span>
          </h2>
          <span className="num text-2xl font-bold">
            {inn.runs}/{inn.wkts} <span className="text-base font-medium text-muted">({oversText(inn.balls)})</span>
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{team.name} batting</caption>
            <thead className="bg-surface-2 text-xs text-muted">
              <tr>
                <th scope="col" className="py-2 pr-1 pl-4 text-left font-medium">Batter</th>
                <th scope="col" className="px-1.5 py-2 text-right font-medium">R</th>
                <th scope="col" className="px-1.5 py-2 text-right font-medium">B</th>
                <th scope="col" className="px-1.5 py-2 text-right font-medium">4s</th>
                <th scope="col" className="px-1.5 py-2 text-right font-medium">6s</th>
                <th scope="col" className="py-2 pr-4 pl-1.5 text-right font-medium">SR</th>
              </tr>
            </thead>
            <tbody>
              {inn.batters.map((b) => (
                <tr key={b.name} className="border-t border-line/60">
                  <th scope="row" className="py-2 pr-1 pl-4 text-left font-medium">
                    {b.name}
                    <span className={`block text-xs font-normal ${b.out ? "text-muted" : "text-mint"}`}>{b.out ?? "not out"}</span>
                  </th>
                  <td className="num px-1.5 py-2 text-right text-base font-semibold">{b.runs}</td>
                  <td className="num px-1.5 py-2 text-right">{b.balls}</td>
                  <td className="num px-1.5 py-2 text-right">{b.fours}</td>
                  <td className="num px-1.5 py-2 text-right">{b.sixes}</td>
                  <td className="num py-2 pr-4 pl-1.5 text-right text-muted">{strikeRate(b.runs, b.balls)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-line text-sm">
              <tr>
                <th scope="row" className="px-4 py-2 text-left font-medium">Extras</th>
                <td colSpan={5} className="px-4 py-2 text-right text-muted">
                  <span className="num mr-2 font-semibold text-ink">{ex.wd + ex.nb + ex.lb + ex.b}</span>
                  (wd {ex.wd}, nb {ex.nb}, lb {ex.lb}, b {ex.b})
                </td>
              </tr>
              <tr className="border-t border-line/60">
                <th scope="row" className="px-4 py-2 text-left font-semibold">Total</th>
                <td colSpan={5} className="px-4 py-2 text-right">
                  <span className="num text-base font-bold">
                    {inn.runs}/{inn.wkts}
                  </span>
                  <span className="text-muted"> ({oversText(inn.balls)} ov, RR {rate(runRate(inn.runs, inn.balls))})</span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        {yet.length > 0 && (
          <p className="border-t border-line px-4 py-3 text-sm">
            <span className="text-muted">Yet to bat: </span>
            {yet.join(", ")}
          </p>
        )}
      </Card>

      <Card className="overflow-hidden" aria-labelledby={`bowl-${inn.number}`}>
        <h2 id={`bowl-${inn.number}`} className="border-b border-line px-4 py-3 font-semibold">
          {TEAMS[inn.bowling].name} bowling
        </h2>
        {inn.bowlers.length === 0 ? (
          <p className="px-4 py-4 text-sm text-muted">No overs bowled yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{TEAMS[inn.bowling].name} bowling</caption>
              <thead className="bg-surface-2 text-xs text-muted">
                <tr>
                  <th scope="col" className="py-2 pr-1 pl-4 text-left font-medium">Bowler</th>
                  <th scope="col" className="px-1.5 py-2 text-right font-medium">O</th>
                  <th scope="col" className="px-1.5 py-2 text-right font-medium">M</th>
                  <th scope="col" className="px-1.5 py-2 text-right font-medium">R</th>
                  <th scope="col" className="px-1.5 py-2 text-right font-medium">W</th>
                  <th scope="col" className="py-2 pr-4 pl-1.5 text-right font-medium">Econ</th>
                </tr>
              </thead>
              <tbody>
                {inn.bowlers.map((b) => (
                  <tr key={b.name} className="border-t border-line/60">
                    <th scope="row" className="py-2 pr-1 pl-4 text-left font-medium">{b.name}</th>
                    <td className="num px-1.5 py-2 text-right">{oversText(b.balls)}</td>
                    <td className="num px-1.5 py-2 text-right">{b.maidens}</td>
                    <td className="num px-1.5 py-2 text-right">{b.runs}</td>
                    <td className="num px-1.5 py-2 text-right text-base font-semibold text-amber">{b.wkts}</td>
                    <td className="num py-2 pr-4 pl-1.5 text-right text-muted">{economy(b.runs, b.balls)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-4" aria-labelledby={`fow-${inn.number}`}>
        <SectionTitle id={`fow-${inn.number}`}>Fall of wickets</SectionTitle>
        {inn.fow.length === 0 ? (
          <p className="text-sm text-muted">No wickets yet.</p>
        ) : (
          <ul className="flex flex-wrap gap-2 text-sm">
            {inn.fow.map((f) => (
              <li key={f.wkt} className="rounded-lg bg-surface-2 px-2.5 py-1.5">
                <span className="num font-semibold">
                  {f.wkt}-{f.runs}
                </span>{" "}
                <span className="text-muted">
                  {f.player} ({f.label})
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Partnerships inn={inn} />
    </div>
  );
}

export function ScorecardTab() {
  const state = useMatch((s) => s.state);
  const status = useMatch((s) => s.status);
  const [pick, setPick] = useState<number | null>(null);
  if (status === "loading" || !state) return <Skeleton className="h-96" />;
  const innings = state.innings.filter((i) => i.balls > 0 || i.batters.some((b) => b.balls > 0) || state.innings.length === 1);
  if (innings.length === 0) return <EmptyState title="No deliveries yet">The scorecard fills in from the first ball.</EmptyState>;
  const shown = innings.find((i) => i.number === pick) ?? innings[innings.length - 1];
  return (
    <div className="space-y-4">
      {state.result && <p className="rounded-xl bg-mint/10 px-4 py-3 font-semibold text-mint">{state.result}</p>}
      <div className="flex gap-2" role="group" aria-label="Choose innings">
        {innings.map((i) => (
          <button
            key={i.number}
            onClick={() => setPick(i.number)}
            aria-pressed={shown.number === i.number}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${shown.number === i.number ? "bg-ink text-ground" : "bg-surface-2 text-muted hover:text-ink"}`}
          >
            {TEAMS[i.batting].code} {i.runs}/{i.wkts}
          </button>
        ))}
      </div>
      <InningsCard inn={shown} />
      <Squads />
    </div>
  );
}
