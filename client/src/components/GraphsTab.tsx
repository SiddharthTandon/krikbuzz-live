import { useState } from "react";
import { TEAMS } from "../../../shared/cricket";
import { useMatch } from "../store/match";
import { OversTable, RunsPerOver, Worm } from "./Charts";
import { KeyMoments } from "./KeyMoments";
import { Card, EmptyState, SectionTitle, Skeleton } from "./ui";

export function GraphsTab() {
  const state = useMatch((s) => s.state);
  const balls = useMatch((s) => s.balls);
  const status = useMatch((s) => s.status);
  const [pick, setPick] = useState<number | null>(null);
  if (status === "loading" || !state) return <Skeleton className="h-96" />;
  const innings = state.innings.filter((i) => i.balls > 0 || i.overs.length > 0 || i.bowler);
  if (innings.length === 0) return <EmptyState title="No deliveries yet">The graphs draw themselves from the first ball.</EmptyState>;
  const shown = innings.find((i) => i.number === pick) ?? innings[innings.length - 1];

  return (
    <div className="space-y-4">
      <Card className="p-4" aria-labelledby="rpo-title">
        <SectionTitle
          id="rpo-title"
          right={
            innings.length > 1 && (
              <div className="flex gap-1.5" role="group" aria-label="Choose innings">
                {innings.map((i) => (
                  <button
                    key={i.number}
                    onClick={() => setPick(i.number)}
                    aria-pressed={shown.number === i.number}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${shown.number === i.number ? "bg-ink text-ground" : "bg-surface-2 text-muted hover:text-ink"}`}
                  >
                    {i.batting}
                  </button>
                ))}
              </div>
            )
          }
        >
          Runs per over · {TEAMS[shown.batting].name}
        </SectionTitle>
        <RunsPerOver inn={shown} />
      </Card>

      <Card className="p-4" aria-labelledby="worm-title">
        <SectionTitle id="worm-title">Worm · runs by over</SectionTitle>
        <Worm innings={state.innings} />
        <OversTable innings={state.innings} />
      </Card>

      <Card className="p-4" aria-labelledby="moments-title">
        <SectionTitle id="moments-title">Key moments</SectionTitle>
        <KeyMoments balls={balls} />
      </Card>
    </div>
  );
}
