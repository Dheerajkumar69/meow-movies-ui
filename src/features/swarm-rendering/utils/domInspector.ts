import type { SwarmAnimationKind, SwarmElementType } from "../types";
import { getElementRect, isRectValid } from "./geometry";

export interface DiscoveredElement {
  element: Element;
  type: SwarmElementType;
  animation: SwarmAnimationKind;
  priority: number;
  group?: string;
  isShell: boolean;
  label: string;
}

const VALID_TYPES = new Set<SwarmElementType>([
  "header",
  "nav",
  "logo",
  "hero",
  "heading",
  "text",
  "paragraph",
  "button",
  "link",
  "image",
  "icon",
  "card",
  "container",
  "grid",
  "flex",
  "separator",
  "badge",
  "input",
  "footer",
  "modal",
  "sidebar",
]);

const VALID_ANIMATIONS = new Set<SwarmAnimationKind>([
  "auto",
  "draw",
  "write",
  "wipe",
  "build",
  "stroke",
  "reveal",
  "aperture",
  "heading",
]);

const AUTO_SELECTOR = [
  "[data-swarm]",
  "header",
  "nav",
  "footer",
  "aside",
  "h1",
  "h2",
  "h3",
  "h4",
  "p",
  "button",
  "a",
  "img",
  "input",
  "select",
  "textarea",
  "hr",
  "[role='dialog']",
  "[data-slot='dialog-popup']",
  ".glass-liquid",
  ".glass-liquid-strong",
  ".glass-pill",
].join(",");

function isIgnoredElement(el: Element): boolean {
  if (el.hasAttribute("data-swarm-ignore") || el.closest("[data-swarm-ignore]")) return true;
  if (el.hasAttribute("data-sce-overlay") || el.closest("[data-sce-overlay]")) return true;
  if (el.classList.contains("sr-only")) return true;
  if (el.getAttribute("aria-hidden") === "true" && !el.hasAttribute("data-swarm")) {
    // Allow decorative background images inside hero if explicitly tagged, skip empty aria-hidden wrappers
    const tag = el.tagName.toLowerCase();
    if (tag !== "img") return true;
  }

  const tag = el.tagName.toLowerCase();
  if (tag === "script" || tag === "style" || tag === "meta" || tag === "link" || tag === "iframe") {
    return true;
  }

  // Skip inline SVG internals — icons are handled via explicit annotation or compact top-level svg
  if (tag === "path" || tag === "circle" || tag === "rect" || tag === "line" || tag === "polygon") {
    return true;
  }

  return false;
}

export function isElementActuallyVisible(el: Element): boolean {
  const rect = getElementRect(el);
  if (!isRectValid(rect, 6, 6)) return false;

  if (typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return true;
  }

  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  if (Number.parseFloat(style.opacity || "1") <= 0.02) return false;
  return true;
}

export function classifyElement(el: Element): {
  type: SwarmElementType;
  animation: SwarmAnimationKind;
  priority: number;
  label: string;
} {
  const explicitType = el.getAttribute("data-swarm-type")?.trim().toLowerCase() as
    | SwarmElementType
    | undefined;
  const explicitAnim = el.getAttribute("data-swarm-animation")?.trim().toLowerCase() as
    | SwarmAnimationKind
    | undefined;
  const explicitPriorityRaw = el.getAttribute("data-swarm-priority");
  const explicitPriority = explicitPriorityRaw ? Number.parseInt(explicitPriorityRaw, 10) : NaN;

  const tag = el.tagName.toLowerCase();
  const className = typeof el.className === "string" ? el.className : "";
  const ariaLabel = el.getAttribute("aria-label") || "";
  const textSample = (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 26);

  let type: SwarmElementType = "container";

  if (explicitType && VALID_TYPES.has(explicitType)) {
    type = explicitType;
  } else if (tag === "header") {
    type = "header";
  } else if (tag === "nav") {
    type = "nav";
  } else if (tag === "footer") {
    type = "footer";
  } else if (tag === "aside") {
    type = "sidebar";
  } else if (tag === "hr" || className.includes("divider")) {
    type = "separator";
  } else if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4") {
    type = "heading";
  } else if (tag === "input" || tag === "select" || tag === "textarea") {
    type = "input";
  } else if (tag === "img") {
    type = "image";
  } else if (tag === "svg") {
    type = "icon";
  } else if (tag === "button" || el.getAttribute("role") === "button") {
    type = "button";
  } else if (
    el.getAttribute("role") === "dialog" ||
    el.getAttribute("data-slot") === "dialog-popup"
  ) {
    type = "modal";
  } else if (tag === "a") {
    const rect = getElementRect(el);
    // Large overlay links inside MovieCard shouldn't be treated as standalone text links
    if (el.querySelector("img") || (rect.width > 120 && rect.height > 120 && !textSample)) {
      type = "card";
    } else if (className.includes("rounded-full") && textSample.length <= 24) {
      type = "button";
    } else {
      type = "link";
    }
  } else if (tag === "p") {
    if (
      className.includes("ame-display") ||
      className.includes("ame-headline") ||
      className.includes("blur-text")
    ) {
      type = "heading";
    } else if (
      className.includes("ame-kicker") ||
      (textSample.length > 0 && textSample.length <= 24 && el.closest(".glass-pill"))
    ) {
      type = "badge";
    } else {
      type = "paragraph";
    }
  } else if (className.includes("glass-pill")) {
    type = "badge";
  } else if (className.includes("glass-liquid")) {
    type = "card";
  } else if (className.includes("grid")) {
    type = "grid";
  } else if (className.includes("flex")) {
    type = "flex";
  }

  // Avoid animating huge backdrop/scrim wrappers inside cards unless explicitly tagged
  const animation: SwarmAnimationKind =
    explicitAnim && VALID_ANIMATIONS.has(explicitAnim)
      ? explicitAnim
      : defaultAnimationForType(type);

  const priority =
    Number.isFinite(explicitPriority) && explicitPriority >= 1 && explicitPriority <= 8
      ? explicitPriority
      : defaultPriorityForType(type, el);

  const label = ariaLabel || (textSample ? textSample : type.toUpperCase());

  return { type, animation, priority, label };
}

export function defaultAnimationForType(type: SwarmElementType): SwarmAnimationKind {
  switch (type) {
    case "heading":
      return "heading";
    case "paragraph":
    case "text":
      return "write";
    case "button":
      return "build";
    case "image":
      return "aperture";
    case "icon":
      return "stroke";
    case "separator":
      return "stroke";
    case "card":
    case "container":
    case "hero":
    case "modal":
    case "sidebar":
      return "draw";
    case "header":
    case "nav":
    case "footer":
      return "wipe";
    case "badge":
    case "link":
    case "logo":
    case "input":
    case "grid":
    case "flex":
    default:
      return "reveal";
  }
}

export function defaultPriorityForType(type: SwarmElementType, el: Element): number {
  const inHeader = Boolean(el.closest("header, nav"));
  if (type === "header" || type === "nav" || type === "logo") return 1;
  if (type === "hero") return 2;
  if (type === "heading") return inHeader ? 1 : el.tagName.toLowerCase() === "h1" ? 2 : 4;
  if (type === "button") return el.closest("[data-swarm-type='hero'], section") ? 3 : 4;
  if (type === "badge") return 3;
  if (type === "paragraph" || type === "text") return 4;
  if (type === "card") return 5;
  if (type === "image") return 5;
  if (type === "link" || type === "input") return 5;
  if (type === "icon" || type === "separator") return 6;
  if (type === "grid" || type === "flex" || type === "container") return 6;
  if (type === "footer") return 8;
  return 6;
}

/**
 * Discovers visible UI elements inside `root` without over-fragmenting nested DOM nodes.
 * Explicit `[data-swarm]` annotations always win; unannotated elements are auto-discovered
 * with deduplication and visual-density guards so the page stays crisp and fast.
 */
export function discoverDomElements(root: ParentNode, maxItems = 260): DiscoveredElement[] {
  const results: DiscoveredElement[] = [];
  const seen = new Set<Element>();

  const candidates = new Set<Element>();
  if (root instanceof Element && root.matches(AUTO_SELECTOR)) {
    candidates.add(root);
  }
  const matched = root.querySelectorAll(AUTO_SELECTOR);
  for (let i = 0; i < matched.length; i++) {
    candidates.add(matched[i]);
  }

  for (const el of candidates) {
    if (results.length >= maxItems) break;
    if (seen.has(el)) continue;
    if (isIgnoredElement(el)) continue;

    const isExplicit = el.hasAttribute("data-swarm");

    // Skip tiny/invisible elements
    if (!isElementActuallyVisible(el)) continue;

    const rect = getElementRect(el);
    const tag = el.tagName.toLowerCase();

    // Prevent cluttering MovieCard internals with duplicate auto-discovered overlay links/text
    // when the MovieCard itself is already a `data-swarm-type="card"` unit.
    const parentCard = el.closest("[data-swarm-type='card']");
    if (parentCard && parentCard !== el && !isExplicit) {
      continue;
    }

    // Skip giant structural auto-containers that wrap the entire viewport unless explicit
    if (!isExplicit && (tag === "div" || tag === "section")) {
      const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
      const vh = typeof window !== "undefined" ? window.innerHeight : 800;
      if (rect.width > vw * 0.96 && rect.height > vh * 1.4) continue;
    }

    // Skip nested empty `<a class="absolute inset-0">` overlays inside cards
    if (
      !isExplicit &&
      tag === "a" &&
      !(el.textContent || "").trim() &&
      !el.querySelector("img, svg")
    ) {
      continue;
    }

    // Skip icons unless inside top chrome or explicitly marked
    if (tag === "svg" && !isExplicit) continue;

    // Skip tiny `p` duplicates inside `BlurText` or buttons that already animate as a unit
    if (!isExplicit && (tag === "p" || tag === "span")) {
      if (el.closest("button, a[data-swarm]")) continue;
    }

    // Skip duplicate `img` inside MovieCard if card is explicitly handled (keep hero backdrop!)
    if (!isExplicit && tag === "img") {
      if (rect.width < 28 || rect.height < 28) continue;
    }

    const { type, animation, priority, label } = classifyElement(el);
    const group = el.getAttribute("data-swarm-group") || undefined;
    const isShell = Boolean(el.closest("header, nav[aria-label='Primary dock navigation']"));

    seen.add(el);
    results.push({
      element: el,
      type,
      animation,
      priority,
      group,
      isShell,
      label,
    });
  }

  return results;
}
