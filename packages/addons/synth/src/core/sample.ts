import type { SynthBankNames, SynthInstrumentBank } from "./instruments.js";
import {
  isSynthInstrument,
  isSynthRecipe,
  renderSynthSound,
} from "./render.js";
import { renderSynthInstrument, type SynthSample } from "./instruments.js";
import {
  renderSynthRecipe,
  type SynthRecipeBank,
  type SynthRecipeNames,
} from "./recipes.js";
import type { SynthSound } from "./types.js";

/**
 * Render any sound to a sample. Instruments keep their sustain loop and root
 * note, and recipes their sustain loop; patches and jingles carry only
 * samples.
 */
export function renderSynthSample<
  Bank extends SynthInstrumentBank = SynthInstrumentBank,
  Recipes extends SynthRecipeBank = SynthRecipeBank,
>(
  sound: SynthSound<SynthBankNames<Bank>, SynthRecipeNames<Recipes>>,
  sampleRate = 44100,
  instruments?: Bank,
  recipes?: Recipes,
): SynthSample {
  if (isSynthInstrument(sound))
    return renderSynthInstrument(sound, sampleRate, instruments);
  if (isSynthRecipe(sound))
    return renderSynthRecipe(sound, sampleRate, recipes);
  return { samples: renderSynthSound(sound, sampleRate), sampleRate };
}
