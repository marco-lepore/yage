/**
 * An upright piano by additive synthesis of its struck strings, pure and
 * seeded:
 *
 * - two or three strings per note (one in the deep bass), detuned against
 *   each other by a few cents, which beat (`detune`);
 * - stiff-string inharmonicity: partial n sits at n·f·√(1 + B·n²), with B
 *   rising up the keyboard, so the treble is a little glassy;
 * - a felt hammer: contact time and spectral roll-off follow how hard the
 *   felt is (`hardness`), the strike point's comb dips some partials, and a
 *   short noise thump with the key's knock sits under every note;
 * - register-dependent decay in two stages, the high partials dying first;
 * - fixed soundboard and case resonances (`body`) and an overall tone
 *   (`brightness`);
 * - an optional damper that lands after `damper` seconds with a soft thud.
 */
import { seededRandom } from "../random.js";
import { biquad, onePoleLP } from "./filters.js";
import {
  dcBlock,
  fadeOut,
  normalizeLoudness,
  requireNonNegative,
  requirePositive,
  samples,
  TWO_PI,
} from "./util.js";

export interface SynthPianoOptions {
  /** Pitch in Hz. */
  readonly frequency: number;
  /** uint32 seed: another seed moves the string detunings and strike point a little. Default 1. */
  readonly seed?: number;
  /** Spread between a note's outer strings in cents; 0 is in tune. Default 6. */
  readonly detune?: number;
  /** Tone of the case and the felt, 0 (dark) to 1 (bright). Default 0.5. */
  readonly brightness?: number;
  /** Hammer felt, 0 (a soft thud) to 1 (a hard clack). Default 0.5. */
  readonly hardness?: number;
  /** Soundboard and case resonance, 0 to 1. Default 0.6. */
  readonly body?: number;
  /** Multiplies every decay time. Default 1. */
  readonly sustain?: number;
  /** Seconds after which the damper lands. Default: the note rings out. */
  readonly damper?: number;
  /** Longest render in seconds; a shorter natural length wins. Default: none. */
  readonly maxDuration?: number;
}

/** MIDI note of a frequency (fractional). */
function midiOf(freq: number): number {
  return 69 + 12 * Math.log2(Math.max(1, freq) / 440);
}

/** @internal Inharmonicity coefficient B of note `midi`'s string. */
export function pianoInharmonicity(midi: number): number {
  return Math.min(4e-3, Math.max(6e-5, 1.2e-4 * Math.pow(2, (midi - 40) / 14)));
}

/** @internal Seconds note `midi`'s fundamental takes to fall 60 dB. */
export function pianoDecay(midi: number): number {
  return Math.min(10, Math.max(0.7, 10 * Math.pow(2, -(midi - 30) / 18)));
}

/** @internal Strings per note: one in the deep bass, two in the low bass, three from the tenor up. */
export function pianoStrings(midi: number): number {
  return midi < 34 ? 1 : midi < 46 ? 2 : 3;
}

/** Seconds the damper takes to silence a string; the heavy bass strings take longer. */
function damperT60(midi: number): number {
  return Math.min(0.45, Math.max(0.08, 0.32 - (midi - 36) * 0.005));
}

function checkUnit(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1)
    throw new Error(`renderPiano: ${name} must be 0..1, got ${value}`);
}

/**
 * One piano note, mono, loudness-normalised with peaks under 0.95. The same
 * options always render the same note.
 */
export function renderPiano(
  o: SynthPianoOptions,
  sampleRate: number,
): Float32Array {
  requirePositive("renderPiano", {
    sampleRate,
    frequency: o.frequency,
    sustain: o.sustain ?? 1,
  });
  if (o.frequency < 20)
    throw new Error(
      `renderPiano: frequency must be at least 20 Hz, got ${o.frequency}`,
    );
  if (o.frequency >= sampleRate / 2)
    throw new Error(
      `renderPiano: frequency must be below half the sample rate, got ${o.frequency}`,
    );
  requireNonNegative("renderPiano", { detune: o.detune ?? 6 });
  checkUnit("brightness", o.brightness ?? 0.5);
  checkUnit("hardness", o.hardness ?? 0.5);
  checkUnit("body", o.body ?? 0.6);
  if (o.damper !== undefined)
    requireNonNegative("renderPiano", { damper: o.damper });
  if (o.maxDuration !== undefined)
    requirePositive("renderPiano", { maxDuration: o.maxDuration });
  const rng = seededRandom(o.seed ?? 1);
  const freq = o.frequency;
  const midi = midiOf(freq);
  const detune = o.detune ?? 6;
  const bright = o.brightness ?? 0.5;
  const hard = o.hardness ?? 0.5;
  const body = o.body ?? 0.6;
  const sustain = o.sustain ?? 1;

  const t60 = pianoDecay(midi) * sustain;
  const natural = Math.min(12, t60 * 0.9 + 0.2);
  const duration = Math.max(
    0.05,
    Math.min(
      o.maxDuration ?? Infinity,
      natural,
      o.damper !== undefined ? o.damper + 0.6 : Infinity,
    ),
  );
  const n = samples(duration, sampleRate);
  const out = new Float32Array(n);

  // The strings: their detunings spread over `detune`, each a little off its slot.
  const strings = pianoStrings(midi);
  const cents: number[] = [];
  for (let s = 0; s < strings; s++) {
    const slot = strings === 1 ? 0 : (s / (strings - 1) - 0.5) * detune;
    cents.push(slot + (rng() - 0.5) * Math.min(2, 0.3 * detune + 0.4));
  }

  const B = pianoInharmonicity(midi);
  // The strike point: about an eighth of the string (its comb dips the 8th, 16th… partials).
  const x0 = 0.115 + 0.02 * rng();
  // The felt's roll-off: a softer hammer stays on the string longer and filters more.
  const felt = (freq * (2.2 + 9 * hard) + 900 * hard) * (0.55 + 0.9 * bright);
  const topHz = Math.min(sampleRate * 0.45, 7000 + 7000 * bright + 3000 * hard);
  const attackN = Math.max(
    1,
    Math.round((0.0032 - 0.0024 * hard) * sampleRate),
  );
  const prompt = 0.6 + 0.15 * (1 - hard);

  if (freq * Math.sqrt(1 + B) >= topHz)
    throw new Error(
      `renderPiano: frequency ${freq} leaves no partial below the ${topHz} Hz band limit`,
    );
  for (let p = 1; p <= 64; p++) {
    const stretch = Math.sqrt(1 + B * p * p);
    const fp = freq * p * stretch;
    if (fp >= topHz) break;
    const comb = Math.abs(Math.sin(Math.PI * p * x0));
    const rolloff = 1 / (1 + Math.pow(fp / felt, 2));
    const amp = (comb * rolloff) / Math.pow(p, 0.75);
    if (amp < 1e-4) continue;
    // High partials lose energy faster: a frequency-dependent loss on top of a per-partial one.
    const tAfter = t60 / (1 + 0.08 * (p - 1) + Math.pow(fp / 2600, 2));
    const tPrompt = tAfter * 0.28;
    const dAfter = Math.pow(0.001, 1 / Math.max(1e-4, tAfter * sampleRate));
    const dPrompt = Math.pow(0.001, 1 / Math.max(1e-4, tPrompt * sampleRate));
    const len = Math.min(n, Math.ceil(tAfter * 1.25 * sampleRate));
    for (let s = 0; s < strings; s++) {
      const f = fp * Math.pow(2, (cents[s]! + (rng() - 0.5) * 0.8) / 1200);
      const w = (TWO_PI * f) / sampleRate;
      const cw = Math.cos(w);
      const sw = Math.sin(w);
      // Each string starts at its own phase: the hammer does not hit three strings in the same instant.
      const ph = rng() * 0.6;
      let re = Math.cos(ph);
      let im = Math.sin(ph);
      let ea = 1;
      let ep = 1;
      const g = amp / strings;
      for (let i = 0; i < len; i++) {
        out[i] = out[i]! + g * im * (prompt * ep + (1 - prompt) * ea);
        const r = re * cw - im * sw;
        im = re * sw + im * cw;
        re = r;
        ea *= dAfter;
        ep *= dPrompt;
      }
    }
  }

  // The hammer's contact: a quick rise (raised cosine), longer for a soft felt.
  for (let i = 0; i < Math.min(n, attackN); i++)
    out[i] = out[i]! * 0.5 * (1 - Math.cos((Math.PI * i) / attackN));

  // The thump: a burst of felt noise and the key's knock, under every note whatever its pitch.
  let level = 0;
  for (let i = 0; i < Math.min(n, samples(0.05, sampleRate)); i++)
    level = Math.max(level, Math.abs(out[i]!));
  const thumpN = Math.min(n, samples(0.06, sampleRate));
  const thump = new Float32Array(thumpN);
  const tk = Math.pow(0.001, 1 / (0.022 * sampleRate));
  let e = 1;
  for (let i = 0; i < thumpN; i++) {
    thump[i] = (rng() * 2 - 1) * e;
    e *= tk;
  }
  onePoleLP(thump, 700 + 2600 * hard, sampleRate);
  const knockF = 95 + 25 * rng();
  const kk = Math.pow(0.001, 1 / (0.05 * sampleRate));
  e = 1;
  for (let i = 0; i < thumpN; i++) {
    thump[i] =
      thump[i]! * 2.2 + 0.6 * e * Math.sin((TWO_PI * knockF * i) / sampleRate);
    e *= kk;
  }
  const thumpGain = level * (0.1 + 0.22 * hard) * (midi > 84 ? 1.4 : 1);
  for (let i = 0; i < thumpN; i++) out[i] = out[i]! + thumpGain * thump[i]!;

  // The damper: the felt lands, the strings die in a fraction of a second, with a soft "thup".
  if (o.damper !== undefined) {
    const at = Math.min(n, Math.max(0, Math.round(o.damper * sampleRate)));
    const dk = Math.pow(0.001, 1 / (damperT60(midi) * sampleRate));
    let env = 1;
    for (let i = at; i < n; i++) {
      env *= dk;
      out[i] = out[i]! * env;
    }
    const thupN = Math.min(n - at, samples(0.04, sampleRate));
    let te = 1;
    const thk = Math.pow(0.001, 1 / (0.015 * sampleRate));
    let lp = 0;
    const a = 1 - Math.exp((-TWO_PI * 500) / sampleRate);
    for (let i = 0; i < thupN; i++) {
      lp += a * (rng() * 2 - 1 - lp);
      out[at + i] = out[at + i]! + level * 0.08 * lp * te;
      te *= thk;
    }
  }

  // The soundboard and the case: fixed resonances every note passes through.
  if (body > 0) {
    biquad(out, "peaking", 98, 1.3, sampleRate, 3.5 * body);
    biquad(out, "peaking", 230, 1.6, sampleRate, 4 * body);
    // The upright's boxy honk.
    biquad(out, "peaking", 520, 2, sampleRate, 3 * body);
    biquad(out, "peaking", 1250, 2.4, sampleRate, -2.5 * body);
  }
  biquad(out, "highshelf", 2400, 0.7, sampleRate, (bright - 0.5) * 16);
  biquad(
    out,
    "lowpass",
    Math.min(5500 + 9000 * bright, sampleRate * 0.45),
    0.7,
    sampleRate,
  );
  biquad(out, "highpass", 32, 0.7, sampleRate);
  dcBlock(out, sampleRate);
  fadeOut(out, Math.min(samples(0.03, sampleRate), n));
  return normalizeLoudness(out, sampleRate, 0.24, 0.95);
}
