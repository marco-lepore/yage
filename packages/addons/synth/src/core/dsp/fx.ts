/**
 * Building blocks for sound-effect recipes. Each `add…` block mixes into an
 * output buffer from a start time, so a recipe reads like a short score:
 *
 *   const out = new Float32Array(Math.round(0.4 * sampleRate));
 *   addThump(out, sampleRate, { at: 0, frequency: 120, glideTo: 50, t60: 0.2, gain: 0.8 });
 *   addGrains(out, sampleRate, random, { at: 0.01, span: 0.25, count: 18, ... });
 *
 * A block that runs past the end of the buffer is cut off there.
 */
import { biquad, onePoleLP, svf, type SynthSvfMode } from "./filters.js";
import { renderModal, type SynthModalPartial } from "./mallet.js";
import {
  polyBlep,
  requireFinite,
  requireNonNegative,
  requirePositive,
  samples,
  sinCycles,
  t60Coef,
} from "./util.js";

/** ln(2)/1200: small cent offsets as a linear frequency factor. */
const CENT = Math.LN2 / 1200;

function startIndex(at: number, sr: number): number {
  return Math.max(0, Math.round(at * sr));
}

function mixInto(
  out: Float32Array,
  source: Float32Array,
  offset: number,
  gain: number,
): void {
  const n = Math.min(source.length, out.length - offset);
  for (let i = 0; i < n; i++)
    out[offset + i] = out[offset + i]! + source[i]! * gain;
}

function checkBlock(
  method: string,
  out: Float32Array,
  sr: number,
  values: Readonly<Record<string, number>>,
): void {
  if (!(out instanceof Float32Array))
    throw new Error(`${method}: out must be a Float32Array.`);
  requirePositive(method, { sampleRate: sr });
  requireFinite(method, values);
}

/** Throw unless every named pitch is below half the sample rate. */
function requireInBand(
  method: string,
  sr: number,
  values: Readonly<Record<string, number>>,
): void {
  for (const [name, value] of Object.entries(values))
    if (!(value < sr / 2))
      throw new Error(
        `${method}: ${name} must be below half the sample rate (${sr / 2}), got ${value}`,
      );
}

export interface SynthThumpOptions {
  /** Start time in seconds. */
  readonly at: number;
  /** Starting pitch in Hz. */
  readonly frequency: number;
  /** Pitch the thump falls to, in Hz. */
  readonly glideTo: number;
  /** Time constant of the pitch fall in seconds. Default 0.03. */
  readonly sweep?: number;
  /** Seconds to decay by 60 dB. */
  readonly t60: number;
  readonly gain: number;
  /** Attack ramp in seconds. Default 0.001. */
  readonly attack?: number;
}

/** A sine thump with an exponential pitch drop: kicks, impacts, stamps. Runs to the end of the buffer. */
export function addThump(
  out: Float32Array,
  sampleRate: number,
  o: SynthThumpOptions,
): Float32Array {
  const sweep = o.sweep ?? 0.03;
  const attack = o.attack ?? 0.001;
  checkBlock("addThump", out, sampleRate, {
    at: o.at,
    frequency: o.frequency,
    glideTo: o.glideTo,
    gain: o.gain,
  });
  requirePositive("addThump", {
    sweep,
    t60: o.t60,
    frequency: o.frequency,
    glideTo: o.glideTo,
  });
  requireInBand("addThump", sampleRate, {
    frequency: o.frequency,
    glideTo: o.glideTo,
  });
  requireNonNegative("addThump", { at: o.at, attack });
  const start = startIndex(o.at, sampleRate);
  const sweepK = Math.exp(-1 / (sweep * sampleRate));
  const decayK = t60Coef(o.t60, sampleRate);
  const attackN = Math.max(1, attack * sampleRate);
  let phase = 0;
  let fall = 1;
  let decay = 1;
  for (let i = 0; start + i < out.length; i++) {
    const f = o.glideTo + (o.frequency - o.glideTo) * fall;
    const env = (i < attackN ? i / attackN : 1) * decay;
    out[start + i] = out[start + i]! + o.gain * env * sinCycles(phase);
    phase += f / sampleRate;
    phase -= Math.floor(phase);
    fall *= sweepK;
    decay *= decayK;
  }
  return out;
}

export type SynthToneWave = "sine" | "triangle" | "square" | "sawtooth";

export interface SynthToneOptions {
  /** Start time in seconds. */
  readonly at: number;
  /** Length in seconds. */
  readonly duration: number;
  /** Starting pitch in Hz. */
  readonly frequency: number;
  /** Pitch at the end; the glide is exponential. Default: `frequency`. */
  readonly glideTo?: number;
  /** Default `"sine"`. Square and sawtooth are band-limited. */
  readonly wave?: SynthToneWave;
  readonly gain: number;
  /** Attack ramp in seconds. Default 0.004. */
  readonly attack?: number;
  /** Fade at the end of `duration`, in seconds, at most half of it. Default 0.02. */
  readonly release?: number;
  /** Seconds to decay by 60 dB over the note. Default: a flat sustain. */
  readonly t60?: number;
  /** Vibrato: rate in Hz and depth in cents. */
  readonly vibrato?: { readonly rate: number; readonly depth: number };
}

/** An oscillator note with a glide, an envelope and optional vibrato. */
export function addTone(
  out: Float32Array,
  sampleRate: number,
  o: SynthToneOptions,
): Float32Array {
  const glideTo = o.glideTo ?? o.frequency;
  const attack = o.attack ?? 0.004;
  const release = o.release ?? 0.02;
  checkBlock("addTone", out, sampleRate, { gain: o.gain });
  requirePositive("addTone", {
    duration: o.duration,
    frequency: o.frequency,
    glideTo,
  });
  requireNonNegative("addTone", { at: o.at, attack, release });
  if (o.t60 !== undefined) requirePositive("addTone", { t60: o.t60 });
  requireInBand("addTone", sampleRate, { frequency: o.frequency, glideTo });
  if (o.vibrato) {
    requireFinite("addTone", { "vibrato.rate": o.vibrato.rate });
    const depth = o.vibrato.depth;
    if (!Number.isFinite(depth) || depth < 0 || depth > 1200)
      throw new Error(
        `addTone: vibrato.depth must be 0..1200 cents, got ${depth}`,
      );
    const top = Math.max(o.frequency, glideTo) * (1 + depth * CENT);
    if (!(top < sampleRate / 2))
      throw new Error(
        `addTone: the highest pitch with vibrato, ${top.toFixed(2)} Hz, must be below half the sample rate (${sampleRate / 2})`,
      );
  }
  const start = startIndex(o.at, sampleRate);
  const total = samples(o.duration, sampleRate);
  const n = Math.min(out.length - start, total);
  if (n <= 0) return out;
  const wave = o.wave ?? "sine";
  const attackN = Math.max(1, attack * sampleRate);
  const releaseN = Math.max(
    1,
    Math.min(release, o.duration * 0.5) * sampleRate,
  );
  const glide = Math.pow(glideTo / o.frequency, 1 / total);
  const decayK = o.t60 !== undefined ? t60Coef(o.t60, sampleRate) : 1;
  const vibratoRate = o.vibrato ? o.vibrato.rate / sampleRate : 0;
  const vibratoDepth = o.vibrato ? o.vibrato.depth * CENT : 0;
  let base = o.frequency;
  let decay = 1;
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const f =
      vibratoDepth !== 0
        ? base * (1 + vibratoDepth * sinCycles(vibratoRate * i))
        : base;
    const dt = f / sampleRate;
    let v: number;
    switch (wave) {
      case "sine":
        v = sinCycles(phase);
        break;
      case "triangle":
        v = 1 - 4 * Math.abs(phase - 0.5);
        break;
      case "sawtooth":
        v = 2 * phase - 1 - polyBlep(phase, dt);
        break;
      case "square": {
        let q = phase + 0.5;
        if (q >= 1) q -= 1;
        v = 2 * phase - 1 - polyBlep(phase, dt) - (2 * q - 1 - polyBlep(q, dt));
        break;
      }
    }
    let env = (i < attackN ? i / attackN : 1) * decay;
    const remaining = total - i;
    if (remaining < releaseN) env *= remaining / releaseN;
    out[start + i] = out[start + i]! + o.gain * env * v;
    phase += dt;
    phase -= Math.floor(phase);
    base *= glide;
    decay *= decayK;
  }
  return out;
}

export interface SynthNoiseBurstOptions {
  /** Start time in seconds. */
  readonly at: number;
  /** Length in seconds. */
  readonly duration: number;
  readonly gain: number;
  /** Attack ramp in seconds. Default 0.001. */
  readonly attack?: number;
  /** Seconds to decay by 60 dB. Default: a flat burst. */
  readonly t60?: number;
  /** Fade at the end, in seconds. Default 0.01. */
  readonly release?: number;
  /** A fixed or swept state-variable filter. */
  readonly filter?: {
    readonly mode: SynthSvfMode;
    /** Cutoff (centre, for `"band"`) in Hz at the start. */
    readonly frequency: number;
    /** Cutoff at the end; the sweep is exponential. */
    readonly sweepTo?: number;
    /** Resonance. Default 0.8. */
    readonly q?: number;
    /** Cutoff in Hz over the burst, from progress 0..1. Replaces `frequency` and `sweepTo`. */
    readonly sweep?: (progress: number) => number;
  };
  /** Level multiplier over the burst, from progress 0..1. Sampled every 8 samples. */
  readonly shape?: (progress: number) => number;
  /** One-pole low-pass in Hz for a darker, brown-like colour; the level lost is made up. */
  readonly darken?: number;
}

/** A filtered noise burst: hisses, whooshes, cracks, dust. */
export function addNoise(
  out: Float32Array,
  sampleRate: number,
  random: () => number,
  o: SynthNoiseBurstOptions,
): Float32Array {
  const attack = o.attack ?? 0.001;
  const release = o.release ?? 0.01;
  checkBlock("addNoise", out, sampleRate, { gain: o.gain });
  requirePositive("addNoise", { duration: o.duration });
  requireNonNegative("addNoise", { at: o.at, attack, release });
  if (o.t60 !== undefined) requirePositive("addNoise", { t60: o.t60 });
  if (o.darken !== undefined) requirePositive("addNoise", { darken: o.darken });
  const filter = o.filter;
  if (filter) {
    requirePositive("addNoise", { "filter.frequency": filter.frequency });
    if (filter.sweepTo !== undefined)
      requirePositive("addNoise", { "filter.sweepTo": filter.sweepTo });
    if (filter.q !== undefined)
      requirePositive("addNoise", { "filter.q": filter.q });
  }
  const start = startIndex(o.at, sampleRate);
  const n = Math.min(out.length - start, samples(o.duration, sampleRate));
  if (n <= 0) return out;
  const burst = new Float32Array(n);
  for (let i = 0; i < n; i++) burst[i] = random() * 2 - 1;
  if (o.darken !== undefined) {
    onePoleLP(burst, o.darken, sampleRate);
    const makeUp = Math.min(
      8,
      Math.sqrt(sampleRate / (2 * Math.PI * o.darken)),
    );
    for (let i = 0; i < n; i++) burst[i] = burst[i]! * makeUp;
  }
  if (filter) {
    const duration = o.duration;
    const sweep = filter.sweep;
    const end = filter.sweepTo;
    svf(
      burst,
      filter.mode,
      sweep
        ? (t) => sweep(Math.min(1, t / duration))
        : end === undefined
          ? filter.frequency
          : (t) =>
              filter.frequency *
              Math.pow(end / filter.frequency, Math.min(1, t / duration)),
      filter.q ?? 0.8,
      sampleRate,
    );
  }
  const attackN = Math.max(1, attack * sampleRate);
  const total = samples(o.duration, sampleRate);
  const releaseN = Math.max(1, release * sampleRate);
  const decayK = o.t60 !== undefined ? t60Coef(o.t60, sampleRate) : 1;
  let decay = 1;
  let shape = 1;
  for (let i = 0; i < n; i++) {
    let env = (i < attackN ? i / attackN : 1) * decay;
    const remaining = total - i;
    if (remaining < releaseN) env *= Math.max(0, remaining / releaseN);
    if (o.shape && (i & 7) === 0) {
      const progress = i / total;
      shape = o.shape(progress);
      if (!Number.isFinite(shape))
        throw new Error(
          `addNoise: shape(${progress}) must return a finite number, got ${shape}`,
        );
    }
    burst[i] = burst[i]! * env * shape * o.gain;
    decay *= decayK;
  }
  // Mix only once the whole burst is shaped, so a throwing shape leaves `out` as it was.
  mixInto(out, burst, start, 1);
  return out;
}

export interface SynthGrainOptions {
  /** Start time in seconds. */
  readonly at: number;
  /** Seconds the grains scatter over. */
  readonly span: number;
  readonly count: number;
  /** Shortest and longest grain, in seconds. */
  readonly length: readonly [number, number];
  /** Lowest and highest band centre, in Hz. */
  readonly frequency: readonly [number, number];
  /** Band resonance. Default 2. */
  readonly q?: number;
  readonly gain: number;
  /** Above 1 bunches the grains toward the start, like settling debris. Default 1.6. */
  readonly bunch?: number;
  /** How far the grain level falls across the span, 0 (flat) to 1. Default 0.7. */
  readonly fade?: number;
}

/** Scattered short noise grains: crumbs, gravel, debris, crackle. */
export function addGrains(
  out: Float32Array,
  sampleRate: number,
  random: () => number,
  o: SynthGrainOptions,
): Float32Array {
  const bunch = o.bunch ?? 1.6;
  const fade = o.fade ?? 0.7;
  const q = o.q ?? 2;
  checkBlock("addGrains", out, sampleRate, { gain: o.gain, fade });
  requireNonNegative("addGrains", { at: o.at, span: o.span });
  requirePositive("addGrains", {
    "length[0]": o.length[0],
    "length[1]": o.length[1],
    "frequency[0]": o.frequency[0],
    "frequency[1]": o.frequency[1],
    q,
    bunch,
  });
  if (!Number.isInteger(o.count) || o.count < 0)
    throw new Error(
      `addGrains: count must be an integer of at least 0, got ${o.count}`,
    );
  for (let g = 0; g < o.count; g++) {
    const u = Math.pow(random(), bunch);
    const at = o.at + u * o.span;
    const length = o.length[0] + (o.length[1] - o.length[0]) * random();
    const f =
      o.frequency[0] * Math.pow(o.frequency[1] / o.frequency[0], random());
    const n = samples(length, sampleRate);
    const grain = new Float32Array(n);
    const k = Math.pow(0.001, 1 / n);
    let e = 1;
    for (let i = 0; i < n; i++) {
      grain[i] = (random() * 2 - 1) * e;
      e *= k;
    }
    biquad(grain, "bandpass", Math.min(f, sampleRate * 0.45), q, sampleRate);
    const level = o.gain * (0.35 + 0.65 * random()) * (1 - fade * u);
    mixInto(out, grain, startIndex(at, sampleRate), level * 2.2);
  }
  return out;
}

export interface SynthPingOptions {
  /** Start time in seconds. */
  readonly at: number;
  /** Fundamental in Hz. */
  readonly frequency: number;
  /** The struck object's partials, such as one of `synthMaterials`. */
  readonly partials: readonly SynthModalPartial[];
  readonly gain: number;
  /** Length in seconds. */
  readonly duration: number;
  /** Attack ramp in seconds. Default 0.0005. */
  readonly attack?: number;
  /** Strike noise level relative to the partials. Default 0. */
  readonly strike?: number;
  /** Centre of the strike noise in Hz. Default three times `frequency`. */
  readonly strikeFrequency?: number;
  readonly seed: number;
}

/** A struck metal, glass or wood ping, made with `renderModal` and mixed in. */
export function addPing(
  out: Float32Array,
  sampleRate: number,
  o: SynthPingOptions,
): Float32Array {
  checkBlock("addPing", out, sampleRate, { gain: o.gain });
  requireNonNegative("addPing", { at: o.at });
  const ping = renderModal(
    {
      frequency: o.frequency,
      duration: o.duration,
      partials: o.partials,
      attack: o.attack ?? 0.0005,
      strike: o.strike ?? 0,
      strikeFrequency: o.strikeFrequency ?? o.frequency * 3,
      seed: o.seed,
    },
    sampleRate,
  );
  mixInto(out, ping, startIndex(o.at, sampleRate), o.gain);
  return out;
}

/** Partials of common struck materials, for `addPing` and `renderModal`. */
export const synthMaterials: Readonly<
  Record<"metal" | "glass" | "wood" | "coin", readonly SynthModalPartial[]>
> = freezeMaterials({
  metal: [
    { ratio: 1, amp: 1, t60: 0.5 },
    { ratio: 2.76, amp: 0.6, t60: 0.35 },
    { ratio: 5.4, amp: 0.4, t60: 0.22 },
    { ratio: 8.93, amp: 0.2, t60: 0.12 },
  ],
  glass: [
    { ratio: 1, amp: 1, t60: 0.35 },
    { ratio: 2.32, amp: 0.5, t60: 0.2 },
    { ratio: 4.25, amp: 0.3, t60: 0.12 },
    { ratio: 6.63, amp: 0.15, t60: 0.08 },
  ],
  wood: [
    { ratio: 1, amp: 1, t60: 0.09 },
    { ratio: 2.57, amp: 0.45, t60: 0.05 },
    { ratio: 4.4, amp: 0.2, t60: 0.03 },
  ],
  coin: [
    { ratio: 1, amp: 1, t60: 0.45 },
    { ratio: 1.5, amp: 0.25, t60: 0.3, cents: 12 },
    { ratio: 2.41, amp: 0.55, t60: 0.3 },
    { ratio: 3.92, amp: 0.3, t60: 0.2 },
  ],
});

function freezeMaterials<
  T extends Record<string, readonly SynthModalPartial[]>,
>(materials: T): T {
  for (const partials of Object.values(materials)) {
    for (const partial of partials) Object.freeze(partial);
    Object.freeze(partials);
  }
  return Object.freeze(materials);
}

/** The partials with every decay time multiplied by `factor`: a longer or shorter ring. */
export function ringPartials(
  partials: readonly SynthModalPartial[],
  factor: number,
): SynthModalPartial[] {
  requirePositive("ringPartials", { factor });
  return partials.map((partial) => ({ ...partial, t60: partial.t60 * factor }));
}

export interface SynthTearOptions {
  /** Start time in seconds. */
  readonly at: number;
  /** Length in seconds. */
  readonly duration: number;
  readonly gain: number;
  /** Band centre in Hz. */
  readonly frequency: number;
  /** Micro-rips per second. */
  readonly rate: number;
}

/** A paper or metal tear: noise gated by a fast random stutter of micro-rips. */
export function addTear(
  out: Float32Array,
  sampleRate: number,
  random: () => number,
  o: SynthTearOptions,
): Float32Array {
  checkBlock("addTear", out, sampleRate, { gain: o.gain });
  requirePositive("addTear", {
    duration: o.duration,
    frequency: o.frequency,
  });
  requireNonNegative("addTear", { at: o.at, rate: o.rate });
  const start = startIndex(o.at, sampleRate);
  const n = Math.min(out.length - start, samples(o.duration, sampleRate));
  if (n <= 0) return out;
  const tear = new Float32Array(n);
  const p = o.rate / sampleRate;
  let env = 0;
  const decay = Math.exp(-1 / (0.003 * sampleRate));
  for (let i = 0; i < n; i++) {
    if (random() < p) env = 0.4 + 0.6 * random();
    env *= decay;
    const u = i / n;
    const shape = Math.min(1, u * 12) * (1 - u * 0.6);
    tear[i] = (random() * 2 - 1) * (0.25 + env) * shape;
  }
  biquad(
    tear,
    "bandpass",
    Math.min(o.frequency, sampleRate * 0.45),
    0.9,
    sampleRate,
  );
  biquad(tear, "highpass", 500, 0.7, sampleRate);
  mixInto(out, tear, start, o.gain * 1.8);
  return out;
}

export interface SynthChirpOptions {
  /** Start time in seconds. */
  readonly at: number;
  /** Length in seconds. */
  readonly duration: number;
  /** Starting pitch in Hz. */
  readonly frequency: number;
  /** Pitch at the end; the glide is exponential. */
  readonly glideTo: number;
  readonly gain: number;
  /** Trill: rate in Hz and depth as a fraction of the pitch. */
  readonly trill?: { readonly rate: number; readonly depth: number };
}

/** A bird or bat chirp: a quick sine glide under a bell-shaped envelope. */
export function addChirp(
  out: Float32Array,
  sampleRate: number,
  o: SynthChirpOptions,
): Float32Array {
  checkBlock("addChirp", out, sampleRate, { gain: o.gain });
  requirePositive("addChirp", {
    duration: o.duration,
    frequency: o.frequency,
    glideTo: o.glideTo,
  });
  requireNonNegative("addChirp", { at: o.at });
  requireInBand("addChirp", sampleRate, {
    frequency: o.frequency,
    glideTo: o.glideTo,
  });
  if (o.trill) {
    requireFinite("addChirp", { "trill.rate": o.trill.rate });
    const depth = o.trill.depth;
    if (!Number.isFinite(depth) || depth < 0 || depth > 1)
      throw new Error(`addChirp: trill.depth must be 0..1, got ${depth}`);
    const top = Math.max(o.frequency, o.glideTo) * (1 + depth);
    if (!(top < sampleRate / 2))
      throw new Error(
        `addChirp: the highest pitch with the trill, ${top.toFixed(2)} Hz, must be below half the sample rate (${sampleRate / 2})`,
      );
  }
  const start = startIndex(o.at, sampleRate);
  const total = samples(o.duration, sampleRate);
  const n = Math.min(out.length - start, total);
  const glide = Math.pow(o.glideTo / o.frequency, 1 / total);
  let f = o.frequency;
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const u = i / total;
    const ft = o.trill
      ? f * (1 + o.trill.depth * sinCycles((o.trill.rate * i) / sampleRate))
      : f;
    const s = Math.sin(Math.PI * u);
    out[start + i] =
      out[start + i]! + o.gain * s * Math.sqrt(s) * sinCycles(phase);
    phase += ft / sampleRate;
    phase -= Math.floor(phase);
    f *= glide;
  }
  return out;
}

export interface SynthClickOptions {
  /** Start time in seconds. */
  readonly at: number;
  readonly gain: number;
  /** Length in seconds. Default 0.0015. */
  readonly length?: number;
}

/** A tiny broadband click, fading linearly: the transient of a crack or a snap. */
export function addClick(
  out: Float32Array,
  sampleRate: number,
  random: () => number,
  o: SynthClickOptions,
): Float32Array {
  const length = o.length ?? 0.0015;
  checkBlock("addClick", out, sampleRate, { gain: o.gain });
  requireNonNegative("addClick", { at: o.at });
  requirePositive("addClick", { length });
  const start = startIndex(o.at, sampleRate);
  const n = Math.min(out.length - start, samples(length, sampleRate));
  for (let i = 0; i < n; i++)
    out[start + i] =
      out[start + i]! + o.gain * (random() * 2 - 1) * (1 - i / n);
  return out;
}
