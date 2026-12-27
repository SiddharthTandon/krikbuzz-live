// Headlines built from the stored balls: wickets, fifties, 50 stands, big overs, maidens,
// innings breaks and the result. The coloured tag carries the kind; the text stays in ink.
import type { Ball } from "../../../shared/types";
import { ago, keyMoments, type MomentKind } from "../lib/derive";
import { EmptyState } from "./ui";

const TAG: Record<MomentKind, { text: string; cls: string; label: string }> = {
  wicket: { text: "W", cls: "bg-live text-white", label: "Wicket" },
  milestone: { text: "50", cls: "bg-amber text-amber-ink", label: "Milestone" },
  partnership: { text: "P", cls: "bg-four text-white", label: "Partnership" },
  "big-over": { text: "15+", cls: "bg-six text-white", label: "Big over" },
  maiden: { text: "M", cls: "bg-surface-2 text-ink ring-1 ring-line", label: "Maiden" },
  innings: { text: "INN", cls: "bg-mint/20 text-mint", label: "Innings break" },
  result: { text: "RES", cls: "bg-mint text-ground", label: "Result" },
};

export function KeyMoments({ balls, limit, now = Date.now() }: { balls: Ball[]; limit?: number; now?: number }) {
  const all = keyMoments(balls);
  const items = limit ? all.slice(0, limit) : all;
  if (items.length === 0) return <EmptyState title="No key moments yet">Wickets, fifties and big overs show up here as they happen.</EmptyState>;
  return (
    <ol className="divide-y divide-line/60">
      {items.map((m) => {
        const tag = TAG[m.kind];
        const text = m.kind === "milestone" && m.title.startsWith("Hundred") ? "100" : tag.text;
        return (
          <li key={`${m.kind}-${m.seq}`} className="flex gap-3 py-3">
            <span className={`num grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xs font-bold ${tag.cls}`} aria-hidden="true">
              {text}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">
                <span className="sr-only">{tag.label}: </span>
                {m.title}
              </p>
              <p className="mt-0.5 text-sm text-muted">{m.detail}</p>
            </div>
            <span className="shrink-0 text-xs text-muted">{ago(m.ts, now)}</span>
          </li>
        );
      })}
    </ol>
  );
}
