/**
 * Subtractive synthesis: band-limited sawtooth, square and pulse
 * oscillators, an optional detuned unison stack, a sine sub, a pitch
 * envelope, a resonant low-pass whose cutoff follows an envelope in octaves,
 * an amplitude envelope and drive.
 */
import { seededRandom } from "../random.js";
import { svf } from "./filters.js";
import {
  dcBlock,
  polyBlep,
  requireFinite,
  requireNonNegative,
  requirePositive,
  samples,
  saturate,
  sinCycles,
} from "./util.js";

/** ln(2)/1200: cents as a linear frequency factor. */
const CENT = Math.LN2 / 1200;

/** A linear attack, then an exponential fall to `sustain`. */
export interface SynthEnvelope {
  /** Seconds to reach full level. */
  readonly attack: number;
  /** Time constant of the fall in seconds. */
  readonly decay: number;
  /** Level the fall settles at, 0 to 1. */
  readonly sustain: number;
}

/** One oscillator of a subtractive voice. */
export interface SynthOscillator {
  readonly wave: "sawtooth" | "square" | "pulse";
  /** Offset in semitones; -12 is an octave down. Default 0. */
  readonly semitones?: number;
  /** Detune in cents. Default 0. */
  readonly cents?: number;
  /** Fixed offset in Hz, for a beat rate that stays the same at every pitch. Default 0. */
  readonly hz?: number;
  /** Level. Default 1. */
  readonly gain?: number;
  /** Oscillators in a detuned stack, an integer of at least 1. Default 1. */
  readonly unison?: number;
  /** Spread of the stack, ± cents. Default 0. */
  readonly spread?: number;
  /** Pulse width, 0.05 to 0.95. `pulse` only. Default 0.5. */
  readonly width?: number;
  /** Pulse width modulation: rate in Hz and depth. `pulse` only. */
  readonly widthModulation?: { readonly rate: number; readonly depth: number };
}

export interface SynthSubtractiveOptions {
  /** Pitch in Hz. */
  readonly frequency: number;
  /** Length in seconds. */
  readonly duration: number;
  readonly oscillators: readonly SynthOscillator[];
  /** Level of a sine one octave down. Default 0. */
  readonly sub?: number;
  /** Starts `semitones` away from the pitch and glides home with time constant `time` seconds. */
  readonly pitchEnvelope?: {
    readonly semitones: number;
    readonly time: number;
  };
  /** Low-pass cutoff in Hz with the filter envelope at 0, before key tracking. */
  readonly cutoff: number;
  /** Octaves the filter envelope adds at its peak. */
  readonly envelopeOctaves: number;
  readonly filterEnvelope: SynthEnvelope;
  /** Filter resonance: 0.7 is flat, 4 and up squelch. */
  readonly q: number;
  /** How far the cutoff follows the pitch, relative to 110 Hz, 0 to 1. Default 0. */
  readonly keyTrack?: number;
  readonly amplitudeEnvelope: SynthEnvelope;
  /** tanh drive after the filter; 0 is clean. Default 0. */
  readonly drive?: number;
  /** uint32 seed for the oscillators' starting phases. Default 1. */
  readonly seed?: number;
}

function envelopeAt(e: SynthEnvelope, t: number): number {
  if (t < e.attack) return t / Math.max(1e-4, e.attack);
  return (
    e.sustain +
    (1 - e.sustain) * Math.exp(-(t - e.attack) / Math.max(1e-4, e.decay))
  );
}

/** Band-limited sawtooth at phase `p` (cycles) with phase increment `dt`. */
function saw(p: number, dt: number): number {
  return 2 * p - 1 - polyBlep(p, dt);
}

function checkEnvelope(name: string, e: SynthEnvelope): void {
  requireNonNegative("renderSynth", {
    [`${name}.attack`]: e.attack,
    [`${name}.decay`]: e.decay,
  });
  if (!Number.isFinite(e.sustain) || e.sustain < 0 || e.sustain > 1)
    throw new Error(
      `renderSynth: ${name}.sustain must be 0..1, got ${e.sustain}`,
    );
}

interface Voice {
  readonly pulse: boolean;
  readonly dt: number;
  phase: number;
  readonly gain: number;
  readonly width: number;
  readonly modulation: { readonly rate: number; readonly depth: number } | null;
}

/**
 * Render a subtractive voice, not normalised: finish it with `normalize` and
 * `limit` like an instrument does. An oscillator (or the sub) whose pitch,
 * at the start of the pitch envelope, reaches 0.45 × sampleRate is left out.
 * `duration` is at most 60 seconds; a long voice allocates
 * `duration × sampleRate` samples. The same options always render the same samples.
 */
export function renderSynth(
  o: SynthSubtractiveOptions,
  sampleRate: number,
): Float32Array {
  requirePositive("renderSynth", {
    sampleRate,
    frequency: o.frequency,
    duration: o.duration,
    cutoff: o.cutoff,
    q: o.q,
  });
  requireFinite("renderSynth", { envelopeOctaves: o.envelopeOctaves });
  requireNonNegative("renderSynth", {
    sub: o.sub ?? 0,
    keyTrack: o.keyTrack ?? 0,
    drive: o.drive ?? 0,
  });
  checkEnvelope("filterEnvelope", o.filterEnvelope);
  checkEnvelope("amplitudeEnvelope", o.amplitudeEnvelope);
  if (o.duration > 60)
    throw new Error(
      `renderSynth: duration must be at most 60 seconds, got ${o.duration}`,
    );
  if (o.pitchEnvelope) {
    const semitones = o.pitchEnvelope.semitones;
    if (!Number.isFinite(semitones) || semitones < -48 || semitones > 48)
      throw new Error(
        `renderSynth: pitchEnvelope.semitones must be -48..48, got ${semitones}`,
      );
    requireNonNegative("renderSynth", {
      "pitchEnvelope.time": o.pitchEnvelope.time,
    });
  }
  o.oscillators.forEach((osc, i) => {
    const at = `oscillators[${i}]`;
    requireFinite("renderSynth", {
      [`${at}.semitones`]: osc.semitones ?? 0,
      [`${at}.cents`]: osc.cents ?? 0,
      [`${at}.hz`]: osc.hz ?? 0,
      [`${at}.gain`]: osc.gain ?? 1,
      [`${at}.spread`]: osc.spread ?? 0,
      [`${at}.width`]: osc.width ?? 0.5,
    });
    const unison = osc.unison ?? 1;
    if (!Number.isInteger(unison) || unison < 1 || unison > 16)
      throw new Error(
        `renderSynth: ${at}.unison must be an integer from 1 to 16, got ${unison}`,
      );
    if (osc.widthModulation)
      requireFinite("renderSynth", {
        [`${at}.widthModulation.rate`]: osc.widthModulation.rate,
        [`${at}.widthModulation.depth`]: osc.widthModulation.depth,
      });
  });

  const n = samples(o.duration, sampleRate);
  const out = new Float32Array(n);
  const random = seededRandom(o.seed ?? 1);
  // The pitch envelope starts furthest from the note: a voice whose pitch
  // there reaches the band limit is left out, as one above it already is.
  const highestBend = Math.pow(
    2,
    Math.max(0, o.pitchEnvelope?.semitones ?? 0) / 12,
  );
  const voices: Voice[] = [];
  for (const osc of o.oscillators) {
    const unison = osc.unison ?? 1;
    const base =
      (o.frequency * Math.pow(2, (osc.semitones ?? 0) / 12) + (osc.hz ?? 0)) *
      Math.exp((osc.cents ?? 0) * CENT);
    for (let k = 0; k < unison; k++) {
      const x = unison === 1 ? 0 : (k / (unison - 1)) * 2 - 1;
      const f = base * Math.exp(x * (osc.spread ?? 0) * CENT);
      if (f <= 0 || f * highestBend >= sampleRate * 0.45) continue;
      // The centre voice a little louder than the side ones; the stack keeps its level.
      const gain =
        ((osc.gain ?? 1) * (unison === 1 ? 1 : 1 - 0.35 * Math.abs(x))) /
        Math.sqrt(unison);
      voices.push({
        pulse: osc.wave !== "sawtooth",
        dt: f / sampleRate,
        phase: random(),
        gain,
        width: osc.width ?? 0.5,
        modulation: osc.widthModulation ?? null,
      });
    }
  }
  const sub =
    (o.frequency / 2) * highestBend < sampleRate * 0.45 ? (o.sub ?? 0) : 0;
  const subDt = o.frequency / 2 / sampleRate;
  const pitch = o.pitchEnvelope;
  const pitchTau = pitch ? Math.max(1e-4, pitch.time) * sampleRate : 1;
  let subPhase = 0;
  for (let i = 0; i < n; i++) {
    const bend = pitch
      ? Math.pow(2, (pitch.semitones / 12) * Math.exp(-i / pitchTau))
      : 1;
    let v = 0;
    for (const voice of voices) {
      const dt = voice.dt * bend;
      const p = voice.phase;
      let w = saw(p, dt);
      if (voice.pulse) {
        let width = voice.width;
        if (voice.modulation)
          width +=
            voice.modulation.depth *
            sinCycles((i * voice.modulation.rate) / sampleRate);
        width = Math.min(0.95, Math.max(0.05, width));
        let q = p + width;
        if (q >= 1) q -= 1;
        // A pulse is a saw minus a shifted saw: zero mean at any width.
        w -= saw(q, dt);
      }
      v += voice.gain * w;
      const next = p + dt;
      voice.phase = next - Math.floor(next);
    }
    if (sub > 0) {
      v += sub * sinCycles(subPhase);
      subPhase += subDt * bend;
      subPhase -= Math.floor(subPhase);
    }
    out[i] = v;
  }
  const track = Math.pow(o.frequency / 110, o.keyTrack ?? 0);
  svf(
    out,
    "low",
    (t) =>
      o.cutoff *
      track *
      Math.pow(2, o.envelopeOctaves * envelopeAt(o.filterEnvelope, t)),
    o.q,
    sampleRate,
  );
  for (let i = 0; i < n; i++)
    out[i] = out[i]! * envelopeAt(o.amplitudeEnvelope, i / sampleRate);
  if (o.drive) saturate(out, o.drive);
  dcBlock(out, sampleRate);
  return out;
}
