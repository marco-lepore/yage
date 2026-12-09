/**
 * Subtractive voices built on `renderSynth`: a driven saw bass, an acid line
 * note (plain and accented), a chord stab, and four sustained voices with
 * seamless loops: a reese bass, a supersaw lead, a dark saw pad and a rave
 * hoover.
 */
import type { SynthRenderLoop } from "../result.js";
import { biquad } from "./filters.js";
import { renderSynth, type SynthSubtractiveOptions } from "./subtractive.js";
import {
  fadeIn,
  finishSample,
  limit,
  makeLoopable,
  normalize,
  prepareTonalLoop,
  samples,
} from "./util.js";

/** Rate in Hz of the saw pad's pulse-width sweep. */
export const SAW_PAD_PWM_RATE = 0.5;
/** Rate in Hz of the hoover's pulse-width sweep. */
export const HOOVER_PWM_RATE = 0.8;

/**
 * Driven saw bass: two sawtooths a few cents apart and a sine sub through a
 * resonant low-pass that snaps open on the attack.
 */
export function renderSawBass(
  frequency: number,
  sr: number,
  seed: number,
): Float32Array {
  const out = renderSynth(
    {
      frequency,
      duration: 1.2,
      oscillators: [
        { wave: "sawtooth" },
        { wave: "sawtooth", cents: 9, gain: 0.8 },
      ],
      sub: 0.7,
      cutoff: 140,
      keyTrack: 0.5,
      envelopeOctaves: 3.4,
      filterEnvelope: { attack: 0.002, decay: 0.09, sustain: 0.12 },
      q: 2.4,
      amplitudeEnvelope: { attack: 0.003, decay: 0.5, sustain: 0.7 },
      drive: 2.2,
      seed,
    },
    sr,
  );
  biquad(out, "highpass", 30, 0.7, sr);
  return finishSample(out, sr, 0.05);
}

/**
 * Acid line note: one sawtooth through a very resonant low-pass whose
 * envelope snaps open and closes fast, then drive. The accent opens the
 * filter further, closes it sooner and pushes the resonance.
 */
function acidVoice(
  frequency: number,
  sr: number,
  seed: number,
  accent: boolean,
): Float32Array {
  const out = renderSynth(
    {
      frequency,
      duration: 0.7,
      oscillators: [{ wave: "sawtooth" }],
      cutoff: 210,
      keyTrack: 0.35,
      envelopeOctaves: accent ? 4.4 : 3.3,
      filterEnvelope: {
        attack: 0.001,
        decay: accent ? 0.075 : 0.14,
        sustain: 0.04,
      },
      q: accent ? 9 : 6,
      amplitudeEnvelope: { attack: 0.002, decay: 0.28, sustain: 0.55 },
      drive: accent ? 2.2 : 1.6,
      seed,
    },
    sr,
  );
  biquad(out, "highpass", 45, 0.7, sr);
  return finishSample(out, sr, 0.04);
}

/** Acid line note without accent. */
export function renderAcid(
  frequency: number,
  sr: number,
  seed: number,
): Float32Array {
  return acidVoice(frequency, sr, seed, false);
}

/** Accented acid line note: the squelch. */
export function renderAcidAccent(
  frequency: number,
  sr: number,
  seed: number,
): Float32Array {
  return acidVoice(frequency, sr, seed, true);
}

/** Chord stab: a small supersaw and a square an octave down through a fast filter blip. */
export function renderStab(
  frequency: number,
  sr: number,
  seed: number,
): Float32Array {
  const out = renderSynth(
    {
      frequency,
      duration: 0.5,
      oscillators: [
        { wave: "sawtooth", unison: 3, spread: 14 },
        { wave: "square", semitones: -12, gain: 0.35 },
      ],
      cutoff: 500,
      keyTrack: 0.6,
      envelopeOctaves: 3.5,
      filterEnvelope: { attack: 0.001, decay: 0.07, sustain: 0.1 },
      q: 1.8,
      amplitudeEnvelope: { attack: 0.002, decay: 0.11, sustain: 0 },
      drive: 1.3,
      seed,
    },
    sr,
  );
  biquad(out, "highpass", 120, 0.7, sr);
  return finishSample(out, sr, 0.03);
}

/**
 * Reese bass, sustained: two sawtooths a fixed 1.25 Hz apart, so the
 * phasing is equally slow at every pitch, a sine sub an octave down and a
 * dark resonant low-pass. The loop holds four whole beat cycles and a whole
 * number of the sub's cycles: the saws, offset by ±0.625 Hz, each complete
 * a whole number of cycles too, so nothing jumps at the seam.
 */
export function renderReese(
  frequency: number,
  sr: number,
  seed: number,
): SynthRenderLoop {
  const beat = 1.25;
  const loopStart = 0.4;
  const loopEnd = loopStart + 4 / beat;
  const out = renderSynth(
    {
      frequency,
      duration: loopEnd + 0.1,
      oscillators: [
        { wave: "sawtooth", hz: -beat / 2 },
        { wave: "sawtooth", hz: beat / 2 },
      ],
      sub: 0.6,
      cutoff: 420,
      keyTrack: 0.3,
      envelopeOctaves: 1,
      // Settled long before the loop starts.
      filterEnvelope: { attack: 0.005, decay: 0.05, sustain: 0 },
      q: 1.6,
      amplitudeEnvelope: { attack: 0.006, decay: 0.05, sustain: 1 },
      drive: 1.6,
      seed,
    },
    sr,
  );
  biquad(out, "highpass", 28, 0.7, sr);
  fadeIn(out, 8);
  normalize(out, 0.85);
  const start = samples(loopStart, sr);
  // Match the phase of the sub, the slowest steady part: one of its cycles
  // is two of the note's.
  const end = prepareTonalLoop(
    out,
    sr,
    start,
    samples(loopEnd, sr),
    frequency / 2,
    samples(0.08, sr),
  );
  limit(out, 0.97);
  return { samples: out, loopStart: start, loopEnd: end };
}

/**
 * A sustained voice whose detuned oscillators never line up again: an
 * equal-power seam of 0.25 seconds joins the loop.
 */
function detunedLoop(
  options: Omit<SynthSubtractiveOptions, "duration">,
  sr: number,
  loopStart: number,
  loopEnd: number,
  highpass: number,
): SynthRenderLoop {
  const out = renderSynth({ ...options, duration: loopEnd + 0.05 }, sr);
  biquad(out, "highpass", highpass, 0.7, sr);
  normalize(out, 0.85);
  const start = samples(loopStart, sr);
  const end = samples(loopEnd, sr);
  makeLoopable(out, start, end, samples(0.25, sr), "power");
  limit(out, 0.97);
  return { samples: out, loopStart: start, loopEnd: end };
}

/**
 * Supersaw lead, sustained: seven sawtooths spread ±22 cents and a sawtooth
 * an octave down, through a bright low-pass with a small attack sweep.
 */
export function renderSupersaw(
  frequency: number,
  sr: number,
  seed: number,
): SynthRenderLoop {
  return detunedLoop(
    {
      frequency,
      oscillators: [
        { wave: "sawtooth", unison: 7, spread: 22 },
        { wave: "sawtooth", semitones: -12, gain: 0.3 },
      ],
      cutoff: 1400,
      keyTrack: 0.8,
      envelopeOctaves: 1.5,
      filterEnvelope: { attack: 0.01, decay: 0.12, sustain: 0.35 },
      q: 0.9,
      amplitudeEnvelope: { attack: 0.012, decay: 0.2, sustain: 0.85 },
      drive: 0.8,
      seed,
    },
    sr,
    0.5,
    2.3,
    140,
  );
}

/**
 * Dark saw pad, sustained: a wide, slow supersaw under a low cutoff that
 * opens a little as the note swells in. The 2-second loop holds one whole
 * pulse-width sweep.
 */
export function renderSawPad(
  frequency: number,
  sr: number,
  seed: number,
): SynthRenderLoop {
  return detunedLoop(
    {
      frequency,
      oscillators: [
        { wave: "sawtooth", unison: 5, spread: 30 },
        {
          wave: "pulse",
          semitones: 12,
          gain: 0.2,
          width: 0.3,
          widthModulation: { rate: SAW_PAD_PWM_RATE, depth: 0.15 },
        },
      ],
      cutoff: 520,
      keyTrack: 0.6,
      envelopeOctaves: 1.1,
      filterEnvelope: { attack: 0.5, decay: 0.8, sustain: 0.5 },
      q: 1.1,
      amplitudeEnvelope: { attack: 0.35, decay: 0.5, sustain: 0.9 },
      seed,
    },
    sr,
    1.2,
    3.2,
    90,
  );
}

/**
 * Rave hoover, sustained: detuned sawtooths, a pulse whose width sweeps at
 * 0.8 Hz and a sawtooth an octave down, all diving into the note from a
 * fifth above. The 2.5-second loop holds two whole sweeps.
 */
export function renderHoover(
  frequency: number,
  sr: number,
  seed: number,
): SynthRenderLoop {
  return detunedLoop(
    {
      frequency,
      oscillators: [
        { wave: "sawtooth", unison: 3, spread: 24 },
        {
          wave: "pulse",
          gain: 0.8,
          width: 0.5,
          widthModulation: { rate: HOOVER_PWM_RATE, depth: 0.3 },
        },
        { wave: "sawtooth", semitones: -12, gain: 0.55, cents: -6 },
      ],
      pitchEnvelope: { semitones: 7, time: 0.05 },
      cutoff: 1900,
      keyTrack: 0.5,
      envelopeOctaves: 0.8,
      filterEnvelope: { attack: 0.004, decay: 0.15, sustain: 0.2 },
      q: 1.3,
      amplitudeEnvelope: { attack: 0.006, decay: 0.3, sustain: 0.85 },
      drive: 1.4,
      seed,
    },
    sr,
    0.5,
    3,
    80,
  );
}
