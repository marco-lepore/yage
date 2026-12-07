/**
 * Sustained reeds and pipes: an accordion (two reeds a few hertz apart on a
 * bellows tremolo) and a theatre organ (a round stopped pipe on a deep
 * tremulant).
 *
 * Each render holds an attack and a sustain loop of whole tremolo cycles in
 * which the reeds' or ranks' beating also completes whole cycles, so the
 * loop joins in phase at every pitch. The caller checks the frequency;
 * `defineInstrument` keeps it at or below a quarter of the sample rate.
 */
import { seededRandom } from "../random.js";
import type { SynthRenderLoop } from "../result.js";
import { biquad } from "./filters.js";
import { renderSynth } from "./subtractive.js";
import {
  CENT,
  dcBlock,
  limit,
  normalize,
  polyBlep,
  samples,
  sinCycles,
  tonalLoop,
} from "./util.js";

/**
 * Accordion (musette): two reeds a few hertz either side of the note, a
 * reedy pulse, a 5.5 Hz bellows tremolo and a nasal formant. The reeds beat
 * six times per loop and the tremolo runs ten cycles, at every pitch.
 */
export function renderAccordion(
  freq: number,
  sr: number,
  seed: number,
): SynthRenderLoop {
  const tremoloHz = 5.5;
  const loopStart = 0.5;
  const loopLength = 10 / tremoloHz;
  const loopEnd = loopStart + loopLength;
  // A fixed offset in hertz, not in cents, so the beat rate is the same at
  // every pitch: six beats per loop, about 3.3 Hz.
  const reedOffset = 6 / loopLength / 2;
  const out = renderSynth(
    {
      frequency: freq,
      duration: loopEnd + 0.08,
      oscillators: [
        { wave: "sawtooth", hz: -reedOffset, gain: 0.5 },
        { wave: "sawtooth", hz: reedOffset, gain: 0.5 },
        { wave: "pulse", width: 0.3, gain: 0.3 },
      ],
      cutoff: Math.min(4200, freq * 9, sr * 0.45),
      envelopeOctaves: 0,
      filterEnvelope: { attack: 0, decay: 1, sustain: 1 },
      q: 0.9,
      amplitudeEnvelope: { attack: 0.045, decay: 1, sustain: 1 },
      seed,
    },
    sr,
  );
  for (let i = 0; i < out.length; i++)
    out[i] =
      out[i]! * (1 - 0.1 * (0.5 + 0.5 * sinCycles((i * tremoloHz) / sr)));
  biquad(out, "peaking", Math.min(1400, sr * 0.45), 1.4, sr, 4);
  biquad(out, "highpass", 130, 0.7, sr);
  dcBlock(out, sr);
  limit(normalize(out, 0.85));
  return tonalLoop(out, sr, freq, loopStart, loopEnd, 0.12);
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
  const loopLength = 12 / tremulantHz;
  const loopEnd = loopStart + loopLength;
  // The octave and string ranks sit one beat per loop above the tibia, a
  // fixed offset in hertz so the loop holds whole beats at every pitch.
  const rankOffset = 1 / loopLength;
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
  const octaveRatio = 2 + rankOffset / freq;
  const octaveOn = freq * octaveRatio * swing < sr * 0.45;
  let octavePhase = rng();
  const stringRatio = 1 + rankOffset / freq;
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
      octavePhase += (f * octaveRatio) / sr;
      if (octavePhase >= 1) octavePhase -= 1;
    }
    const dt = (f * stringRatio) / sr;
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
  return tonalLoop(out, sr, freq, loopStart, loopEnd, 0.1);
}
