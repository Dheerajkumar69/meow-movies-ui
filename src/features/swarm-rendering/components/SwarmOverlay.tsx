import type { SwarmOrchestrator } from "../SwarmOrchestrator";
import type { SwarmMetrics } from "../types";
import { SwarmCursorLayer } from "./SwarmCursorLayer";

interface SwarmOverlayProps {
  orchestrator: SwarmOrchestrator;
  metrics: SwarmMetrics;
}

/**
 * SwarmOverlay — Coordinates the non-blocking SwarmCursorLayer and an ultra-compact
 * status pill that automatically vanishes once construction finishes.
 */
export function SwarmOverlay({ orchestrator, metrics }: SwarmOverlayProps) {
  const showHud =
    orchestrator.getConfig().showHud &&
    !metrics.reducedMotion &&
    metrics.active &&
    metrics.phase !== "complete" &&
    metrics.phase !== "disabled";

  const compact = metrics.deviceTier === "mobile" || metrics.deviceTier === "low";
  const pct = Math.round(metrics.progress * 100);

  return (
    <>
      <SwarmCursorLayer orchestrator={orchestrator} compact={compact} />

      {showHud && (
        <div
          data-sce-overlay="true"
          data-sce-hud="true"
          aria-hidden="true"
          className="pointer-events-none fixed bottom-20 sm:bottom-6 right-3 sm:right-6 z-[9991] inline-flex w-fit whitespace-nowrap items-center gap-2.5 rounded-full border border-white/15 bg-[#0a0b10]/92 px-3.5 py-1.5 shadow-[0_10px_28px_rgba(0,0,0,0.65)] transition-opacity duration-200"
        >
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-sky-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-sky-400" />
          </span>
          <div className="flex items-center gap-2 text-[10px] font-semibold tracking-wide text-white/90 font-mono whitespace-nowrap">
            <span>{metrics.cursorCount} agents</span>
            <span className="text-white/30">·</span>
            <span className="tabular-nums text-sky-300">{pct}%</span>
          </div>
          <div className="h-1 w-14 shrink-0 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-400 via-violet-400 to-emerald-400 transition-[width] duration-150"
              style={{ width: `${Math.max(4, pct)}%` }}
            />
          </div>
        </div>
      )}
    </>
  );
}
