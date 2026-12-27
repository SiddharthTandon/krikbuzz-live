import { TEAMS, type TeamCode } from "../../../shared/cricket";
import { oversText } from "../../../shared/format";
import { scoreboard } from "../lib/derive";
import { useMatch } from "../store/match";
import { Card, LivePill, Skeleton } from "./ui";

export function TeamBadge({ code }: { code: TeamCode }) {
  return (
    <span
      className={`num grid h-9 w-9 shrink-0 place-items-center rounded-lg text-sm font-bold ${code === "CHN" ? "bg-amber/15 text-amber" : "bg-four/20 text-sky-300"}`}
      aria-hidden="true"
    >
      {code}
    </span>
  );
}

export function ScoreHeader() {
  const state = useMatch((s) => s.state);
  const viewers = useMatch((s) => s.viewers);
  const last = useMatch((s) => s.balls[s.balls.length - 1]);
  if (!state) return <Skeleton className="h-[196px]" />;
  const sb = scoreboard(state);
  const yetToBat = sb.inn.number === 1;

  return (
    <Card className="relative overflow-hidden p-4" aria-label="Scoreboard">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_90%_-10%,rgba(255,182,39,0.16),transparent_60%)]" aria-hidden="true" />
      <div className="relative">
        <div className="flex items-center gap-2 text-xs text-muted">
          {state.result ? <span className="rounded-full bg-mint/15 px-2 py-0.5 text-[11px] font-bold text-mint">RESULT</span> : <LivePill />}
          <span>T20 · Demo match · Loop {state.cycle}</span>
          <span className="ml-auto inline-flex items-center gap-1" title="Fans watching now">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            <span className="num text-sm">{viewers.toLocaleString("en-IN")}</span>
            <span className="sr-only">fans watching</span>
          </span>
        </div>

        <div className="mt-3 space-y-2">
          {sb.first && (
            <div className="flex items-center gap-3 text-muted">
              <TeamBadge code={sb.first.batting} />
              <span className="flex-1 truncate text-sm">{TEAMS[sb.first.batting].name}</span>
              <span className="num text-xl font-semibold">
                {sb.first.runs}/{sb.first.wkts} <span className="text-sm">({oversText(sb.first.balls)})</span>
              </span>
            </div>
          )}
          <div className="flex items-center gap-3">
            <TeamBadge code={sb.batting.code} />
            <span className="flex-1 truncate font-semibold">
              <span className="sm:hidden">{sb.batting.name.split(" ")[0]}</span>
              <span className="hidden sm:inline">{sb.batting.name}</span>
            </span>
            <span className="num text-4xl leading-none font-bold" aria-label={`${sb.inn.runs} for ${sb.inn.wkts} in ${sb.overs} overs`}>
              {sb.inn.runs}/{sb.inn.wkts} <span className="text-lg font-medium text-muted">({sb.overs})</span>
            </span>
          </div>
          {yetToBat && (
            <div className="flex items-center gap-3 text-muted">
              <TeamBadge code={sb.bowling.code} />
              <span className="flex-1 truncate text-sm">{sb.bowling.name}</span>
              <span className="text-sm">Yet to bat</span>
            </div>
          )}
        </div>

        <p className="mt-3 font-display text-lg font-semibold text-amber">{sb.line}</p>
        <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <div className="flex gap-1.5">
            <dt className="text-muted">CRR</dt>
            <dd className="num font-semibold">{sb.crr}</dd>
          </div>
          {sb.rrr && (
            <div className="flex gap-1.5">
              <dt className="text-muted">RRR</dt>
              <dd className="num font-semibold">{sb.rrr}</dd>
            </div>
          )}
          {sb.target !== null && (
            <div className="flex gap-1.5">
              <dt className="text-muted">Target</dt>
              <dd className="num font-semibold">{sb.target}</dd>
            </div>
          )}
        </dl>
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {last ? `${last.label}: ${last.text}. ${TEAMS[last.battingTeam].name} ${last.score.runs} for ${last.score.wkts}.` : ""}
        </p>
      </div>
    </Card>
  );
}

export function ConnBanner() {
  const conn = useMatch((s) => s.conn);
  const offline = useMatch((s) => s.offline);
  if (conn === "live" && !offline) return null;
  if (conn === "connecting" && !offline) return null;
  const text = offline || conn === "offline" ? "You're offline. Showing the last saved scorecard." : "Reconnecting… you won't miss a ball.";
  return (
    <div role="status" className="bg-amber/15 px-4 py-2 text-center text-sm text-amber">
      {text}
    </div>
  );
}
