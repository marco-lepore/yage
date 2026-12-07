import type {
  SynthInstrumentDefinition,
  SynthInstrumentOptions,
} from "./instruments.js";
import {
  checkRenderResult,
  checkSampleRate,
  checkSeed,
  type SynthRenderResult,
} from "./result.js";

export type { SynthRenderLoop, SynthRenderResult } from "./result.js";

/**
 * Make an instrument from a render function. The function receives the
 * frequency in Hz, the sample rate and a uint32 seed, and returns samples
 * peaking at about 0.87, as `limit(normalize(out, 0.9))` leaves them. The
 * definition validates the options and the returned loop, scales the samples
 * by `volume` (default 0.3) in place, converts a sustain loop to seconds and,
 * for a pitched instrument, reports the MIDI note of the frequency as
 * `rootNote`. Return a new buffer on every call.
 *
 * Drums and noise, which ignore the frequency, set `pitched: false`. One that
 * sounds at a fixed pitch, such as a tuned drum, also sets that pitch as
 * `rootNote` so music notes transpose it.
 */
export function defineInstrument<Name extends string>(
  name: Name,
  render: (
    frequency: number,
    sampleRate: number,
    seed: number,
  ) => SynthRenderResult,
  options: { pitched?: boolean; rootNote?: number } = {},
): SynthInstrumentDefinition<Name> {
  const pitched = options.pitched ?? true;
  const fixedRoot = options.rootNote;
  if (fixedRoot !== undefined) {
    if (pitched)
      throw new Error(
        `defineInstrument("${name}"): rootNote is for an instrument with pitched: false; a pitched instrument takes it from the frequency.`,
      );
    if (!Number.isFinite(fixedRoot) || fixedRoot < 0 || fixedRoot > 127)
      throw new Error(
        `defineInstrument("${name}"): rootNote must be a MIDI pitch from 0 to 127, got ${fixedRoot}.`,
      );
  }
  return {
    name,
    pitched,
    sound: (options: SynthInstrumentOptions = {}) => ({
      ...options,
      instrument: name,
    }),
    render(options: SynthInstrumentOptions = {}, sampleRate = 44100) {
      checkSampleRate("renderSynthInstrument", sampleRate);
      const frequency = options.frequency ?? 261.625565;
      if (
        !Number.isFinite(frequency) ||
        frequency < 20 ||
        frequency > Math.min(4000, sampleRate / 4)
      )
        throw new Error(
          `renderSynthInstrument: frequency must be 20..min(4000, sampleRate/4), got ${frequency}.`,
        );
      const seed = options.seed ?? 1;
      checkSeed("renderSynthInstrument", seed);
      const volume = options.volume ?? 0.3;
      if (!Number.isFinite(volume) || volume < 0 || volume > 1)
        throw new Error(
          `renderSynthInstrument: volume must be 0..1, got ${volume}.`,
        );

      const { samples, loop } = checkRenderResult(
        `Instrument "${name}"`,
        render(frequency, sampleRate, seed),
      );
      for (let i = 0; i < samples.length; i++)
        samples[i] = samples[i]! * volume;
      const rootNote = pitched ? midiNote(frequency) : fixedRoot;
      return {
        samples,
        sampleRate,
        ...(rootNote === undefined ? {} : { rootNote }),
        ...(loop === undefined
          ? {}
          : {
              loopStart: loop.start / sampleRate,
              loopEnd: loop.end / sampleRate,
            }),
      };
    },
  };
}

/** MIDI note of a frequency (A4 = 440 Hz = 69), rounded to 1/10000 semitone. */
function midiNote(frequency: number): number {
  return Math.round((69 + 12 * Math.log2(frequency / 440)) * 1e4) / 1e4;
}
