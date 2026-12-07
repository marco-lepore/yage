/**
 * Brass: a trumpet played into a Harmon mute, the quiet, nasal sound of a
 * late-night jazz club. A band-limited buzz whose upper harmonics bloom in
 * just after a soft tongued attack goes through the mute's resonances:
 * little body below 600 Hz, a strong peak near 1.6 kHz and a smaller one an
 * octave above. Breath rides the tone, the note scoops up into pitch and a
 * narrow vibrato comes in late.
 */
import { seededRandom } from "../random.js";
import type { SynthRenderLoop } from "../result.js";
import { biquad, svf } from "./filters.js";
import {
  dcBlock,
  limit,
  normalize,
  polyBlep,
  prepareTonalLoop,
  samples,
  sinCycles,
} from "./util.js";

/** ln(2)/1200: small cent offsets as a linear frequency factor. */
const CENT = Math.LN2 / 1200;

/**
 * A muted trumpet note: an attack and a phase-matched sustain loop of whole
 * vibrato cycles, in sample indices, peaking at about 0.85. The caller
 * checks the frequency (`defineInstrument` keeps it at or below a quarter
 * of the sample rate); every filter stays below 0.45 × the sample rate.
 */
export function renderMutedTrumpet(
  freq: number,
  sr: number,
  seed: number,
): SynthRenderLoop {
  const band = sr * 0.45;
  const vibratoHz = 5.4;
  const loopStartSeconds = 0.55;
  const loopEndSeconds = loopStartSeconds + 8 / vibratoHz;
  const n = samples(loopEndSeconds + 0.06, sr);
  const rng = seededRandom(seed);
  const buzz = new Float32Array(n);
  const breath = new Float32Array(n);
  for (let i = 0; i < n; i++) breath[i] = rng() * 2 - 1;
  svf(breath, "band", Math.min(sr * 0.4, 1800), 1.2, sr);

  const attack = 0.03 * sr;
  const scoopK = Math.exp(-1 / (0.035 * sr));
  const chiffK = Math.exp(-1 / (0.025 * sr));
  let scoop = -35;
  let chiff = 1;
  let phase = rng();
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const depth = 9 * Math.min(1, Math.max(0, (t - 0.32) / 0.3));
    const f = freq * (1 + (scoop + depth * sinCycles(vibratoHz * t)) * CENT);
    const dt = f / sr;
    const saw = 2 * phase - 1 - polyBlep(phase, dt);
    // A soft "doo": the tongue releases the air over 30 ms.
    const env = i < attack ? 0.5 - 0.5 * Math.cos((Math.PI * i) / attack) : 1;
    buzz[i] = saw * env;
    breath[i] = breath[i]! * (0.05 + 0.3 * chiff) * env * (0.6 + 0.4 * saw);
    phase += dt;
    if (phase >= 1) phase -= 1;
    scoop *= scoopK;
    chiff *= chiffK;
  }
  // The lips take a moment to buzz brightly: the upper harmonics bloom in.
  svf(
    buzz,
    "low",
    (t) => Math.min(band, freq * (2.5 + 10 * (1 - Math.exp(-t / 0.04)))),
    0.7,
    sr,
  );
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = buzz[i]! + breath[i]!;
  // The mute: no body, a nasal peak, a smaller one above, the top tamed.
  biquad(out, "highpass", 560, 0.8, sr);
  biquad(out, "highpass", 560, 0.8, sr);
  biquad(out, "peaking", Math.min(1550, band), 1.6, sr, 10);
  biquad(out, "peaking", Math.min(3100, band), 2.2, sr, 4);
  biquad(out, "highshelf", Math.min(4500, band), 0.7, sr, -5);
  biquad(out, "lowpass", Math.min(7000, band), 0.7, sr);
  dcBlock(out, sr);
  limit(normalize(out, 0.85));
  const loopStart = samples(loopStartSeconds, sr);
  const loopEnd = prepareTonalLoop(
    out,
    sr,
    loopStart,
    samples(loopEndSeconds, sr),
    freq,
    samples(0.08, sr),
  );
  limit(out, 0.97);
  return { samples: out, loopStart, loopEnd };
}
