/**
 * Bowed strings: a band-limited sawtooth (the motion of a bowed string)
 * through a bank of body resonances, with bow noise that follows the
 * string, a fingered pitch scoop into the note and a delayed vibrato.
 */
import { seededRandom } from "../random.js";
import type { SynthRenderLoop } from "../result.js";
import { biquad, biquadCoefs } from "./filters.js";
import {
  dcBlock,
  limit,
  normalize,
  polyBlep,
  prepareTonalLoop,
  requireFinite,
  requireNonNegative,
  requirePositive,
  samples,
  sinCycles,
} from "./util.js";

/** ln(2)/1200: small cent offsets as a linear frequency factor. */
const CENT = Math.LN2 / 1200;

/** One body resonance of a bowed instrument. */
export interface SynthFormant {
  /** Centre in Hz. */
  readonly frequency: number;
  readonly q: number;
  readonly gain: number;
}

export interface SynthBowedOptions {
  /** Pitch in Hz. */
  readonly frequency: number;
  /** uint32 seed for the bow noise and starting phase. Default 1. */
  readonly seed?: number;
  /** Bow attack in seconds. Default 0.035. */
  readonly attack?: number;
  /** Vibrato rate in Hz. Default 5.8. */
  readonly vibratoRate?: number;
  /** Peak vibrato depth in cents, -1200 to 1200; 0 is none. Default 17. */
  readonly vibratoCents?: number;
  /** Seconds before the vibrato starts to swell in. Default 0.15. */
  readonly vibratoDelay?: number;
  /** Starting pitch offset in cents, -1200 to 1200: the finger sliding into the note. Default -25. */
  readonly scoopCents?: number;
  /** Time constant of the scoop in seconds. Default 0.03. */
  readonly scoopTime?: number;
  /** Bow hair noise level. Default 0.05. */
  readonly bowNoise?: number;
  /** Body resonances. Default: a violin body. */
  readonly formants?: readonly SynthFormant[];
  /** Level of the direct, unfiltered sound. Default 0.18. */
  readonly dry?: number;
  /** Low-pass on the direct sound in Hz. Default 6000. */
  readonly dryCutoff?: number;
  /** Sustain loop start in seconds. Default 0.6. */
  readonly loopStart?: number;
  /**
   * Approximate sustain loop end in seconds, at most 60; moved to join in
   * phase. The render allocates about `(loopEnd + 0.06) × sampleRate`
   * samples. Default: 10 vibrato cycles after `loopStart`.
   */
  readonly loopEnd?: number;
}

/** The violin body `renderBowed` uses by default. */
const VIOLIN: readonly SynthFormant[] = [
  { frequency: 290, q: 2.5, gain: 0.9 },
  { frequency: 480, q: 3, gain: 0.7 },
  { frequency: 1150, q: 2, gain: 0.45 },
  { frequency: 2900, q: 1.3, gain: 1.0 },
  { frequency: 4600, q: 2.2, gain: 0.3 },
];

/**
 * A sustained bowed note with a phase-matched sustain loop, peaking at about
 * 0.85. Returns sample indices, ready to return from a `defineInstrument`
 * render function. The same options always render the same samples.
 */
export function renderBowed(
  o: SynthBowedOptions,
  sampleRate: number,
): SynthRenderLoop {
  const attack = o.attack ?? 0.035;
  const vibratoRate = o.vibratoRate ?? 5.8;
  const vibratoCents = o.vibratoCents ?? 17;
  const vibratoDelay = o.vibratoDelay ?? 0.15;
  const scoopCents = o.scoopCents ?? -25;
  const scoopTime = o.scoopTime ?? 0.03;
  const bowNoise = o.bowNoise ?? 0.05;
  const formants = o.formants ?? VIOLIN;
  const dry = o.dry ?? 0.18;
  const dryCutoff = o.dryCutoff ?? 6000;
  const loopStartSeconds = o.loopStart ?? 0.6;
  const loopEndSeconds =
    o.loopEnd ?? loopStartSeconds + 10 / Math.max(vibratoRate, 1);
  requirePositive("renderBowed", {
    sampleRate,
    frequency: o.frequency,
    dryCutoff,
    loopStart: loopStartSeconds,
  });
  if (o.frequency >= sampleRate * 0.45)
    throw new Error(
      `renderBowed: frequency must be below 0.45 × sampleRate, got ${o.frequency}`,
    );
  requireNonNegative("renderBowed", {
    attack,
    vibratoRate,
    vibratoDelay,
    scoopTime,
    bowNoise,
    dry,
  });
  for (const [name, value] of [
    ["vibratoCents", vibratoCents],
    ["scoopCents", scoopCents],
  ] as const)
    if (!Number.isFinite(value) || value < -1200 || value > 1200)
      throw new Error(`renderBowed: ${name} must be -1200..1200, got ${value}`);
  const top =
    o.frequency *
    (1 + (Math.max(0, scoopCents) + Math.abs(vibratoCents)) * CENT);
  if (!(top < sampleRate * 0.45))
    throw new Error(
      `renderBowed: the highest pitch with the scoop and vibrato, ${top.toFixed(2)} Hz, must be below 0.45 × sampleRate`,
    );
  if (loopEndSeconds > 60)
    throw new Error(
      `renderBowed: loopEnd must be at most 60 seconds, got ${loopEndSeconds}`,
    );
  if (!(loopEndSeconds > loopStartSeconds) || !Number.isFinite(loopEndSeconds))
    throw new Error(
      `renderBowed: loopEnd must be after loopStart (${loopStartSeconds}), got ${loopEndSeconds}`,
    );
  formants.forEach((formant, i) =>
    requirePositive("renderBowed", {
      [`formants[${i}].frequency`]: formant.frequency,
      [`formants[${i}].q`]: formant.q,
    }),
  );
  formants.forEach((formant, i) =>
    requireFinite("renderBowed", { [`formants[${i}].gain`]: formant.gain }),
  );

  const n = samples(loopEndSeconds + 0.06, sampleRate);
  const source = new Float32Array(n);
  const hair = new Float32Array(n);
  const random = seededRandom(o.seed ?? 1);
  let phase = random();
  const attackN = Math.max(1, attack * sampleRate);
  const scoopK = Math.exp(-1 / (Math.max(0.005, scoopTime) * sampleRate));
  const scratchK = Math.exp(-1 / (0.05 * sampleRate));
  let scoop = scoopCents;
  let scratch = 1;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const vibrato =
      vibratoCents * Math.min(1, Math.max(0, (t - vibratoDelay) / 0.25));
    const cents =
      scoop + (vibrato !== 0 ? vibrato * sinCycles(vibratoRate * t) : 0);
    const f = o.frequency * (1 + cents * CENT);
    const dt = f / sampleRate;
    const saw = 2 * phase - 1 - polyBlep(phase, dt);
    const env = i < attackN ? Math.sin(((i / attackN) * Math.PI) / 2) : 1;
    // Bow pressure breathes a little.
    const pressure =
      1 + 0.035 * sinCycles(2.3 * t + 0.3) + 0.02 * sinCycles(3.7 * t);
    source[i] = saw * env * pressure;
    // Bow hair noise rides the string's motion, louder while the bow bites.
    hair[i] =
      (random() * 2 - 1) *
      (0.55 + 0.45 * saw) *
      bowNoise *
      (1 + 3 * scratch) *
      env;
    phase += dt;
    phase -= Math.floor(phase);
    scoop *= scoopK;
    scratch *= scratchK;
  }
  biquad(hair, "bandpass", Math.min(3200, sampleRate * 0.45), 0.8, sampleRate);
  for (let i = 0; i < n; i++) source[i] = source[i]! + hair[i]!;

  // Body: parallel resonances plus a low-passed direct path, in one pass.
  const bands = formants
    .filter((formant) => formant.frequency < sampleRate * 0.45)
    .map((formant) => ({
      c: biquadCoefs("bandpass", formant.frequency, formant.q, sampleRate),
      g: formant.gain,
      z1: 0,
      z2: 0,
    }));
  const direct = biquadCoefs(
    "lowpass",
    Math.min(dryCutoff, sampleRate * 0.45),
    0.7,
    sampleRate,
  );
  let d1 = 0;
  let d2 = 0;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = source[i]!;
    let acc = 0;
    for (const band of bands) {
      const y = band.c.b0 * x + band.z1;
      band.z1 = band.c.b1 * x - band.c.a1 * y + band.z2;
      band.z2 = band.c.b2 * x - band.c.a2 * y;
      acc += y * band.g;
    }
    const yd = direct.b0 * x + d1;
    d1 = direct.b1 * x - direct.a1 * yd + d2;
    d2 = direct.b2 * x - direct.a2 * yd;
    out[i] = acc + yd * dry;
  }
  biquad(out, "highpass", Math.max(60, o.frequency * 0.7), 0.7, sampleRate);
  dcBlock(out, sampleRate);
  limit(normalize(out, 0.85));
  const loopStart = samples(loopStartSeconds, sampleRate);
  const loopEnd = prepareTonalLoop(
    out,
    sampleRate,
    loopStart,
    samples(loopEndSeconds, sampleRate),
    o.frequency,
    samples(0.06, sampleRate),
  );
  limit(out, 0.97);
  return { samples: out, loopStart, loopEnd };
}
