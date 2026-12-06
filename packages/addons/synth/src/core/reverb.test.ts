import { describe, expect, it } from "vitest";
import { renderReverbImpulse } from "./reverb.js";

const energy = (samples: Float32Array): number => {
  let sum = 0;
  for (const value of samples) sum += value * value;
  return sum;
};

describe("renderReverbImpulse", () => {
  it("renders two channels at the requested rate and length", () => {
    const impulse = renderReverbImpulse({ seconds: 0.5 }, 48000, 3);
    expect(impulse.sampleRate).toBe(48000);
    expect(impulse.channels).toHaveLength(2);
    expect(impulse.channels[0].length).toBe(24000);
    expect(impulse.channels[1].length).toBe(24000);
  });

  it("gives each channel unit energy, different noise per ear, and no NaN", () => {
    const [left, right] = renderReverbImpulse({}, 44100, 7).channels;
    expect(energy(left)).toBeCloseTo(1, 4);
    expect(energy(right)).toBeCloseTo(1, 4);
    expect(left).not.toEqual(right);
    expect([...left, ...right].every(Number.isFinite)).toBe(true);
  });

  it("is silent through the pre-delay and decays over the tail", () => {
    const rate = 44100;
    const [left] = renderReverbImpulse(
      { seconds: 1, preDelay: 0.05, early: { count: 0 } },
      rate,
    ).channels;
    // Filters ring a little at the start, but nothing precedes the noise.
    expect(Math.max(...left.subarray(0, 0.05 * rate - 1).map(Math.abs))).toBe(
      0,
    );
    const head = energy(left.subarray(0.05 * rate, 0.25 * rate));
    const tail = energy(left.subarray(0.7 * rate, 0.9 * rate));
    expect(tail).toBeLessThan(head / 100);
  });

  it("renders the same samples for the same spec, rate and seed", () => {
    const a = renderReverbImpulse({ seconds: 0.3 }, 22050, 5);
    expect(renderReverbImpulse({ seconds: 0.3 }, 22050, 5)).toEqual(a);
    expect(
      renderReverbImpulse({ seconds: 0.3 }, 22050, 6).channels[0],
    ).not.toEqual(a.channels[0]);
  });

  it.each([
    [{ seconds: 0 }, 44100, 1, "seconds must be 0.05..10, got 0"],
    [
      { seconds: 1, preDelay: 1 },
      44100,
      1,
      "preDelay must be at least 0 and less than seconds (1), got 1",
    ],
    [
      { t60Low: Number.NaN },
      44100,
      1,
      "t60Low must be greater than 0 and at most 60, got NaN",
    ],
    [
      { lowpass: 30000 },
      44100,
      1,
      "lowpass must be greater than 0 and below half the sample rate (22050), got 30000",
    ],
    [
      { early: { count: 1.5 } },
      44100,
      1,
      "early.count must be an integer from 0 to 64, got 1.5",
    ],
    [{}, 4000, 1, "sampleRate must be 8000..192000, got 4000"],
    [{}, 44100, -2, "seed must be uint32, got -2"],
  ])("rejects %o at %i Hz with seed %i", (spec, rate, seed, message) => {
    expect(() => renderReverbImpulse(spec, rate, seed)).toThrow(
      `renderReverbImpulse: ${message}`,
    );
  });
});

describe("renderReverbImpulse review round", () => {
  it("throws for a silent impulse", () => {
    expect(() =>
      renderReverbImpulse(
        { seconds: 1, preDelay: 0.99999, early: { count: 0 } },
        44100,
      ),
    ).toThrow("renderReverbImpulse: the impulse is silent");
  });
});

describe("default bands at low rates (review round 2)", () => {
  it.each([8000, 11025, 12000])("renders the default room at %i Hz", (rate) => {
    const { channels } = renderReverbImpulse({}, rate, 3);
    for (const channel of channels) {
      expect(channel.every(Number.isFinite)).toBe(true);
      expect(energy(channel)).toBeCloseTo(1, 4);
    }
  });

  it("still rejects an explicit band at or above half the rate", () => {
    expect(() => renderReverbImpulse({ lowpass: 6500 }, 8000)).toThrow(
      "renderReverbImpulse: lowpass must be greater than 0 and below half the sample rate (4000), got 6500.",
    );
  });

  it("leaves the default room unchanged where the defaults fit", () => {
    expect(renderReverbImpulse({}, 48000, 2)).toEqual(
      renderReverbImpulse({ lowpass: 6500 }, 48000, 2),
    );
  });
});
