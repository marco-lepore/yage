/**
 * Measurements for the renderer tests: pitch estimation, tone magnitude,
 * spectral centroid and high-band energy. Test support only; nothing in the
 * package imports it.
 */
import { TWO_PI } from "./util.js";

/**
 * Fundamental frequency by normalised autocorrelation over
 * [start, start + window) samples, searched in [minHz, maxHz].
 */
export function estimatePitch(
  buf: Float32Array,
  sr: number,
  minHz: number,
  maxHz: number,
  start = 0,
  window = 4096,
): number {
  const w = Math.min(window, buf.length - start);
  const minLag = Math.max(2, Math.floor(sr / maxHz));
  const maxLag = Math.min(w - 2, Math.ceil(sr / minHz));
  const corr = new Float64Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let num = 0;
    let e0 = 0;
    let e1 = 0;
    for (let i = start; i < start + w - lag; i++) {
      const a = buf[i]!;
      const b = buf[i + lag]!;
      num += a * b;
      e0 += a * a;
      e1 += b * b;
    }
    corr[lag] = num / Math.sqrt(e0 * e1 + 1e-12);
  }
  // First strong peak (avoids octave errors on rich spectra).
  let best = minLag;
  let bestVal = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++)
    if (corr[lag]! > bestVal) bestVal = corr[lag]!;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const v = corr[lag]!;
    if (v >= bestVal * 0.9 && v >= corr[lag - 1]! && v >= corr[lag + 1]!) {
      best = lag;
      break;
    }
  }
  const y0 = corr[best - 1]!;
  const y1 = corr[best]!;
  const y2 = corr[best + 1]!;
  const denom = y0 - 2 * y1 + y2;
  const shift = denom !== 0 ? (0.5 * (y0 - y2)) / denom : 0;
  return sr / (best + shift);
}

/**
 * Magnitude of one frequency over [start, start + n) samples (Goertzel with
 * a Hann window), divided by the window length: compare two tones in the
 * same sound.
 */
export function toneMagnitude(
  buf: Float32Array,
  sr: number,
  freq: number,
  start = 0,
  n = buf.length - start,
): number {
  const w = (TWO_PI * freq) / sr;
  const coeff = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  const end = Math.min(buf.length, start + n);
  for (let i = start; i < end; i++) {
    const hann = 0.5 - 0.5 * Math.cos((TWO_PI * (i - start)) / (end - start));
    const s0 = buf[i]! * hann + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
  return Math.sqrt(Math.max(0, power)) / Math.max(1, end - start);
}

/** Cents between two frequencies. */
export function centsBetween(a: number, b: number): number {
  return 1200 * Math.log2(a / b);
}

/** In-place radix-2 FFT of (re, im); the length must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]!;
      re[i] = re[j]!;
      re[j] = tr;
      const ti = im[i]!;
      im[i] = im[j]!;
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -TWO_PI / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b]! * cr - im[b]! * ci;
        const xi = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - xr;
        im[b] = im[a]! - xi;
        re[a] = re[a]! + xr;
        im[a] = im[a]! + xi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** Power spectrum of one Hann-windowed frame of `size` samples starting at `start` (bins 0 … size/2). */
export function powerSpectrum(
  buf: Float32Array,
  start: number,
  size: number,
): Float64Array {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    const v = start + i < buf.length ? buf[start + i]! : 0;
    re[i] = v * (0.5 - 0.5 * Math.cos((TWO_PI * i) / size));
  }
  fft(re, im);
  const out = new Float64Array(size / 2 + 1);
  for (let k = 0; k <= size / 2; k++)
    out[k] = re[k]! * re[k]! + im[k]! * im[k]!;
  return out;
}

/**
 * Energy-weighted spectral centroid (Hz) over [start, end): the "brightness"
 * of a sound. Frames of 2048 samples, hop 1024; louder frames count more.
 */
export function spectralCentroid(
  buf: Float32Array,
  sr: number,
  start = 0,
  end = buf.length,
): number {
  const size = 2048;
  let num = 0;
  let den = 0;
  for (
    let s = Math.max(0, start);
    s < Math.min(end, buf.length);
    s += size / 2
  ) {
    const p = powerSpectrum(buf, s, size);
    for (let k = 1; k < p.length; k++) {
      num += ((k * sr) / size) * p[k]!;
      den += p[k]!;
    }
  }
  return den > 0 ? num / den : 0;
}

/** Share of the energy above `hz` over [start, end) (0 … 1): how much sizzle a sound carries. */
export function energyAbove(
  buf: Float32Array,
  sr: number,
  hz: number,
  start = 0,
  end = buf.length,
): number {
  const size = 2048;
  const cut = Math.ceil((hz * size) / sr);
  let hi = 0;
  let all = 0;
  for (
    let s = Math.max(0, start);
    s < Math.min(end, buf.length);
    s += size / 2
  ) {
    const p = powerSpectrum(buf, s, size);
    for (let k = 1; k < p.length; k++) {
      all += p[k]!;
      if (k >= cut) hi += p[k]!;
    }
  }
  return all > 0 ? hi / all : 0;
}

/** True when every sample is a finite number. */
export function allFinite(buf: Float32Array): boolean {
  for (let i = 0; i < buf.length; i++)
    if (!Number.isFinite(buf[i]!)) return false;
  return true;
}

/** Root mean square over [start, end). */
export function rms(buf: Float32Array, start = 0, end = buf.length): number {
  const s = Math.max(0, start);
  const e = Math.min(buf.length, end);
  if (e <= s) return 0;
  let sum = 0;
  for (let i = s; i < e; i++) sum += buf[i]! * buf[i]!;
  return Math.sqrt(sum / (e - s));
}

/** Frequency in Hz of a MIDI note. */
export function midiToHz(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}
