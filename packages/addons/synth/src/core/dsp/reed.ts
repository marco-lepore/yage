/**
 * Sustained reeds and pipes: an accordion (two detuned band-limited saws on
 * a bellows tremolo), a theatre organ (a round stopped pipe on a deep
 * tremulant) and a tin whistle (a near-pure tone with breath and a delayed
 * vibrato).
 *
 * Each render holds an attack and a phase-matched sustain loop, so a note of
 * any length is the attack followed by the loop until it is released. The
 * caller checks the frequency (`defineInstrument` keeps it at or below a
 * quarter of the sample rate); every partial and filter stays below
 * 0.45 × the sample rate.
 */
import { seededRandom } from "../random.js";
import type { SynthRenderLoop } from "../result.js";
import { biquad, svf } from "./filters.js";
import {
  dcBlock,
  fadeIn,
  limit,
  normalize,
  polyBlep,
  prepareTonalLoop,
  samples,
  sinCycles,
} from "./util.js";

/** ln(2)/1200: small cent offsets as a linear frequency factor. */
const CENT = Math.LN2 / 1200;

/** Join a sustain loop near [loopStart, loopEnd] seconds in phase, then cap the peak. */
function withLoop(
  data: Float32Array,
  sr: number,
  freq: number,
  loopStartSeconds: number,
  loopEndSeconds: number,
  crossfadeSeconds: number,
): SynthRenderLoop {
  const loopStart = samples(loopStartSeconds, sr);
  const loopEnd = prepareTonalLoop(
    data,
    sr,
    loopStart,
    samples(loopEndSeconds, sr),
    freq,
    samples(crossfadeSeconds, sr),
  );
  limit(data, 0.97);
  return { samples: data, loopStart, loopEnd };
}

/**
 * Accordion (musette): two saws ±6 cents apart, a reedy pulse, a 5.5 Hz
 * bellows tremolo and a nasal formant. The loop holds whole tremolo cycles.
 */
export function renderAccordion(
  freq: number,
  sr: number,
  seed: number,
): SynthRenderLoop {
  const tremoloHz = 5.5;
  const loopStart = 0.5;
  const loopEnd = loopStart + 10 / tremoloHz;
  const n = samples(loopEnd + 0.08, sr);
  const out = new Float32Array(n);
  const rng = seededRandom(seed);
  const d1 = (freq * Math.pow(2, -6 / 1200)) / sr;
  const d2 = (freq * Math.pow(2, 6 / 1200)) / sr;
  const d3 = freq / sr;
  let p1 = rng();
  let p2 = rng();
  let p3 = rng();
  const attack = 0.045 * sr;
  for (let i = 0; i < n; i++) {
    const s1 = 0.5 * (2 * p1 - 1 - polyBlep(p1, d1));
    const s2 = 0.5 * (2 * p2 - 1 - polyBlep(p2, d2));
    // A pulse with a 0.3 duty cycle, as the difference of two saws.
    let q = p3 + 0.3;
    if (q >= 1) q -= 1;
    const pulse = 2 * p3 - 1 - polyBlep(p3, d3) - (2 * q - 1 - polyBlep(q, d3));
    const env = i < attack ? Math.sin(((i / attack) * Math.PI) / 2) : 1;
    const tremolo = 1 - 0.1 * (0.5 + 0.5 * sinCycles((i * tremoloHz) / sr));
    out[i] = (s1 + s2 + 0.3 * pulse) * env * tremolo;
    p1 += d1;
    if (p1 >= 1) p1 -= 1;
    p2 += d2;
    if (p2 >= 1) p2 -= 1;
    p3 += d3;
    if (p3 >= 1) p3 -= 1;
  }
  biquad(out, "lowpass", Math.min(4200, freq * 9, sr * 0.45), 0.9, sr);
  biquad(out, "peaking", Math.min(1400, sr * 0.45), 1.4, sr, 4);
  biquad(out, "highpass", 130, 0.7, sr);
  dcBlock(out, sr);
  limit(normalize(out, 0.85));
  return withLoop(out, sr, freq, loopStart, loopEnd, 0.12);
}

/**
 * Theatre organ, the cinema kind: the tibia, a round stopped pipe with more
 * twelfth than octave, a quiet octave rank and a thin string rank above it,
 * all on a deep tremulant that sways pitch and level together. The pipes
 * speak with a soft chiff. The loop holds whole tremulant cycles.
 */
export function renderTheatreOrgan(
  freq: number,
  sr: number,
  seed: number,
): SynthRenderLoop {
  const tremulantHz = 6.6;
  const tremulantCents = 11;
  const loopStart = 0.6;
  const loopEnd = loopStart + 12 / tremulantHz;
  const n = samples(loopEnd + 0.08, sr);
  const out = new Float32Array(n);
  const rng = seededRandom(seed);
  // The highest frequency a partial reaches on the tremulant's swing.
  const swing = 1 + tremulantCents * CENT;
  // The tibia: harmonics of a stopped pipe.
  const tibia = [
    { harmonic: 1, amp: 1 },
    { harmonic: 2, amp: 0.1 },
    { harmonic: 3, amp: 0.24 },
    { harmonic: 5, amp: 0.06 },
  ].filter((p) => freq * p.harmonic * swing < sr * 0.45);
  const tibiaPhase = tibia.map(() => rng());
  // The octave rank has pipes of its own, a little sharp of the tibia.
  const octaveDetune = Math.pow(2, 2 / 1200);
  const octaveOn = 2 * freq * octaveDetune * swing < sr * 0.45;
  let octavePhase = rng();
  const stringDetune = Math.pow(2, 4 / 1200);
  let stringPhase = rng();
  const strings = new Float32Array(n);
  const chiff = new Float32Array(Math.min(n, samples(0.05, sr)));
  for (let i = 0; i < chiff.length; i++)
    chiff[i] = (rng() * 2 - 1) * Math.exp((-4 * i) / chiff.length);
  biquad(chiff, "bandpass", Math.min(sr * 0.4, freq * 3), 1.5, sr);
  const attack = 0.05 * sr;
  const tremulantPhase = rng();
  for (let i = 0; i < n; i++) {
    const cycle = (tremulantHz * i) / sr + tremulantPhase;
    // The tremulant: about ±11 cents of pitch, the level swaying a little behind it.
    const f = freq * (1 + tremulantCents * CENT * sinCycles(cycle));
    const level = 1 + 0.2 * sinCycles(cycle - 0.1);
    let v = 0;
    for (let k = 0; k < tibia.length; k++) {
      v += tibia[k]!.amp * sinCycles(tibiaPhase[k]!);
      let p = tibiaPhase[k]! + (f * tibia[k]!.harmonic) / sr;
      if (p >= 1) p -= 1;
      tibiaPhase[k] = p;
    }
    if (octaveOn) {
      v += 0.3 * sinCycles(octavePhase);
      octavePhase += (2 * f * octaveDetune) / sr;
      if (octavePhase >= 1) octavePhase -= 1;
    }
    const dt = (f * stringDetune) / sr;
    const env = i < attack ? 0.5 - 0.5 * Math.cos((Math.PI * i) / attack) : 1;
    strings[i] =
      (2 * stringPhase - 1 - polyBlep(stringPhase, dt)) * env * level;
    stringPhase += dt;
    if (stringPhase >= 1) stringPhase -= 1;
    out[i] = v * env * level;
  }
  biquad(strings, "lowpass", Math.min(3200, freq * 7, sr * 0.45), 0.7, sr);
  for (let i = 0; i < n; i++) out[i] = out[i]! + 0.12 * strings[i]!;
  for (let i = 0; i < chiff.length; i++) out[i] = out[i]! + 0.35 * chiff[i]!;
  biquad(out, "highpass", 50, 0.7, sr);
  dcBlock(out, sr);
  normalize(out, 0.85);
  return withLoop(out, sr, freq, loopStart, loopEnd, 0.1);
}

/**
 * Tin whistle: a sine with a touch of second and third harmonic, breath
 * noise tuned to the note, a scoop up into pitch and a delayed vibrato. The
 * loop holds whole vibrato cycles.
 */
export function renderWhistle(
  freq: number,
  sr: number,
  seed: number,
): SynthRenderLoop {
  const vibratoHz = 5.2;
  const vibratoCents = 16;
  const loopStart = 0.6;
  const loopEnd = loopStart + 8 / vibratoHz;
  const n = samples(loopEnd + 0.05, sr);
  const out = new Float32Array(n);
  const rng = seededRandom(seed);
  const breath = new Float32Array(n);
  for (let i = 0; i < n; i++) breath[i] = rng() * 2 - 1;
  svf(breath, "band", freq * 1.02, 6, sr);
  // Upper harmonics only while they stay below the band limit at the vibrato's peak.
  const top = freq * (1 + vibratoCents * CENT);
  const second = 2 * top < sr * 0.45 ? 0.08 : 0;
  const third = 3 * top < sr * 0.45 ? 0.02 : 0;
  let phase = 0;
  const attack = 0.035 * sr;
  const scoopK = Math.exp(-1 / (0.025 * sr));
  const chiffK = Math.exp(-1 / (0.03 * sr));
  let scoop = -50;
  let chiff = 1;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const depth = vibratoCents * Math.min(1, Math.max(0, (t - 0.22) / 0.3));
    const f = freq * (1 + (scoop + depth * sinCycles(vibratoHz * t)) * CENT);
    const env = i < attack ? i / attack : 1;
    out[i] =
      env *
        (sinCycles(phase) +
          second * sinCycles(2 * phase) +
          third * sinCycles(3 * phase)) +
      breath[i]! * (0.1 + 0.5 * chiff) * env;
    phase += f / sr;
    if (phase > 1) phase -= 1;
    scoop *= scoopK;
    chiff *= chiffK;
  }
  biquad(out, "highpass", 300, 0.7, sr);
  dcBlock(out, sr);
  fadeIn(out, 4);
  limit(normalize(out, 0.85));
  return withLoop(out, sr, freq, loopStart, loopEnd, 0.08);
}
