import { createContext, useContext } from "react";
import type { SwarmOrchestrator } from "../SwarmOrchestrator";
import type { SwarmMetrics } from "../types";

export interface SwarmContextValue {
  orchestrator: SwarmOrchestrator | null;
  metrics: SwarmMetrics;
}

export const INITIAL_METRICS: SwarmMetrics = {
  active: false,
  phase: "idle",
  routeKey: "/",
  deviceTier: "desktop",
  cursorCount: 0,
  activeCursors: 0,
  totalTasks: 0,
  pendingTasks: 0,
  assignedTasks: 0,
  constructingTasks: 0,
  completedTasks: 0,
  cancelledTasks: 0,
  progress: 1,
  fps: 60,
  avgFrameMs: 16.7,
  workMs: 0,
  droppedFrames: 0,
  elapsedMs: 0,
  initialBuildMs: null,
  qualityScale: 1,
  reducedMotion: false,
  paused: false,
  errors: 0,
};

export const SwarmContext = createContext<SwarmContextValue>({
  orchestrator: null,
  metrics: INITIAL_METRICS,
});

export function useSwarm(): SwarmContextValue {
  return useContext(SwarmContext);
}
