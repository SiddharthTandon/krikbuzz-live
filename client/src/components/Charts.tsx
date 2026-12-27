// Two match charts built from the innings state: runs per over (with wickets) and the
// worm (cumulative runs, both innings). Team colours are the dark-mode steps that passed
// the palette validator on our surface; wickets are ink dots so they never rely on hue.
import { useState } from "react";
import { MAX_OVERS, TEAMS, type Innings, type TeamCode } from "../../../shared/cricket";
import { oversText } from "../../../shared/format";

export const TEAM_COLOR: Record<TeamCode, string> = { CHN: "#d28e05", MUM: "#338ced" };
const SURFACE = "#121826";
const GRID = "#263044";
const INK = "#F2F5FA";
const MUTED = "#A3AEC2";

const W = 340;
const H = 180;
const M = { l: 30, r: 10, t: 16, b: 24 };
const PW = W - M.l - M.r;
const PH = H - M.t - M.b;

/** A clean axis top: a multiple of 4 (so the half-way tick is whole), at least `min`. */
const niceMax = (v: number, min: number) => Math.max(min, Math.ceil(v / 4) * 4);

interface OverBar {
  over: number;
  runs: number;
  wkts: number;
  bowler: string;
  live: boolean;
}

function overBars(inn: Innings): OverBar[] {
  const bars: OverBar[] = inn.overs.map((o) => ({ ...o, live: false }));
  if (!inn.done && inn.bowler && !inn.overs.some((o) => o.over === inn.over)) {
    bars.push({ over: inn.over, runs: inn.overRuns, wkts: inn.overWkts, bowler: inn.bowler, live: true });
  }
  return bars;
}

/** Bar path: square at the baseline, 4px rounded data-end. */
function barPath(x: number, w: number, top: number, base: number) {
  const r = Math.min(4, w / 2, Math.max(0, base - top));
  return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${base}Z`;
}

function Tooltip({ x, children }: { x: number; children: React.ReactNode }) {
  // x is in viewBox units; position as a percentage of the chart width, kept inside the card.
  const left = Math.min(78, Math.max(4, (x / W) * 100 - 10));
  return (
    <div className="pointer-events-none absolute top-1 z-10 rounded-lg border border-line bg-ground/95 px-2.5 py-1.5 text-xs shadow-lg" style={{ left: `${left}%` }} role="status">
      {children}
    </div>
  );
}

export function RunsPerOver({ inn }: { inn: Innings }) {
  const [hover, setHover] = useState<number | null>(null);
  const bars = overBars(inn);
  const color = TEAM_COLOR[inn.batting];
  const yMax = niceMax(Math.max(0, ...bars.map((b) => b.runs)), 12);
  const slot = PW / MAX_OVERS;
  const bw = Math.min(24, slot - 4);
  const y = (v: number) => M.t + PH - (v / yMax) * PH;
  const x = (over: number) => M.l + (over - 1) * slot + (slot - bw) / 2;
  const h = hover !== null ? bars.find((b) => b.over === hover) : undefined;
  const label = `Runs per over for ${TEAMS[inn.batting].name}: ${bars.map((b) => `over ${b.over} ${b.runs}${b.wkts ? ` and ${b.wkts} wicket${b.wkts > 1 ? "s" : ""}` : ""}`).join(", ") || "no overs yet"}.`;

  return (
    <figure className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={label} onPointerLeave={() => setHover(null)}>
        {[0, yMax / 2, yMax].map((t) => (
          <g key={t}>
            <line x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth="1" />
            <text x={M.l - 6} y={y(t) + 3.5} textAnchor="end" fontSize="10" fill={MUTED}>{t}</text>
          </g>
        ))}
        {[1, 5, 10, 15, 20].map((o) => (
          <text key={o} x={M.l + (o - 0.5) * slot} y={H - 8} textAnchor="middle" fontSize="10" fill={MUTED}>{o}</text>
        ))}
        {bars.map((b) => {
          const top = y(b.runs);
          const active = hover === b.over;
          return (
            <g key={b.over}>
              {b.runs > 0 && <path d={barPath(x(b.over), bw, top, y(0))} fill={color} opacity={b.live ? 0.45 : active ? 1 : 0.85} />}
              {Array.from({ length: b.wkts }).map((_, k) => (
                <circle key={k} cx={x(b.over) + bw / 2} cy={top - 7 - k * 10} r="4" fill={INK} stroke={SURFACE} strokeWidth="2" />
              ))}
              <rect
                x={M.l + (b.over - 1) * slot}
                y={M.t - 10}
                width={slot}
                height={PH + 10}
                fill="transparent"
                tabIndex={0}
                aria-label={`Over ${b.over}: ${b.runs} runs, ${b.wkts} wickets, ${b.bowler}${b.live ? ", in progress" : ""}`}
                onPointerEnter={() => setHover(b.over)}
                onFocus={() => setHover(b.over)}
                onBlur={() => setHover(null)}
                className="cursor-default outline-none focus-visible:stroke-amber"
              />
            </g>
          );
        })}
      </svg>
      {h && (
        <Tooltip x={x(h.over)}>
          <span className="num text-sm font-bold text-ink">{h.runs} run{h.runs === 1 ? "" : "s"}</span>
          {h.wkts > 0 && <span className="num font-semibold text-ink"> · {h.wkts} wkt</span>}
          <span className="block text-muted">
            Over {h.over} · {h.bowler}
            {h.live ? " · in progress" : ""}
          </span>
        </Tooltip>
      )}
      <figcaption className="mt-1 flex items-center gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: color }} aria-hidden="true" />
          Runs in the over
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full ring-2 ring-surface" style={{ background: INK }} aria-hidden="true" />
          Wicket
        </span>
      </figcaption>
    </figure>
  );
}

interface WormPoint {
  x: number; // overs as a decimal (4.333 = 4.2)
  runs: number;
  over: number; // whole overs completed at this point (for the crosshair)
}

function wormPoints(inn: Innings): WormPoint[] {
  const pts: WormPoint[] = [{ x: 0, runs: 0, over: 0 }];
  let total = 0;
  for (const o of inn.overs) {
    total += o.runs;
    pts.push({ x: o.over, runs: total, over: o.over });
  }
  if (inn.balls % 6 !== 0 || (inn.runs !== total && !inn.done)) pts.push({ x: inn.balls / 6, runs: inn.runs, over: Math.floor(inn.balls / 6) });
  return pts;
}

const labelToOvers = (label: string) => {
  const [o, b] = label.split(".").map(Number);
  return o + (b || 0) / 6;
};

export function Worm({ innings }: { innings: Innings[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const series = innings.filter((i) => i.balls > 0 || i.runs > 0).map((inn) => ({ inn, pts: wormPoints(inn) }));
  const target = innings[1]?.target ?? null;
  const yMax = niceMax(Math.max(target ?? 0, ...series.flatMap((s) => s.pts.map((p) => p.runs))), 40);
  const x = (v: number) => M.l + (v / MAX_OVERS) * PW;
  const y = (v: number) => M.t + PH - (v / yMax) * PH;
  const runsAt = (pts: WormPoint[], over: number) => pts.filter((p) => p.x <= over + 1e-9).at(-1);
  const step = yMax / 4;

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const vx = ((e.clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(MAX_OVERS, Math.round(((vx - M.l) / PW) * MAX_OVERS))));
  }

  const ends = series.map((s) => s.pts[s.pts.length - 1]);
  const labelsApart = ends.length < 2 || Math.abs(y(ends[0].runs) - y(ends[1].runs)) > 14 || Math.abs(x(ends[0].x) - x(ends[1].x)) > 40;
  const label = series.map((s) => `${TEAMS[s.inn.batting].name} ${s.inn.runs}/${s.inn.wkts} after ${oversText(s.inn.balls)} overs`).join("; ");

  return (
    <figure className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full touch-none"
        role="img"
        aria-label={`Cumulative runs by over. ${label}${target ? `. Target ${target}` : ""}.`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {[0, step, step * 2, step * 3, yMax].map((t) => (
          <g key={t}>
            <line x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth="1" />
            <text x={M.l - 6} y={y(t) + 3.5} textAnchor="end" fontSize="10" fill={MUTED}>{t}</text>
          </g>
        ))}
        {[0, 5, 10, 15, 20].map((o) => (
          <text key={o} x={x(o)} y={H - 8} textAnchor="middle" fontSize="10" fill={MUTED}>{o}</text>
        ))}
        {target !== null && (
          <g>
            <line x1={M.l} x2={W - M.r} y1={y(target)} y2={y(target)} stroke={MUTED} strokeWidth="1.5" strokeDasharray="6 4" />
            <text x={M.l + 4} y={y(target) - 4} fontSize="10" fill={MUTED}>Target {target}</text>
          </g>
        )}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={M.t} y2={M.t + PH} stroke={MUTED} strokeWidth="1" />}
        {series.map(({ inn, pts }) => {
          const c = TEAM_COLOR[inn.batting];
          const end = pts[pts.length - 1];
          return (
            <g key={inn.number}>
              <polyline points={pts.map((p) => `${x(p.x)},${y(p.runs)}`).join(" ")} fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              {inn.fow.map((f) => (
                <circle key={f.wkt} cx={x(labelToOvers(f.label))} cy={y(f.runs)} r="4" fill={INK} stroke={SURFACE} strokeWidth="2" />
              ))}
              <circle cx={x(end.x)} cy={y(end.runs)} r="4.5" fill={c} stroke={SURFACE} strokeWidth="2" />
              {labelsApart && (
                <text x={Math.min(x(end.x) + 7, W - M.r - 22)} y={y(end.runs) + (x(end.x) + 7 > W - M.r - 22 ? -9 : 3.5)} fontSize="10" fontWeight="600" fill={INK}>
                  {inn.batting}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && series.length > 0 && (
        <Tooltip x={x(hover)}>
          <span className="block text-muted">After {hover} over{hover === 1 ? "" : "s"}</span>
          {series.map(({ inn, pts }) => {
            const p = hover <= inn.balls / 6 + 1e-9 ? runsAt(pts, hover) : undefined;
            return (
              <span key={inn.number} className="flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-3 rounded" style={{ background: TEAM_COLOR[inn.batting] }} aria-hidden="true" />
                <span className="num font-bold text-ink">{p ? p.runs : "-"}</span>
                <span className="text-muted">{inn.batting}</span>
              </span>
            );
          })}
        </Tooltip>
      )}
      <figcaption className="mt-1 flex flex-wrap items-center gap-4 text-xs text-muted">
        {series.map(({ inn }) => (
          <span key={inn.number} className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded" style={{ background: TEAM_COLOR[inn.batting] }} aria-hidden="true" />
            {TEAMS[inn.batting].name}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full ring-2 ring-surface" style={{ background: INK }} aria-hidden="true" />
          Wicket
        </span>
      </figcaption>
    </figure>
  );
}

/** The same numbers as the charts, as a table, for screen readers and anyone who prefers it. */
export function OversTable({ innings }: { innings: Innings[] }) {
  const shown = innings.filter((i) => i.overs.length > 0);
  if (shown.length === 0) return null;
  const rows = Math.max(...shown.map((i) => i.overs.length));
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-muted hover:text-ink">Show as a table</summary>
      <div className="mt-2 max-h-72 overflow-auto">
        <table className="w-full">
          <caption className="sr-only">Runs and wickets per over</caption>
          <thead className="text-xs text-muted">
            <tr>
              <th scope="col" className="py-1 text-left font-medium">Over</th>
              {shown.map((i) => (
                <th key={i.number} scope="col" className="py-1 text-right font-medium">
                  {i.batting} runs (total)
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }).map((_, k) => (
              <tr key={k} className="border-t border-line/60">
                <th scope="row" className="num py-1 text-left font-normal">{k + 1}</th>
                {shown.map((i) => {
                  const o = i.overs[k];
                  const total = i.overs.slice(0, k + 1).reduce((n, x) => n + x.runs, 0);
                  return (
                    <td key={i.number} className="num py-1 text-right">
                      {o ? `${o.runs}${o.wkts ? ` · ${o.wkts}w` : ""} (${total})` : "-"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
