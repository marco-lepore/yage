/**
 * The source stage of a driven, sustained tone: a band-limited sawtooth (a
 * bowed string's motion, a trumpet player's buzzing lips) that scoops up
 * into pitch and swells into a delayed vibrato, plus noise that rides the
 * waveform and is loudest at the onset (bow hair, breath). Renderers shape
 * both through their own filters.
 */
import { CENT, polyBlep, sinCycles } from "./util.js";

/** @internal Settings of `renderBuzz`; the caller checks them. */
export interface BuzzOptions {
  readonly frequency: number;
  /** Samples to render. */
  readonly length: number;
  /** Seconds to full level. */
  readonly attack: number;
  /** "sine": a quarter sine, quick to bite. "cosine": a raised cosine, soft at both ends. */
  readonly attackCurve: "sine" | "cosine";
  readonly vibratoRate: number;
  /** Peak vibrato depth in cents. */
  readonly vibratoCents: number;
  /** Seconds before the vibrato starts to swell in. */
  readonly vibratoDelay: number;
  /** Seconds the vibrato takes to swell to full depth. */
  readonly vibratoSwell: number;
  /** Starting pitch offset in cents, gliding home. */
  readonly scoopCents: number;
  /** Time constant of the glide in seconds. */
  readonly scoopTime: number;
  /** Steady noise level. */
  readonly noiseLevel: number;
  /** Extra noise at the onset, as a multiple of `noiseLevel`. */
  readonly noiseOnset: number;
  /** Time constant of the onset noise's fade in seconds. */
  readonly noiseOnsetTime: number;
  /** The noise follows the saw as `noiseFloor + noiseFollow × saw`. */
  readonly noiseFloor: number;
  readonly noiseFollow: number;
}

/**
 * @internal Render the source stage. `random` gives the saw's starting
 * phase, then one noise value per sample, so a seeded generator renders the
 * same samples everywhere.
 */
export function renderBuzz(
  o: BuzzOptions,
  sampleRate: number,
  random: () => number,
): { tone: Float32Array; noise: Float32Array } {
  const n = o.length;
  const tone = new Float32Array(n);
  const noise = new Float32Array(n);
  let phase = random();
  const attackN = Math.max(1, o.attack * sampleRate);
  const scoopK = Math.exp(-1 / (Math.max(0.005, o.scoopTime) * sampleRate));
  const onsetK = Math.exp(-1 / (o.noiseOnsetTime * sampleRate));
  let scoop = o.scoopCents;
  let onset = 1;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const vibrato =
      o.vibratoCents *
      Math.min(1, Math.max(0, (t - o.vibratoDelay) / o.vibratoSwell));
    const cents =
      scoop + (vibrato !== 0 ? vibrato * sinCycles(o.vibratoRate * t) : 0);
    const dt = (o.frequency * (1 + cents * CENT)) / sampleRate;
    const saw = 2 * phase - 1 - polyBlep(phase, dt);
    const env =
      i >= attackN
        ? 1
        : o.attackCurve === "sine"
          ? Math.sin(((i / attackN) * Math.PI) / 2)
          : 0.5 - 0.5 * Math.cos((Math.PI * i) / attackN);
    tone[i] = saw * env;
    noise[i] =
      (random() * 2 - 1) *
      (o.noiseFloor + o.noiseFollow * saw) *
      o.noiseLevel *
      (1 + o.noiseOnset * onset) *
      env;
    phase += dt;
    phase -= Math.floor(phase);
    scoop *= scoopK;
    onset *= onsetK;
  }
  return { tone, noise };
}
