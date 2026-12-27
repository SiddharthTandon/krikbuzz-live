// Finished loops of the match, refetched whenever a new loop starts (that is when one finishes).
import { useEffect, useState } from "react";
import type { LoopResult } from "../../../shared/types";
import { api } from "../api/http";

const cache = new Map<string, LoopResult[]>();

export function useResults(matchId: string, cycle: number | undefined) {
  const key = `${matchId}:${cycle ?? 0}`;
  const [results, setResults] = useState<LoopResult[] | null>(cache.get(key) ?? null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (cycle === undefined) return;
    let live = true;
    const hit = cache.get(key);
    if (hit) setResults(hit);
    setError(false);
    api<{ results: LoopResult[] }>(`/matches/${matchId}/results`)
      .then((r) => {
        cache.set(key, r.results);
        if (live) setResults(r.results);
      })
      .catch(() => live && !hit && setError(true));
    return () => {
      live = false;
    };
  }, [key, matchId, cycle]);
  return { results, error };
}
