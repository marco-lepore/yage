/**
 * Health checks for the built-in instrument tests: finite samples under full
 * scale, the expected fundamental, a valid sustain loop that joins in phase,
 * a natural decay and seeded output. Test support only; nothing in the
 * package imports it. Each test file passes its own `expect`.
 */
import type { ExpectStatic } from "@vitest/expect";
import {
  allFinite,
  centsBetween,
  estimatePitch,
  midiToHz,
  rms,
} from "../core/dsp/analysis.testing.js";
import { peak } from "../core/dsp/util.js";
import type {
  SynthInstrumentDefinition,
  SynthSample,
} from "../core/instruments.js";

export const SR = 44100;

/** Lowest correlation between the sound after `loopStart` and after `loopEnd`. */
const JOIN_MATCH = 0.97;

/** Render `midi` at full volume, so the measurements see the renderer's own level. */
export function renderNote(
  definition: SynthInstrumentDefinition,
  midi: number,
  seed = midi,
  sampleRate = SR,
): SynthSample {
  return definition.render(
    { frequency: midiToHz(midi), seed, volume: 1 },
    sampleRate,
  );
}

/** Cents between the pitch measured from `startSeconds` and `midi`. */
export function pitchCents(
  sample: SynthSample,
  midi: number,
  startSeconds: number,
  window = 4096,
): number {
  const f = midiToHz(midi);
  const estimate = estimatePitch(
    sample.samples,
    sample.sampleRate,
    f / 1.6,
    f * 1.6,
    Math.round(startSeconds * sample.sampleRate),
    window,
  );
  return centsBetween(estimate, f);
}

/** The health checks, asserting with the calling test file's `expect`. */
export function instrumentHealth(expect: ExpectStatic) {
  /** Finite, never above full scale, loud enough to be useful, and within a length range in seconds. */
  function expectHealthy(
    sample: SynthSample,
    minSeconds: number,
    maxSeconds: number,
  ): void {
    expect(allFinite(sample.samples)).toBe(true);
    expect(peak(sample.samples)).toBeLessThanOrEqual(1);
    expect(peak(sample.samples)).toBeGreaterThan(0.3);
    const seconds = sample.samples.length / sample.sampleRate;
    expect(seconds).toBeGreaterThanOrEqual(minSeconds);
    expect(seconds).toBeLessThanOrEqual(maxSeconds + 1 / sample.sampleRate);
  }

  function expectPitch(
    sample: SynthSample,
    midi: number,
    startSeconds: number,
    toleranceCents: number,
  ): void {
    expect(Math.abs(pitchCents(sample, midi, startSeconds))).toBeLessThan(
      toleranceCents,
    );
  }

  /**
   * A sustain loop inside the sample that holds a steady, in-tune tone and
   * joins without a click: both halves of the loop at a similar level, and the
   * jump from its last sample back to its first no bigger than a few ordinary
   * steps of the waveform.
   */
  function expectSustainLoop(
    sample: SynthSample,
    midi: number,
    toleranceCents: number,
  ): void {
    const { samples: data, sampleRate } = sample;
    expect(sample.loopStart).toBeGreaterThan(0);
    expect(sample.loopEnd).toBeGreaterThan(sample.loopStart!);
    expect(sample.loopEnd).toBeLessThanOrEqual(data.length / sampleRate);
    const start = Math.round(sample.loopStart! * sampleRate);
    const end = Math.round(sample.loopEnd! * sampleRate);
    const level = rms(data, start, end);
    expect(level).toBeGreaterThan(0.08);
    const middle = Math.round((start + end) / 2);
    const ratio = rms(data, start, middle) / rms(data, middle, end);
    expect(ratio).toBeGreaterThan(0.6);
    expect(ratio).toBeLessThan(1 / 0.6);
    const jump = Math.abs(data[end - 1]! - data[start]!);
    const typicalStep = (level * 2 * Math.PI * midiToHz(midi) * 3) / sampleRate;
    expect(jump).toBeLessThan(Math.max(0.12, typicalStep * 4));
    expectPitch(sample, midi, sample.loopStart! + 0.05, toleranceCents);
    expectLoopJoin(sample);
  }

  /**
   * The loop joins in phase: what follows `loopEnd` in the render, the sound
   * the loop replaces, matches what follows `loopStart`, the sound the loop
   * plays instead. A tremolo, beat or vibrato that ends the loop out of step
   * lowers the match.
   */
  function expectLoopJoin(sample: SynthSample): void {
    const { samples: data, sampleRate } = sample;
    const start = Math.round(sample.loopStart! * sampleRate);
    const end = Math.round(sample.loopEnd! * sampleRate);
    const window = Math.min(Math.round(0.03 * sampleRate), data.length - end);
    expect(window).toBeGreaterThan(Math.round(0.01 * sampleRate));
    let cross = 0;
    let a = 0;
    let b = 0;
    for (let k = 0; k < window; k++) {
      const x = data[start + k]!;
      const y = data[end + k]!;
      cross += x * y;
      a += x * x;
      b += y * y;
    }
    expect(cross / Math.sqrt(a * b)).toBeGreaterThan(JOIN_MATCH);
  }

  /** A one-shot with no loop whose last 100 ms are far quieter than its first. */
  function expectDecay(sample: SynthSample): void {
    expect(sample.loopStart).toBeUndefined();
    const window = Math.round(0.1 * sample.sampleRate);
    const data = sample.samples;
    expect(rms(data, data.length - window)).toBeLessThan(
      rms(data, 0, window) * 0.2,
    );
    // The render fades to silence, so playback ends without a click.
    expect(Math.abs(data[data.length - 1]!)).toBeLessThan(1e-3);
  }

  /** The first 10 ms are much quieter than the loop: a soft attack rather than a click. */
  function expectSoftAttack(sample: SynthSample): void {
    const { samples: data, sampleRate } = sample;
    const start = Math.round(sample.loopStart! * sampleRate);
    const end = Math.round(sample.loopEnd! * sampleRate);
    expect(rms(data, 0, Math.round(0.01 * sampleRate))).toBeLessThan(
      rms(data, start, end) * 0.5,
    );
  }

  /** The same seed renders the same samples twice; another seed renders other samples. */
  function expectDeterministic(definition: SynthInstrumentDefinition): void {
    const sound = definition.sound({ seed: 11, frequency: 440 });
    const first = definition.render(sound, 22050);
    expect(definition.render(sound, 22050)).toEqual(first);
    expect(
      definition.render({ ...sound, seed: 12 }, 22050).samples,
    ).not.toEqual(first.samples);
  }

  /**
   * The highest frequency `defineInstrument` accepts, a quarter of the
   * sample rate, renders at the lowest sample rate as finite samples that
   * never pass full scale.
   */
  function expectTopNoteRenders(definition: SynthInstrumentDefinition): void {
    const top = definition.render({ frequency: 2000, volume: 1 }, 8000);
    expect(allFinite(top.samples)).toBe(true);
    expect(peak(top.samples)).toBeLessThanOrEqual(1);
  }

  return {
    expectHealthy,
    expectPitch,
    expectSustainLoop,
    expectDecay,
    expectSoftAttack,
    expectDeterministic,
    expectTopNoteRenders,
  };
}
