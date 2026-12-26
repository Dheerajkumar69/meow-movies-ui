import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { SwarmOrchestrator } from "./SwarmOrchestrator";
import { INITIAL_METRICS, SwarmContext } from "./hooks/useSwarm";
import { SwarmOverlay } from "./components/SwarmOverlay";
import type { SwarmConfig, SwarmMetrics } from "./types";

export interface SwarmProviderProps {
  children: ReactNode;
  config?: Partial<SwarmConfig>;
}

/**
 * SwarmProvider — Hosts the singleton SwarmOrchestrator outside React's render loop,
 * hooks into TanStack Router pathname transitions, and mounts the non-blocking overlay.
 * SSR-safe: renders children untouched on the server and during initial hydration.
 */
export function SwarmProvider({ children, config }: SwarmProviderProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const orchestratorRef = useRef<SwarmOrchestrator | null>(null);
  const [orchestrator, setOrchestrator] = useState<SwarmOrchestrator | null>(null);
  const [metrics, setMetrics] = useState<SwarmMetrics>(INITIAL_METRICS);
  const initialConfigRef = useRef(config);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const instance = new SwarmOrchestrator(initialConfigRef.current);
    orchestratorRef.current = instance;
    setOrchestrator(instance);

    const unsubscribeMetrics = instance.subscribeMetrics((next) => {
      setMetrics(next);
    });

    instance.mount(window.location.pathname || "/");

    return () => {
      unsubscribeMetrics();
      instance.destroy();
      orchestratorRef.current = null;
      setOrchestrator(null);
    };
  }, []);

  useEffect(() => {
    if (!orchestratorRef.current) return;
    orchestratorRef.current.onRouteChange(pathname);
  }, [pathname]);

  const contextValue = useMemo(() => ({ orchestrator, metrics }), [orchestrator, metrics]);

  return (
    <SwarmContext.Provider value={contextValue}>
      {children}
      {orchestrator && <SwarmOverlay orchestrator={orchestrator} metrics={metrics} />}
    </SwarmContext.Provider>
  );
}
