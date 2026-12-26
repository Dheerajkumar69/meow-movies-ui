import { useCallback, useEffect, useMemo, useRef } from "react";
import type { SwarmOrchestrator } from "../SwarmOrchestrator";
import { createCursorIdentity } from "../SwarmCursorManager";
import { computeWireframeSpec } from "../animations/pathDrawing";
import type { SwarmOverlayFrame } from "../types";
import { SwarmCursor, type SwarmCursorHandles } from "./SwarmCursor";

const MAX_CURSOR_SLOTS = 30;
const MAX_WIREFRAMES = 22;

interface SwarmCursorLayerProps {
  orchestrator: SwarmOrchestrator;
  compact?: boolean;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * SwarmCursorLayer — Hybrid 60/120 FPS rendering layer:
 * 1. Lightweight HiDPI <canvas> renders vector blueprint wireframes, corner handles,
 *    dimension tags, typing carets, construction fills, and tapered trails in <0.4ms/frame
 *    (eliminating 200+ SVG DOM mutations & full-viewport SVG repaints per frame).
 * 2. Pre-allocated GPU-composited DOM/SVG cursor nodes move strictly via translate3d().
 */
export function SwarmCursorLayer({ orchestrator, compact = false }: SwarmCursorLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const handlesRef = useRef<Array<SwarmCursorHandles | undefined>>(new Array(MAX_CURSOR_SLOTS));
  const sizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 0, h: 0, dpr: 1 });
  const canvasDirtyRef = useRef(false);

  const identities = useMemo(
    () => Array.from({ length: MAX_CURSOR_SLOTS }, (_, i) => createCursorIdentity(i)),
    [],
  );

  const registerCursorRef = useCallback((index: number, handles: SwarmCursorHandles) => {
    handlesRef.current[index] = handles;
  }, []);

  useEffect(() => {
    let ctx: CanvasRenderingContext2D | null = null;
    const resizeCanvas = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (
        sizeRef.current.w === w &&
        sizeRef.current.h === h &&
        sizeRef.current.dpr === dpr &&
        ctx
      ) {
        return;
      }
      sizeRef.current = { w, h, dpr };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx = canvas.getContext("2d", { alpha: true });
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    resizeCanvas();
    window.addEventListener("resize", resizeCanvas, { passive: true });

    const updateFrame = (frame: SwarmOverlayFrame) => {
      const { cursors, activeTasks, showLabels, showWireframes, showTrails } = frame;
      const handlesArr = handlesRef.current;

      // ── 1. Update GPU-composited cursor DOM nodes (only touch dirty styles) ──
      let seenMask = 0;
      for (let i = 0; i < cursors.length && i < MAX_CURSOR_SLOTS; i++) {
        const cursor = cursors[i];
        const idx = cursor.identity.index;
        if (idx < 30) seenMask |= 1 << idx;

        const handles = handlesArr[idx];
        if (!handles?.root) continue;

        const isVisible = cursor.visible && cursor.opacity > 0.01;
        const opacity = isVisible ? Math.round(cursor.opacity * 100) / 100 : 0;

        if (opacity !== handles.lastOpacity) {
          handles.lastOpacity = opacity;
          handles.root.style.opacity = opacity === 0 ? "0" : String(opacity);
        }

        const rx = Math.round(cursor.position.x * 2) / 2;
        const ry = Math.round(cursor.position.y * 2) / 2;
        if (isVisible && (rx !== handles.lastX || ry !== handles.lastY)) {
          handles.lastX = rx;
          handles.lastY = ry;
          handles.root.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
        }

        if (handles.pointer && isVisible) {
          const ang = Math.round(cursor.angle);
          const sc = Math.round(cursor.scale * 50) / 50;
          if (ang !== handles.lastAngle || sc !== handles.lastScale) {
            handles.lastAngle = ang;
            handles.lastScale = sc;
            handles.pointer.style.transform = `rotate(${ang}deg) scale3d(${sc}, ${sc}, 1)`;
          }
        }

        if (handles.pulse) {
          const pulsing = cursor.state === "working" && isVisible;
          if (pulsing) {
            const pScale = (0.9 + (cursor.workProgress % 0.35) * 2.1).toFixed(2);
            const pOpacity = (0.4 + Math.sin(frame.now * 0.02) * 0.25).toFixed(2);
            handles.pulse.style.opacity = pOpacity;
            handles.pulse.style.transform = `scale3d(${pScale}, ${pScale}, 1)`;
            handles.lastPulseActive = true;
          } else if (handles.lastPulseActive) {
            handles.lastPulseActive = false;
            handles.pulse.style.opacity = "0";
            handles.pulse.style.transform = "scale3d(0.6, 0.6, 1)";
          }
        }

        if (handles.badge) {
          const wantBadge =
            showLabels && !compact && cursor.opacity > 0.25 && cursor.state !== "returning";
          if (wantBadge !== handles.lastBadgeVisible) {
            handles.lastBadgeVisible = wantBadge;
            handles.badge.style.opacity = wantBadge ? "1" : "0";
          }
        }

        if (handles.action && cursor.lastActionLabel !== handles.lastActionText) {
          handles.lastActionText = cursor.lastActionLabel;
          handles.action.textContent = cursor.lastActionLabel;
        }
      }

      // Hide inactive cursor slots only if previously visible
      for (let i = 0; i < MAX_CURSOR_SLOTS; i++) {
        if ((seenMask & (1 << i)) !== 0) continue;
        const handles = handlesArr[i];
        if (handles?.root && handles.lastOpacity !== 0) {
          handles.lastOpacity = 0;
          handles.root.style.opacity = "0";
        }
      }

      // ── 2. Draw vector trails, wireframes, corner dots & carets on ONE HiDPI canvas ──
      if (!ctx) return;

      const { w, h } = sizeRef.current;
      if (!showTrails && !showWireframes) {
        if (canvasDirtyRef.current) {
          ctx.clearRect(0, 0, w, h);
          canvasDirtyRef.current = false;
        }
        return;
      }

      ctx.clearRect(0, 0, w, h);
      let drewSomething = false;

      // Tapered cursor trails
      if (showTrails) {
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (let i = 0; i < cursors.length && i < MAX_CURSOR_SLOTS; i++) {
          const cursor = cursors[i];
          if (!cursor.visible || cursor.opacity < 0.15 || cursor.trail.length < 2) continue;
          const pts = cursor.trail;
          ctx.strokeStyle = cursor.identity.color;
          for (let p = 1; p < pts.length; p++) {
            const frac = p / pts.length;
            ctx.globalAlpha = cursor.opacity * frac * 0.24;
            ctx.lineWidth = 0.8 + frac * 1.1;
            ctx.beginPath();
            ctx.moveTo(pts[p - 1].x, pts[p - 1].y);
            ctx.lineTo(pts[p].x, pts[p].y);
            ctx.stroke();
          }
          drewSomething = true;
        }
        ctx.globalAlpha = 1;
      }

      // Blueprint wireframes, subtle sheen fill sweeps, corner handles, dimension tags & carets
      if (showWireframes) {
        ctx.font = "700 9px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textBaseline = "bottom";

        const limit = Math.min(MAX_WIREFRAMES, activeTasks.length);
        for (let i = 0; i < limit; i++) {
          const task = activeTasks[i];
          const rect = task.rect;
          if (!rect || rect.width < 6 || rect.height < 6) continue;
          // Skip completely offscreen wireframes
          if (rect.bottom < -40 || rect.top > h + 40 || rect.right < -40 || rect.left > w + 40) {
            continue;
          }

          let color = "#38bdf8";
          let progress = 0.08;
          let activeCursor = undefined;
          if (task.assignedCursorId) {
            for (let c = 0; c < cursors.length; c++) {
              if (cursors[c].id === task.assignedCursorId) {
                activeCursor = cursors[c];
                color = activeCursor.identity.color;
                progress = task.status === "constructing" ? activeCursor.workProgress : 0.08;
                break;
              }
            }
          }

          const spec = computeWireframeSpec(rect, task.type, progress);
          const isBuilding = task.status === "constructing";

          // Perimeter trace using canvas lineDash
          drawRoundedRectPath(ctx, spec.x, spec.y, spec.width, spec.height, spec.rx);
          ctx.strokeStyle = color;
          ctx.lineWidth = isBuilding ? 1.25 : 0.9;
          ctx.globalAlpha = isBuilding ? 0.78 : 0.28;
          ctx.setLineDash([spec.perimeter, spec.perimeter]);
          ctx.lineDashOffset = spec.dashOffset;
          ctx.stroke();
          ctx.setLineDash([]);

          // Subtle construction tint fill sweep for buttons & cards
          if (isBuilding && (task.type === "button" || task.type === "card")) {
            ctx.globalAlpha = 0.08 * (1 - progress * 0.65);
            ctx.fillStyle = color;
            ctx.fill();
          }

          // Crisp corner anchor squares
          if (isBuilding && spec.width >= 36) {
            const x1 = spec.x - 2.2;
            const y1 = spec.y - 2.2;
            const x2 = spec.x + spec.width - 2.2;
            const y2 = spec.y + spec.height - 2.2;
            ctx.globalAlpha = 0.92;
            ctx.fillStyle = "#060608";
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.15;
            const coords = [
              [x1, y1],
              [x2, y1],
              [x2, y2],
              [x1, y2],
            ];
            for (let k = 0; k < 4; k++) {
              ctx.fillRect(coords[k][0], coords[k][1], 4.4, 4.4);
              ctx.strokeRect(coords[k][0], coords[k][1], 4.4, 4.4);
            }
          }

          // Dimension label
          if (isBuilding && spec.width >= 72 && spec.y > 18) {
            ctx.globalAlpha = 0.85;
            ctx.fillStyle = color;
            ctx.fillText(`${task.type.toUpperCase()} · ${spec.dimensionText}`, spec.x, spec.y - 4);
          }

          // Live typing caret for headings and paragraphs
          if (
            isBuilding &&
            activeCursor &&
            (task.type === "heading" || task.type === "paragraph" || task.type === "text")
          ) {
            const ch = Math.min(spec.height * 0.82, task.type === "heading" ? 42 : 18);
            ctx.globalAlpha = 0.95;
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(activeCursor.position.x, activeCursor.position.y - ch / 2);
            ctx.lineTo(activeCursor.position.x, activeCursor.position.y + ch / 2);
            ctx.stroke();
          }

          drewSomething = true;
        }
        ctx.globalAlpha = 1;
      }

      canvasDirtyRef.current = drewSomething;
    };

    const unsubscribe = orchestrator.subscribeFrame(updateFrame);
    return () => {
      window.removeEventListener("resize", resizeCanvas);
      unsubscribe();
    };
  }, [orchestrator, compact]);

  return (
    <div
      data-sce-overlay="true"
      aria-hidden="true"
      className="sce-overlay-layer pointer-events-none fixed inset-0 z-[9990] overflow-hidden select-none"
    >
      {/* Single HiDPI overlay canvas for trails, wireframes, corner anchors, and typing carets */}
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0" />

      {/* Pre-allocated GPU-composited Cursor Pool */}
      {identities.map((identity) => (
        <SwarmCursor
          key={identity.id}
          identity={identity}
          compact={compact}
          onRef={registerCursorRef}
        />
      ))}
    </div>
  );
}
