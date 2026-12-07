/**
 * Health checks for the built-in instrument tests: finite samples under full
 * scale, the expected fundamental, a valid sustain loop, a natural decay and
 * the same samples from the worker as from the main thread. Test support
 * only; nothing in the package imports it. Each test file passes its own
 * `expect`.
 */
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
import { serveSynthWorker } from "../worker.js";

export const SR = 44100;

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

/** The matchers the checks use, so this module needs no test runner import. */
interface HealthMatchers {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeUndefined(): void;
  toBeGreaterThan(expected: number): void;
  toBeGreaterThanOrEqual(expected: number): void;
  toBeLessThan(expected: number): void;
  toBeLessThanOrEqual(expected: number): void;
  toThrow(expected?: RegExp): void;
  readonly not: HealthMatchers;
}
export interface HealthExpect {
  (actual: unknown): HealthMatchers;
  any(constructor: unknown): unknown;
}

/** The health checks, asserting with the calling test file's `expect`. */
export function instrumentHealth(expect: HealthExpect) {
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

  /**
   * The same seed renders the same samples twice, another seed renders other
   * samples, and the worker returns exactly what the main thread renders.
   */
  function expectDeterministic(definition: SynthInstrumentDefinition): void {
    const sound = definition.sound({ seed: 11, frequency: 440 });
    const main = definition.render(sound, 22050);
    expect(definition.render(sound, 22050)).toEqual(main);
    expect(
      definition.render({ ...sound, seed: 12 }, 22050).samples,
    ).not.toEqual(main.samples);
    const worker = globalThis as unknown as {
      postMessage: (message: unknown, transfer: unknown[]) => void;
      onmessage: ((event: MessageEvent) => void) | null;
    };
    const saved = { post: worker.postMessage, receive: worker.onmessage };
    const posted: unknown[][] = [];
    worker.postMessage = (message, transfer) =>
      posted.push([message, transfer]);
    worker.onmessage = null;
    try {
      serveSynthWorker({ [definition.name]: definition });
      worker.onmessage!(
        new MessageEvent("message", {
          data: { id: 1, sampleRate: 22050, sound },
        }),
      );
    } finally {
      worker.postMessage = saved.post;
      worker.onmessage = saved.receive;
    }
    expect(posted).toEqual([
      [{ id: 1, sample: main }, [expect.any(ArrayBuffer)]],
    ]);
  }

  /** Every option is checked before anything renders, with an error naming it. */
  function expectValidated(definition: SynthInstrumentDefinition): void {
    expect(() => definition.render({ frequency: Number.NaN })).toThrow(
      /frequency/,
    );
    expect(() => definition.render({ frequency: 10 })).toThrow(/frequency/);
    // Above a quarter of the sample rate, where the upper partials would pass the band limit.
    expect(() => definition.render({ frequency: 2001 }, 8000)).toThrow(
      /frequency/,
    );
    expect(() => definition.render({ seed: -1 })).toThrow(/seed/);
    expect(() => definition.render({ seed: 1.5 })).toThrow(/seed/);
    expect(() => definition.render({ volume: 2 })).toThrow(/volume/);
    expect(() => definition.render({}, 4000)).toThrow(/sampleRate/);
    // The highest frequency renders at the lowest sample rate with every partial below the band limit.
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
    expectValidated,
  };
}
