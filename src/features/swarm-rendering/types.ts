export type SwarmElementType =
  | "header"
  | "nav"
  | "logo"
  | "hero"
  | "heading"
  | "text"
  | "paragraph"
  | "button"
  | "link"
  | "image"
  | "icon"
  | "card"
  | "container"
  | "grid"
  | "flex"
  | "separator"
  | "badge"
  | "input"
  | "footer"
  | "modal"
  | "sidebar";

export type SwarmAnimationKind =
  | "auto"
  | "draw"
  | "write"
  | "wipe"
  | "build"
  | "stroke"
  | "reveal"
  | "aperture"
  | "heading";

export type SwarmTaskStatus =
  | "discovered"
  | "queued"
  | "assigned"
  | "constructing"
  | "completed"
  | "cancelled"
  | "skipped";

export type SwarmCursorState =
  | "idle"
  | "searching"
  | "travelling"
  | "working"
  | "finishing"
  | "returning"
  | "completed";

export type DeviceTier = "desktop" | "laptop" | "tablet" | "mobile" | "low";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface BezierPath {
  start: Point;
  cp1: Point;
  cp2: Point;
  end: Point;
}

export interface SwarmTask {
  id: string;
  element: Element;
  type: SwarmElementType;
  animation: SwarmAnimationKind;
  priority: number; // 1 (highest) - 8 (lowest)
  basePriority: number;
  group?: string;
  rect: Rect;
  docRect: Rect; // document-relative coordinates for scroll stability
  parentId: string | null;
  childIds: string[];
  dependencyIds: string[];
  status: SwarmTaskStatus;
  assignedCursorId: string | null;
  estimatedDuration: number;
  actualDuration: number;
  discoveredAt: number;
  queuedAt: number;
  startedAt: number | null;
  completedAt: number | null;
  visible: boolean;
  inViewport: boolean;
  viewportDistance: number;
  aboveTheFold: boolean;
  isShell: boolean;
  routeKey: string;
  retries: number;
  label: string;
  imageReady: boolean;
}

export interface CursorIdentity {
  id: string;
  index: number;
  name: string;
  role: string;
  color: string;
  accentSoft: string;
}

export interface SwarmCursorAgent {
  id: string;
  identity: CursorIdentity;
  state: SwarmCursorState;
  position: Point;
  homePosition: Point;
  velocity: Point;
  angle: number;
  path: BezierPath | null;
  travelStart: number;
  travelDuration: number;
  workStart: number;
  workDuration: number;
  workProgress: number;
  speedFactor: number;
  activeTaskId: string | null;
  trail: Point[];
  tasksCompleted: number;
  lastActionLabel: string;
  visible: boolean;
  opacity: number;
  scale: number;
  finishingStart: number;
}

export interface SwarmRouteConfig {
  enabled?: boolean;
  maxCursors?: number;
  initialTarget?: number;
  minimal?: boolean;
}

export interface SwarmConfig {
  enabled: boolean;
  showLabels: boolean;
  showHud: boolean;
  showWireframes: boolean;
  showTrails: boolean;
  replayOnRouteChange: boolean;
  replayOnReverseScroll: boolean;
  cursors: {
    desktop: number;
    laptop: number;
    tablet: number;
    mobile: number;
    low: number;
    min: number;
    max: number;
  };
  timing: {
    initialTarget: number;
    minTaskDuration: number;
    maxTaskDuration: number;
    travelMinMs: number;
    travelMaxMs: number;
    staggerCapMs: number;
    safetyRevealTimeoutMs: number;
  };
  viewport: {
    preloadMargin: number;
    priorityMargin: number;
    rootMargin: string;
  };
  animation: {
    cursorMovement: boolean;
    textConstruction: boolean;
    headingConstruction: boolean;
    cardConstruction: boolean;
    buttonConstruction: boolean;
    imageConstruction: boolean;
    borderDrawing: boolean;
    iconConstruction: boolean;
  };
  performance: {
    adaptiveQuality: boolean;
    pauseWhenHidden: boolean;
    respectReducedMotion: boolean;
    maxConcurrentAnimations: number;
    maxQueueSize: number;
    maxTasksPerPage: number;
    mutationThrottleMs: number;
    resizeThrottleMs: number;
    scrollThrottleMs: number;
    targetFps: number;
    degradeFpsThreshold: number;
  };
  routes: Record<string, SwarmRouteConfig>;
}

export interface SwarmMetrics {
  active: boolean;
  phase:
    | "idle"
    | "initializing"
    | "constructing"
    | "scroll-building"
    | "completing"
    | "complete"
    | "disabled";
  routeKey: string;
  deviceTier: DeviceTier;
  cursorCount: number;
  activeCursors: number;
  totalTasks: number;
  pendingTasks: number;
  assignedTasks: number;
  constructingTasks: number;
  completedTasks: number;
  cancelledTasks: number;
  progress: number;
  fps: number;
  avgFrameMs: number;
  workMs: number;
  droppedFrames: number;
  elapsedMs: number;
  initialBuildMs: number | null;
  qualityScale: number;
  reducedMotion: boolean;
  paused: boolean;
  errors: number;
}

export interface SwarmOverlayFrame {
  now: number;
  scrollX: number;
  scrollY: number;
  viewportWidth: number;
  viewportHeight: number;
  cursors: SwarmCursorAgent[];
  activeTasks: SwarmTask[];
  metrics: SwarmMetrics;
  showLabels: boolean;
  showWireframes: boolean;
  showTrails: boolean;
  reducedMotion: boolean;
}

export interface SwarmDebugAPI {
  enable: () => void;
  disable: () => void;
  toggle: () => void;
  replay: () => void;
  completeAll: () => void;
  getMetrics: () => SwarmMetrics;
  getTasks: () => Array<{
    id: string;
    type: SwarmElementType;
    priority: number;
    status: SwarmTaskStatus;
    animation: SwarmAnimationKind;
    assignedCursorId: string | null;
    dependencyIds: string[];
    aboveTheFold: boolean;
    inViewport: boolean;
  }>;
  getCursors: () => Array<{
    id: string;
    name: string;
    state: SwarmCursorState;
    color: string;
    activeTaskId: string | null;
    tasksCompleted: number;
    x: number;
    y: number;
  }>;
  getConfig: () => SwarmConfig;
  updateConfig: (partial: Partial<SwarmConfig>) => void;
}
