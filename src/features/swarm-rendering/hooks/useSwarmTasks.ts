import { useSwarm } from "./useSwarm";

/**
 * Lightweight task progress summary hook (updated at throttled intervals, never per frame).
 */
export function useSwarmTasks() {
  const { metrics } = useSwarm();
  return {
    totalTasks: metrics.totalTasks,
    pendingTasks: metrics.pendingTasks,
    assignedTasks: metrics.assignedTasks,
    constructingTasks: metrics.constructingTasks,
    completedTasks: metrics.completedTasks,
    progress: metrics.progress,
    phase: metrics.phase,
    isConstructing:
      metrics.active &&
      (metrics.phase === "initializing" ||
        metrics.phase === "constructing" ||
        metrics.phase === "scroll-building" ||
        metrics.phase === "completing"),
  };
}
