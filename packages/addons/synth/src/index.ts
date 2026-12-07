/**
 * @yagejs-addons/synth — procedural sound effects, no audio files.
 *
 * `src/core/` is plain math: a patch is data, and `renderSynthPatch` turns it into
 * samples with no WebAudio and no engine import, so a sound can be
 * unit-tested by asserting on the array. `synthBuffer` wraps samples in an
 * `AudioBuffer`, and `SynthPlugin` registers those buffers with
 * `@yagejs/audio` so they play through the engine's channels like preloaded
 * files. There is no view layer, so no `./presenters` subpath.
 */

// --- Headless synthesis (L1) ---
export {
  renderSynthJingle,
  renderSynthPatch,
  renderSynthSound,
  SYNTH_SAMPLE_RATE,
} from "./core/render.js";
export { synthPresets } from "./core/presets.js";
export type {
  SynthDialogueBeepsOptions,
  SynthFootstepOptions,
  SynthFootstepSurface,
  SynthJingleOverrides,
  SynthPatchOverrides,
} from "./core/presets.js";
export {
  synthVariantAliases,
  synthVariants,
  SYNTH_VARIANT_DETUNE,
} from "./core/variants.js";
export type { SynthVariant } from "./core/variants.js";
export type {
  SynthFilter,
  SynthFilterType,
  SynthJingle,
  SynthNote,
  SynthPatch,
  SynthSound,
  SynthVoice,
  SynthWave,
} from "./core/types.js";

export { renderSynthInstrument } from "./core/instruments.js";
export type {
  SynthBankNames,
  SynthInstrument,
  SynthInstrumentOptions,
  SynthInstrumentDefinition,
  SynthInstrumentBank,
  SynthSample,
} from "./core/instruments.js";
export { renderSynthSample } from "./core/sample.js";
export { parseSynthSound } from "./core/parse.js";
export { renderSynthRecipe } from "./core/recipes.js";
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

// --- YAGE integration (L2) ---
export { synthBuffer } from "./buffer.js";
export { impulseBuffer, sampleBuffer } from "./sample.js";
export { SynthPlugin } from "./SynthPlugin.js";
export type {
  SynthImpulseEntry,
  SynthKeymapEntry,
  SynthPluginConfig,
  SynthSoundEntry,
  SynthVariantEntry,
} from "./SynthPlugin.js";
export type { SynthRenderDiagnostics } from "./renderBank.js";
export { SynthCuePlayer, SynthCuePlayerKey } from "./SynthCuePlayer.js";
export type {
  SynthCue,
  SynthCuePlayerOptions,
  SynthCuePlayOptions,
  SynthCueSoundPick,
} from "./SynthCuePlayer.js";
export type { SynthCueLadder } from "./core/cues.js";
export { defineLoop, SynthLoop } from "./SynthLoop.js";
export type {
  SynthLoopDefinition,
  SynthLoopFilter,
  SynthLoopOptions,
  SynthLoopSpec,
  SynthLoopTick,
  SynthLoopVoice,
} from "./SynthLoop.js";
export { mapSynthLoop } from "./core/loops.js";
export type {
  SynthLoopMapping,
  SynthLoopRange,
  SynthLoopSettings,
} from "./core/loops.js";
export { LoopSound } from "./LoopSound.js";
export type { LoopSoundOptions } from "./LoopSound.js";
