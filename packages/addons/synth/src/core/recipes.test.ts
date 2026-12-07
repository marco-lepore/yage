import { describe, expect, it } from "vitest";
import { defineRecipe, renderSynthRecipe } from "./recipes.js";
import { defineInstrument } from "./defineInstrument.js";
import type { SynthRecipeContext } from "./recipes.js";
import { renderSynthSample } from "./sample.js";
import { renderSynthSound } from "./render.js";
import { parseSynthSound } from "./parse.js";
import { synthVariants } from "./variants.js";
import { seededRandom } from "./random.js";

/** A short noise burst whose pitch climbs with the step and darkens for "soft". */
const chirp = defineRecipe("chirp", ({ sampleRate, step, family, random }) => {
  const out = new Float32Array(Math.round(sampleRate * 0.05));
  const frequency = 440 * 2 ** (step / 12);
  const level = family === "soft" ? 0.2 : 0.5;
  for (let i = 0; i < out.length; i++)
    out[i] =
      level *
      (0.8 * Math.sin((2 * Math.PI * frequency * i) / sampleRate) +
        0.2 * (random() * 2 - 1));
  return out;
});
const recipes = { chirp };

describe("defineRecipe", () => {
  it("passes the sample rate, seed, step, family and a generator seeded from the seed", () => {
    const seen: SynthRecipeContext[] = [];
    const probe = defineRecipe("probe", (context) => {
      seen.push(context);
      return new Float32Array([context.random()]);
    });
    const sample = probe.render({ seed: 9, step: 3, family: "wood" }, 22050);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      sampleRate: 22050,
      seed: 9,
      step: 3,
      family: "wood",
    });
    expect(sample.samples[0]).toBeCloseTo(seededRandom(9)(), 6);
    expect(sample.sampleRate).toBe(22050);
    expect(sample.rootNote).toBeUndefined();
    probe.render();
    expect(seen[1]).toMatchObject({
      sampleRate: 44100,
      seed: 1,
      step: 0,
      family: undefined,
    });
  });

  it("renders the same samples for the same options, and different ones for another seed", () => {
    const a = chirp.render({ seed: 4, step: 2 }, 8000).samples;
    expect(chirp.render({ seed: 4, step: 2 }, 8000).samples).toEqual(a);
    expect(chirp.render({ seed: 5, step: 2 }, 8000).samples).not.toEqual(a);
  });

  it("keeps a returned sustain loop, in seconds", () => {
    const bed = defineRecipe("bed", ({ sampleRate }) => ({
      samples: new Float32Array(sampleRate),
      loopStart: 0,
      loopEnd: sampleRate,
    }));
    expect(bed.render({}, 8000)).toMatchObject({ loopStart: 0, loopEnd: 1 });
  });

  it("makes a portable descriptor", () => {
    expect(chirp.sound({ seed: 3, step: 1 })).toEqual({
      recipe: "chirp",
      seed: 3,
      step: 1,
    });
  });

  it.each([
    [{ seed: -1 }, 8000, "seed must be uint32, got -1"],
    [{ seed: 1.5 }, 8000, "seed must be uint32, got 1.5"],
    [{ step: -1 }, 8000, "step must be an integer of at least 0, got -1"],
    [
      { step: Number.NaN },
      8000,
      "step must be an integer of at least 0, got NaN",
    ],
    [{ family: "" }, 8000, "family must be a non-empty string"],
    [{}, 4000, "sampleRate must be 8000..96000, got 4000"],
  ])(
    "rejects %o at %i Hz before calling the render function",
    (options, rate, message) => {
      let calls = 0;
      const counted = defineRecipe("counted", () => {
        calls++;
        return new Float32Array(1);
      });
      expect(() => counted.render(options, rate)).toThrow(
        `renderSynthRecipe: ${message}`,
      );
      expect(calls).toBe(0);
    },
  );

  it("rejects a result with no samples, a bad loop or a sample that is not finite", () => {
    expect(() =>
      defineRecipe("empty", () => new Float32Array(0)).render(),
    ).toThrow('Recipe "empty": render returned no samples.');
    expect(() =>
      defineRecipe("loop", () => ({
        samples: new Float32Array(4),
        loopStart: 2,
        loopEnd: 9,
      })).render(),
    ).toThrow('Recipe "loop": render returned loop 2..9');
    expect(() =>
      defineRecipe("nan", () => new Float32Array([0, Number.NaN])).render(),
    ).toThrow(
      'Recipe "nan": render returned NaN at sample 1; samples must be finite and within [-1, 1]',
    );
  });
});

describe("rendering recipe descriptors", () => {
  it("renders through renderSynthRecipe, renderSynthSample and renderSynthSound alike", () => {
    const sound = chirp.sound({ seed: 2, step: 4, family: "soft" });
    const direct = chirp.render(sound, 8000);
    expect(renderSynthRecipe(sound, 8000, recipes)).toEqual(direct);
    expect(renderSynthSample(sound, 8000, {}, recipes)).toEqual(direct);
    expect(renderSynthSound(sound, 8000, {}, recipes)).toEqual(direct.samples);
  });

  it("throws naming a recipe missing from the set", () => {
    expect(() => renderSynthSample({ recipe: "chirp" }, 8000)).toThrow(
      'renderSynthRecipe: recipe "chirp" is not registered.',
    );
    expect(() =>
      renderSynthRecipe({ recipe: "chirp" }, 8000, {
        a: chirp,
        b: defineRecipe("chirp", () => new Float32Array(1)),
      }),
    ).toThrow('the recipe set has two definitions named "chirp"');
  });

  it("parses portable recipe data against the recipe set", () => {
    expect(
      parseSynthSound(
        { recipe: "chirp", seed: 3, step: 2, family: "soft" },
        {},
        recipes,
      ),
    ).toEqual({ recipe: "chirp", seed: 3, step: 2, family: "soft" });
    expect(() => parseSynthSound({ recipe: "other" }, {}, recipes)).toThrow(
      "parseSynthSound.recipe: expected one of chirp",
    );
    expect(() =>
      parseSynthSound({ recipe: "chirp", step: 1.5 }, {}, recipes),
    ).toThrow("parseSynthSound.step: expected an integer.");
    expect(() =>
      parseSynthSound({ recipe: "chirp", volume: 1 }, {}, recipes),
    ).toThrow("parseSynthSound.volume: unknown field.");
  });

  it("varies only the seed across variants of a recipe", () => {
    const takes = synthVariants("tick", chirp.sound({ seed: 10, step: 1 }), 3);
    expect(takes.map((take) => take.sound)).toEqual([
      { recipe: "chirp", seed: 10, step: 1 },
      { recipe: "chirp", seed: 11, step: 1 },
      { recipe: "chirp", seed: 12, step: 1 },
    ]);
  });
});

describe("recipe and instrument results (review round)", () => {
  it("rejects undefined and null results with an authored error", () => {
    expect(() =>
      defineRecipe("none", () => undefined as unknown as Float32Array).render(),
    ).toThrow(
      'Recipe "none": render returned undefined; expected a Float32Array or { samples, loopStart, loopEnd }.',
    );
    expect(() =>
      defineRecipe("null", () => null as unknown as Float32Array).render(),
    ).toThrow('Recipe "null": render returned null;');
    expect(() =>
      defineInstrument(
        "broken",
        () => null as unknown as Float32Array,
      ).render(),
    ).toThrow('Instrument "broken": render returned null;');
  });

  it("rejects a recipe sample outside [-1, 1]", () => {
    expect(() =>
      defineRecipe("loud", () => new Float32Array([0.5, -1.5])).render(),
    ).toThrow(
      'Recipe "loud": render returned -1.5 at sample 1; samples must be finite and within [-1, 1].',
    );
  });
});
