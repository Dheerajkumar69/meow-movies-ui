import type { Point, Rect } from "../types";

export function toRect(domRect: DOMRect | Rect): Rect {
  const x = domRect.left;
  const y = domRect.top;
  const width = domRect.width;
  const height = domRect.height;
  return {
    x,
    y,
    width,
    height,
    top: y,
    right: x + width,
    bottom: y + height,
    left: x,
  };
}

export function rectToDocRect(rect: Rect, scrollX = 0, scrollY = 0): Rect {
  return {
    x: rect.x + scrollX,
    y: rect.y + scrollY,
    width: rect.width,
    height: rect.height,
    top: rect.top + scrollY,
    right: rect.right + scrollX,
    bottom: rect.bottom + scrollY,
    left: rect.left + scrollX,
  };
}

export function docRectToViewport(docRect: Rect, scrollX = 0, scrollY = 0): Rect {
  return {
    x: docRect.x - scrollX,
    y: docRect.y - scrollY,
    width: docRect.width,
    height: docRect.height,
    top: docRect.top - scrollY,
    right: docRect.right - scrollX,
    bottom: docRect.bottom - scrollY,
    left: docRect.left - scrollX,
  };
}

export function getElementRect(el: Element): Rect {
  if (typeof el.getBoundingClientRect !== "function") {
    return { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0 };
  }
  return toRect(el.getBoundingClientRect());
}

export function isRectValid(rect: Rect, minW = 4, minH = 4): boolean {
  return (
    rect.width >= minW && rect.height >= minH && Number.isFinite(rect.x) && Number.isFinite(rect.y)
  );
}

export function isRectInViewport(
  rect: Rect,
  viewportW: number,
  viewportH: number,
  margin = 0,
): boolean {
  return (
    rect.bottom >= -margin &&
    rect.top <= viewportH + margin &&
    rect.right >= -margin &&
    rect.left <= viewportW + margin
  );
}

export function getViewportDistance(rect: Rect, viewportH: number): number {
  if (rect.bottom >= 0 && rect.top <= viewportH) return 0;
  if (rect.top > viewportH) return rect.top - viewportH;
  return -rect.bottom;
}

export function distance(a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.hypot(dx, dy);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function rectsOverlap(a: Rect, b: Rect, tolerance = 0): boolean {
  return !(
    a.right + tolerance < b.left ||
    a.left - tolerance > b.right ||
    a.bottom + tolerance < b.top ||
    a.top - tolerance > b.bottom
  );
}

export function getRectAnchor(
  rect: Rect,
  anchor: "top-left" | "left-center" | "center" | "top-center" | "bottom-right" = "top-left",
): Point {
  switch (anchor) {
    case "left-center":
      return { x: rect.left + Math.min(12, rect.width * 0.2), y: rect.top + rect.height * 0.5 };
    case "center":
      return { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 };
    case "top-center":
      return { x: rect.left + rect.width * 0.5, y: rect.top + Math.min(10, rect.height * 0.25) };
    case "bottom-right":
      return { x: rect.right, y: rect.bottom };
    case "top-left":
    default:
      return { x: rect.left, y: rect.top };
  }
}

export function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seededUnit(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}
