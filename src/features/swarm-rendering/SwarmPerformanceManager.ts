import type { DeviceTier, SwarmConfig } from "./types";
import { detectDeviceTier } from "./SwarmConfig";

/**
 * SwarmPerformanceManager — Tracks live FPS, frame durations, visibility,
 * reduced motion preference, and dynamically scales swarm quality if needed.
 */
export class SwarmPerformanceManager {
  private frameSamples: number[] = [];
  private readonly maxSamples = 45;
  private droppedFrames = 0;
  private qualityScale = 1;
  private reducedMotion = false;
  private documentHidden = false;
  private deviceTier: DeviceTier = "desktop";
  private lastAdaptAt = 0;
  private onVisibilityChange?: (hidden: boolean) => void;
  private onMotionChange?: (reduced: boolean) => void;
  private mq: MediaQueryList | null = null;
  private attached = false;

  attach(
    onVisibilityChange?: (hidden: boolean) => void,
    onMotionChange?: (reduced: boolean) => void,
  ): void {
    if (this.attached || typeof window === "undefined") return;
    this.attached = true;
    this.onVisibilityChange = onVisibilityChange;
    this.onMotionChange = onMotionChange;
    this.deviceTier = detectDeviceTier();
    this.documentHidden = document.visibilityState === "hidden";

    if (typeof window.matchMedia === "function") {
      this.mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      this.reducedMotion = this.mq.matches;
      this.mq.addEventListener("change", this.handleMotionChange);
    }

    document.addEventListener("visibilitychange", this.handleVisibilityChange);
  }

  detach(): void {
    if (!this.attached || typeof window === "undefined") return;
    this.attached = false;
    document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    this.mq?.removeEventListener("change", this.handleMotionChange);
    this.mq = null;
    this.onVisibilityChange = undefined;
    this.onMotionChange = undefined;
  }

  private handleVisibilityChange = (): void => {
    this.documentHidden = document.visibilityState === "hidden";
    this.onVisibilityChange?.(this.documentHidden);
  };

  private handleMotionChange = (e: MediaQueryListEvent): void => {
    this.reducedMotion = e.matches;
    this.onMotionChange?.(this.reducedMotion);
  };

  refreshDeviceTier(): DeviceTier {
    this.deviceTier = detectDeviceTier();
    return this.deviceTier;
  }

  recordFrame(deltaMs: number, now: number, config: SwarmConfig): void {
    this.frameSamples.push(deltaMs);
    if (this.frameSamples.length > this.maxSamples) {
      this.frameSamples.shift();
    }
    if (deltaMs > 28) {
      this.droppedFrames += 1;
    }

    if (!config.performance.adaptiveQuality) return;
    if (now - this.lastAdaptAt < 900 || this.frameSamples.length < 15) return;
    this.lastAdaptAt = now;

    const fps = this.getFps();
    if (fps < config.performance.degradeFpsThreshold) {
      this.qualityScale = Math.max(0.4, this.qualityScale - 0.15);
    } else if (fps > 54 && this.qualityScale < 1) {
      this.qualityScale = Math.min(1, this.qualityScale + 0.08);
    }
  }

  resetSamples(): void {
    this.frameSamples = [];
    this.droppedFrames = 0;
  }

  getAvgFrameMs(): number {
    if (this.frameSamples.length === 0) return 16.67;
    let sum = 0;
    for (let i = 0; i < this.frameSamples.length; i++) sum += this.frameSamples[i];
    return sum / this.frameSamples.length;
  }

  getFps(): number {
    const avg = this.getAvgFrameMs();
    if (avg <= 0) return 60;
    return Math.min(120, Math.round(1000 / avg));
  }

  getDroppedFrames(): number {
    return this.droppedFrames;
  }

  getQualityScale(): number {
    return this.qualityScale;
  }

  isReducedMotion(): boolean {
    return this.reducedMotion;
  }

  isHidden(): boolean {
    return this.documentHidden;
  }

  getDeviceTier(): DeviceTier {
    return this.deviceTier;
  }
}
