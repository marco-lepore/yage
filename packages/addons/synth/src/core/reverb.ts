import { biquad } from "./dsp/filters.js";
import { samples } from "./dsp/util.js";
import { seededRandom } from "./random.js";
import { checkSeed } from "./result.js";

/**
 * A room for `renderReverbImpulse`. Every field has a default; the defaults
 * describe a medium room with a 1.6 second tail.
 */
export interface SynthReverbSpec {
  /** Length of the impulse in seconds, 0.05–10. Default 1.6. */
  seconds?: number;
  /** Silence before the tail starts, in seconds, 0 up to `seconds`. Default 0.012. */
  preDelay?: number;
  /** Seconds the tail takes to swell in after the pre-delay, at least 0. Default 0.012. */
  attack?: number;
  /** Seconds for the low band to fall by 60 dB. Default 1.3. */
  t60Low?: number;
  /** Seconds for the high band to fall by 60 dB. Lower than `t60Low` darkens the tail. Default 0.7. */
  t60High?: number;
  /** Frequency in Hz that splits the low and high bands. Default 1800, or 0.45 × the sample rate when that is lower. */
  crossover?: number;
  /** Low-pass over the whole tail, in Hz. Default 6500, or 0.45 × the sample rate when that is lower. */
  lowpass?: number;
  /** High-pass over the whole tail, in Hz. Default 160, or 0.45 × the sample rate when that is lower. */
  highpass?: number;
  /** Early reflections: sparse echoes at the start of the tail. */
  early?: {
    /** Number of echoes, an integer from 0 to 64. Default 8. */
    count?: number;
    /** Seconds after the pre-delay that the echoes spread over, at least 0. Default 0.05. */
    window?: number;
    /** Echo level, at least 0. Default 0.5. */
    level?: number;
  };
}

/** A stereo impulse response, ready for a convolver. */
export interface SynthImpulse {
  /** Left and right channels, each scaled to unit energy. */
  readonly channels: readonly [Float32Array, Float32Array];
  readonly sampleRate: number;
}

const METHOD = "renderReverbImpulse";

/**
 * Render a stereo reverb impulse response: decorrelated noise per ear that
 * decays faster in the high band than the low band, a swell after the
 * pre-delay, sparse early reflections, and band limits. Each channel is
 * scaled to unit energy. A `ConvolverNode` with `normalize` on, which the
 * `@yagejs/audio` convolver insert uses, equalises an impulse's level itself,
 * so there the room's loudness comes from the node; unit energy keeps the
 * level the same where the samples are used directly.
 *
 * Render at the sample rate of the audio context that plays it: a
 * convolver needs an impulse at its context's rate. The same spec, rate and
 * seed always give the same samples. Throws for a spec that renders
 * silence, such as a pre-delay that fills the impulse with no early
 * reflections.
 */
export function renderReverbImpulse(
  spec: SynthReverbSpec,
  sampleRate: number,
  seed = 1,
): SynthImpulse {
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000)
    throw new Error(
      `${METHOD}: sampleRate must be 8000..192000, got ${sampleRate}.`,
    );
  const room = checkReverbSpec(spec);
  const nyquist = sampleRate / 2;
  for (const name of ["crossover", "lowpass", "highpass"] as const) {
    // A default band comes down to 0.45 × the rate at a low rate; a band the
    // game set must already fit.
    if (spec[name] === undefined)
      room[name] = Math.min(room[name], 0.45 * sampleRate);
    else if (room[name] >= nyquist)
      throw new Error(
        `${METHOD}: ${name} must be greater than 0 and below half the sample rate (${nyquist}), got ${room[name]}.`,
      );
  }
  checkSeed(METHOD, seed);
  return {
    channels: [
      impulseChannel(room, sampleRate, seed, 0),
      impulseChannel(room, sampleRate, seed, 1),
    ],
    sampleRate,
  };
}

/** @internal A spec with its defaults filled in. */
export type Room = Required<Omit<SynthReverbSpec, "early">> & {
  early: { count: number; window: number; level: number };
};

/**
 * Check the spec fields that don't depend on the sample rate and fill in the
 * defaults. The band frequencies are checked against the rate at render.
 * @internal `SynthPlugin` calls it at construction.
 */
export function checkReverbSpec(spec: SynthReverbSpec): Room {
  if (spec === null || typeof spec !== "object")
    throw new Error(`${METHOD}: spec must be an object, got ${String(spec)}.`);
  const room: Room = {
    seconds: spec.seconds ?? 1.6,
    preDelay: spec.preDelay ?? 0.012,
    attack: spec.attack ?? 0.012,
    t60Low: spec.t60Low ?? 1.3,
    t60High: spec.t60High ?? 0.7,
    crossover: spec.crossover ?? 1800,
    lowpass: spec.lowpass ?? 6500,
    highpass: spec.highpass ?? 160,
    early: {
      count: spec.early?.count ?? 8,
      window: spec.early?.window ?? 0.05,
      level: spec.early?.level ?? 0.5,
    },
  };
  const range = (name: string, value: number, min: number, max: number) => {
    if (!Number.isFinite(value) || value < min || value > max)
      throw new Error(
        `${METHOD}: ${name} must be ${min}..${max}, got ${value}.`,
      );
  };
  const positive = (name: string, value: number, max = Infinity) => {
    if (!Number.isFinite(value) || value <= 0 || value > max)
      throw new Error(
        `${METHOD}: ${name} must be greater than 0${max < Infinity ? ` and at most ${max}` : ""}, got ${value}.`,
      );
  };
  range("seconds", room.seconds, 0.05, 10);
  if (
    !Number.isFinite(room.preDelay) ||
    room.preDelay < 0 ||
    room.preDelay >= room.seconds
  )
    throw new Error(
      `${METHOD}: preDelay must be at least 0 and less than seconds (${room.seconds}), got ${room.preDelay}.`,
    );
  range("attack", room.attack, 0, room.seconds);
  positive("t60Low", room.t60Low, 60);
  positive("t60High", room.t60High, 60);
  for (const [name, value] of [
    ["crossover", room.crossover],
    ["lowpass", room.lowpass],
    ["highpass", room.highpass],
  ] as const)
    if (!Number.isFinite(value) || value <= 0)
      throw new Error(
        `${METHOD}: ${name} must be a finite number greater than 0, got ${value}.`,
      );
  if (
    !Number.isInteger(room.early.count) ||
    room.early.count < 0 ||
    room.early.count > 64
  )
    throw new Error(
      `${METHOD}: early.count must be an integer from 0 to 64, got ${room.early.count}.`,
    );
  range("early.window", room.early.window, 0, room.seconds);
  range("early.level", room.early.level, 0, 16);
  return room;
}

/** One ear of the impulse; ears differ by seed. */
function impulseChannel(
  room: Room,
  sampleRate: number,
  seed: number,
  channel: 0 | 1,
): Float32Array {
  const n = samples(room.seconds, sampleRate);
  const pre = Math.min(Math.round(room.preDelay * sampleRate), n - 1);
  const random = seededRandom((seed + channel * 7919) >>> 0);
  const low = new Float32Array(n);
  for (let i = pre; i < n; i++) low[i] = random() * 2 - 1;
  const high = low.slice();
  biquad(low, "lowpass", room.crossover, 0.7, sampleRate);
  biquad(high, "highpass", room.crossover, 0.7, sampleRate);
  const kLow = Math.pow(0.001, 1 / (room.t60Low * sampleRate));
  const kHigh = Math.pow(0.001, 1 / (room.t60High * sampleRate));
  let eLow = 1;
  let eHigh = 1;
  const out = new Float32Array(n);
  // Fade the very end so the impulse doesn't stop audibly.
  const fade = samples(Math.min(0.3, room.seconds * 0.2), sampleRate);
  const attack = Math.round(room.attack * sampleRate);
  for (let i = pre; i < n; i++) {
    const k = i - pre;
    const swell = k < attack ? k / attack : 1;
    const end = n - i < fade ? (n - i) / fade : 1;
    out[i] = (low[i]! * eLow + high[i]! * eHigh) * swell * end;
    eLow *= kLow;
    eHigh *= kHigh;
  }
  for (let r = 0; r < room.early.count; r++) {
    const t =
      pre +
      Math.round(
        (0.004 + room.early.window * Math.pow(random(), 0.8)) * sampleRate,
      );
    if (t >= n) continue;
    const level =
      room.early.level *
      (0.4 + 0.6 * random()) *
      (1 - r / (room.early.count + 1));
    out[t] = out[t]! + (random() < 0.5 ? -level : level) * 4;
  }
  biquad(out, "lowpass", room.lowpass, 0.7, sampleRate);
  biquad(out, "highpass", room.highpass, 0.7, sampleRate);
  let energy = 0;
  for (let i = 0; i < n; i++) energy += out[i]! * out[i]!;
  if (!(energy > 0))
    throw new Error(
      `${METHOD}: the impulse is silent; shorten preDelay or add early reflections.`,
    );
  const gain = 1 / Math.sqrt(energy);
  for (let i = 0; i < n; i++) out[i] = out[i]! * gain;
  return out;
}
