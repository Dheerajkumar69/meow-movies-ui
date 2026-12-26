import type { DeviceTier, SwarmConfig, SwarmRouteConfig } from "./types";

const STORAGE_KEY = "meowmovies:sce-config";

export const DEFAULT_SWARM_CONFIG: SwarmConfig = {
  enabled: true,
  showLabels: true,
  showHud: true,
  showWireframes: true,
  showTrails: true,
  replayOnRouteChange: true,
  replayOnReverseScroll: false,

  cursors: {
    desktop: 25,
    laptop: 16,
    tablet: 8,
    mobile: 5,
    low: 3,
    min: 2,
    max: 30,
  },

  timing: {
    initialTarget: 3200,
    minTaskDuration: 110,
    maxTaskDuration: 460,
    travelMinMs: 90,
    travelMaxMs: 260,
    staggerCapMs: 140,
    safetyRevealTimeoutMs: 4200,
  },

  viewport: {
    preloadMargin: 280,
    priorityMargin: 560,
    rootMargin: "280px 0px 280px 0px",
  },

  animation: {
    cursorMovement: true,
    textConstruction: true,
    headingConstruction: true,
    cardConstruction: true,
    buttonConstruction: true,
    imageConstruction: true,
    borderDrawing: true,
    iconConstruction: true,
  },

  performance: {
    adaptiveQuality: true,
    pauseWhenHidden: true,
    respectReducedMotion: true,
    maxConcurrentAnimations: 16,
    maxQueueSize: 420,
    maxTasksPerPage: 360,
    mutationThrottleMs: 180,
    resizeThrottleMs: 160,
    scrollThrottleMs: 60,
    targetFps: 60,
    degradeFpsThreshold: 32,
  },

  routes: {
    "/watch": { enabled: false, minimal: true },
    "/party/": { enabled: true, maxCursors: 10, initialTarget: 2200, minimal: true },
  },
};

export interface PersistedSwarmPrefs {
  enabled?: boolean;
  showLabels?: boolean;
  showHud?: boolean;
  showWireframes?: boolean;
  showTrails?: boolean;
  cursorMultiplier?: number;
}

export function loadPersistedSwarmPrefs(): PersistedSwarmPrefs {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as PersistedSwarmPrefs;
  } catch {
    return {};
  }
}

export function savePersistedSwarmPrefs(prefs: PersistedSwarmPrefs): void {
  if (typeof window === "undefined") return;
  try {
    const current = loadPersistedSwarmPrefs();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...current, ...prefs }));
  } catch {
    // ignore storage errors
  }
}

export function resolveRouteConfig(config: SwarmConfig, pathname: string): SwarmRouteConfig {
  const normalized = pathname || "/";
  if (config.routes[normalized]) return config.routes[normalized];

  // Prefix matching for dynamic routes such as /watch/550 or /party/ABC123
  for (const [prefix, routeCfg] of Object.entries(config.routes)) {
    if (prefix !== "/" && normalized.startsWith(prefix)) {
      return routeCfg;
    }
  }
  return {};
}

export function detectDeviceTier(): DeviceTier {
  if (typeof window === "undefined") return "desktop";

  const width = window.innerWidth || 1280;
  const nav = navigator as Navigator & { deviceMemory?: number; hardwareConcurrency?: number };
  const cores = typeof nav.hardwareConcurrency === "number" ? nav.hardwareConcurrency : 8;
  const memory = typeof nav.deviceMemory === "number" ? nav.deviceMemory : 8;

  if (cores <= 2 || memory <= 2) return "low";
  if (width < 640) return "mobile";
  if (width < 1024) return "tablet";
  if (width < 1360) return "laptop";
  return "desktop";
}

export function computeTargetCursorCount(
  config: SwarmConfig,
  tier: DeviceTier,
  taskCount: number,
  qualityScale = 1,
  routeMax?: number,
): number {
  const baseMap: Record<DeviceTier, number> = {
    desktop: config.cursors.desktop,
    laptop: config.cursors.laptop,
    tablet: config.cursors.tablet,
    mobile: config.cursors.mobile,
    low: config.cursors.low,
  };

  let desired = baseMap[tier] ?? config.cursors.desktop;

  // Adapt to page complexity: don't spawn 25 idle cursors for a tiny 4-element page
  if (taskCount > 0) {
    const complexityCap = Math.max(config.cursors.min, Math.ceil(taskCount * 0.72));
    desired = Math.min(desired, Math.max(4, complexityCap));
  }

  // Apply adaptive performance throttling factor
  desired = Math.round(desired * Math.max(0.25, Math.min(1, qualityScale)));

  if (typeof routeMax === "number") {
    desired = Math.min(desired, routeMax);
  }

  return Math.max(config.cursors.min, Math.min(config.cursors.max, desired));
}

export function mergeSwarmConfig(base: SwarmConfig, override?: Partial<SwarmConfig>): SwarmConfig {
  if (!override) return base;
  return {
    ...base,
    ...override,
    cursors: { ...base.cursors, ...(override.cursors ?? {}) },
    timing: { ...base.timing, ...(override.timing ?? {}) },
    viewport: { ...base.viewport, ...(override.viewport ?? {}) },
    animation: { ...base.animation, ...(override.animation ?? {}) },
    performance: { ...base.performance, ...(override.performance ?? {}) },
    routes: { ...base.routes, ...(override.routes ?? {}) },
  };
}
