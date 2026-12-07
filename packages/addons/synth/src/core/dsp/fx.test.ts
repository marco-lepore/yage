import { describe, expect, it } from "vitest";
import {
  allFinite,
  centsBetween,
  estimatePitch,
  rms,
  spectralCentroid,
} from "./analysis.testing.js";
import {
  addChirp,
  addClick,
  addGrains,
  addNoise,
  addPing,
  addTear,
  addThump,
  addTone,
  ringPartials,
  synthMaterials,
} from "./fx.js";
import { seededRandom } from "../random.js";
import { loudestWindowRms, normalizeLoudness, peak } from "./util.js";

const SR = 44100;
const buffer = (seconds: number): Float32Array =>
  new Float32Array(Math.round(seconds * SR));

describe("fx blocks", () => {
  it("mix into a buffer and stay finite", () => {
    const random = seededRandom(1);
    const out = buffer(0.5);
    addThump(out, SR, {
      at: 0,
      frequency: 120,
      glideTo: 50,
      t60: 0.2,
      gain: 0.5,
    });
    addTone(out, SR, {
      at: 0.05,
      duration: 0.2,
      frequency: 440,
      glideTo: 880,
      wave: "sawtooth",
      gain: 0.2,
      vibrato: { rate: 5, depth: 10 },
    });
    addTone(out, SR, {
      at: 0.1,
      duration: 0.2,
      frequency: 220,
      wave: "square",
      gain: 0.2,
    });
    addTone(out, SR, {
      at: 0.1,
      duration: 0.2,
      frequency: 330,
      wave: "triangle",
      gain: 0.2,
      t60: 0.1,
    });
    addNoise(out, SR, random, {
      at: 0.1,
      duration: 0.3,
      gain: 0.3,
      filter: { mode: "band", frequency: 500, sweepTo: 3000 },
      shape: (u) => 1 - u,
      darken: 2000,
    });
    addGrains(out, SR, random, {
      at: 0,
      span: 0.4,
      count: 20,
      length: [0.002, 0.01],
      frequency: [500, 4000],
      gain: 0.2,
    });
    addPing(out, SR, {
      at: 0.2,
      frequency: 800,
      partials: synthMaterials.metal,
      gain: 0.3,
      duration: 0.25,
      seed: 1,
    });
    addTear(out, SR, random, {
      at: 0.3,
      duration: 0.15,
      gain: 0.3,
      frequency: 2000,
      rate: 800,
    });
    addChirp(out, SR, {
      at: 0.4,
      duration: 0.05,
      frequency: 3000,
      glideTo: 2000,
      gain: 0.3,
      trill: { rate: 40, depth: 0.05 },
    });
    addClick(out, SR, random, { at: 0.45, gain: 0.5 });
    expect(allFinite(out)).toBe(true);
    expect(rms(out)).toBeGreaterThan(0.01);
    expect(out.length).toBe(Math.round(0.5 * SR));
  });

  it("cut off blocks that run past the end of the buffer", () => {
    const out = buffer(0.1);
    addTone(out, SR, { at: 0.08, duration: 0.5, frequency: 440, gain: 1 });
    addNoise(out, SR, seededRandom(1), { at: 0.2, duration: 0.1, gain: 1 });
    addPing(out, SR, {
      at: 0.09,
      frequency: 900,
      partials: synthMaterials.glass,
      gain: 1,
      duration: 0.5,
      seed: 2,
    });
    expect(out.length).toBe(Math.round(0.1 * SR));
    expect(allFinite(out)).toBe(true);
  });

  it("puts a tone and a ping at their pitch", () => {
    const tone = addTone(buffer(0.5), SR, {
      at: 0,
      duration: 0.5,
      frequency: 330,
      gain: 0.5,
    });
    expect(
      Math.abs(
        centsBetween(estimatePitch(tone, SR, 200, 500, 2000, 4096), 330),
      ),
    ).toBeLessThan(5);
    const ping = addPing(buffer(0.4), SR, {
      at: 0,
      frequency: 523.25,
      partials: [{ ratio: 1, amp: 1, t60: 0.4 }],
      gain: 1,
      duration: 0.4,
      seed: 3,
    });
    expect(
      Math.abs(
        centsBetween(estimatePitch(ping, SR, 300, 800, 200, 4096), 523.25),
      ),
    ).toBeLessThan(10);
  });

  it("render the same samples for the same seed", () => {
    const render = (seed: number): Float32Array => {
      const random = seededRandom(seed);
      const out = buffer(0.3);
      addNoise(out, SR, random, { at: 0, duration: 0.2, gain: 0.5, t60: 0.1 });
      addGrains(out, SR, random, {
        at: 0.05,
        span: 0.2,
        count: 10,
        length: [0.002, 0.008],
        frequency: [800, 5000],
        gain: 0.4,
      });
      addTear(out, SR, random, {
        at: 0.1,
        duration: 0.1,
        gain: 0.3,
        frequency: 2500,
        rate: 600,
      });
      return out;
    };
    expect(render(4)).toEqual(render(4));
    expect(render(4)).not.toEqual(render(5));
  });

  it("starts a block at its time and leaves the samples before it silent", () => {
    const out = addThump(buffer(0.2), SR, {
      at: 0.1,
      frequency: 90,
      glideTo: 50,
      t60: 0.1,
      gain: 1,
    });
    expect(peak(out.subarray(0, Math.round(0.1 * SR)))).toBe(0);
    expect(peak(out.subarray(Math.round(0.1 * SR)))).toBeGreaterThan(0.1);
  });

  it("darkens a noise burst with a low-pass filter", () => {
    const open = addNoise(buffer(0.3), SR, seededRandom(2), {
      at: 0,
      duration: 0.3,
      gain: 0.5,
    });
    const closed = addNoise(buffer(0.3), SR, seededRandom(2), {
      at: 0,
      duration: 0.3,
      gain: 0.5,
      filter: { mode: "low", frequency: 600 },
    });
    expect(spectralCentroid(closed, SR)).toBeLessThan(
      spectralCentroid(open, SR) * 0.5,
    );
  });

  it("scales a material's ring", () => {
    const longer = ringPartials(synthMaterials.metal, 2);
    expect(longer.map((partial) => partial.t60)).toEqual(
      synthMaterials.metal.map((partial) => partial.t60 * 2),
    );
    expect(() => ringPartials(synthMaterials.metal, 0)).toThrow(
      "ringPartials: factor must be a positive finite number, got 0",
    );
  });

  it("reject a bad input naming it, before changing any sample", () => {
    const out = buffer(0.1);
    expect(() =>
      addTone(out, SR, {
        at: 0,
        duration: 0.1,
        frequency: Number.NaN,
        gain: 1,
      }),
    ).toThrow("addTone: frequency must be a positive finite number, got NaN");
    expect(() =>
      addThump(out, SR, {
        at: -1,
        frequency: 90,
        glideTo: 50,
        t60: 0.1,
        gain: 1,
      }),
    ).toThrow("addThump: at must be a finite number of zero or more, got -1");
    expect(() =>
      addGrains(out, SR, seededRandom(1), {
        at: 0,
        span: 0.1,
        count: 1.5,
        length: [0.001, 0.002],
        frequency: [100, 200],
        gain: 1,
      }),
    ).toThrow("addGrains: count must be an integer of at least 0, got 1.5");
    expect(() =>
      addNoise(out, SR, seededRandom(1), {
        at: 0,
        duration: 0.1,
        gain: 1,
        shape: () => Number.NaN,
      }),
    ).toThrow("addNoise: shape(0) must return a finite number, got NaN");
    expect(() =>
      addChirp(out, Number.NaN, {
        at: 0,
        duration: 0.1,
        frequency: 100,
        glideTo: 200,
        gain: 1,
      }),
    ).toThrow("addChirp: sampleRate must be a positive finite number, got NaN");
    expect(peak(out)).toBe(0);
  });
});

describe("loudness", () => {
  it("measures the loudest short window, not the peak", () => {
    const quietLong = new Float32Array(SR).fill(0.3);
    const spike = new Float32Array(SR);
    spike[100] = 1;
    expect(loudestWindowRms(quietLong, SR)).toBeCloseTo(0.3, 5);
    expect(loudestWindowRms(spike, SR)).toBeLessThan(0.1);
    expect(loudestWindowRms(new Float32Array(0), SR)).toBe(0);
  });

  it("brings different sounds to the same loudness under the ceiling", () => {
    const tone = addTone(buffer(0.5), SR, {
      at: 0,
      duration: 0.5,
      frequency: 440,
      gain: 0.05,
    });
    const burst = addNoise(buffer(0.5), SR, seededRandom(3), {
      at: 0,
      duration: 0.2,
      gain: 0.9,
      t60: 0.1,
    });
    normalizeLoudness(tone, SR, 0.2);
    normalizeLoudness(burst, SR, 0.2, 0.95);
    expect(loudestWindowRms(tone, SR)).toBeCloseTo(0.2, 2);
    expect(loudestWindowRms(burst, SR)).toBeGreaterThan(0.15);
    expect(peak(burst)).toBeLessThanOrEqual(0.95);
    expect(allFinite(burst)).toBe(true);
  });

  it("leaves silence silent and rejects a bad target", () => {
    expect(peak(normalizeLoudness(buffer(0.1), SR, 0.2))).toBe(0);
    expect(() => normalizeLoudness(buffer(0.1), SR, 0)).toThrow(
      "normalizeLoudness: targetRms must be a positive finite number, got 0",
    );
  });
});

describe("fx block band limits (review round)", () => {
  it("rejects pitches at or above half the sample rate instead of blowing up", () => {
    const out = buffer(0.2);
    expect(() =>
      addTone(out, SR, {
        at: 0,
        duration: 0.2,
        frequency: 50000,
        wave: "sawtooth",
        gain: 0.5,
      }),
    ).toThrow(
      "addTone: frequency must be below half the sample rate (22050), got 50000",
    );
    expect(() =>
      addTone(out, SR, {
        at: 0,
        duration: 0.2,
        frequency: 440,
        glideTo: 30000,
        gain: 0.5,
      }),
    ).toThrow(
      "addTone: glideTo must be below half the sample rate (22050), got 30000",
    );
    expect(() =>
      addChirp(out, SR, {
        at: 0,
        duration: 0.2,
        frequency: 1000,
        glideTo: 90000,
        gain: 0.5,
      }),
    ).toThrow(
      "addChirp: glideTo must be below half the sample rate (22050), got 90000",
    );
    expect(() =>
      addThump(out, SR, {
        at: 0,
        frequency: 90000,
        glideTo: 50,
        t60: 0.3,
        gain: 0.5,
      }),
    ).toThrow(
      "addThump: frequency must be below half the sample rate (22050), got 90000",
    );
    expect(peak(out)).toBe(0);
  });

  it("bounds vibrato and trill so the bent pitch stays in the band", () => {
    const out = buffer(0.2);
    expect(() =>
      addTone(out, SR, {
        at: 0,
        duration: 0.2,
        frequency: 440,
        gain: 0.5,
        vibrato: { rate: 5, depth: 2000 },
      }),
    ).toThrow("addTone: vibrato.depth must be 0..1200 cents, got 2000");
    expect(() =>
      addTone(out, SR, {
        at: 0,
        duration: 0.2,
        frequency: 20000,
        gain: 0.5,
        vibrato: { rate: 5, depth: 600 },
      }),
    ).toThrow(
      "addTone: the highest pitch with vibrato, 26931.47 Hz, must be below half the sample rate (22050)",
    );
    expect(() =>
      addChirp(out, SR, {
        at: 0,
        duration: 0.2,
        frequency: 15000,
        glideTo: 1000,
        gain: 0.5,
        trill: { rate: 30, depth: 0.5 },
      }),
    ).toThrow(
      "addChirp: the highest pitch with the trill, 22500.00 Hz, must be below half the sample rate (22050)",
    );
    expect(() =>
      addChirp(out, SR, {
        at: 0,
        duration: 0.2,
        frequency: 1000,
        glideTo: 2000,
        gain: 0.5,
        trill: { rate: 30, depth: 2 },
      }),
    ).toThrow("addChirp: trill.depth must be 0..1, got 2");
    expect(peak(out)).toBe(0);
  });

  it("keeps a tone near the top of the band at its gain", () => {
    const tone = addTone(buffer(0.2), SR, {
      at: 0,
      duration: 0.2,
      frequency: 20000,
      wave: "square",
      gain: 0.5,
    });
    expect(peak(tone)).toBeLessThanOrEqual(1);
  });

  it("applies a noise shape before mixing, so a bad shape leaves the buffer untouched", () => {
    const out = buffer(0.2);
    expect(() =>
      addNoise(out, SR, seededRandom(1), {
        at: 0,
        duration: 0.2,
        gain: 1,
        shape: (u) => (u < 0.5 ? 1 : Number.NaN),
      }),
    ).toThrow("addNoise: shape(");
    expect(peak(out)).toBe(0);
  });

  it("freezes the material partials", () => {
    expect(Object.isFrozen(synthMaterials)).toBe(true);
    expect(Object.isFrozen(synthMaterials.metal)).toBe(true);
    expect(Object.isFrozen(synthMaterials.metal[0])).toBe(true);
  });
});

describe("normalizeLoudness input (review round)", () => {
  it("rejects a sample that is not finite", () => {
    const bad = new Float32Array([0.1, Number.NaN, 0.2]);
    expect(() => normalizeLoudness(bad, SR, 0.2)).toThrow(
      "normalizeLoudness: sample 1 must be a finite number, got NaN",
    );
  });
});
