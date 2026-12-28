import { ServiceKey } from "./EngineContext.js";

/** Seeded random service used by runtime systems that must be deterministic. */
export interface RandomService {
  /** Random float in the range [0, 1). */
  float(): number;
  /** Random float in the range [min, max). */
  range(min: number, max: number): number;
  /** Random integer in the range [min, max] (inclusive). */
  int(min: number, max: number): number;
  /** Pick a random element from a non-empty array. */
  pick<T>(arr: readonly T[]): T;
  /** Shuffle an array in place and return the same array. */
  shuffle<T>(arr: T[]): T[];
  /** Return the seed this generator was constructed (or last reseeded) with. */
  getSeed(): number;
}

/** JSON state of a game-owned random stream. */
export interface RandomSnapshot {
  readonly version: 1;
  readonly seed: number;
  readonly state: number;
}

/** An independent generator that a game can save and resume. */
export interface RandomStream extends RandomService {
  snapshot(): RandomSnapshot;
  /** A fresh stream derived from the starting seed, independent of draw order. */
  fork(name: string): RandomStream;
}

/**
 * Internal extension that exposes mid-stream reseeding. `SceneRandomSource`
 * uses this to reseed every scene at once without leaking the foot-gun
 * (game code calling `setSeed` on one scene's RNG would corrupt other
 * consumers' sequences in the same scene).
 *
 * @internal
 */
export interface InternalRandomService extends RandomStream {
  setSeed(seed: number): void;
}

/** Scene-scoped key for the active scene's deterministic RNG. */
export const RandomKey = new ServiceKey<RandomService>("random", {
  scope: "scene",
});

const UINT32_MAX = 0x1_0000_0000;

/** Normalize arbitrary numbers into the uint32 seed space. */
export function normalizeSeed(seed: number): number {
  return seed >>> 0;
}

/** @internal Shared validation for standalone and scene streams. */
export function normalizeFiniteSeed(context: string, seed: number): number {
  if (!Number.isFinite(seed)) {
    throw new Error(
      `${context}: seed must be a finite number, got ${typeof seed === "number" ? seed : typeof seed}.`,
    );
  }
  return normalizeSeed(seed);
}

/** Default seed for explicitly non-deterministic paths. */
export function createDefaultRandomSeed(): number {
  return normalizeSeed(Date.now() ^ Math.floor(Math.random() * 1e9));
}

class Mulberry32Random implements InternalRandomService {
  private seed: number;
  private state: number;

  constructor(seed: number, state = seed) {
    this.seed = seed;
    this.state = state;
  }

  snapshot(): RandomSnapshot {
    return { version: 1, seed: this.seed, state: this.state };
  }

  fork(name: string): RandomStream {
    if (typeof name !== "string" || name.length === 0) {
      throw new Error("RandomStream.fork: name must be a non-empty string.");
    }
    // Seeded FNV-1a over UTF-16 code units. Part of the v1 replay format.
    let hash = 0x811c9dc5 ^ this.seed;
    for (let i = 0; i < name.length; i++) {
      hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193);
    }
    return new Mulberry32Random(hash >>> 0);
  }

  float(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / UINT32_MAX;
  }

  range(min: number, max: number): number {
    return min + this.float() * (max - min);
  }

  int(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
  }

  pick<T>(arr: readonly T[]): T {
    if (arr.length === 0) {
      throw new Error("RandomService.pick() requires a non-empty array.");
    }
    return arr[this.int(0, arr.length - 1)]!;
  }

  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      const tmp = arr[i]!;
      arr[i] = arr[j]!;
      arr[j] = tmp;
    }
    return arr;
  }

  setSeed(seed: number): void {
    const normalized = normalizeSeed(seed);
    this.seed = normalized;
    this.state = normalized;
  }

  getSeed(): number {
    return this.seed;
  }
}

/** Create a deterministic random service. */
export function createRandomService(
  seed = createDefaultRandomSeed(),
): RandomStream {
  return new Mulberry32Random(normalizeFiniteSeed("createRandomService", seed));
}

/** Restore an independent generator without changing any existing stream. */
export function restoreRandomStream(snapshot: RandomSnapshot): RandomStream {
  if (snapshot?.version !== 1) {
    throw new Error(`restoreRandomStream: expected snapshot version 1.`);
  }
  const { seed, state } = snapshot;
  for (const [field, value] of Object.entries({ seed, state })) {
    if (!Number.isInteger(value) || value < 0 || value >= UINT32_MAX) {
      throw new Error(`restoreRandomStream: expected uint32 ${field}.`);
    }
  }
  return new Mulberry32Random(seed, state);
}

/**
 * Explicitly non-deterministic global RNG for boot-time or cross-scene code.
 * Scene seed control (`SceneRandomSource`) never touches this instance.
 */
export const globalRandom = createRandomService();
