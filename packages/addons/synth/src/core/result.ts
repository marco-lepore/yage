/** Mono samples with a sustain loop, in sample indices. */
export interface SynthRenderLoop {
  readonly samples: Float32Array;
  readonly loopStart: number;
  readonly loopEnd: number;
}
/** What an instrument's or recipe's render function returns: mono samples, optionally with a sustain loop. */
export type SynthRenderResult = Float32Array | SynthRenderLoop;

/**
 * Check a render function's result and split it into samples and a loop.
 * @internal Shared by `defineInstrument` and `defineRecipe`.
 */
export function checkRenderResult(
  label: string,
  result: SynthRenderResult,
): { samples: Float32Array; loop?: { start: number; end: number } } {
  if (result === null || typeof result !== "object")
    throw new Error(
      `${label}: render returned ${String(result)}; expected a Float32Array or { samples, loopStart, loopEnd }.`,
    );
  const samples = result instanceof Float32Array ? result : result.samples;
  if (!(samples instanceof Float32Array) || samples.length < 1)
    throw new Error(`${label}: render returned no samples.`);
  if (result instanceof Float32Array) return { samples };
  if (
    !(
      Number.isInteger(result.loopStart) &&
      Number.isInteger(result.loopEnd) &&
      result.loopStart >= 0 &&
      result.loopStart < result.loopEnd &&
      result.loopEnd <= samples.length
    )
  )
    throw new Error(
      `${label}: render returned loop ${result.loopStart}..${result.loopEnd}; expected sample indices with 0 <= loopStart < loopEnd <= ${samples.length}.`,
    );
  return { samples, loop: { start: result.loopStart, end: result.loopEnd } };
}

/** @internal Throws unless `sampleRate` is in the range instruments and recipes render at. */
export function checkSampleRate(method: string, sampleRate: number): void {
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 96000)
    throw new Error(
      `${method}: sampleRate must be 8000..96000, got ${sampleRate}.`,
    );
}

/** @internal Throws unless `seed` is a uint32. */
export function checkSeed(method: string, seed: number): void {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error(`${method}: seed must be uint32, got ${seed}.`);
}

/**
 * @internal A variant's seed: `seed` checked as a uint32, plus `offset`,
 * wrapped to a uint32. Every variant site goes through here, so a bad base
 * seed throws instead of wrapping into a valid one.
 */
export function offsetSeed(
  method: string,
  seed: number,
  offset: number,
): number {
  checkSeed(method, seed);
  return (seed + offset) >>> 0;
}
