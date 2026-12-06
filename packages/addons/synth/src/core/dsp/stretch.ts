/**
 * Time-stretching that keeps the pitch, such as slowing a recorded voice
 * line to 0.85× without it dropping into a deeper voice, which a playback
 * rate change does.
 *
 * WSOLA (waveform-similarity overlap-add): the output is built from
 * Hann-windowed frames at a fixed hop. Each frame is taken from near its
 * place in the input, moved within ±`search` to where it best continues the
 * frame before it, so the periods of a voice line up.
 */
import { requirePositive } from "./util.js";

export interface SynthStretchOptions {
  /** Frame length in seconds: two or three periods of the lowest voice. Default 0.025. */
  readonly frame?: number;
  /** How far a frame may move from its place to line up, in seconds. Default 0.01. */
  readonly search?: number;
}

/** Normalised similarity of `a[ia…]` and `b[ib…]` over `n` samples, every `step`th sample. */
function similarity(
  x: Float32Array,
  ia: number,
  ib: number,
  n: number,
  step: number,
): number {
  let num = 0;
  let ea = 0;
  let eb = 0;
  for (let j = 0; j < n; j += step) {
    const a = x[ia + j] ?? 0;
    const b = x[ib + j] ?? 0;
    num += a * b;
    ea += a * a;
    eb += b * b;
  }
  return num / Math.sqrt(ea * eb + 1e-12);
}

/**
 * `input` stretched to `factor` times its length at the same pitch: 2 is
 * twice as long (half speed), 0.5 half as long. `factor` is 0.25–4; a factor
 * within 0.001 of 1 returns a copy. Returns a new buffer of
 * `round(input.length * factor)` samples. The same input always gives the
 * same output.
 */
export function timeStretch(
  input: Float32Array,
  sampleRate: number,
  factor: number,
  o: SynthStretchOptions = {},
): Float32Array {
  requirePositive("timeStretch", {
    sampleRate,
    frame: o.frame ?? 0.025,
    search: o.search ?? 0.01,
  });
  if (!Number.isFinite(factor) || factor < 0.25 || factor > 4)
    throw new Error(`timeStretch: factor must be 0.25..4, got ${factor}`);
  if (Math.abs(factor - 1) < 1e-3 || input.length === 0) return input.slice();
  const f = factor;
  const n = Math.max(16, 2 * Math.round(((o.frame ?? 0.025) * sampleRate) / 2));
  const hs = n / 2;
  const ha = hs / f;
  const search = Math.max(1, Math.round((o.search ?? 0.01) * sampleRate));
  const coarse = Math.max(2, Math.round(sampleRate / 6000));
  const fine = Math.max(1, coarse >> 1);
  // Pad half a frame of silence on both sides so the first and last frames are fully covered.
  const x = new Float32Array(input.length + 2 * n);
  x.set(input, hs);
  const contentOut = Math.round(input.length * f);
  const lead = Math.round(hs * f);
  const total = lead + contentOut + n;
  const out = new Float32Array(total + n);
  const norm = new Float32Array(total + n);
  const win = new Float32Array(n);
  for (let j = 0; j < n; j++)
    win[j] = 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / n);
  const maxPos = x.length - n;
  let prev = 0;
  for (let k = 0; k * hs < total; k++) {
    const nominal = Math.min(maxPos, Math.round(k * ha));
    let best = nominal;
    if (k > 0) {
      const natural = Math.min(maxPos, prev + hs);
      const lo = Math.max(0, nominal - search);
      const hi = Math.min(maxPos, nominal + search);
      // Coarse search (positions and samples about 6 kHz apart), then refine around the winner.
      let bestScore = -Infinity;
      for (let c = lo; c <= hi; c += coarse) {
        const sc = similarity(x, c, natural, n, coarse);
        if (sc > bestScore) {
          bestScore = sc;
          best = c;
        }
      }
      const around = best;
      bestScore = -Infinity;
      for (
        let c = Math.max(lo, around - coarse);
        c <= Math.min(hi, around + coarse);
        c++
      ) {
        const sc = similarity(x, c, natural, n, fine);
        if (sc > bestScore) {
          bestScore = sc;
          best = c;
        }
      }
    }
    prev = best;
    const at = k * hs;
    for (let j = 0; j < n; j++) {
      out[at + j] = out[at + j]! + win[j]! * (x[best + j] ?? 0);
      norm[at + j] = norm[at + j]! + win[j]!;
    }
  }
  const result = new Float32Array(contentOut);
  for (let i = 0; i < contentOut; i++) {
    const w = norm[lead + i]!;
    result[i] = w > 1e-3 ? out[lead + i]! / w : 0;
  }
  return result;
}
