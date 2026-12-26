export type AnimationTick = (now: number, deltaMs: number) => boolean | void;

/**
 * AnimationScheduler — Centralized single requestAnimationFrame loop.
 * Avoids multiple independent cursor loops and drops to 0% CPU when idle.
 */
export class AnimationScheduler {
  private rafId: number | null = null;
  private lastTime = 0;
  private running = false;
  private paused = false;
  private tickFn: AnimationTick;

  constructor(tickFn: AnimationTick) {
    this.tickFn = tickFn;
  }

  start(): void {
    if (typeof window === "undefined") return;
    this.paused = false;
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = window.requestAnimationFrame(this.loop);
  }

  pause(): void {
    this.paused = true;
    if (this.rafId !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.running = false;
  }

  resume(): void {
    if (!this.paused) return;
    this.start();
  }

  stop(): void {
    this.paused = false;
    if (this.rafId !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.running = false;
  }

  isRunning(): boolean {
    return this.running;
  }

  isPaused(): boolean {
    return this.paused;
  }

  private loop = (now: number): void => {
    if (!this.running) return;
    const rawDelta = this.lastTime > 0 ? now - this.lastTime : 16.67;
    // Clamp delta to avoid huge simulation jumps after tab switches
    const deltaMs = Math.min(64, Math.max(1, rawDelta));
    this.lastTime = now;

    let keepAlive: boolean | void = true;
    try {
      keepAlive = this.tickFn(now, deltaMs);
    } catch (err) {
      console.error("[SCE] animation tick error", err);
      keepAlive = false;
    }

    if (keepAlive === false || !this.running) {
      this.running = false;
      this.rafId = null;
      return;
    }

    this.rafId = window.requestAnimationFrame(this.loop);
  };
}
