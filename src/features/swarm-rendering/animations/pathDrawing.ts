import type { Rect, SwarmElementType } from "../types";
import { clamp } from "../utils/geometry";

export interface WireframeSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
  perimeter: number;
  dashOffset: number;
  dimensionText: string;
}

export function borderRadiusForType(type: SwarmElementType, rect: Rect): number {
  const minSide = Math.min(rect.width, rect.height);
  switch (type) {
    case "button":
    case "badge":
      return Math.min(999, minSide / 2);
    case "card":
      return Math.min(18, minSide / 4);
    case "header":
    case "nav":
    case "footer":
      return Math.min(24, minSide / 3);
    case "icon":
    case "logo":
      return Math.min(12, minSide / 2);
    default:
      return Math.min(10, minSide / 4);
  }
}

export function computeWireframeSpec(
  rect: Rect,
  type: SwarmElementType,
  progress: number,
): WireframeSpec {
  const p = clamp(progress, 0, 1);
  const rx = borderRadiusForType(type, rect);
  const width = Math.max(2, rect.width);
  const height = Math.max(2, rect.height);
  const perimeter = Math.max(8, 2 * (width + height));
  // Draw smoothly from 0% to 100% perimeter across first 70% of task duration
  const drawProgress = clamp(p / 0.72, 0, 1);
  const dashOffset = perimeter * (1 - drawProgress);

  return {
    x: rect.left,
    y: rect.top,
    width,
    height,
    rx,
    perimeter,
    dashOffset,
    dimensionText: `${Math.round(width)}×${Math.round(height)}`,
  };
}
