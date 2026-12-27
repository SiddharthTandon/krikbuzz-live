import type { Ball } from "../../../shared/types";
import { chip, chipClass } from "../lib/derive";

export function BallChip({ ball, size = "md", animate = false }: { ball: Ball; size?: "sm" | "md" | "lg"; animate?: boolean }) {
  const c = chip(ball);
  const dims = size === "lg" ? "h-10 min-w-10 text-base" : size === "sm" ? "h-7 min-w-7 text-xs" : "h-8 min-w-8 text-sm";
  return (
    <span className={`num inline-grid place-items-center rounded-full px-1.5 font-bold ${dims} ${chipClass[c.kind]} ${animate ? "pop" : ""}`} title={c.label}>
      <span aria-hidden="true">{c.text}</span>
      <span className="sr-only">{c.label}</span>
    </span>
  );
}
