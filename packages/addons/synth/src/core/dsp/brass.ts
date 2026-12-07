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
import { renderBuzz } from "./buzz.js";
import { biquad, svf } from "./filters.js";
import { dcBlock, limit, normalize, samples, tonalLoop } from "./util.js";

/**
 * A muted trumpet note: an attack and a phase-matched sustain loop of whole
 * vibrato cycles, in sample indices, peaking at about 0.85. The caller
 * checks the frequency; `defineInstrument` keeps it at or below a quarter
 * of the sample rate.
 */
export function renderMutedTrumpet(
  freq: number,
  sr: number,
  seed: number,
): SynthRenderLoop {
  const band = sr * 0.45;
  const vibratoRate = 5.4;
  const loopStart = 0.55;
  const loopEnd = loopStart + 8 / vibratoRate;
  const { tone: buzz, noise: breath } = renderBuzz(
    {
      frequency: freq,
      length: samples(loopEnd + 0.06, sr),
      // A soft "doo": the tongue releases the air over 30 ms.
      attack: 0.03,
      attackCurve: "cosine",
      vibratoRate,
      vibratoCents: 9,
      vibratoDelay: 0.32,
      vibratoSwell: 0.3,
      scoopCents: -35,
      scoopTime: 0.035,
      // Breath rides the buzz, strongest as the tongue releases the air.
      noiseLevel: 0.05,
      noiseOnset: 6,
      noiseOnsetTime: 0.025,
      noiseFloor: 0.6,
      noiseFollow: 0.4,
    },
    sr,
    seededRandom(seed),
  );
  svf(breath, "band", Math.min(sr * 0.4, 1800), 1.2, sr);
  // The lips take a moment to buzz brightly: the upper harmonics bloom in.
  svf(
    buzz,
    "low",
    (t) => Math.min(band, freq * (2.5 + 10 * (1 - Math.exp(-t / 0.04)))),
    0.7,
    sr,
  );
  const out = buzz;
  for (let i = 0; i < out.length; i++) out[i] = out[i]! + breath[i]!;
  // The mute: no body, a nasal peak, a smaller one above, the top tamed.
  biquad(out, "highpass", 560, 0.8, sr);
  biquad(out, "highpass", 560, 0.8, sr);
  biquad(out, "peaking", Math.min(1550, band), 1.6, sr, 10);
  biquad(out, "peaking", Math.min(3100, band), 2.2, sr, 4);
  biquad(out, "highshelf", Math.min(4500, band), 0.7, sr, -5);
  biquad(out, "lowpass", Math.min(7000, band), 0.7, sr);
  dcBlock(out, sr);
  limit(normalize(out, 0.85));
  return tonalLoop(out, sr, freq, loopStart, loopEnd, 0.08);
}
