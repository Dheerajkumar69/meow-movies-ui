import type { BezierPath, Point } from "../types";
import { clamp, distance, seededUnit } from "../utils/geometry";

export function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutQuint(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 5);
}

/**
 * Creates a smooth curved cubic Bezier path with natural lateral arc variation
 * so cursors glide like human collaborators instead of straight robotic lines.
 */
export function buildBezierPath(start: Point, end: Point, seed: number): BezierPath {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.max(1, Math.hypot(dx, dy));

  // Perpendicular unit normal for organic arc offset
  const nx = -dy / len;
  const ny = dx / len;

  const side = seededUnit(seed + 1.3) > 0.5 ? 1 : -1;
  const arcMagnitude = clamp(len * (0.14 + seededUnit(seed + 4.7) * 0.22), 18, 120);
  const skew = 0.28 + seededUnit(seed + 9.1) * 0.14;

  const cp1: Point = {
    x: start.x + dx * skew + nx * arcMagnitude * side,
    y: start.y + dy * skew + ny * arcMagnitude * side,
  };

  const cp2: Point = {
    x:
      start.x +
      dx * (1 - skew) +
      nx * arcMagnitude * side * (0.55 + seededUnit(seed + 12.4) * 0.35),
    y:
      start.y +
      dy * (1 - skew) +
      ny * arcMagnitude * side * (0.55 + seededUnit(seed + 12.4) * 0.35),
  };

  return { start, cp1, cp2, end };
}

export function evaluateBezier(path: BezierPath, t: number): Point {
  const u = clamp(t, 0, 1);
  const inv = 1 - u;
  const inv2 = inv * inv;
  const inv3 = inv2 * inv;
  const u2 = u * u;
  const u3 = u2 * u;

  return {
    x:
      inv3 * path.start.x + 3 * inv2 * u * path.cp1.x + 3 * inv * u2 * path.cp2.x + u3 * path.end.x,
    y:
      inv3 * path.start.y + 3 * inv2 * u * path.cp1.y + 3 * inv * u2 * path.cp2.y + u3 * path.end.y,
  };
}

export function computeTravelDuration(
  start: Point,
  end: Point,
  speedFactor: number,
  minMs: number,
  maxMs: number,
): number {
  const d = distance(start, end);
  // Scales logarithmically-linearly so short hops feel snappy and long hops stay fluid
  const raw = (minMs + Math.sqrt(d) * 9.5) / clamp(speedFactor, 0.72, 1.35);
  return Math.round(clamp(raw, minMs, maxMs));
}

export function computeCursorTilt(vx: number, vy: number): number {
  const tilt = clamp(vx * 0.018 + vy * 0.006, -18, 18);
  return tilt;
}
