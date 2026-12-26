import { memo, useRef } from "react";
import type { CursorIdentity } from "../types";

export interface SwarmCursorHandles {
  root: HTMLDivElement | null;
  pointer: HTMLDivElement | null;
  pulse: HTMLSpanElement | null;
  badge: HTMLDivElement | null;
  action: HTMLSpanElement | null;
  lastX: number;
  lastY: number;
  lastAngle: number;
  lastScale: number;
  lastOpacity: number;
  lastBadgeVisible: boolean;
  lastPulseActive: boolean;
  lastActionText: string;
}

interface SwarmCursorProps {
  identity: CursorIdentity;
  compact?: boolean;
  onRef: (index: number, handles: SwarmCursorHandles) => void;
}

/**
 * SwarmCursor — Ultra-lightweight GPU-composited Figma-style cursor node.
 * Zero CSS filter/drop-shadow, zero animated box-shadow, strict transform3d updates.
 */
export const SwarmCursor = memo(function SwarmCursor({
  identity,
  compact = false,
  onRef,
}: SwarmCursorProps) {
  const handlesRef = useRef<SwarmCursorHandles>({
    root: null,
    pointer: null,
    pulse: null,
    badge: null,
    action: null,
    lastX: -999,
    lastY: -999,
    lastAngle: 0,
    lastScale: 1,
    lastOpacity: 0,
    lastBadgeVisible: false,
    lastPulseActive: false,
    lastActionText: identity.role,
  });

  const setHandle =
    <K extends "root" | "pointer" | "pulse" | "badge" | "action">(key: K) =>
    (el: SwarmCursorHandles[K]) => {
      handlesRef.current[key] = el;
      onRef(identity.index, handlesRef.current);
    };

  return (
    <div
      ref={setHandle("root")}
      data-sce-cursor={identity.id}
      className="sce-cursor-node pointer-events-none fixed top-0 left-0"
      style={{
        opacity: 0,
        transform: "translate3d(-120px, -120px, 0)",
        willChange: "transform, opacity",
        contain: "layout style",
        zIndex: 20 + (identity.index % 10),
      }}
    >
      {/* Pure transform+opacity ripple ring (no expensive blur/box-shadow repaint) */}
      <span
        ref={setHandle("pulse")}
        className="pointer-events-none absolute -top-2 -left-2 h-4 w-4 rounded-full"
        style={{
          opacity: 0,
          border: `1.5px solid ${identity.color}`,
          transform: "scale3d(0.6, 0.6, 1)",
          willChange: "transform, opacity",
        }}
      />

      {/* Crisp flat-stroked Designer Pointer SVG (zero filter: drop-shadow!) */}
      <div
        ref={setHandle("pointer")}
        className="relative origin-top-left"
        style={{
          transform: "rotate(0deg) scale3d(1, 1, 1)",
          willChange: "transform",
        }}
      >
        <svg
          width={compact ? 15 : 19}
          height={compact ? 15 : 19}
          viewBox="0 0 22 22"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M3.2 2.4L18.6 9.8C19.5 10.2 19.4 11.5 18.4 11.8L11.7 13.7L9.3 20.1C8.9 21.1 7.6 21.1 7.2 20.1L2.2 3.8C1.9 2.8 2.4 2.0 3.2 2.4Z"
            fill={identity.color}
            stroke="#060608"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M5.4 5.2L15.1 10.1L10.3 11.6L8.7 16.0L5.4 5.2Z" fill="rgba(255,255,255,0.28)" />
        </svg>

        {/* Compact collaborator pill (no backdrop-filter, no drop-shadow) */}
        <div
          ref={setHandle("badge")}
          className="absolute left-3.5 top-3.5 flex items-center gap-1 rounded-full px-1.5 py-[1px] text-[9px] font-semibold tracking-tight leading-[13px] whitespace-nowrap select-none border border-black/35"
          style={{
            backgroundColor: identity.color,
            color: "#060608",
            opacity: 0,
          }}
        >
          <span>{identity.name}</span>
          <span
            ref={setHandle("action")}
            className="hidden sm:inline rounded-full bg-black/15 px-1 text-[8px] font-bold uppercase tracking-wider"
          >
            {identity.role}
          </span>
        </div>
      </div>
    </div>
  );
});
