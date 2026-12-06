/** Rendering API for Node, workers and browser previews. No Web Audio objects. */
export {
  renderSynthPatch,
  renderSynthJingle,
  renderSynthSound,
  SYNTH_SAMPLE_RATE,
} from "./core/render.js";
export { renderSynthSample } from "./core/sample.js";
export { renderSynthInstrument } from "./core/instruments.js";
export { defineRecipe, renderSynthRecipe } from "./core/recipes.js";
export type {
  SynthRecipeBank,
  SynthRecipeContext,
  SynthRecipeDefinition,
  SynthRecipeNames,
  SynthRecipeOptions,
  SynthRecipeSound,
} from "./core/recipes.js";
export { renderReverbImpulse } from "./core/reverb.js";
export type { SynthImpulse, SynthReverbSpec } from "./core/reverb.js";
export { synthAlias, synthKeymap } from "./core/keymap.js";
export type { SynthAliasParts, SynthKeymapSample } from "./core/keymap.js";
export type {
  SynthBankNames,
  SynthInstrument,
  SynthInstrumentOptions,
  SynthInstrumentDefinition,
  SynthInstrumentBank,
  SynthSample,
} from "./core/instruments.js";
export { parseSynthSound } from "./core/parse.js";
export { synthPresets } from "./core/presets.js";
export type * from "./core/types.js";

// --- Instrument authoring ---
// Instrument modules import from this entry: it loads in the browser, a module
// worker and Node without engine imports.
export { defineInstrument } from "./core/defineInstrument.js";
export type {
  SynthRenderLoop,
  SynthRenderResult,
} from "./core/defineInstrument.js";
export { renderString } from "./core/dsp/pluck.js";
export type { SynthStringOptions } from "./core/dsp/pluck.js";
export { renderModal } from "./core/dsp/mallet.js";
export type {
  SynthModalOptions,
  SynthModalPartial,
} from "./core/dsp/mallet.js";
export { renderAdditive } from "./core/dsp/additive.js";
export type { SynthAdditiveOptions } from "./core/dsp/additive.js";
export { renderNoise } from "./core/dsp/noise.js";
export type { SynthNoiseOptions } from "./core/dsp/noise.js";
export { renderMetal } from "./core/dsp/drums.js";
export type { SynthMetalOptions } from "./core/dsp/drums.js";
export { biquad, svf } from "./core/dsp/filters.js";
export type { SynthBiquadType, SynthSvfMode } from "./core/dsp/filters.js";
export {
  dcBlock,
  fadeIn,
  fadeOut,
  limit,
  loudestWindowRms,
  normalize,
  normalizeLoudness,
  prepareTonalLoop,
  saturate,
} from "./core/dsp/util.js";
export { seededRandom } from "./core/random.js";
export { renderPiano } from "./core/dsp/piano.js";
export type { SynthPianoOptions } from "./core/dsp/piano.js";
export { renderBowed } from "./core/dsp/bowed.js";
export type { SynthBowedOptions, SynthFormant } from "./core/dsp/bowed.js";
export { renderSynth } from "./core/dsp/subtractive.js";
export type {
  SynthEnvelope,
  SynthOscillator,
  SynthSubtractiveOptions,
} from "./core/dsp/subtractive.js";
export {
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
} from "./core/dsp/fx.js";
export type {
  SynthChirpOptions,
  SynthClickOptions,
  SynthGrainOptions,
  SynthNoiseBurstOptions,
  SynthPingOptions,
  SynthTearOptions,
  SynthThumpOptions,
  SynthToneOptions,
  SynthToneWave,
} from "./core/dsp/fx.js";
export { timeStretch } from "./core/dsp/stretch.js";
export type { SynthStretchOptions } from "./core/dsp/stretch.js";
