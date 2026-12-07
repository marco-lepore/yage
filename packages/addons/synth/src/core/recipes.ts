import { resolveSynthDefinition, type SynthSample } from "./instruments.js";
import { seededRandom } from "./random.js";
import {
  checkRenderResult,
  checkSampleRate,
  checkSeed,
  type SynthRenderResult,
} from "./result.js";

/** Which take of a recipe to render. */
export interface SynthRecipeOptions {
  /** Deterministic uint32 seed. Default 1. */
  seed?: number;
  /** Ladder step, an integer from 0. Default 0. */
  step?: number;
  /** Family (a material, a timbre) the take belongs to. Default: none. */
  family?: string;
}
/** Portable data naming a recipe; a recipe set resolves it to a definition. */
export interface SynthRecipeSound<
  Name extends string = string,
> extends SynthRecipeOptions {
  recipe: Name;
}
/** What a recipe's render function receives. */
export interface SynthRecipeContext {
  readonly sampleRate: number;
  readonly seed: number;
  readonly step: number;
  /** The family being rendered, or `undefined` for an entry without families. */
  readonly family: string | undefined;
  /** A generator seeded with `seed`, returning numbers in [0, 1). */
  readonly random: () => number;
}
/** A recipe made with `defineRecipe`: a name plus a seeded renderer. */
export interface SynthRecipeDefinition<Name extends string = string> {
  readonly name: Name;
  /** Portable descriptor for this recipe, for plugin config, workers and build files. */
  sound(options?: SynthRecipeOptions): SynthRecipeSound<Name>;
  /** Render one sample. Throws for out-of-range options. */
  render(options?: SynthRecipeOptions, sampleRate?: number): SynthSample;
}
/**
 * The recipe definitions a renderer may use. Keys are free: a descriptor
 * resolves to the definition whose `name` equals its `recipe`.
 */
export type SynthRecipeBank = Readonly<Record<string, SynthRecipeDefinition>>;
/** The names a recipe set's definitions declare. */
export type SynthRecipeNames<Bank extends SynthRecipeBank> =
  Bank[keyof Bank]["name"];

/**
 * Make a sound effect from a render function. The function receives the
 * sample rate, a uint32 seed with a generator seeded from it, the ladder step
 * and the family, and returns mono samples in [-1, 1] at the level the sound
 * should play. Return a new buffer on every call. The definition validates
 * the options, the result and every sample: a value that is not finite or
 * lies outside [-1, 1] throws naming the recipe.
 *
 * A recipe is the free-form counterpart of an instrument. Its `step` and
 * `family` come from a `SynthPlugin` entry's `steps` and `families`, so one
 * recipe renders a whole ladder (a coin pitch per combo step) or one take per
 * material.
 */
export function defineRecipe<Name extends string>(
  name: Name,
  render: (context: SynthRecipeContext) => SynthRenderResult,
): SynthRecipeDefinition<Name> {
  return {
    name,
    sound: (options: SynthRecipeOptions = {}) => ({ ...options, recipe: name }),
    render(options: SynthRecipeOptions = {}, sampleRate = 44100) {
      checkSampleRate("renderSynthRecipe", sampleRate);
      const seed = options.seed ?? 1;
      checkSeed("renderSynthRecipe", seed);
      const step = options.step ?? 0;
      if (!Number.isInteger(step) || step < 0)
        throw new Error(
          `renderSynthRecipe: step must be an integer of at least 0, got ${step}.`,
        );
      const family = options.family;
      if (family !== undefined && (typeof family !== "string" || !family))
        throw new Error(
          `renderSynthRecipe: family must be a non-empty string, got ${String(family)}.`,
        );
      const label = `Recipe "${name}"`;
      const { samples, loop } = checkRenderResult(
        label,
        render({ sampleRate, seed, step, family, random: seededRandom(seed) }),
      );
      for (let i = 0; i < samples.length; i++)
        if (!(Math.abs(samples[i]!) <= 1))
          throw new Error(
            `${label}: render returned ${samples[i]} at sample ${i}; samples must be finite and within [-1, 1].`,
          );
      return {
        samples,
        sampleRate,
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

/** @internal Resolve a recipe descriptor using the caller's recipe set. */
export function resolveSynthRecipe(
  sound: SynthRecipeSound,
  recipes: SynthRecipeBank,
): SynthRecipeDefinition {
  return resolveSynthDefinition(
    "renderSynthRecipe",
    "recipe",
    sound.recipe,
    recipes,
  );
}

/**
 * Render a recipe descriptor with a definition from `recipes`. Passing the
 * set as a literal checks the descriptor's name at compile time.
 */
export function renderSynthRecipe<
  Bank extends SynthRecipeBank = SynthRecipeBank,
>(
  sound: SynthRecipeSound<SynthRecipeNames<Bank>>,
  sampleRate = 44100,
  recipes?: Bank,
): SynthSample {
  return resolveSynthRecipe(sound, recipes ?? {}).render(sound, sampleRate);
}
