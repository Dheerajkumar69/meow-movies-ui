import { useEffect, useState } from "react";
import { detectDeviceTier } from "../SwarmConfig";
import type { DeviceTier } from "../types";

export function useSwarmViewport() {
  const [state, setState] = useState<{
    width: number;
    height: number;
    tier: DeviceTier;
    reducedMotion: boolean;
  }>({
    width: 1280,
    height: 800,
    tier: "desktop",
    reducedMotion: false,
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => {
      setState({
        width: window.innerWidth,
        height: window.innerHeight,
        tier: detectDeviceTier(),
        reducedMotion: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false,
      });
    };
    sync();
    window.addEventListener("resize", sync, { passive: true });
    return () => window.removeEventListener("resize", sync);
  }, []);

  return state;
}
