// Points table over the finished loops the server keeps (the last 5).
import { TEAMS } from "../../../shared/cricket";
import type { LoopResult } from "../../../shared/types";
import { standings } from "../lib/derive";

const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(3)}`;

export function Standings({ results }: { results: LoopResult[] }) {
  const rows = standings(results);
  if (rows.length === 0) return <p className="text-sm text-muted">The table fills in once the first loop finishes.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">Points table over the last {results.length} finished loops</caption>
        <thead className="text-xs text-muted">
          <tr>
            <th scope="col" className="pb-2 text-left font-medium">Team</th>
            <th scope="col" className="pb-2 pl-2.5 text-right font-medium"><abbr title="Played">P</abbr></th>
            <th scope="col" className="pb-2 pl-2.5 text-right font-medium"><abbr title="Won">W</abbr></th>
            <th scope="col" className="pb-2 pl-2.5 text-right font-medium"><abbr title="Lost">L</abbr></th>
            <th scope="col" className="pb-2 pl-2.5 text-right font-medium"><abbr title="Tied">T</abbr></th>
            <th scope="col" className="pb-2 pl-2.5 text-right font-medium"><abbr title="Points">Pts</abbr></th>
            <th scope="col" className="pb-2 pl-2.5 text-right font-medium"><abbr title="Net run rate">NRR</abbr></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.team} className="border-t border-line/60">
              <th scope="row" className="py-2 text-left font-medium">
                <span className="num mr-2 text-muted">{i + 1}</span>
                {TEAMS[r.team].name}
              </th>
              <td className="num py-2 pl-2.5 text-right">{r.played}</td>
              <td className="num py-2 pl-2.5 text-right">{r.won}</td>
              <td className="num py-2 pl-2.5 text-right">{r.lost}</td>
              <td className="num py-2 pl-2.5 text-right">{r.tied}</td>
              <td className="num py-2 pl-2.5 text-right font-bold">{r.points}</td>
              <td className="num py-2 pl-2.5 text-right text-muted">{signed(r.nrr)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
