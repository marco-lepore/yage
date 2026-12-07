/**
 * An electronic kit for fast music: a punchy kick with a high, fast pitch
 * drop and a click, a synth tom built the same way, a vinyl scratch, a noise
 * riser that peaks at its end and a downlifter with a sub drop.
 */
import { biquad } from "./filters.js";
import { addNoise, addThump } from "./fx.js";
import { crackle, whiteNoise } from "./noise.js";
import { seededRandom } from "../random.js";
import {
  dcBlock,
  fadeIn,
  fadeOut,
  limit,
  normalize,
  polyBlep,
  samples,
  saturate,
  sinCycles,
  finishSample,
  midiFrequency,
} from "./util.js";

/** MIDI pitch the synth tom sounds at; `synthTom` registers it as its root note. */
export const SYNTH_TOM_ROOT = 45;

interface PunchOptions {
  /** Start of the pitch drop in Hz: the punch. */
  readonly from: number;
  /** Where the body settles, in Hz. */
  readonly to: number;
  /** Time constant of the drop in seconds. */
  readonly sweep: number;
  /** Seconds for the body to decay by 60 dB. */
  readonly t60: number;
  readonly click: number;
  readonly drive: number;
  readonly seconds: number;
}

/** A sine that drops from `from` to `to` in a few milliseconds, a click and drive. */
function punchVoice(sr: number, seed: number, o: PunchOptions): Float32Array {
  const rng = seededRandom(seed);
  const n = samples(o.seconds, sr);
  const out = new Float32Array(n);
  addThump(out, sr, {
    at: 0,
    frequency: o.from,
    glideTo: o.to,
    sweep: o.sweep,
    t60: o.t60 * (1 + 0.04 * (rng() - 0.5)),
    gain: 1,
    attack: 0.0006,
  });
  // The click: 3 ms of bright noise and a blip at 3 kHz (or under the band limit).
  const clickN = Math.min(n, samples(0.003, sr));
  const noise = whiteNoise(clickN, seed + 1);
  biquad(noise, "highpass", 1800, 0.7, sr);
  const blip = Math.min(3000, sr * 0.4);
  const clickTau = 0.0006 * sr;
  for (let i = 0; i < clickN; i++) {
    const e = Math.exp(-i / clickTau);
    out[i] =
      out[i]! + o.click * e * (noise[i]! + 0.6 * sinCycles((i * blip) / sr));
  }
  saturate(out, o.drive);
  return finishSample(out, sr, 0.03);
}

/** Punchy electronic kick: drops from 260 Hz to a 52 Hz body, with a click and heavy drive. */
export function renderPunchKick(sr: number, seed: number): Float32Array {
  return punchVoice(sr, seed, {
    from: 260,
    to: 52,
    sweep: 0.016,
    t60: 0.38,
    click: 0.45,
    drive: 2.4,
    seconds: 0.45,
  });
}

/**
 * Synth tom (rendered at SYNTH_TOM_ROOT): a sine that drops into its note
 * from 60% above within about 30 ms, a stick click, drive.
 */
export function renderSynthTom(sr: number, seed: number): Float32Array {
  const f = midiFrequency(SYNTH_TOM_ROOT);
  return punchVoice(sr, seed, {
    from: f * 1.6,
    to: f,
    sweep: 0.012,
    t60: 0.42,
    click: 0.25,
    drive: 1.6,
    seconds: 0.5,
  });
}

/**
 * Vinyl scratch: a sung "ahh" (a sawtooth through three formants) dragged
 * back and forth under a hand. Each stroke's speed sets both pitch and
 * level, so the record whines up and down, and it ends on a forward release.
 */
export function renderScratch(sr: number, seed: number): Float32Array {
  const rng = seededRandom(seed);
  // The record: one second of a held vowel.
  const srcN = samples(1, sr);
  const src = new Float32Array(srcN);
  const f0 = 150 * (1 + 0.04 * (rng() - 0.5));
  const dt = f0 / sr;
  let p = 0;
  for (let i = 0; i < srcN; i++) {
    src[i] = 2 * p - 1 - polyBlep(p, dt);
    p += dt;
    p -= Math.floor(p);
  }
  const a = src.slice();
  const b = src.slice();
  const c = src.slice();
  biquad(a, "bandpass", 760, 5, sr);
  biquad(b, "bandpass", 1180, 6, sr);
  biquad(c, "bandpass", Math.min(2600, sr * 0.4), 7, sr);
  for (let i = 0; i < srcN; i++) src[i] = a[i]! + 0.8 * b[i]! + 0.4 * c[i]!;
  normalize(src, 1);
  // The hand: strokes of [direction, seconds] with small gaps.
  const strokes: readonly (readonly [number, number])[] = [
    [1, 0.085],
    [-1, 0.07],
    [1, 0.06],
    [-1, 0.065],
    [1, 0.11],
  ];
  const gap = 0.012;
  const total = strokes.reduce((sum, [, d]) => sum + d + gap, 0.02);
  const n = samples(total, sr);
  const out = new Float32Array(n);
  let pos = 0.3 * sr;
  let i = 0;
  for (const [direction, seconds] of strokes) {
    const length = samples(seconds, sr);
    const travel = (0.07 + 0.04 * rng()) * sr;
    // rate(t) = peak × sin(πt/length) moves the record by `travel` over the stroke.
    const peakRate = (travel * Math.PI) / (2 * length);
    for (let k = 0; k < length && i < n; k++, i++) {
      const rate = direction * peakRate * Math.sin((Math.PI * k) / length);
      const p0 = Math.floor(pos);
      const fraction = pos - p0;
      const v =
        p0 >= 0 && p0 + 1 < srcN
          ? src[p0]! + (src[p0 + 1]! - src[p0]!) * fraction
          : 0;
      out[i] = v * Math.min(1, Math.abs(rate) * 1.4);
      pos += rate;
    }
    i += samples(gap, sr);
  }
  // Dust on the record.
  const dust = crackle(n, seed + 5, 30, sr);
  for (let k = 0; k < n; k++) out[k] = out[k]! + 0.05 * dust[k]!;
  biquad(out, "highpass", 200, 0.7, sr);
  return finishSample(out, sr, 0.01);
}

/**
 * Two-second noise riser that peaks at its very end, for a build into a
 * drop: white noise through a resonant band-pass sweeping 300 Hz to 9 kHz
 * (or 0.42 × sampleRate), rising as the square of time, over a sawtooth
 * gliding up an octave and a half.
 */
export function renderRiser(sr: number, seed: number): Float32Array {
  const seconds = 2;
  const from = 300;
  const top = Math.min(9000, sr * 0.42);
  const n = samples(seconds, sr);
  const out = new Float32Array(n);
  addNoise(out, sr, seededRandom(seed), {
    at: 0,
    duration: seconds,
    gain: 1,
    release: 0,
    filter: {
      mode: "band",
      frequency: from,
      q: 2.5,
      sweep: (progress) => from * Math.pow(top / from, progress),
    },
    shape: (progress) => progress * progress,
  });
  // The sawtooth under it, rising with the noise.
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const dt = (110 * Math.pow(2, 1.5 * u)) / sr;
    out[i] = out[i]! + 0.12 * (2 * phase - 1 - polyBlep(phase, dt)) * u * u * u;
    phase += dt;
    phase -= Math.floor(phase);
  }
  biquad(out, "highpass", 90, 0.7, sr);
  dcBlock(out, sr);
  fadeIn(out, samples(0.02, sr));
  // A short fade at the very end, so the cut into the downbeat is clean.
  fadeOut(out, samples(0.004, sr));
  return limit(normalize(out, 0.9));
}

/**
 * Downlifter: a noise sweep falling from 8 kHz (or 0.42 × sampleRate) to
 * 200 Hz over 1.5 seconds and a sine sub dropping from 140 Hz to 38 Hz,
 * fading out.
 */
export function renderDownlifter(sr: number, seed: number): Float32Array {
  const seconds = 1.5;
  const n = samples(seconds, sr);
  const out = new Float32Array(n);
  const fade = (progress: number): number => Math.pow(1 - progress, 1.5);
  addNoise(out, sr, seededRandom(seed), {
    at: 0,
    duration: seconds,
    gain: 0.6,
    attack: 0.01,
    release: 0,
    filter: {
      mode: "band",
      frequency: Math.min(8000, sr * 0.42),
      sweepTo: 200,
      q: 1.8,
    },
    shape: fade,
  });
  // The sub drop on top, under the same fade.
  const attackN = 0.01 * sr;
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    out[i] =
      out[i]! + 0.7 * sinCycles(phase) * Math.min(1, i / attackN) * fade(u);
    phase += (38 + 102 * Math.exp(-u * 5)) / sr;
    phase -= Math.floor(phase);
  }
  return finishSample(out, sr, 0.05);
}
