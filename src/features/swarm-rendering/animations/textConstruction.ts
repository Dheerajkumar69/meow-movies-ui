import type { Point, Rect, SwarmTask } from "../types";
import { clamp } from "../utils/geometry";
import { easeOutQuint } from "./cursorMovement";

/**
 * Accessibility-safe text & heading construction.
 * Never mutates or splits React text nodes — uses progressive CSS clip-path masking
 * and a tiny cursor-guided writing coordinate so screen readers & React reconciliation stay 100% intact.
 */
export function getTextWritePosition(task: SwarmTask, progress: number, rect: Rect): Point {
  const p = clamp(progress, 0, 1);
  const lineHeight =
    task.type === "heading" ? Math.min(48, rect.height * 0.75) : Math.min(22, rect.height * 0.45);
  const lines = Math.max(1, Math.min(3, Math.round(rect.height / Math.max(16, lineHeight))));

  if (lines <= 1) {
    return {
      x: rect.left + rect.width * p,
      y: rect.top + rect.height * 0.52,
    };
  }

  const scaled = p * lines;
  const lineIndex = Math.min(lines - 1, Math.floor(scaled));
  const lineProgress = scaled - lineIndex;
  const yBand = rect.top + ((lineIndex + 0.5) / lines) * rect.height;

  return {
    x: rect.left + rect.width * lineProgress,
    y: yBand,
  };
}

export function applyTextProgress(task: SwarmTask, progress: number): void {
  const el = task.element as HTMLElement;
  if (!el || !el.style) return;

  const p = easeOutQuint(clamp(progress, 0, 1));
  const rightInset = ((1 - p) * 100).toFixed(2);

  if (task.type === "heading") {
    el.style.clipPath = `inset(-8% ${rightInset}% -8% -2%)`;
    el.style.opacity = String(clamp(0.24 + p * 0.76, 0, 1));
    el.style.transform = `translate3d(${((1 - p) * -8).toFixed(2)}px, ${((1 - p) * 4).toFixed(2)}px, 0)`;
  } else {
    el.style.clipPath = `inset(-4% ${rightInset}% -4% -2%)`;
    el.style.opacity = String(clamp(0.26 + p * 0.74, 0, 1));
    el.style.transform = `translate3d(0, ${((1 - p) * 3).toFixed(2)}px, 0)`;
  }
}

export function clearTextStyles(el: Element): void {
  const htmlEl = el as HTMLElement;
  if (!htmlEl || !htmlEl.style) return;
  htmlEl.style.clipPath = "";
  htmlEl.style.opacity = "";
  htmlEl.style.transform = "";
  htmlEl.style.letterSpacing = "";
}
