import type { Vec2Like } from "@yagejs/core";

export interface CombatTextHit {
  /** Stable target instance id, independent of screen position. */
  target: string | number;
  position: Vec2Like;
  value: number;
  /** Separate channels, for example "damage" and "heal". Default: "damage". */
  kind?: string;
  /** Higher priority goes first, and may evict a lower priority pending group. */
  priority?: number;
}

export interface CombatTextQueueOptions {
  /** Hold the first hit for this many seconds to collect more. Default: 0. */
  mergeWindow?: number;
  /** Maximum pending groups. Default: 64. */
  maxPending?: number;
  /** Expire unread groups this many seconds after the merge window. Default: 0.5. */
  maxWait?: number;
  /** Minimum seconds between labels on one target. Default: 0.15. */
  stagger?: number;
  /** Horizontal space reserved around labels, in pixels. Default: 88. */
  laneWidth?: number;
  /** Vertical step between candidate positions in pixels. Default: 36. */
  laneHeight?: number;
  /** Number of rows to try before waiting. Default: 3. */
  lanes?: number;
}

export interface CombatTextLabel extends Required<CombatTextHit> {
  /** Number of hits in the sum. */
  count: number;
}

export interface CombatTextOccupant {
  target: string | number;
  /** Label center before any visual motion. */
  position: Vec2Like;
  /** Seconds since the label appeared. */
  age: number;
}

interface Pending extends CombatTextLabel {
  age: number;
}

/** Adjacent rows can round a fraction of a pixel into one another. */
function overlaps(a: number, b: number, span: number): boolean {
  if (a === b) return true;
  const margin = span - Math.abs(a - b);
  return margin > Number.EPSILON * Math.max(Math.abs(a), Math.abs(b), span);
}

/** Bounded, presentation-only hit grouping and lane placement. */
export class CombatTextQueue {
  private readonly config: Required<CombatTextQueueOptions>;
  private readonly waiting: Pending[] = [];
  private discarded = 0;

  constructor(options: CombatTextQueueOptions = {}) {
    this.config = {
      mergeWindow: options.mergeWindow ?? 0,
      maxPending: options.maxPending ?? 64,
      maxWait: options.maxWait ?? 0.5,
      stagger: options.stagger ?? 0.15,
      laneWidth: options.laneWidth ?? 88,
      laneHeight: options.laneHeight ?? 36,
      lanes: options.lanes ?? 3,
    };
    for (const [key, value] of Object.entries(this.config)) {
      const count = key === "lanes" || key === "maxPending";
      const allowZero = key === "mergeWindow" || key === "stagger";
      if (
        !Number.isFinite(value) ||
        (allowZero ? value < 0 : value <= 0) ||
        (count && !Number.isSafeInteger(value))
      ) {
        throw new Error(`CombatTextQueue: invalid ${key}, got ${value}.`);
      }
    }
  }

  get pending(): number {
    return this.waiting.length;
  }
  /** Groups evicted, refused or expired before presentation. */
  get dropped(): number {
    return this.discarded;
  }

  /** Copy the hit at contact. Later movement cannot change the label's anchor. */
  push(hit: CombatTextHit): boolean {
    const {
      target,
      value,
      position: { x, y },
      kind = "damage",
      priority = 0,
    } = hit;
    if (typeof target === "number" && !Number.isFinite(target))
      throw new Error(`CombatTextQueue.push: invalid target, got ${target}.`);
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(value) ||
      !Number.isFinite(priority)
    )
      throw new Error(
        `CombatTextQueue.push: expected finite position, value and priority, got (${x}, ${y}), ${value}, ${priority}.`,
      );
    const { mergeWindow, maxPending } = this.config;
    const queue = this.waiting;
    if (mergeWindow > 0) {
      const negative = value < 0;
      const group = queue.find(
        (g) =>
          g.age < mergeWindow &&
          g.target === target &&
          g.kind === kind &&
          negative === g.value < 0,
      );
      if (group) {
        const sum = group.value + value;
        if (!Number.isFinite(sum))
          throw new Error(
            `CombatTextQueue.push: non-finite merged value, got ${sum}.`,
          );
        group.value = sum;
        group.count++;
        group.priority = Math.max(group.priority, priority);
        return true;
      }
    }
    if (queue.length === maxPending) {
      // Prefer older arrivals at equal priority.
      let weakest = -1;
      let lowest = priority;
      for (let i = queue.length - 1; i >= 0; i--) {
        const candidate = queue[i];
        if (candidate && candidate.priority < lowest) {
          weakest = i;
          lowest = candidate.priority;
        }
      }
      this.discarded++;
      if (weakest === -1) return false;
      queue.splice(weakest, 1);
    }
    queue.push({
      target,
      kind,
      value,
      position: { x, y },
      priority,
      count: 1,
      age: 0,
    });
    return true;
  }

  /** Age pending groups once per frame, even when all labels are busy. */
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0)
      throw new Error(
        `CombatTextQueue.update: expected finite seconds >= 0, got ${dt}.`,
      );
    let kept = 0;
    for (const entry of this.waiting) {
      const age = entry.age + dt;
      if (
        !Number.isFinite(age) ||
        age - this.config.mergeWindow > this.config.maxWait
      ) {
        this.discarded++;
        continue;
      }
      entry.age = age;
      this.waiting[kept++] = entry;
    }
    this.waiting.length = kept;
  }

  /** Remove the highest-priority ready group with space. Ties use arrival order. */
  take(
    visible: readonly CombatTextOccupant[] = [],
  ): CombatTextLabel | undefined {
    const { mergeWindow, stagger, lanes, laneWidth, laneHeight } = this.config;
    let best = -1;
    let priority = -Infinity;
    let bestY = 0;
    for (const [index, entry] of this.waiting.entries()) {
      if (entry.priority <= priority || entry.age < mergeWindow) continue;
      if (visible.some((v) => v.target === entry.target && v.age < stagger))
        continue;
      const x = entry.position.x;
      for (let lane = 0; lane < lanes; lane++) {
        const y = entry.position.y - lane * laneHeight;
        if (!Number.isFinite(y)) break;
        if (
          visible.some(
            (v) =>
              overlaps(x, v.position.x, laneWidth) &&
              overlaps(y, v.position.y, laneHeight),
          )
        )
          continue;
        best = index;
        priority = entry.priority;
        bestY = y;
        break;
      }
    }
    if (best < 0) return undefined;
    const [selected] = this.waiting.splice(best, 1);
    if (!selected) return undefined;
    const { target, kind, value, position, count } = selected;
    return {
      target,
      kind,
      value,
      position: { x: position.x, y: bestY },
      priority,
      count,
    };
  }

  /** Clear pending labels, retaining the dropped count. */
  clear(): void {
    this.waiting.length = 0;
  }
}
