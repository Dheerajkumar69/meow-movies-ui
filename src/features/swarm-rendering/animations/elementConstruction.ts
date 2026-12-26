import type { Point, Rect, SwarmTask } from "../types";
import { clamp } from "../utils/geometry";
import { easeInOutCubic, easeOutQuint } from "./cursorMovement";
import { applyTextProgress, clearTextStyles, getTextWritePosition } from "./textConstruction";

const PREPARED_ATTR = "data-sce-state";

/**
 * Prepares a real DOM element for ultra-smooth 60 FPS GPU construction.
 * Avoids clip-path on glass/SVG-refracted surfaces (header, nav, footer, buttons, hero)
 * so Chromium never invalidates live backdrop-filter / feDisplacementMap caches per frame.
 */
export function prepareElementForConstruction(task: SwarmTask): void {
  const el = task.element as HTMLElement;
  if (!el || !el.style) return;

  el.setAttribute(PREPARED_ATTR, "pending");

  switch (task.type) {
    case "heading":
      el.style.clipPath = "inset(-8% 100% -8% -2%)";
      el.style.opacity = "0.24";
      el.style.transform = "translate3d(-8px, 4px, 0)";
      break;

    case "paragraph":
    case "text":
      el.style.clipPath = "inset(-4% 100% -4% -2%)";
      el.style.opacity = "0.26";
      el.style.transform = "translate3d(0, 3px, 0)";
      break;

    // Pure GPU transform+opacity for buttons/glass panels (preserves backdrop-filter cache)
    case "button":
      el.style.opacity = "0.28";
      el.style.transform = "translate3d(0, 4px, 0) scale3d(0.92, 0.92, 1)";
      break;

    case "card":
      el.style.opacity = "0.26";
      el.style.transform = "translate3d(0, 12px, 0) scale3d(0.96, 0.96, 1)";
      break;

    case "image":
      el.style.clipPath = "inset(0% 100% 0% 0%)";
      el.style.opacity = "0.26";
      el.style.transform = "scale3d(1.025, 1.025, 1)";
      break;

    case "separator":
      el.style.transformOrigin = "left center";
      el.style.transform = "scale3d(0, 1, 1)";
      el.style.opacity = "0.45";
      break;

    case "icon":
    case "logo":
      el.style.opacity = "0.28";
      el.style.transform = "scale3d(0.76, 0.76, 1)";
      break;

    case "hero":
      el.style.opacity = "0.72";
      break;

    case "header":
    case "nav":
    case "footer":
      el.style.opacity = "0.4";
      el.style.transform =
        task.type === "header" ? "translate3d(0, -8px, 0)" : "translate3d(0, 8px, 0)";
      break;

    default:
      el.style.opacity = "0.32";
      el.style.transform = "translate3d(0, 6px, 0) scale3d(0.98, 0.98, 1)";
      break;
  }
}

/**
 * Computes the cursor working position along the element as it constructs it.
 */
export function getElementWorkCursorPosition(task: SwarmTask, progress: number, rect: Rect): Point {
  const p = clamp(progress, 0, 1);

  switch (task.type) {
    case "heading":
    case "paragraph":
    case "text":
      return getTextWritePosition(task, p, rect);

    case "button": {
      if (p < 0.45) {
        const sub = p / 0.45;
        return { x: rect.left + rect.width * sub, y: rect.top };
      }
      const sub = (p - 0.45) / 0.55;
      return { x: rect.left + rect.width * sub, y: rect.top + rect.height * 0.55 };
    }

    case "card": {
      if (p < 0.25) {
        const s = p / 0.25;
        return { x: rect.left + rect.width * s, y: rect.top };
      }
      if (p < 0.5) {
        const s = (p - 0.25) / 0.25;
        return { x: rect.right, y: rect.top + rect.height * s };
      }
      const s = (p - 0.5) / 0.5;
      return {
        x: rect.left + rect.width * (1 - s * 0.55),
        y: rect.top + rect.height * (0.25 + s * 0.72),
      };
    }

    case "image": {
      const e = easeInOutCubic(p);
      return {
        x: rect.left + rect.width * e,
        y: rect.top + rect.height * (0.15 + 0.7 * e),
      };
    }

    case "separator":
      return {
        x: rect.left + rect.width * p,
        y: rect.top + rect.height * 0.5,
      };

    case "header":
    case "nav":
    case "footer":
      return {
        x: rect.left + rect.width * easeInOutCubic(p),
        y: rect.top + rect.height * 0.5,
      };

    case "hero":
      return {
        x: rect.left + rect.width * (0.08 + 0.84 * easeInOutCubic(p)),
        y: rect.top + rect.height * (0.2 + 0.55 * Math.sin(p * Math.PI)),
      };

    default:
      return {
        x: rect.left + rect.width * p,
        y: rect.top + rect.height * 0.5,
      };
  }
}

/**
 * Applies progressive GPU-composited construction styles for progress [0..1].
 */
export function applyElementProgress(task: SwarmTask, progress: number): void {
  const el = task.element as HTMLElement;
  if (!el || !el.style) return;

  const p = clamp(progress, 0, 1);
  const eased = easeOutQuint(p);

  switch (task.type) {
    case "heading":
    case "paragraph":
    case "text":
      applyTextProgress(task, p);
      return;

    case "button": {
      const sc = (0.92 + eased * 0.08).toFixed(4);
      el.style.opacity = (0.28 + eased * 0.72).toFixed(3);
      el.style.transform = `translate3d(0, ${((1 - eased) * 4).toFixed(2)}px, 0) scale3d(${sc}, ${sc}, 1)`;
      return;
    }

    case "card": {
      const sc = (0.96 + eased * 0.04).toFixed(4);
      el.style.opacity = (0.26 + eased * 0.74).toFixed(3);
      el.style.transform = `translate3d(0, ${((1 - eased) * 12).toFixed(2)}px, 0) scale3d(${sc}, ${sc}, 1)`;
      return;
    }

    case "image": {
      if (
        !task.imageReady &&
        el instanceof HTMLImageElement &&
        el.complete &&
        el.naturalWidth > 0
      ) {
        task.imageReady = true;
      }
      const rightInset = ((1 - eased) * 100).toFixed(2);
      const sc = (1.025 - eased * 0.025).toFixed(4);
      el.style.clipPath = `inset(0% ${rightInset}% 0% 0%)`;
      el.style.opacity = (
        (task.imageReady ? 0.26 : 0.14) +
        eased * (task.imageReady ? 0.74 : 0.45)
      ).toFixed(3);
      el.style.transform = `scale3d(${sc}, ${sc}, 1)`;
      return;
    }

    case "separator":
      el.style.transform = `scale3d(${eased.toFixed(4)}, 1, 1)`;
      el.style.opacity = (0.45 + eased * 0.55).toFixed(3);
      return;

    case "icon":
    case "logo": {
      const sc = (0.76 + eased * 0.24).toFixed(4);
      el.style.opacity = (0.28 + eased * 0.72).toFixed(3);
      el.style.transform = `scale3d(${sc}, ${sc}, 1)`;
      return;
    }

    case "hero":
      el.style.opacity = (0.72 + eased * 0.28).toFixed(3);
      return;

    case "header":
    case "nav":
    case "footer": {
      const yOffset = (1 - eased) * (task.type === "header" ? -8 : 8);
      el.style.opacity = (0.4 + eased * 0.6).toFixed(3);
      el.style.transform = `translate3d(0, ${yOffset.toFixed(2)}px, 0)`;
      return;
    }

    default: {
      const sc = (0.98 + eased * 0.02).toFixed(4);
      el.style.opacity = (0.32 + eased * 0.68).toFixed(3);
      el.style.transform = `translate3d(0, ${((1 - eased) * 6).toFixed(2)}px, 0) scale3d(${sc}, ${sc}, 1)`;
      return;
    }
  }
}

/**
 * Fully restores an element to its pristine original CSS styling after construction
 * completes, cancels, or fails. Guarantees zero permanently hidden elements.
 */
export function clearElementConstructionStyles(el: Element): void {
  const htmlEl = el as HTMLElement;
  if (!htmlEl || !htmlEl.style) return;
  clearTextStyles(htmlEl);
  htmlEl.style.willChange = "";
  htmlEl.style.transformOrigin = "";
  htmlEl.style.clipPath = "";
  htmlEl.style.opacity = "";
  htmlEl.style.transform = "";
  htmlEl.removeAttribute(PREPARED_ATTR);
}

export function markElementComplete(el: Element): void {
  clearElementConstructionStyles(el);
  el.setAttribute(PREPARED_ATTR, "done");
}
