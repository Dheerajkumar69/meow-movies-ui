import type { CursorIdentity, Point, SwarmCursorAgent, SwarmTask } from "./types";
import {
  buildBezierPath,
  computeCursorTilt,
  computeTravelDuration,
  easeInOutCubic,
  evaluateBezier,
} from "./animations/cursorMovement";
import { getElementWorkCursorPosition } from "./animations/elementConstruction";
import { clamp, getRectAnchor, seededUnit } from "./utils/geometry";

const COLLABORATORS: Array<{ name: string; role: string; color: string; accentSoft: string }> = [
  { name: "Aria", role: "Layout", color: "#38bdf8", accentSoft: "rgba(56,189,248,0.22)" },
  { name: "Kairo", role: "Type", color: "#f43f5e", accentSoft: "rgba(244,63,94,0.22)" },
  { name: "Mina", role: "Grid", color: "#a855f7", accentSoft: "rgba(168,85,247,0.22)" },
  { name: "Devon", role: "Motion", color: "#22c55e", accentSoft: "rgba(34,197,94,0.22)" },
  { name: "Sora", role: "Frame", color: "#f59e0b", accentSoft: "rgba(245,158,11,0.22)" },
  { name: "Tessa", role: "Color", color: "#ec4899", accentSoft: "rgba(236,72,153,0.22)" },
  { name: "Jules", role: "UI", color: "#14b8a6", accentSoft: "rgba(20,184,166,0.22)" },
  { name: "Niko", role: "Vector", color: "#6366f1", accentSoft: "rgba(99,102,241,0.22)" },
  { name: "Hana", role: "Media", color: "#fb7185", accentSoft: "rgba(251,113,133,0.22)" },
  { name: "Liam", role: "Copy", color: "#06b6d4", accentSoft: "rgba(6,182,212,0.22)" },
  { name: "Zara", role: "Tokens", color: "#eab308", accentSoft: "rgba(234,179,8,0.22)" },
  { name: "Rohan", role: "Cards", color: "#84cc16", accentSoft: "rgba(132,204,22,0.22)" },
  { name: "Maya", role: "Hero", color: "#f97316", accentSoft: "rgba(249,115,22,0.22)" },
  { name: "Theo", role: "Nav", color: "#8b5cf6", accentSoft: "rgba(139,92,246,0.22)" },
  { name: "Cleo", role: "Glass", color: "#2dd4bf", accentSoft: "rgba(45,212,191,0.22)" },
  { name: "Omar", role: "Spec", color: "#60a5fa", accentSoft: "rgba(96,165,250,0.22)" },
  { name: "Priya", role: "Align", color: "#e879f9", accentSoft: "rgba(232,121,249,0.22)" },
  { name: "Ezra", role: "Stroke", color: "#4ade80", accentSoft: "rgba(74,222,128,0.22)" },
  { name: "Nadia", role: "Scale", color: "#fbbf24", accentSoft: "rgba(251,191,36,0.22)" },
  { name: "Luca", role: "Depth", color: "#34d399", accentSoft: "rgba(52,211,153,0.22)" },
  { name: "Iris", role: "Mask", color: "#f472b6", accentSoft: "rgba(244,114,182,0.22)" },
  { name: "Kieran", role: "Path", color: "#818cf8", accentSoft: "rgba(129,140,248,0.22)" },
  { name: "Yuki", role: "Optic", color: "#22d3ee", accentSoft: "rgba(34,211,238,0.22)" },
  { name: "Sami", role: "Rhythm", color: "#a3e635", accentSoft: "rgba(163,230,53,0.22)" },
  { name: "Vera", role: "Polish", color: "#fb923c", accentSoft: "rgba(251,146,60,0.22)" },
  { name: "Noel", role: "Auto", color: "#c084fc", accentSoft: "rgba(192,132,252,0.22)" },
  { name: "Tala", role: "Snap", color: "#38bdf8", accentSoft: "rgba(56,189,248,0.22)" },
  { name: "Bram", role: "Build", color: "#f87171", accentSoft: "rgba(248,113,113,0.22)" },
  { name: "Lina", role: "Craft", color: "#2dd4bf", accentSoft: "rgba(45,212,191,0.22)" },
  { name: "Axel", role: "Wire", color: "#facc15", accentSoft: "rgba(250,204,21,0.22)" },
];

const MAX_TRAIL_POINTS = 5;

export function createCursorIdentity(index: number): CursorIdentity {
  const base = COLLABORATORS[index % COLLABORATORS.length];
  return {
    id: `cursor-${index}`,
    index,
    name: base.name,
    role: base.role,
    color: base.color,
    accentSoft: base.accentSoft,
  };
}

export function actionLabelForTask(task: SwarmTask): string {
  switch (task.type) {
    case "heading":
      return "TYPE H";
    case "paragraph":
    case "text":
      return "WRITE";
    case "button":
      return "BUILD BTN";
    case "card":
      return `${Math.round(task.rect.width)}×${Math.round(task.rect.height)}`;
    case "image":
      return "PLACE IMG";
    case "header":
    case "nav":
      return "LAYOUT";
    case "hero":
      return "FRAME";
    case "separator":
      return "STROKE";
    case "badge":
      return "BADGE";
    case "footer":
      return "FOOTER";
    case "icon":
    case "logo":
      return "VECTOR";
    default:
      return "DRAW";
  }
}

/**
 * SwarmCursorManager — Manages the dynamic cursor pool, state transitions,
 * smooth Bezier movement, trails, and spawn/dismiss animations.
 */
export class SwarmCursorManager {
  private cursors: SwarmCursorAgent[] = [];
  private maxTrail = MAX_TRAIL_POINTS;

  getCursors(): SwarmCursorAgent[] {
    return this.cursors;
  }

  getActiveCount(): number {
    let count = 0;
    for (let i = 0; i < this.cursors.length; i++) {
      const s = this.cursors[i].state;
      if (s === "travelling" || s === "working" || s === "finishing") count += 1;
    }
    return count;
  }

  spawnPool(targetCount: number, viewportW: number, viewportH: number): SwarmCursorAgent[] {
    this.cursors = [];
    for (let i = 0; i < targetCount; i++) {
      const home = this.computeHomeEdgePoint(i, targetCount, viewportW, viewportH);
      const identity = createCursorIdentity(i);
      this.cursors.push({
        id: identity.id,
        identity,
        state: "idle",
        position: { x: home.x, y: home.y },
        homePosition: { x: home.x, y: home.y },
        velocity: { x: 0, y: 0 },
        angle: 0,
        path: null,
        travelStart: 0,
        travelDuration: 220,
        workStart: 0,
        workDuration: 300,
        workProgress: 0,
        speedFactor: 0.85 + seededUnit(i * 17.3 + 2.1) * 0.34,
        activeTaskId: null,
        trail: [],
        tasksCompleted: 0,
        lastActionLabel: identity.role,
        visible: true,
        opacity: 0,
        scale: 0.9,
        finishingStart: 0,
      });
    }
    return this.cursors;
  }

  resizePool(targetCount: number, viewportW: number, viewportH: number): SwarmCursorAgent[] {
    if (this.cursors.length === targetCount) {
      for (let i = 0; i < this.cursors.length; i++) {
        this.cursors[i].homePosition = this.computeHomeEdgePoint(
          i,
          targetCount,
          viewportW,
          viewportH,
        );
      }
      return this.cursors;
    }

    if (targetCount > this.cursors.length) {
      for (let i = this.cursors.length; i < targetCount; i++) {
        const home = this.computeHomeEdgePoint(i, targetCount, viewportW, viewportH);
        const identity = createCursorIdentity(i);
        this.cursors.push({
          id: identity.id,
          identity,
          state: "idle",
          position: { x: home.x, y: home.y },
          homePosition: { x: home.x, y: home.y },
          velocity: { x: 0, y: 0 },
          angle: 0,
          path: null,
          travelStart: 0,
          travelDuration: 220,
          workStart: 0,
          workDuration: 300,
          workProgress: 0,
          speedFactor: 0.85 + seededUnit(i * 17.3 + 2.1) * 0.34,
          activeTaskId: null,
          trail: [],
          tasksCompleted: 0,
          lastActionLabel: identity.role,
          visible: true,
          opacity: 0,
          scale: 0.9,
          finishingStart: 0,
        });
      }
    } else {
      // Only shrink idle/completed cursors first; active ones finish cleanly
      const kept = this.cursors.slice(0, targetCount);
      const extras = this.cursors.slice(targetCount).filter((c) => c.activeTaskId !== null);
      this.cursors = [...kept, ...extras];
    }

    return this.cursors;
  }

  private computeHomeEdgePoint(index: number, total: number, vw: number, vh: number): Point {
    const perimeterSlot = index / Math.max(1, total);
    if (perimeterSlot < 0.35) {
      // Top edge
      const t = perimeterSlot / 0.35;
      return { x: vw * (0.08 + t * 0.84), y: -28 };
    }
    if (perimeterSlot < 0.65) {
      // Right edge
      const t = (perimeterSlot - 0.35) / 0.3;
      return { x: vw + 32, y: vh * (0.1 + t * 0.78) };
    }
    if (perimeterSlot < 0.88) {
      // Left edge
      const t = (perimeterSlot - 0.65) / 0.23;
      return { x: -32, y: vh * (0.14 + t * 0.72) };
    }
    // Bottom edge
    const t = (perimeterSlot - 0.88) / 0.12;
    return { x: vw * (0.2 + t * 0.6), y: vh + 32 };
  }

  dispatchToTask(
    cursor: SwarmCursorAgent,
    task: SwarmTask,
    now: number,
    travelMinMs: number,
    travelMaxMs: number,
  ): void {
    const targetAnchor =
      task.type === "heading" || task.type === "paragraph" || task.type === "text"
        ? getRectAnchor(task.rect, "left-center")
        : getRectAnchor(task.rect, "top-left");

    const seed = cursor.identity.index * 31.7 + now * 0.003 + task.rect.left * 0.11;
    cursor.path = buildBezierPath({ ...cursor.position }, targetAnchor, seed);
    cursor.travelStart = now;
    cursor.travelDuration = computeTravelDuration(
      cursor.position,
      targetAnchor,
      cursor.speedFactor,
      travelMinMs,
      travelMaxMs,
    );
    cursor.activeTaskId = task.id;
    cursor.state = "travelling";
    cursor.workProgress = 0;
    cursor.lastActionLabel = actionLabelForTask(task);
    cursor.visible = true;
  }

  dismissCursor(cursor: SwarmCursorAgent, now: number): void {
    if (cursor.state === "returning" || cursor.state === "completed") return;
    cursor.activeTaskId = null;
    cursor.path = buildBezierPath(
      { ...cursor.position },
      { ...cursor.homePosition },
      cursor.identity.index * 19 + now * 0.01,
    );
    cursor.travelStart = now;
    cursor.travelDuration = 380 + (cursor.identity.index % 5) * 45;
    cursor.state = "returning";
  }

  recordTrail(cursor: SwarmCursorAgent): void {
    const { x, y } = cursor.position;
    if (typeof window !== "undefined") {
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) {
        return;
      }
    }
    const last = cursor.trail[cursor.trail.length - 1];
    if (!last) {
      cursor.trail.push({ x, y });
      return;
    }
    const stepDist = Math.hypot(x - last.x, y - last.y);
    if (stepDist > 160) {
      // Reset trail across large leaps so we never draw harsh screen-spanning laser lines
      cursor.trail = [{ x, y }];
      return;
    }
    if (stepDist > 4) {
      cursor.trail.push({ x, y });
      if (cursor.trail.length > this.maxTrail) {
        cursor.trail.shift();
      }
    }
  }

  stepTravel(
    cursor: SwarmCursorAgent,
    now: number,
    deltaMs: number,
    targetTask?: SwarmTask,
  ): boolean {
    if (!cursor.path) return true;

    // Keep destination locked to live viewport coordinates while travelling during scroll
    if (targetTask) {
      const liveAnchor =
        targetTask.type === "heading" ||
        targetTask.type === "paragraph" ||
        targetTask.type === "text"
          ? getRectAnchor(targetTask.rect, "left-center")
          : getRectAnchor(targetTask.rect, "top-left");
      cursor.path.end = liveAnchor;
    }

    const t = clamp((now - cursor.travelStart) / Math.max(1, cursor.travelDuration), 0, 1);
    const eased = easeInOutCubic(t);
    const prevX = cursor.position.x;
    const prevY = cursor.position.y;
    const next = evaluateBezier(cursor.path, eased);

    cursor.position.x = next.x;
    cursor.position.y = next.y;
    const dtSec = Math.max(0.008, deltaMs / 1000);
    cursor.velocity.x = (next.x - prevX) / dtSec;
    cursor.velocity.y = (next.y - prevY) / dtSec;
    cursor.angle = computeCursorTilt(cursor.velocity.x, cursor.velocity.y);
    cursor.opacity = Math.min(1, cursor.opacity + deltaMs / 120);
    cursor.scale = 1;
    this.recordTrail(cursor);

    return t >= 1;
  }

  stepWork(cursor: SwarmCursorAgent, task: SwarmTask, now: number, deltaMs: number): number {
    const progress = clamp((now - cursor.workStart) / Math.max(1, cursor.workDuration), 0, 1);
    cursor.workProgress = progress;

    const prevX = cursor.position.x;
    const prevY = cursor.position.y;
    const next = getElementWorkCursorPosition(task, progress, task.rect);

    cursor.position.x = next.x;
    cursor.position.y = next.y;
    const dtSec = Math.max(0.008, deltaMs / 1000);
    cursor.velocity.x = (next.x - prevX) / dtSec;
    cursor.velocity.y = (next.y - prevY) / dtSec;
    cursor.angle = computeCursorTilt(cursor.velocity.x, cursor.velocity.y) * 0.6;
    cursor.opacity = 1;
    cursor.scale = 0.96 + Math.sin(progress * Math.PI) * 0.08;
    this.recordTrail(cursor);

    return progress;
  }

  stepFinishing(cursor: SwarmCursorAgent, now: number): boolean {
    const elapsed = now - cursor.finishingStart;
    cursor.scale = 1 + Math.max(0, 1 - elapsed / 120) * 0.14;
    cursor.angle *= 0.82;
    if (elapsed >= 90) {
      cursor.state = "idle";
      cursor.activeTaskId = null;
      return true;
    }
    return false;
  }

  stepReturning(cursor: SwarmCursorAgent, now: number, deltaMs: number): boolean {
    if (!cursor.path) {
      cursor.state = "completed";
      cursor.opacity = 0;
      cursor.visible = false;
      return true;
    }
    const t = clamp((now - cursor.travelStart) / Math.max(1, cursor.travelDuration), 0, 1);
    const eased = easeInOutCubic(t);
    const prevX = cursor.position.x;
    const prevY = cursor.position.y;
    const next = evaluateBezier(cursor.path, eased);

    cursor.position.x = next.x;
    cursor.position.y = next.y;
    const dtSec = Math.max(0.008, deltaMs / 1000);
    cursor.velocity.x = (next.x - prevX) / dtSec;
    cursor.velocity.y = (next.y - prevY) / dtSec;
    cursor.angle = computeCursorTilt(cursor.velocity.x, cursor.velocity.y);
    cursor.opacity = clamp(1 - t * 1.15, 0, 1);
    cursor.scale = 1 - t * 0.18;
    this.recordTrail(cursor);

    if (t >= 1) {
      cursor.state = "completed";
      cursor.visible = false;
      cursor.opacity = 0;
      cursor.trail = [];
      return true;
    }
    return false;
  }

  fadeIdleTrails(): void {
    for (let i = 0; i < this.cursors.length; i++) {
      const c = this.cursors[i];
      if ((c.state === "idle" || c.state === "completed") && c.trail.length > 0) {
        c.trail.shift();
      }
    }
  }
}
