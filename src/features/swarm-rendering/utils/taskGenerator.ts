import type { SwarmConfig, SwarmElementType, SwarmTask } from "../types";
import type { DiscoveredElement } from "./domInspector";
import { getElementRect, getViewportDistance, isRectInViewport, rectToDocRect } from "./geometry";
import { SwarmTaskRegistry } from "../SwarmTaskRegistry";

function estimateDurationMs(
  type: SwarmElementType,
  width: number,
  height: number,
  config: SwarmConfig,
): number {
  const { minTaskDuration, maxTaskDuration } = config.timing;
  const areaFactor = Math.min(1, Math.sqrt(Math.max(1, width * height)) / 420);

  let base = 240;
  switch (type) {
    case "hero":
      base = 460;
      break;
    case "header":
    case "nav":
      base = 240;
      break;
    case "heading":
      base = 340 + areaFactor * 140;
      break;
    case "paragraph":
    case "text":
      base = 300 + areaFactor * 180;
      break;
    case "button":
      base = 260;
      break;
    case "card":
      base = 280 + areaFactor * 180;
      break;
    case "image":
      base = 280 + areaFactor * 160;
      break;
    case "separator":
      base = 210;
      break;
    case "badge":
    case "icon":
    case "logo":
      base = 170;
      break;
    case "footer":
      base = 320;
      break;
    default:
      base = 230 + areaFactor * 120;
  }

  return Math.round(Math.min(maxTaskDuration, Math.max(minTaskDuration, base)));
}

function isParentDependencyType(type: SwarmElementType): boolean {
  return (
    type === "card" ||
    type === "container" ||
    type === "hero" ||
    type === "header" ||
    type === "nav" ||
    type === "grid" ||
    type === "flex" ||
    type === "modal" ||
    type === "sidebar" ||
    type === "footer"
  );
}

/**
 * Generates deduplicated, dependency-linked SwarmTasks from discovered DOM elements.
 * Returns only newly created tasks.
 */
export function generateSwarmTasks(
  discovered: DiscoveredElement[],
  registry: SwarmTaskRegistry,
  config: SwarmConfig,
  routeKey: string,
  now: number,
  initialScan = false,
): SwarmTask[] {
  const scrollX = typeof window !== "undefined" ? window.scrollX : 0;
  const scrollY = typeof window !== "undefined" ? window.scrollY : 0;
  const viewportW = typeof window !== "undefined" ? window.innerWidth : 1280;
  const viewportH = typeof window !== "undefined" ? window.innerHeight : 800;

  const created: SwarmTask[] = [];
  const taskByElement = new Map<Element, SwarmTask>();

  // Index already-registered tasks so incremental scroll discovery can link parents
  for (const existing of registry.values()) {
    taskByElement.set(existing.element, existing);
  }

  for (const item of discovered) {
    if (registry.hasElement(item.element)) continue;

    const rect = getElementRect(item.element);
    const docRect = rectToDocRect(rect, scrollX, scrollY);
    const inViewport = isRectInViewport(rect, viewportW, viewportH, config.viewport.preloadMargin);
    const strictlyVisible = isRectInViewport(rect, viewportW, viewportH, 0);
    const aboveTheFold = initialScan ? strictlyVisible || docRect.top < viewportH * 1.12 : false;
    const viewportDistance = getViewportDistance(rect, viewportH);

    // Check real image readiness (never fake loaded images)
    let imageReady = true;
    if (item.type === "image" && item.element instanceof HTMLImageElement) {
      imageReady = item.element.complete && item.element.naturalWidth > 0;
    }

    const task: SwarmTask = {
      id: registry.nextId(item.type.slice(0, 3)),
      element: item.element,
      type: item.type,
      animation: item.animation,
      priority: item.priority,
      basePriority: item.priority,
      group: item.group,
      rect,
      docRect,
      parentId: null,
      childIds: [],
      dependencyIds: [],
      status: "queued",
      assignedCursorId: null,
      estimatedDuration: estimateDurationMs(item.type, rect.width, rect.height, config),
      actualDuration: 0,
      discoveredAt: now,
      queuedAt: now,
      startedAt: null,
      completedAt: null,
      visible: true,
      inViewport,
      viewportDistance,
      aboveTheFold,
      isShell: item.isShell,
      routeKey,
      retries: 0,
      label: item.label,
      imageReady,
    };

    if (registry.register(task)) {
      created.push(task);
      taskByElement.set(item.element, task);
    }
  }

  // Link parent-child dependencies using actual DOM containment
  for (const task of created) {
    let cur = task.element.parentElement;
    while (cur) {
      const parentTask = taskByElement.get(cur);
      if (parentTask && parentTask.id !== task.id) {
        task.parentId = parentTask.id;
        if (!parentTask.childIds.includes(task.id)) {
          parentTask.childIds.push(task.id);
        }
        // Only enforce ordering when parent is a container-like element and child is nested UI
        if (
          isParentDependencyType(parentTask.type) &&
          parentTask.routeKey === task.routeKey &&
          parentTask.status !== "completed" &&
          parentTask.status !== "skipped"
        ) {
          task.dependencyIds.push(parentTask.id);
        }
        break;
      }
      cur = cur.parentElement;
    }
  }

  return created;
}
