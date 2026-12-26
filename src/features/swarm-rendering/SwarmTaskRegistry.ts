import type { SwarmElementType, SwarmTask } from "./types";

/**
 * SwarmTaskRegistry — Single source of truth for all discovered tasks.
 * Prevents duplicate task creation via WeakMap + ID map and caches a flat array
 * snapshot so the 60 FPS rAF loop performs ZERO array allocations per frame.
 */
export class SwarmTaskRegistry {
  private tasksById = new Map<string, SwarmTask>();
  private idByElement = new WeakMap<Element, string>();
  private elementsById = new Map<string, Element>();
  private cachedArray: SwarmTask[] = [];
  private arrayDirty = true;
  private counter = 0;

  nextId(prefix = "sce"): string {
    this.counter += 1;
    return `${prefix}-${this.counter}`;
  }

  hasElement(el: Element): boolean {
    const id = this.idByElement.get(el);
    return id !== undefined && this.tasksById.has(id);
  }

  getByElement(el: Element): SwarmTask | undefined {
    const id = this.idByElement.get(el);
    if (!id) return undefined;
    return this.tasksById.get(id);
  }

  getById(id: string): SwarmTask | undefined {
    return this.tasksById.get(id);
  }

  register(task: SwarmTask): boolean {
    if (this.hasElement(task.element)) {
      return false;
    }
    this.tasksById.set(task.id, task);
    this.idByElement.set(task.element, task.id);
    this.elementsById.set(task.id, task.element);
    this.arrayDirty = true;
    return true;
  }

  update(id: string, patch: Partial<SwarmTask>): SwarmTask | undefined {
    const existing = this.tasksById.get(id);
    if (!existing) return undefined;
    Object.assign(existing, patch);
    return existing;
  }

  remove(id: string): void {
    const el = this.elementsById.get(id);
    if (el) {
      this.idByElement.delete(el);
    }
    this.elementsById.delete(id);
    if (this.tasksById.delete(id)) {
      this.arrayDirty = true;
    }
  }

  /** Returns a dirty-cached array for zero-allocation iteration inside rAF. */
  getSnapshot(): SwarmTask[] {
    if (this.arrayDirty) {
      this.cachedArray = Array.from(this.tasksById.values());
      this.arrayDirty = false;
    }
    return this.cachedArray;
  }

  getAll(): SwarmTask[] {
    return this.getSnapshot();
  }

  values(): IterableIterator<SwarmTask> {
    return this.tasksById.values();
  }

  get size(): number {
    return this.tasksById.size;
  }

  getByRoute(routeKey: string): SwarmTask[] {
    const all = this.getSnapshot();
    const out: SwarmTask[] = [];
    for (let i = 0; i < all.length; i++) {
      if (all[i].routeKey === routeKey) out.push(all[i]);
    }
    return out;
  }

  getByType(type: SwarmElementType): SwarmTask[] {
    const all = this.getSnapshot();
    const out: SwarmTask[] = [];
    for (let i = 0; i < all.length; i++) {
      if (all[i].type === type) out.push(all[i]);
    }
    return out;
  }

  clearRoute(routeKey: string, preserveShell = true): SwarmTask[] {
    const removed: SwarmTask[] = [];
    for (const [id, task] of this.tasksById.entries()) {
      if (task.routeKey === routeKey && (!preserveShell || !task.isShell)) {
        removed.push(task);
        this.remove(id);
      }
    }
    return removed;
  }

  clearAll(): SwarmTask[] {
    const removed = Array.from(this.tasksById.values());
    this.tasksById.clear();
    this.elementsById.clear();
    this.idByElement = new WeakMap<Element, string>();
    this.cachedArray = [];
    this.arrayDirty = false;
    return removed;
  }

  getCounts(): {
    total: number;
    pending: number;
    assigned: number;
    constructing: number;
    completed: number;
    cancelled: number;
  } {
    let total = 0;
    let pending = 0;
    let assigned = 0;
    let constructing = 0;
    let completed = 0;
    let cancelled = 0;

    const all = this.getSnapshot();
    for (let i = 0; i < all.length; i++) {
      const t = all[i];
      if (t.status === "skipped") continue;
      total += 1;
      if (t.status === "discovered" || t.status === "queued") pending += 1;
      else if (t.status === "assigned") assigned += 1;
      else if (t.status === "constructing") constructing += 1;
      else if (t.status === "completed") completed += 1;
      else if (t.status === "cancelled") cancelled += 1;
    }

    return { total, pending, assigned, constructing, completed, cancelled };
  }
}
