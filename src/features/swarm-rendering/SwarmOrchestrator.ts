import {
  DEFAULT_SWARM_CONFIG,
  computeTargetCursorCount,
  loadPersistedSwarmPrefs,
  mergeSwarmConfig,
  resolveRouteConfig,
  savePersistedSwarmPrefs,
} from "./SwarmConfig";
import { SwarmCursorManager } from "./SwarmCursorManager";
import { SwarmPerformanceManager } from "./SwarmPerformanceManager";
import { SwarmScheduler } from "./SwarmScheduler";
import { SwarmTaskRegistry } from "./SwarmTaskRegistry";
import { SwarmViewportManager } from "./SwarmViewportManager";
import {
  applyElementProgress,
  clearElementConstructionStyles,
  markElementComplete,
  prepareElementForConstruction,
} from "./animations/elementConstruction";
import type {
  SwarmConfig,
  SwarmDebugAPI,
  SwarmMetrics,
  SwarmOverlayFrame,
  SwarmTask,
} from "./types";
import { AnimationScheduler } from "./utils/animationScheduler";
import { discoverDomElements } from "./utils/domInspector";
import { getElementRect, isRectInViewport, rectToDocRect } from "./utils/geometry";
import { generateSwarmTasks } from "./utils/taskGenerator";

export type FrameListener = (frame: SwarmOverlayFrame) => void;
export type MetricsListener = (metrics: SwarmMetrics) => void;

/**
 * SwarmOrchestrator — Centralized brain of the Swarm Construction Engine (SCE).
 * Coordinates DOM discovery, task prioritization, cursor pool allocation,
 * scroll-triggered construction, performance adaptation, and safe cleanup.
 * Runs outside React's render cycle for smooth 60 FPS performance.
 */
export class SwarmOrchestrator {
  private config: SwarmConfig;
  private registry = new SwarmTaskRegistry();
  private scheduler: SwarmScheduler;
  private cursorManager = new SwarmCursorManager();
  private viewportManager = new SwarmViewportManager();
  private perfManager = new SwarmPerformanceManager();
  private loop: AnimationScheduler;

  private mutationObserver: MutationObserver | null = null;
  private mutationTimer: number | null = null;
  private pendingMutationRoots = new Set<Element>();
  private routeInitTimer: number | null = null;
  private safetyTimer: number | null = null;

  private frameListeners = new Set<FrameListener>();
  private metricsListeners = new Set<MetricsListener>();
  private lastMetricsEmit = 0;

  private routeKey = "/";
  private active = false;
  private phase: SwarmMetrics["phase"] = "idle";
  private runStartedAt = 0;
  private initialBuildMs: number | null = null;
  private initialFoldCompleted = false;
  private routeInitialized = false;
  private errors = 0;
  private started = false;
  private lastScrollX = -1;
  private lastScrollY = -1;
  private cursorMultiplier = 1;
  private initialShellScanned = false;
  private speedScale = 1;
  private activeTasksBuffer: SwarmTask[] = [];
  private activeCursorTaskMap = new Map<string, string>();
  private lookupTask = (id: string): SwarmTask | undefined => this.registry.getById(id);
  private lastTickWorkMs = 0;
  private cachedMetrics: SwarmMetrics;

  constructor(initialConfig?: Partial<SwarmConfig>) {
    const persisted = loadPersistedSwarmPrefs();
    const base = mergeSwarmConfig(DEFAULT_SWARM_CONFIG, initialConfig);
    this.config = mergeSwarmConfig(base, {
      enabled: persisted.enabled ?? base.enabled,
      showLabels: persisted.showLabels ?? base.showLabels,
      showHud: persisted.showHud ?? base.showHud,
      showWireframes: persisted.showWireframes ?? base.showWireframes,
      showTrails: persisted.showTrails ?? base.showTrails,
    });
    if (typeof persisted.cursorMultiplier === "number") {
      this.cursorMultiplier = Math.max(0.2, Math.min(1.2, persisted.cursorMultiplier));
    }

    this.scheduler = new SwarmScheduler({
      maxConcurrentAnimations: this.config.performance.maxConcurrentAnimations,
      maxQueueSize: this.config.performance.maxQueueSize,
      starvationBoostMs: 420,
    });

    this.loop = new AnimationScheduler((now, deltaMs) => this.tick(now, deltaMs));
    this.cachedMetrics = this.getMetrics();
  }

  getConfig(): SwarmConfig {
    return this.config;
  }

  getCursorMultiplier(): number {
    return this.cursorMultiplier;
  }

  setCursorMultiplier(mult: number): void {
    this.cursorMultiplier = Math.max(0.2, Math.min(1.2, mult));
    savePersistedSwarmPrefs({ cursorMultiplier: this.cursorMultiplier });
    if (this.active) {
      this.syncCursorPoolSize();
    }
    this.emitMetrics(true);
  }

  updateConfig(partial: Partial<SwarmConfig>): void {
    const prevEnabled = this.config.enabled;
    this.config = mergeSwarmConfig(this.config, partial);
    this.scheduler.updateOptions({
      maxConcurrentAnimations: this.config.performance.maxConcurrentAnimations,
      maxQueueSize: this.config.performance.maxQueueSize,
    });

    savePersistedSwarmPrefs({
      enabled: this.config.enabled,
      showLabels: this.config.showLabels,
      showHud: this.config.showHud,
      showWireframes: this.config.showWireframes,
      showTrails: this.config.showTrails,
    });

    if (prevEnabled && !this.config.enabled) {
      this.disable();
    } else if (!prevEnabled && this.config.enabled) {
      this.initRoute(this.routeKey, true);
    } else {
      this.emitMetrics(true);
    }
  }

  subscribeFrame(listener: FrameListener): () => void {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  }

  subscribeMetrics(listener: MetricsListener): () => void {
    this.metricsListeners.add(listener);
    listener(this.getMetrics());
    return () => {
      this.metricsListeners.delete(listener);
    };
  }

  mount(initialRouteKey: string): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    this.routeKey = initialRouteKey || window.location.pathname || "/";

    this.perfManager.attach(
      (hidden) => this.handleVisibilityChange(hidden),
      (reduced) => this.handleReducedMotionChange(reduced),
    );

    this.viewportManager.attach(this.config, {
      onElementApproach: (el) => this.handleElementApproach(el),
      onScroll: (_y, velocity) => this.handleScroll(velocity),
      onResize: (w, h) => this.handleResize(w, h),
    });

    this.attachMutationObserver();
    this.exposeDebugApi();

    this.initRoute(this.routeKey, false);
  }

  destroy(): void {
    if (!this.started) return;
    this.started = false;
    this.loop.stop();
    this.clearTimers();
    this.mutationObserver?.disconnect();
    this.mutationObserver = null;
    this.pendingMutationRoots.clear();
    this.viewportManager.detach();
    this.perfManager.detach();
    this.restoreAllElements();
    this.registry.clearAll();
    this.frameListeners.clear();
    this.metricsListeners.clear();
    if (typeof window !== "undefined") {
      delete (window as Window & { __SCE__?: SwarmDebugAPI }).__SCE__;
    }
  }

  onRouteChange(pathname: string): void {
    const next = pathname || "/";
    if (!this.started) {
      this.routeKey = next;
      return;
    }
    if (next === this.routeKey && this.routeInitialized) return;

    this.cancelRouteTasks(this.routeKey);
    this.routeKey = next;

    if (!this.config.replayOnRouteChange) {
      this.emitMetrics(true);
      return;
    }

    this.initRoute(next, false);
  }

  disable(): void {
    this.active = false;
    this.phase = "disabled";
    this.loop.stop();
    this.clearTimers();
    this.restoreAllElements();
    this.registry.clearAll();
    this.cursorManager.getCursors().forEach((c) => {
      c.visible = false;
      c.opacity = 0;
      c.state = "completed";
      c.activeTaskId = null;
      c.trail = [];
    });
    this.emitFrame(performance.now());
    this.emitMetrics(true);
  }

  enable(): void {
    if (!this.config.enabled) {
      this.config.enabled = true;
      savePersistedSwarmPrefs({ enabled: true });
    }
    this.initRoute(this.routeKey, true);
  }

  replay(): void {
    if (typeof window === "undefined") return;
    if (!this.config.enabled) {
      this.config.enabled = true;
      savePersistedSwarmPrefs({ enabled: true });
    }
    this.restoreAllElements();
    this.registry.clearAll();
    this.viewportManager.resetObservers();
    this.initialShellScanned = false;
    this.initRoute(this.routeKey, true);
  }

  completeAll(): void {
    const now = performance.now();
    for (const task of this.registry.values()) {
      if (task.status !== "completed" && task.status !== "skipped") {
        task.status = "completed";
        task.assignedCursorId = null;
        task.completedAt = now;
        markElementComplete(task.element);
      }
    }
    for (const c of this.cursorManager.getCursors()) {
      c.activeTaskId = null;
      c.state = "completed";
      c.visible = false;
      c.opacity = 0;
      c.trail = [];
    }
    this.active = false;
    this.phase = "complete";
    this.loop.stop();
    this.emitFrame(now);
    this.emitMetrics(true);
  }

  getMetrics(): SwarmMetrics {
    const counts = this.registry.getCounts();
    const now = typeof performance !== "undefined" ? performance.now() : 0;
    const progress =
      counts.total > 0 ? Math.min(1, counts.completed / Math.max(1, counts.total)) : 1;

    return {
      active: this.active,
      phase: this.phase,
      routeKey: this.routeKey,
      deviceTier: this.perfManager.getDeviceTier(),
      cursorCount: this.cursorManager.getCursors().length,
      activeCursors: this.cursorManager.getActiveCount(),
      totalTasks: counts.total,
      pendingTasks: counts.pending,
      assignedTasks: counts.assigned,
      constructingTasks: counts.constructing,
      completedTasks: counts.completed,
      cancelledTasks: counts.cancelled,
      progress,
      fps: this.perfManager.getFps(),
      avgFrameMs: Math.round(this.perfManager.getAvgFrameMs() * 10) / 10,
      workMs: Math.round(this.lastTickWorkMs * 100) / 100,
      droppedFrames: this.perfManager.getDroppedFrames(),
      elapsedMs: this.runStartedAt > 0 ? Math.round(now - this.runStartedAt) : 0,
      initialBuildMs: this.initialBuildMs,
      qualityScale: Math.round(this.perfManager.getQualityScale() * 100) / 100,
      reducedMotion: this.perfManager.isReducedMotion(),
      paused: this.loop.isPaused(),
      errors: this.errors,
    };
  }

  private clearTimers(): void {
    if (this.routeInitTimer !== null) {
      window.clearTimeout(this.routeInitTimer);
      this.routeInitTimer = null;
    }
    if (this.mutationTimer !== null) {
      window.clearTimeout(this.mutationTimer);
      this.mutationTimer = null;
    }
    if (this.safetyTimer !== null) {
      window.clearTimeout(this.safetyTimer);
      this.safetyTimer = null;
    }
  }

  private restoreAllElements(): void {
    for (const task of this.registry.values()) {
      clearElementConstructionStyles(task.element);
    }
  }

  private cancelRouteTasks(oldRouteKey: string): void {
    const removed = this.registry.clearRoute(oldRouteKey, true);
    for (const task of removed) {
      clearElementConstructionStyles(task.element);
    }
    // Release any cursor bound to removed tasks
    const removedIds = new Set(removed.map((t) => t.id));
    for (const c of this.cursorManager.getCursors()) {
      if (c.activeTaskId && removedIds.has(c.activeTaskId)) {
        c.activeTaskId = null;
        c.state = "idle";
      }
    }
  }

  private initRoute(routeKey: string, forceFull = false): void {
    if (typeof window === "undefined") return;
    this.clearTimers();

    const routeCfg = resolveRouteConfig(this.config, routeKey);
    if (!this.config.enabled || routeCfg.enabled === false) {
      this.disable();
      return;
    }

    if (this.config.performance.respectReducedMotion && this.perfManager.isReducedMotion()) {
      this.restoreAllElements();
      this.active = false;
      this.phase = "complete";
      this.routeInitialized = true;
      this.emitMetrics(true);
      return;
    }

    this.phase = "initializing";
    this.active = true;
    this.routeInitialized = true;
    this.initialFoldCompleted = false;
    this.initialBuildMs = null;
    this.runStartedAt = performance.now();
    this.perfManager.refreshDeviceTier();
    this.perfManager.resetSamples();
    this.emitMetrics(true);

    // Wait one micro-frame so TanStack Router commits the new route DOM cleanly
    this.routeInitTimer = window.setTimeout(() => {
      this.routeInitTimer = null;
      this.performInitialScan(forceFull);
    }, 32);

    // Hard safety net: guarantee above-the-fold content is NEVER left hidden
    this.safetyTimer = window.setTimeout(() => {
      this.enforceSafetyReveal();
    }, this.config.timing.safetyRevealTimeoutMs);
  }

  private performInitialScan(includeShell: boolean): void {
    if (!this.active || !this.config.enabled) return;

    const now = performance.now();
    const scanRoot: ParentNode =
      includeShell || !this.initialShellScanned
        ? document.body
        : document.querySelector("main") || document.body;

    if (scanRoot === document.body) {
      this.initialShellScanned = true;
    }

    const discovered = discoverDomElements(scanRoot, this.config.performance.maxTasksPerPage);
    const created = generateSwarmTasks(
      discovered,
      this.registry,
      this.config,
      this.routeKey,
      now,
      true,
    );

    // Break any accidental cycles before scheduling
    this.scheduler.breakCycles(this.registry.getAll(), (id) => this.registry.getById(id));

    // Register strictly visible elements for immediate construction; keep below-the-fold
    // elements visible until IntersectionObserver sees them approach.
    const vh = window.innerHeight || 800;
    const vw = window.innerWidth || 1280;
    let visibleCount = 0;
    for (const task of created) {
      const strictlyVisible = isRectInViewport(task.rect, vw, vh, 0);
      if (strictlyVisible || task.isShell) {
        task.aboveTheFold = true;
        task.inViewport = true;
        prepareElementForConstruction(task);
        visibleCount += 1;
      } else {
        task.aboveTheFold = false;
        this.viewportManager.observe(task.element);
      }
    }

    // Also observe top-level sections inside main for future dynamic cards/images
    const sections = document.querySelectorAll("main section, main footer");
    for (let i = 0; i < sections.length; i++) {
      this.viewportManager.observe(sections[i]);
    }

    // Calculate adaptive speed scale so initial above-the-fold build lands near 3-4s
    const routeCfg = resolveRouteConfig(this.config, this.routeKey);
    const targetMs = routeCfg.initialTarget ?? this.config.timing.initialTarget;

    const cursorCount = computeTargetCursorCount(
      this.config,
      this.perfManager.getDeviceTier(),
      Math.max(visibleCount, created.length),
      this.perfManager.getQualityScale() * this.cursorMultiplier,
      routeCfg.maxCursors,
    );

    // Account for travel + work duration across waves
    const effectiveParallel = Math.min(
      cursorCount,
      this.config.performance.maxConcurrentAnimations,
    );
    const estimatedWaves = Math.max(1, visibleCount / Math.max(1, effectiveParallel));
    const expectedMs = estimatedWaves * 430;
    this.speedScale = Math.max(1.0, Math.min(2.4, expectedMs / Math.max(1600, targetMs)));

    this.cursorManager.spawnPool(cursorCount, window.innerWidth, window.innerHeight);

    this.scheduler.enforceQueueBound(this.registry.getAll(), now);

    // Dispatch first wave immediately so motion starts within the first frame
    this.phase = "constructing";
    this.dispatchAvailableCursors(now);
    this.loop.start();
    this.emitMetrics(true);
  }

  private syncCursorPoolSize(): void {
    const routeCfg = resolveRouteConfig(this.config, this.routeKey);
    const allTasks = this.registry.getAll();
    const pendingOrActive = allTasks.filter(
      (t) => t.status === "queued" || t.status === "assigned" || t.status === "constructing",
    ).length;

    const target = computeTargetCursorCount(
      this.config,
      this.perfManager.getDeviceTier(),
      Math.max(6, pendingOrActive),
      this.perfManager.getQualityScale() * this.cursorMultiplier,
      routeCfg.maxCursors,
    );
    this.cursorManager.resizePool(target, window.innerWidth, window.innerHeight);
  }

  private attachMutationObserver(): void {
    if (typeof MutationObserver === "undefined" || typeof document === "undefined") return;

    this.mutationObserver = new MutationObserver((mutations) => {
      if (!this.config.enabled || !this.started) return;
      if (this.perfManager.isReducedMotion()) return;

      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.type !== "childList" || m.addedNodes.length === 0) continue;
        const targetEl = m.target instanceof Element ? m.target : null;
        if (!targetEl || targetEl.closest("[data-sce-overlay]")) continue;

        for (let j = 0; j < m.addedNodes.length; j++) {
          const node = m.addedNodes[j];
          if (node instanceof Element && !node.hasAttribute("data-sce-overlay")) {
            this.pendingMutationRoots.add(node);
          }
        }
      }

      if (this.pendingMutationRoots.size === 0 || this.mutationTimer !== null) return;
      this.mutationTimer = window.setTimeout(() => {
        this.mutationTimer = null;
        this.flushPendingMutations();
      }, this.config.performance.mutationThrottleMs);
    });

    const target = document.querySelector("main") || document.body;
    this.mutationObserver.observe(target, { childList: true, subtree: true });
  }

  private flushPendingMutations(): void {
    if (this.pendingMutationRoots.size === 0) return;
    const roots = Array.from(this.pendingMutationRoots);
    this.pendingMutationRoots.clear();

    if (this.registry.size >= this.config.performance.maxTasksPerPage) return;

    const now = performance.now();
    const discovered = [];
    for (let i = 0; i < roots.length && i < 24; i++) {
      const root = roots[i];
      if (!root.isConnected || root.closest("[data-sce-overlay]")) continue;
      if (this.initialFoldCompleted && root.closest("[data-swarm-type='hero']")) continue;
      discovered.push(...discoverDomElements(root, 40));
    }
    if (discovered.length === 0) return;

    const created = generateSwarmTasks(
      discovered,
      this.registry,
      this.config,
      this.routeKey,
      now,
      false,
    );
    if (created.length === 0) return;

    let wake = false;
    for (const task of created) {
      if (task.inViewport) {
        prepareElementForConstruction(task);
        wake = true;
      } else {
        this.viewportManager.observe(task.element);
      }
    }

    if (wake) {
      this.wakeSwarmForScroll(now);
    }
  }

  private handleElementApproach(el: Element): void {
    if (!this.config.enabled || !this.started) return;
    if (this.perfManager.isReducedMotion()) return;

    const now = performance.now();
    const existing = this.registry.getByElement(el);

    if (existing) {
      if (existing.status === "queued") {
        existing.inViewport = true;
        existing.queuedAt = Math.min(existing.queuedAt, now);
        if (existing.element.getAttribute("data-sce-state") !== "pending") {
          prepareElementForConstruction(existing);
        }
        this.wakeSwarmForScroll(now);
      }
      return;
    }

    // Section container approached — discover its unconstructed children!
    if (this.registry.size >= this.config.performance.maxTasksPerPage) return;
    const discovered = discoverDomElements(el, 48);
    if (discovered.length === 0) return;

    const created = generateSwarmTasks(
      discovered,
      this.registry,
      this.config,
      this.routeKey,
      now,
      false,
    );

    let woke = false;
    for (const task of created) {
      if (task.inViewport) {
        prepareElementForConstruction(task);
        woke = true;
      }
    }
    if (woke) {
      this.wakeSwarmForScroll(now);
    }
  }

  private handleScroll(velocityPxPerSec: number): void {
    if (!this.config.enabled || !this.started) return;
    const now = performance.now();
    const allTasks = this.registry.getAll();
    this.viewportManager.refreshTaskGeometry(allTasks, this.config.viewport.preloadMargin);

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let woke = false;

    for (let i = 0; i < allTasks.length; i++) {
      const task = allTasks[i];
      if (task.status === "completed" || task.status === "skipped" || task.status === "cancelled") {
        continue;
      }

      // Fast scroll protection: if user scrolled completely past a pending element above viewport,
      // reveal it immediately so content never appears blank when scrolling back up.
      if (velocityPxPerSec > 900 && task.rect.bottom < -120) {
        this.finishTask(task, now);
        continue;
      }

      const nowNear = isRectInViewport(task.rect, vw, vh, this.config.viewport.preloadMargin);
      task.inViewport = nowNear;
      if (nowNear && task.status === "queued") {
        woke = true;
        if (task.element.getAttribute("data-sce-state") !== "pending") {
          prepareElementForConstruction(task);
        }
      }
    }

    if (woke) {
      this.wakeSwarmForScroll(now);
    }
  }

  private handleResize(w: number, h: number): void {
    if (!this.started) return;
    this.perfManager.refreshDeviceTier();
    this.viewportManager.refreshTaskGeometry(
      this.registry.getAll(),
      this.config.viewport.preloadMargin,
    );
    if (this.active) {
      this.syncCursorPoolSize();
      this.cursorManager.resizePool(this.cursorManager.getCursors().length, w, h);
    }
  }

  private handleVisibilityChange(hidden: boolean): void {
    if (!this.config.performance.pauseWhenHidden) return;
    if (hidden) {
      this.loop.pause();
    } else if (this.active) {
      this.loop.resume();
    }
    this.emitMetrics(true);
  }

  private handleReducedMotionChange(reduced: boolean): void {
    if (reduced && this.config.performance.respectReducedMotion) {
      this.completeAll();
    }
  }

  private wakeSwarmForScroll(now: number): void {
    if (this.perfManager.isReducedMotion()) return;

    this.active = true;
    this.phase = this.initialFoldCompleted ? "scroll-building" : "constructing";

    // Re-awaken dismissed cursors cleanly for newly visible sections
    const cursors = this.cursorManager.getCursors();
    if (cursors.length === 0) {
      this.syncCursorPoolSize();
    } else {
      for (let i = 0; i < cursors.length; i++) {
        const c = cursors[i];
        if (c.state === "completed" || c.state === "returning") {
          c.state = "idle";
          c.visible = true;
          c.opacity = 0;
          c.path = null;
          c.position = { ...c.homePosition };
          c.trail = [];
        }
      }
    }

    this.dispatchAvailableCursors(now);
    if (!this.loop.isRunning() && !this.perfManager.isHidden()) {
      this.loop.start();
    }
  }

  private enforceSafetyReveal(): void {
    const now = performance.now();
    const allTasks = this.registry.getAll();
    for (const task of allTasks) {
      if (task.status === "completed" || task.status === "skipped" || task.status === "cancelled") {
        continue;
      }
      if (task.aboveTheFold || task.inViewport) {
        if (now - task.discoveredAt > this.config.timing.safetyRevealTimeoutMs - 200) {
          this.finishTask(task, now);
        }
      }
    }
  }

  private dispatchAvailableCursors(now: number): void {
    const tasks = this.registry.getSnapshot();
    const cursors = this.cursorManager.getCursors();
    const lookup = this.lookupTask;

    let activeCount = this.cursorManager.getActiveCount();
    const maxConcurrent = Math.max(
      2,
      Math.round(
        this.config.performance.maxConcurrentAnimations * this.perfManager.getQualityScale(),
      ),
    );

    for (let i = 0; i < cursors.length; i++) {
      if (activeCount >= maxConcurrent) break;
      const cursor = cursors[i];
      if (cursor.state !== "idle" && cursor.state !== "searching") continue;

      const nextTask = this.scheduler.pickNextTask(
        tasks,
        lookup,
        cursor.position.x,
        cursor.position.y,
        now,
        activeCount,
        true,
      );

      if (!nextTask) continue;
      if (!this.scheduler.assignTask(nextTask, cursor.id)) continue;

      this.cursorManager.dispatchToTask(
        cursor,
        nextTask,
        now,
        this.config.timing.travelMinMs / this.speedScale,
        this.config.timing.travelMaxMs / this.speedScale,
      );
      activeCount += 1;
    }
  }

  private finishTask(task: SwarmTask, now: number): void {
    if (task.status === "completed") return;
    task.status = "completed";
    task.completedAt = now;
    task.actualDuration = task.startedAt ? Math.round(now - task.startedAt) : 0;
    const prevCursorId = task.assignedCursorId;
    task.assignedCursorId = null;
    markElementComplete(task.element);

    if (prevCursorId) {
      const c = this.cursorManager.getCursors().find((cur) => cur.id === prevCursorId);
      if (c && c.activeTaskId === task.id) {
        c.activeTaskId = null;
        c.tasksCompleted += 1;
        c.state = "finishing";
        c.finishingStart = now;
      }
    }
  }

  private tick(now: number, deltaMs: number): boolean {
    if (!this.active) return false;
    const tickStart = performance.now();

    try {
      this.perfManager.recordFrame(deltaMs, now, this.config);

      const tasks = this.registry.getSnapshot();
      const scrollX = window.scrollX;
      const scrollY = window.scrollY;
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;

      // Pure arithmetic viewport rect sync when scroll changes (ZERO getBoundingClientRect calls!)
      if (scrollX !== this.lastScrollX || scrollY !== this.lastScrollY) {
        this.lastScrollX = scrollX;
        this.lastScrollY = scrollY;
        const margin = this.config.viewport.preloadMargin;
        for (let i = 0; i < tasks.length; i++) {
          const t = tasks[i];
          if (t.isShell || t.status === "completed" || t.status === "skipped") continue;
          const dr = t.docRect;
          const r = t.rect;
          r.left = dr.left - scrollX;
          r.x = r.left;
          r.top = dr.top - scrollY;
          r.y = r.top;
          r.right = r.left + r.width;
          r.bottom = r.top + r.height;
          t.inViewport =
            r.bottom >= -margin &&
            r.top <= vh + margin &&
            r.right >= -margin &&
            r.left <= vw + margin;
        }
      }

      const cursors = this.cursorManager.getCursors();
      const activeTasks = this.activeTasksBuffer;
      activeTasks.length = 0;
      const activeCursorTaskMap = this.activeCursorTaskMap;
      activeCursorTaskMap.clear();

      for (let i = 0; i < cursors.length; i++) {
        const c = cursors[i];
        if (c.activeTaskId && (c.state === "travelling" || c.state === "working")) {
          activeCursorTaskMap.set(c.activeTaskId, c.id);
        }
      }

      // Reconcile orphaned, disconnected, or stalled tasks so zero elements remain stuck
      const maxTaskAgeMs = this.config.timing.safetyRevealTimeoutMs;
      for (let i = 0; i < tasks.length; i++) {
        const task = tasks[i];
        if (
          task.status === "completed" ||
          task.status === "skipped" ||
          task.status === "cancelled"
        ) {
          continue;
        }
        if (!task.element.isConnected) {
          task.status = "skipped";
          task.assignedCursorId = null;
          clearElementConstructionStyles(task.element);
          continue;
        }
        if (
          (task.status === "assigned" || task.status === "constructing") &&
          !activeCursorTaskMap.has(task.id)
        ) {
          this.scheduler.releaseTask(task);
        }
        if ((task.aboveTheFold || task.inViewport) && now - task.queuedAt > maxTaskAgeMs) {
          this.finishTask(task, now);
        }
      }

      for (let i = 0; i < cursors.length; i++) {
        const cursor = cursors[i];

        if (cursor.state === "travelling") {
          const task = cursor.activeTaskId ? this.registry.getById(cursor.activeTaskId) : undefined;
          if (
            !task ||
            !task.element.isConnected ||
            task.status === "completed" ||
            task.status === "skipped"
          ) {
            if (task && task.assignedCursorId === cursor.id) {
              task.assignedCursorId = null;
              if (!task.element.isConnected) task.status = "skipped";
            }
            cursor.state = "idle";
            cursor.activeTaskId = null;
            continue;
          }
          const arrived = this.cursorManager.stepTravel(cursor, now, deltaMs, task);
          if (arrived) {
            cursor.state = "working";
            cursor.workStart = now;
            cursor.workDuration = Math.max(
              80,
              Math.round(task.estimatedDuration / Math.max(0.85, this.speedScale)),
            );
            task.status = "constructing";
            task.startedAt = now;
            const style = (task.element as HTMLElement).style;
            if (style) {
              style.willChange =
                task.type === "heading" ||
                task.type === "paragraph" ||
                task.type === "text" ||
                task.type === "image"
                  ? "clip-path, transform, opacity"
                  : "transform, opacity";
            }
          }
          activeTasks.push(task);
        } else if (cursor.state === "working") {
          const task = cursor.activeTaskId ? this.registry.getById(cursor.activeTaskId) : undefined;
          if (
            !task ||
            !task.element.isConnected ||
            task.status === "completed" ||
            task.status === "skipped"
          ) {
            if (task && task.assignedCursorId === cursor.id) {
              task.assignedCursorId = null;
              if (!task.element.isConnected) task.status = "skipped";
            }
            cursor.state = "idle";
            cursor.activeTaskId = null;
            continue;
          }
          const progress = this.cursorManager.stepWork(cursor, task, now, deltaMs);
          applyElementProgress(task, progress);
          activeTasks.push(task);
          if (progress >= 1) {
            this.finishTask(task, now);
          }
        } else if (cursor.state === "finishing") {
          this.cursorManager.stepFinishing(cursor, now);
        } else if (cursor.state === "returning") {
          this.cursorManager.stepReturning(cursor, now, deltaMs);
        }
      }

      this.cursorManager.fadeIdleTrails();
      this.dispatchAvailableCursors(now);

      // Check completion strictly for tasks currently visible inside the viewport
      let visiblePending = false;
      for (let i = 0; i < tasks.length; i++) {
        const t = tasks[i];
        if (
          (t.status === "queued" || t.status === "assigned" || t.status === "constructing") &&
          t.element.isConnected &&
          t.rect.bottom >= -40 &&
          t.rect.top <= vh + 40 &&
          t.rect.right >= -40 &&
          t.rect.left <= vw + 40
        ) {
          visiblePending = true;
          break;
        }
      }

      if (!visiblePending) {
        if (!this.initialFoldCompleted) {
          this.initialFoldCompleted = true;
          this.initialBuildMs = Math.round(now - this.runStartedAt);
        }

        let anyBusy = false;
        for (let i = 0; i < cursors.length; i++) {
          const c = cursors[i];
          if (c.state === "idle" || c.state === "searching") {
            this.cursorManager.dismissCursor(c, now);
            anyBusy = true;
          } else if (
            c.state === "finishing" ||
            c.state === "returning" ||
            c.state === "travelling" ||
            c.state === "working"
          ) {
            anyBusy = true;
          }
        }

        this.phase = anyBusy ? "completing" : "complete";
        this.emitFrame(now, activeTasks);
        this.lastTickWorkMs = performance.now() - tickStart;
        this.emitMetrics(now - this.lastMetricsEmit > 120 || !anyBusy);

        if (!anyBusy) {
          this.active = false;
          return false;
        }
        return true;
      }

      this.emitFrame(now, activeTasks);
      this.lastTickWorkMs = performance.now() - tickStart;
      if (now - this.lastMetricsEmit > 100) {
        this.emitMetrics(false);
      }

      return true;
    } catch (err) {
      this.errors += 1;
      console.error("[SCE] fatal tick error — failing open", err);
      this.completeAll();
      return false;
    }
  }

  private emitFrame(now: number, activeTasks: SwarmTask[] = []): void {
    if (this.frameListeners.size === 0) return;
    const frame: SwarmOverlayFrame = {
      now,
      scrollX: this.lastScrollX >= 0 ? this.lastScrollX : 0,
      scrollY: this.lastScrollY >= 0 ? this.lastScrollY : 0,
      viewportWidth: typeof window !== "undefined" ? window.innerWidth : 1280,
      viewportHeight: typeof window !== "undefined" ? window.innerHeight : 800,
      cursors: this.cursorManager.getCursors(),
      activeTasks,
      metrics: this.cachedMetrics,
      showLabels: this.config.showLabels,
      showWireframes: this.config.showWireframes,
      showTrails: this.config.showTrails,
      reducedMotion: this.perfManager.isReducedMotion(),
    };

    for (const listener of this.frameListeners) {
      listener(frame);
    }
  }

  private emitMetrics(force: boolean): void {
    if (this.metricsListeners.size === 0) return;
    const now = typeof performance !== "undefined" ? performance.now() : 0;
    if (!force && now - this.lastMetricsEmit < 90) return;
    this.lastMetricsEmit = now;
    const metrics = this.getMetrics();
    this.cachedMetrics = metrics;
    for (const listener of this.metricsListeners) {
      listener(metrics);
    }
  }

  private exposeDebugApi(): void {
    if (typeof window === "undefined") return;
    const api: SwarmDebugAPI = {
      enable: () => this.enable(),
      disable: () => this.disable(),
      toggle: () => (this.config.enabled ? this.disable() : this.enable()),
      replay: () => this.replay(),
      completeAll: () => this.completeAll(),
      getMetrics: () => this.getMetrics(),
      getTasks: () =>
        this.registry.getAll().map((t) => ({
          id: t.id,
          type: t.type,
          priority: t.priority,
          status: t.status,
          animation: t.animation,
          assignedCursorId: t.assignedCursorId,
          dependencyIds: [...t.dependencyIds],
          aboveTheFold: t.aboveTheFold,
          inViewport: t.inViewport,
        })),
      getCursors: () =>
        this.cursorManager.getCursors().map((c) => ({
          id: c.id,
          name: c.identity.name,
          state: c.state,
          color: c.identity.color,
          activeTaskId: c.activeTaskId,
          tasksCompleted: c.tasksCompleted,
          x: Math.round(c.position.x),
          y: Math.round(c.position.y),
        })),
      getConfig: () => this.getConfig(),
      updateConfig: (partial) => this.updateConfig(partial),
    };
    (window as Window & { __SCE__?: SwarmDebugAPI }).__SCE__ = api;
  }
}
