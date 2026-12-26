import type { SwarmConfig, SwarmTask } from "./types";
import {
  getElementRect,
  getViewportDistance,
  isRectInViewport,
  rectToDocRect,
} from "./utils/geometry";

export interface ViewportCallbacks {
  onElementApproach: (el: Element) => void;
  onScroll: (scrollY: number, velocityPxPerSec: number) => void;
  onResize: (width: number, height: number) => void;
}

/**
 * SwarmViewportManager — Coordinates IntersectionObserver (scroll-aware section
 * construction), native scroll velocity tracking (Lenis-compatible), and throttled resize handling.
 */
export class SwarmViewportManager {
  private io: IntersectionObserver | null = null;
  private observed = new WeakSet<Element>();
  private callbacks: ViewportCallbacks | null = null;
  private resizeTimer: number | null = null;
  private scrollRaf = 0;
  private lastScrollY = 0;
  private lastScrollTime = 0;
  private scrollVelocity = 0;
  private attached = false;

  attach(config: SwarmConfig, callbacks: ViewportCallbacks): void {
    if (this.attached || typeof window === "undefined") return;
    this.attached = true;
    this.callbacks = callbacks;
    this.lastScrollY = window.scrollY;
    this.lastScrollTime = performance.now();

    if (typeof IntersectionObserver !== "undefined") {
      this.io = new IntersectionObserver(
        (entries) => {
          for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            if (entry.isIntersecting) {
              this.callbacks?.onElementApproach(entry.target);
            }
          }
        },
        {
          root: null,
          rootMargin: config.viewport.rootMargin,
          threshold: [0, 0.05],
        },
      );
    }

    window.addEventListener("scroll", this.handleScroll, { passive: true });
    window.addEventListener("resize", this.handleResize, { passive: true });
  }

  detach(): void {
    if (!this.attached || typeof window === "undefined") return;
    this.attached = false;
    window.removeEventListener("scroll", this.handleScroll);
    window.removeEventListener("resize", this.handleResize);
    if (this.scrollRaf) {
      window.cancelAnimationFrame(this.scrollRaf);
      this.scrollRaf = 0;
    }
    if (this.resizeTimer !== null) {
      window.clearTimeout(this.resizeTimer);
      this.resizeTimer = null;
    }
    this.io?.disconnect();
    this.io = null;
    this.observed = new WeakSet<Element>();
    this.callbacks = null;
  }

  observe(el: Element): void {
    if (!this.io || this.observed.has(el)) return;
    this.observed.add(el);
    this.io.observe(el);
  }

  unobserve(el: Element): void {
    if (!this.io) return;
    this.io.unobserve(el);
    this.observed.delete(el);
  }

  resetObservers(): void {
    this.io?.disconnect();
    this.observed = new WeakSet<Element>();
  }

  getScrollVelocity(): number {
    return this.scrollVelocity;
  }

  private handleScroll = (): void => {
    if (this.scrollRaf) return;
    this.scrollRaf = window.requestAnimationFrame(() => {
      this.scrollRaf = 0;
      const now = performance.now();
      const y = window.scrollY;
      const dt = Math.max(8, now - this.lastScrollTime);
      const velocity = Math.abs((y - this.lastScrollY) / dt) * 1000;
      this.scrollVelocity = velocity;
      this.lastScrollY = y;
      this.lastScrollTime = now;
      this.callbacks?.onScroll(y, velocity);
    });
  };

  private handleResize = (): void => {
    if (this.resizeTimer !== null) {
      window.clearTimeout(this.resizeTimer);
    }
    this.resizeTimer = window.setTimeout(() => {
      this.resizeTimer = null;
      this.callbacks?.onResize(window.innerWidth, window.innerHeight);
    }, 150);
  };

  /**
   * Batch-refreshes geometry for active/queued tasks while minimizing layout thrashing.
   */
  refreshTaskGeometry(tasks: SwarmTask[], preloadMargin: number): void {
    if (typeof window === "undefined") return;
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Single read pass over connected elements
    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      if (!task.element.isConnected) continue;
      if (task.status === "completed" || task.status === "cancelled" || task.status === "skipped") {
        continue;
      }
      const rect = getElementRect(task.element);
      task.rect = rect;
      task.docRect = rectToDocRect(rect, scrollX, scrollY);
      task.inViewport = isRectInViewport(rect, vw, vh, preloadMargin);
      task.viewportDistance = getViewportDistance(rect, vh);
    }
  }
}
