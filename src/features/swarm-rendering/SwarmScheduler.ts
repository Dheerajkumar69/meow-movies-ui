import type { SwarmTask } from "./types";

export interface SchedulerOptions {
  maxConcurrentAnimations: number;
  maxQueueSize: number;
  starvationBoostMs: number;
}

/**
 * SwarmScheduler — Worker-pool task scheduler with priority tiers,
 * parent-child dependency resolution, deadlock prevention, starvation aging,
 * and viewport-aware spatial cursor matching.
 */
export class SwarmScheduler {
  private options: SchedulerOptions;

  constructor(options: SchedulerOptions) {
    this.options = { ...options };
  }

  updateOptions(patch: Partial<SchedulerOptions>): void {
    this.options = { ...this.options, ...patch };
  }

  /**
   * Computes an effective dynamic priority score (lower number = higher urgency).
   * Combines base priority tier, viewport visibility, scroll proximity, and starvation aging.
   */
  computeEffectivePriority(task: SwarmTask, now: number): number {
    let score = task.priority * 100;

    if (task.inViewport) {
      score -= 400;
    } else if (task.aboveTheFold) {
      score -= 220;
    } else {
      // Closer offscreen elements rank above far-offscreen elements
      score += Math.min(600, Math.round(task.viewportDistance / 4));
    }

    if (task.isShell) {
      score -= 80;
    }

    // Starvation aging: prevent low-priority visible tasks from sitting indefinitely
    const waitMs = Math.max(0, now - task.queuedAt);
    if (waitMs > this.options.starvationBoostMs) {
      const boost = Math.min(350, (waitMs - this.options.starvationBoostMs) / 8);
      score -= boost;
    }

    // Slight top-to-bottom, left-to-right reading bias inside same tier
    score += Math.min(40, Math.max(0, task.rect.top / 40));
    score += Math.min(18, Math.max(0, task.rect.left / 120));

    return score;
  }

  /**
   * Checks whether a task's dependencies are satisfied.
   * Uses a soft release threshold for containers: once a parent container is
   * actively constructing or completed (or skipped/cancelled), its children can proceed
   * so cards assemble smoothly in stages without deadlocking.
   */
  areDependenciesSatisfied(
    task: SwarmTask,
    lookup: (id: string) => SwarmTask | undefined,
    now: number,
  ): boolean {
    if (task.dependencyIds.length === 0) return true;

    for (const depId of task.dependencyIds) {
      const dep = lookup(depId);
      if (!dep) continue;
      if (dep.status === "completed" || dep.status === "cancelled" || dep.status === "skipped") {
        continue;
      }
      // Allow children of cards/containers/hero/header to begin as soon as parent
      // frame construction starts (staged assembly) rather than stalling the whole swarm.
      if (
        (dep.type === "card" ||
          dep.type === "container" ||
          dep.type === "hero" ||
          dep.type === "header" ||
          dep.type === "nav" ||
          dep.type === "grid" ||
          dep.type === "flex") &&
        dep.status === "constructing" &&
        dep.startedAt !== null &&
        now - dep.startedAt >= 70
      ) {
        continue;
      }
      // Deadlock guard: if a child has waited > 900ms after being queued in viewport, release it
      if (task.inViewport && now - task.queuedAt > 900) {
        continue;
      }
      return false;
    }
    return true;
  }

  /**
   * Detects and breaks any accidental dependency cycles.
   */
  breakCycles(tasks: SwarmTask[], lookup: (id: string) => SwarmTask | undefined): number {
    let broken = 0;
    const state = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done

    const visit = (task: SwarmTask) => {
      state.set(task.id, 1);
      for (let i = task.dependencyIds.length - 1; i >= 0; i--) {
        const depId = task.dependencyIds[i];
        const dep = lookup(depId);
        if (!dep) {
          task.dependencyIds.splice(i, 1);
          continue;
        }
        const st = state.get(depId) ?? 0;
        if (st === 1) {
          task.dependencyIds.splice(i, 1);
          broken += 1;
        } else if (st === 0) {
          visit(dep);
        }
      }
      state.set(task.id, 2);
    };

    for (const task of tasks) {
      if ((state.get(task.id) ?? 0) === 0) {
        visit(task);
      }
    }
    return broken;
  }

  /**
   * Selects the best next eligible task for an idle cursor.
   * Balances priority urgency with spatial proximity so cursors glide naturally
   * across nearby elements instead of criss-crossing the entire screen constantly.
   */
  pickNextTask(
    tasks: SwarmTask[],
    lookup: (id: string) => SwarmTask | undefined,
    cursorX: number,
    cursorY: number,
    now: number,
    activeCount: number,
    requireVisible = true,
  ): SwarmTask | null {
    if (activeCount >= this.options.maxConcurrentAnimations) {
      return null;
    }

    let bestTask: SwarmTask | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      if (task.status !== "queued") continue;
      if (task.assignedCursorId !== null) continue;
      if (requireVisible && !task.inViewport) continue;
      if (!this.areDependenciesSatisfied(task, lookup, now)) continue;

      const base = this.computeEffectivePriority(task, now);
      const dx = task.rect.left + task.rect.width * 0.2 - cursorX;
      const dy = task.rect.top + task.rect.height * 0.5 - cursorY;
      const distPenalty = Math.min(180, Math.hypot(dx, dy) * 0.14);

      const totalScore = base + distPenalty;
      if (totalScore < bestScore) {
        bestScore = totalScore;
        bestTask = task;
      }
    }

    return bestTask;
  }

  /**
   * Marks a task atomically as assigned to a single cursor.
   * Guarantees no duplicate assignments.
   */
  assignTask(task: SwarmTask, cursorId: string): boolean {
    if (task.status !== "queued" || task.assignedCursorId !== null) {
      return false;
    }
    task.status = "assigned";
    task.assignedCursorId = cursorId;
    return true;
  }

  releaseTask(task: SwarmTask): void {
    if (task.status === "assigned" || task.status === "constructing") {
      task.status = "queued";
    }
    task.assignedCursorId = null;
  }

  enforceQueueBound(tasks: SwarmTask[], now: number): SwarmTask[] {
    const queued = tasks.filter((t) => t.status === "queued" && t.assignedCursorId === null);
    if (queued.length <= this.options.maxQueueSize) return [];

    // Sort least urgent to the end so we drop far-offscreen low-priority tasks first
    queued.sort(
      (a, b) => this.computeEffectivePriority(a, now) - this.computeEffectivePriority(b, now),
    );
    const overflow = queued.slice(this.options.maxQueueSize);
    for (const task of overflow) {
      task.status = "skipped";
    }
    return overflow;
  }
}
