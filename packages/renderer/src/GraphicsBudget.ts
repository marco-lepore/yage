import {
  assertFiniteNumber,
  assertPositiveNumber,
} from "./internal/validate.js";

export interface GraphicsBudgetOptions {
  /** Number of quality levels, from 0 (cheapest) up. Default 2. */
  levels?: number;
  /** Number of consecutive frame intervals to judge, from 2 to 65,536. Default 180. */
  windowFrames?: number;
  /** At least 60% of the window at or above this duration lowers quality. Default 22 ms. */
  slowMs?: number;
  /** At least 95% of the window at or below this duration raises quality. Default 18 ms. */
  fastMs?: number;
  /** Discard the window at a gap this long or longer. Default 250 ms. */
  gapMs?: number;
  /** Minimum time between level changes, in active milliseconds. Default 5000. */
  cooldownMs?: number;
}

/**
 * Recommends a graphics level from sustained frame times. The game decides
 * what each level draws. No clock, display settings or effects are changed.
 */
export class GraphicsBudget {
  private readonly highest: number;
  private readonly slowMs: number;
  private readonly fastMs: number;
  private readonly gapMs: number;
  private readonly cooldownMs: number;
  private readonly history: Int8Array;
  private next = 0;
  private count = 0;
  private slow = 0;
  private fast = 0;
  private previous: number | undefined;
  private remaining = 0;
  private current: number;

  constructor(options: GraphicsBudgetOptions = {}) {
    const {
      levels = 2,
      windowFrames = 180,
      slowMs = 22,
      fastMs = 18,
      gapMs = 250,
      cooldownMs = 5000,
    } = options;

    if (!Number.isSafeInteger(levels) || levels < 2) {
      throw new Error(
        `GraphicsBudget: levels must be a safe integer >= 2, got ${levels}.`,
      );
    }
    if (
      !Number.isInteger(windowFrames) ||
      windowFrames < 2 ||
      windowFrames > 65536
    ) {
      throw new Error(
        `GraphicsBudget: windowFrames must be an integer from 2 to 65536, got ${windowFrames}.`,
      );
    }
    assertPositiveNumber("GraphicsBudget", "fastMs", fastMs);
    assertPositiveNumber("GraphicsBudget", "slowMs", slowMs);
    assertPositiveNumber("GraphicsBudget", "gapMs", gapMs);
    if (fastMs >= slowMs || slowMs >= gapMs) {
      throw new Error(
        `GraphicsBudget: expected fastMs < slowMs < gapMs, got ${fastMs}, ${slowMs}, ${gapMs}.`,
      );
    }
    assertFiniteNumber("GraphicsBudget", "cooldownMs", cooldownMs, 0);

    this.highest = levels - 1;
    this.current = this.highest;
    this.history = new Int8Array(windowFrames);
    this.fastMs = fastMs;
    this.slowMs = slowMs;
    this.gapMs = gapMs;
    this.cooldownMs = cooldownMs;
  }

  /** The recommended level. Starts at the highest level. */
  get level(): number {
    return this.current;
  }

  /**
   * Record a frame start time in milliseconds, e.g. GameLoop.lastTickAt,
   * and return the recommended level. Pass false while inactive, paused or
   * loading to discard the window and suspend the cooldown.
   */
  sample(nowMs: number, active = true): number {
    assertFiniteNumber("GraphicsBudget.sample", "nowMs", nowMs, 0);
    if (!active) {
      this.clearWindow();
      this.previous = undefined;
      return this.current;
    }

    const last = this.previous;
    if (last !== undefined && nowMs < last) {
      throw new Error(
        `GraphicsBudget.sample: nowMs must be >= ${last}, got ${nowMs}.`,
      );
    }
    this.previous = nowMs;
    if (last === undefined || last === nowMs) return this.current;

    const ms = nowMs - last;
    if (ms >= this.gapMs) {
      this.clearWindow();
      return this.current;
    }
    this.remaining = Math.max(0, this.remaining - ms);

    // One byte per interval. Until the window fills, ignore stale entries
    // left by a pause or level change so clearing the window is constant time.
    const size = this.history.length;
    if (this.count === size) {
      const oldest = this.history[this.next];
      if (oldest === 1) this.slow--;
      if (oldest === -1) this.fast--;
    } else {
      this.count++;
    }
    const value = ms >= this.slowMs ? 1 : ms <= this.fastMs ? -1 : 0;
    this.history[this.next] = value;
    this.next = (this.next + 1) % size;
    if (value === 1) this.slow++;
    if (value === -1) this.fast++;

    if (this.count < size || this.remaining > 0) return this.current;
    if (this.current > 0 && this.slow / size >= 0.6) {
      this.current--;
    } else if (this.current < this.highest && this.fast / size >= 0.95) {
      this.current++;
    } else {
      return this.current;
    }
    this.clearWindow();
    this.remaining = this.cooldownMs;
    return this.current;
  }

  /** Start a fresh observation at the given level, clearing any cooldown. */
  reset(level = this.current): void {
    if (!Number.isInteger(level) || level < 0 || level > this.highest) {
      throw new Error(
        `GraphicsBudget.reset: level must be an integer from 0 to ${this.highest}, got ${level}.`,
      );
    }
    this.current = level;
    this.remaining = 0;
    this.previous = undefined;
    this.clearWindow();
  }

  private clearWindow(): void {
    this.count = this.next = this.slow = this.fast = 0;
  }
}
