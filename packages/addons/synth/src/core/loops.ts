/**
 * How a loop's 0–1 value maps to its settings, as pure functions.
 * `SynthLoop` applies the result to its channel, inserts and voices.
 */

/** A setting that follows the loop's value: fixed, or `[at 0, at 1]`. */
export type SynthLoopRange = number | readonly [number, number];

/** The settings of a loop at one value. */
export interface SynthLoopSettings {
  /** The loop channel's authored gain. */
  gain: number;
  /** Filter insert id → its settings. */
  filters: Record<string, { frequency: number; q?: number; gainDb?: number }>;
  /** Per voice, in order. */
  voices: { volume: number; speed: number }[];
}

/** What `mapSynthLoop` reads from a loop definition. */
export interface SynthLoopMapping {
  gain?: SynthLoopRange;
  filters?: readonly {
    id: string;
    frequency: SynthLoopRange;
    q?: SynthLoopRange;
    gainDb?: SynthLoopRange;
  }[];
  voices: readonly { volume?: SynthLoopRange; speed?: SynthLoopRange }[];
}

/**
 * The range's value at `value`, interpolated linearly. The result stays
 * between the two ends, and is exact at 0 and 1.
 */
export function linearRange(range: SynthLoopRange, value: number): number {
  if (typeof range === "number") return range;
  const [from, to] = range;
  if (value <= 0) return from;
  if (value >= 1) return to;
  const result = from + (to - from) * value;
  return Math.min(Math.max(from, to), Math.max(Math.min(from, to), result));
}

/**
 * The range's value at `value`, interpolated on a log scale, so equal steps
 * of the value sound like equal steps of pitch or brightness. Both ends must
 * be above 0. The result stays between the two ends, and is exact at 0 and 1.
 */
export function logRange(range: SynthLoopRange, value: number): number {
  if (typeof range === "number") return range;
  const [from, to] = range;
  if (value <= 0) return from;
  if (value >= 1) return to;
  // Interpolate the logarithms: the ratio of the ends can overflow.
  const result = Math.exp(
    Math.log(from) + (Math.log(to) - Math.log(from)) * value,
  );
  return Math.min(Math.max(from, to), Math.max(Math.min(from, to), result));
}

/**
 * The settings of a loop at `value` (0–1): gain, filter `q` and `gainDb` and
 * voice volume are linear; filter frequency and voice speed follow a log
 * scale.
 */
export function mapSynthLoop(
  mapping: SynthLoopMapping,
  value: number,
): SynthLoopSettings {
  // No prototype: a filter id such as "__proto__" stays an own key.
  const filters: SynthLoopSettings["filters"] = Object.create(
    null,
  ) as SynthLoopSettings["filters"];
  for (const filter of mapping.filters ?? []) {
    const settings: SynthLoopSettings["filters"][string] = {
      frequency: logRange(filter.frequency, value),
    };
    if (filter.q !== undefined) settings.q = linearRange(filter.q, value);
    if (filter.gainDb !== undefined)
      settings.gainDb = linearRange(filter.gainDb, value);
    filters[filter.id] = settings;
  }
  return {
    gain: linearRange(mapping.gain ?? 1, value),
    filters,
    voices: mapping.voices.map((voice) => ({
      volume: linearRange(voice.volume ?? 1, value),
      speed: logRange(voice.speed ?? 1, value),
    })),
  };
}
