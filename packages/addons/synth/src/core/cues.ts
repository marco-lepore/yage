/**
 * Cue policy as pure functions: which ladder rung a step reaches, how far a
 * play is pitched, when a staggered play starts, and how many voices to
 * steal. `SynthCuePlayer` applies them to live voices.
 */

/** A pitch ladder: each `step` of a play moves to the next rung. */
export interface SynthCueLadder {
  /** Semitones per rung, from the first rung up. */
  semitones?: readonly number[];
  /** The `step` that means the first rung. Default 0. */
  base?: number;
  /**
   * Past the last rung, cycle through the last `wrap` rungs instead of
   * staying on the top one. Default 0 (stay on the top rung).
   */
  wrap?: number;
  /** Gain multiplier per rung, 0–2; past the end the last one holds. */
  gains?: readonly number[];
}

/** Largest pitch shift of a cue play in either direction, in semitones. */
export const SYNTH_CUE_MAX_SEMITONES = 24;
/** A staggered play never starts later than this many seconds after it was asked for. */
export const SYNTH_CUE_MAX_STAGGER = 0.25;

/**
 * The 0-based rung for `raw` steps past the base: clamped to the first rung
 * below it, and to the top rung past it, or cycling the top `wrap` rungs.
 */
export function cueLadderIndex(raw: number, length: number, wrap = 0): number {
  if (raw <= 0 || length <= 0) return 0;
  if (raw < length) return raw;
  if (wrap > 0 && wrap <= length)
    return length - wrap + ((raw - length) % wrap);
  return length - 1;
}

/** The pitch and level of one play. */
export interface CuePitch {
  /** Playback shift in semitones, within ±24. */
  semitones: number;
  /** The ladder's gain for the step. */
  gain: number;
}

/**
 * Pitch and ladder gain of a play: the ladder rung for `step`, the caller's
 * `pitch`, `keyShift` for a musical cue, and `jitter` (−1…1) times
 * `pitchJitter`. The sum is clamped to ±24 semitones.
 */
export function resolveCuePitch(
  ladder: SynthCueLadder | undefined,
  step: number | undefined,
  pitch: number,
  keyShift: number,
  jitter: number,
  pitchJitter: number,
): CuePitch {
  const raw = (step ?? ladder?.base ?? 0) - (ladder?.base ?? 0);
  let semitones = pitch + keyShift + jitter * pitchJitter;
  const rungs = ladder?.semitones;
  if (rungs && rungs.length > 0)
    semitones += rungs[cueLadderIndex(raw, rungs.length, ladder.wrap)]!;
  const gains = ladder?.gains;
  const gain =
    gains && gains.length > 0
      ? gains[Math.min(gains.length - 1, Math.max(0, raw))]!
      : 1;
  return {
    semitones: Math.max(
      -SYNTH_CUE_MAX_SEMITONES,
      Math.min(SYNTH_CUE_MAX_SEMITONES, semitones),
    ),
    gain,
  };
}

/**
 * When a play asked for at `now` starts, or `null` when it is dropped.
 * `lastStart` is the start of the cue's previous play. With a `stagger`, a
 * play that arrives within one stagger of the previous start waits until
 * one stagger after it, and is dropped when that is more than a quarter
 * second away. A play that would start less than `minInterval` after the
 * previous one is dropped.
 */
export function cueStart(
  now: number,
  lastStart: number | undefined,
  stagger: number,
  minInterval: number,
): number | null {
  if (lastStart === undefined) return now;
  let start = now;
  if (stagger > 0 && lastStart + stagger > now) {
    start = lastStart + stagger;
    if (start - now > SYNTH_CUE_MAX_STAGGER) return null;
  }
  if (start - lastStart < minInterval - 1e-9) return null;
  return start;
}

/**
 * How many of the oldest voices to stop so a new one fits under `limit`
 * with `active` voices sounding.
 */
export function cueVoicesToSteal(active: number, limit: number): number {
  return Math.max(0, active - limit + 1);
}

/**
 * A variant index from 0 to `count - 1`, never `previous` when there is a
 * choice. `random` is a number in [0, 1).
 */
export function pickCueVariant(
  count: number,
  previous: number | undefined,
  random: number,
): number {
  if (count <= 1) return 0;
  if (previous === undefined || previous < 0 || previous >= count)
    return Math.min(count - 1, Math.floor(random * count));
  // Pick among the other variants only, so every one stays equally likely.
  const pick = Math.min(count - 2, Math.floor(random * (count - 1)));
  return pick >= previous ? pick + 1 : pick;
}
