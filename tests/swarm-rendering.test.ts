import { describe, it, expect } from "bun:test";
import {
  DEFAULT_SWARM_CONFIG,
  SwarmCursorManager,
  SwarmScheduler,
  SwarmTaskRegistry,
  computeTargetCursorCount,
  createCursorIdentity,
  resolveRouteConfig,
} from "../src/features/swarm-rendering";
import {
  buildBezierPath,
  computeTravelDuration,
  evaluateBezier,
} from "../src/features/swarm-rendering/animations/cursorMovement";
import { computeWireframeSpec } from "../src/features/swarm-rendering/animations/pathDrawing";
import type { SwarmTask } from "../src/features/swarm-rendering/types";

function makeTask(id: string, overrides: Partial<SwarmTask> = {}): SwarmTask {
  const mockEl = { isConnected: true } as unknown as Element;
  const rect = overrides.rect ?? {
    x: 100,
    y: 120,
    width: 200,
    height: 120,
    top: 120,
    right: 300,
    bottom: 240,
    left: 100,
  };
  return {
    id,
    element: mockEl,
    type: "card",
    animation: "draw",
    priority: 5,
    basePriority: 5,
    rect,
    docRect: rect,
    parentId: null,
    childIds: [],
    dependencyIds: [],
    status: "queued",
    assignedCursorId: null,
    estimatedDuration: 280,
    actualDuration: 0,
    discoveredAt: 0,
    queuedAt: 0,
    startedAt: null,
    completedAt: null,
    visible: true,
    inViewport: true,
    viewportDistance: 0,
    aboveTheFold: true,
    isShell: false,
    routeKey: "/",
    retries: 0,
    label: id,
    imageReady: true,
    ...overrides,
  };
}

describe("Swarm Construction Engine (SCE)", () => {
  it("sizes cursor swarm dynamically per device tier and complexity", () => {
    expect(computeTargetCursorCount(DEFAULT_SWARM_CONFIG, "desktop", 60, 1)).toBe(25);
    expect(computeTargetCursorCount(DEFAULT_SWARM_CONFIG, "laptop", 60, 1)).toBe(16);
    expect(computeTargetCursorCount(DEFAULT_SWARM_CONFIG, "tablet", 60, 1)).toBe(8);
    expect(computeTargetCursorCount(DEFAULT_SWARM_CONFIG, "mobile", 60, 1)).toBe(5);
    expect(computeTargetCursorCount(DEFAULT_SWARM_CONFIG, "low", 60, 1)).toBe(3);

    // Scales down for simple pages
    expect(computeTargetCursorCount(DEFAULT_SWARM_CONFIG, "desktop", 6, 1)).toBeLessThanOrEqual(6);
    // Respects adaptive quality degradation
    expect(computeTargetCursorCount(DEFAULT_SWARM_CONFIG, "desktop", 60, 0.5)).toBe(13);
    // Never exceeds max or drops below min
    expect(computeTargetCursorCount(DEFAULT_SWARM_CONFIG, "desktop", 500, 1)).toBeLessThanOrEqual(
      DEFAULT_SWARM_CONFIG.cursors.max,
    );
    expect(computeTargetCursorCount(DEFAULT_SWARM_CONFIG, "low", 1, 0.1)).toBeGreaterThanOrEqual(
      DEFAULT_SWARM_CONFIG.cursors.min,
    );
  });

  it("resolves per-route configuration including prefix matches", () => {
    expect(resolveRouteConfig(DEFAULT_SWARM_CONFIG, "/watch/550").enabled).toBe(false);
    expect(resolveRouteConfig(DEFAULT_SWARM_CONFIG, "/party/ABC123").maxCursors).toBe(10);
    expect(resolveRouteConfig(DEFAULT_SWARM_CONFIG, "/movies")).toEqual({});
  });

  it("deduplicates elements inside SwarmTaskRegistry", () => {
    const registry = new SwarmTaskRegistry();
    const sharedEl = { tagName: "DIV" } as unknown as Element;
    const t1 = makeTask("t1", { element: sharedEl });
    const t2 = makeTask("t2", { element: sharedEl });

    expect(registry.register(t1)).toBe(true);
    expect(registry.register(t2)).toBe(false);
    expect(registry.size).toBe(1);
    expect(registry.getByElement(sharedEl)?.id).toBe("t1");
    expect(registry.getCounts().pending).toBe(1);

    registry.update("t1", { status: "completed" });
    expect(registry.getCounts().completed).toBe(1);
    expect(registry.getCounts().pending).toBe(0);
  });

  it("preserves shell tasks when clearing a route on navigation", () => {
    const registry = new SwarmTaskRegistry();
    const shell = makeTask("shell-1", { isShell: true, routeKey: "/" });
    const body = makeTask("body-1", { isShell: false, routeKey: "/" });
    registry.register(shell);
    registry.register(body);

    const removed = registry.clearRoute("/", true);
    expect(removed.map((t) => t.id)).toEqual(["body-1"]);
    expect(registry.getById("shell-1")).toBeDefined();
    expect(registry.getById("body-1")).toBeUndefined();
  });

  it("prioritizes critical above-the-fold tasks and prevents duplicate assignment", () => {
    const scheduler = new SwarmScheduler({
      maxConcurrentAnimations: 10,
      maxQueueSize: 50,
      starvationBoostMs: 400,
    });

    const footer = makeTask("footer", {
      type: "footer",
      priority: 8,
      inViewport: false,
      aboveTheFold: false,
      viewportDistance: 900,
    });
    const card = makeTask("card", { type: "card", priority: 5, inViewport: true });
    const header = makeTask("header", {
      type: "header",
      priority: 1,
      inViewport: true,
      isShell: true,
    });
    const tasks = [footer, card, header];
    const lookup = (id: string) => tasks.find((t) => t.id === id);

    const picked1 = scheduler.pickNextTask(tasks, lookup, 100, 100, 1000, 0, true);
    expect(picked1?.id).toBe("header");

    expect(scheduler.assignTask(picked1!, "cursor-0")).toBe(true);
    // Double assignment must fail atomically
    expect(scheduler.assignTask(picked1!, "cursor-1")).toBe(false);

    const picked2 = scheduler.pickNextTask(tasks, lookup, 100, 100, 1000, 1, true);
    expect(picked2?.id).toBe("card");
  });

  it("respects parent-child dependencies and breaks accidental cycles", () => {
    const scheduler = new SwarmScheduler({
      maxConcurrentAnimations: 10,
      maxQueueSize: 50,
      starvationBoostMs: 400,
    });

    const parent = makeTask("parent", { type: "card", priority: 5 });
    const child = makeTask("child", { type: "heading", priority: 2, dependencyIds: ["parent"] });
    const lookup = (id: string) => (id === "parent" ? parent : id === "child" ? child : undefined);

    expect(scheduler.areDependenciesSatisfied(child, lookup, 100)).toBe(false);
    // Once parent starts constructing and crosses staged release threshold, child unlocks
    parent.status = "constructing";
    parent.startedAt = 0;
    expect(scheduler.areDependenciesSatisfied(child, lookup, 120)).toBe(true);

    // Cycle breaker
    const a = makeTask("a", { dependencyIds: ["b"] });
    const b = makeTask("b", { dependencyIds: ["a"] });
    const broken = scheduler.breakCycles([a, b], (id) => (id === "a" ? a : b));
    expect(broken).toBe(1);
  });

  it("applies starvation aging and enforces bounded queues", () => {
    const scheduler = new SwarmScheduler({
      maxConcurrentAnimations: 10,
      maxQueueSize: 2,
      starvationBoostMs: 300,
    });

    const freshLow = makeTask("fresh", { priority: 6, queuedAt: 1000 });
    const starvedLow = makeTask("starved", { priority: 6, queuedAt: 0 });
    const urgent = makeTask("urgent", { priority: 1, queuedAt: 1000 });

    expect(scheduler.computeEffectivePriority(starvedLow, 2000)).toBeLessThan(
      scheduler.computeEffectivePriority(freshLow, 2000),
    );

    const dropped = scheduler.enforceQueueBound([freshLow, starvedLow, urgent], 2000);
    expect(dropped.length).toBe(1);
    expect(dropped[0].status).toBe("skipped");
  });

  it("generates smooth distinct collaborator cursors and Bezier trajectories", () => {
    const manager = new SwarmCursorManager();
    const pool = manager.spawnPool(25, 1440, 900);
    expect(pool.length).toBe(25);

    const names = new Set(pool.map((c) => c.identity.name));
    expect(names.size).toBe(25);

    const p = buildBezierPath({ x: 0, y: 0 }, { x: 400, y: 300 }, 42);
    const start = evaluateBezier(p, 0);
    const mid = evaluateBezier(p, 0.5);
    const end = evaluateBezier(p, 1);

    expect(start.x).toBeCloseTo(0, 1);
    expect(start.y).toBeCloseTo(0, 1);
    expect(end.x).toBeCloseTo(400, 1);
    expect(end.y).toBeCloseTo(300, 1);
    // Arc offset ensures it isn't strictly linear at midpoint
    expect(Math.hypot(mid.x - 200, mid.y - 150)).toBeGreaterThan(5);

    const dur = computeTravelDuration({ x: 0, y: 0 }, { x: 500, y: 0 }, 1, 110, 360);
    expect(dur).toBeGreaterThanOrEqual(110);
    expect(dur).toBeLessThanOrEqual(360);
  });

  it("computes wireframe drawing specs accurately", () => {
    const spec0 = computeWireframeSpec(
      { x: 10, y: 20, width: 100, height: 50, top: 20, right: 110, bottom: 70, left: 10 },
      "button",
      0,
    );
    const spec1 = computeWireframeSpec(
      { x: 10, y: 20, width: 100, height: 50, top: 20, right: 110, bottom: 70, left: 10 },
      "button",
      1,
    );
    expect(spec0.dashOffset).toBe(spec0.perimeter);
    expect(spec1.dashOffset).toBe(0);
    expect(spec1.dimensionText).toBe("100×50");
    expect(createCursorIdentity(0).color).toMatch(/^#/);
  });
});
